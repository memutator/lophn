// `lophn spawn`, `lophn message`, `lophn session end`, `lophn ask answer`: lophn agent가 자식 session을 열고, 닿는 session에 말하고, 자기 자손을
// 끝내고, 자식의 질문에 답한다. route의 actor가 agent뿐이라 binary(사람)에서는 forbidden이다. 보낸 turn의 unattended 표시는 core가
// agent credential의 turn mode에서 찍으므로 여기서 다루지 않는다.
// effect가 read인 것은 run-loop가 실패한 read를 같은 tool call로 다시 부를 때 key가 같아서 session과 call이 하나만 생기기 때문이다.
import { readFile, realpath, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { z } from "zod";
import { err, type LophnError, ok, type Result } from "../../base/mod.ts";
import { idSchema } from "../../protocol/base/ids.ts";
import { transfersSend } from "../../protocol/folder/transfers.ts";
import {
  a2aAskAnswer,
  a2aMessage,
  a2aResume,
  a2aSessionEnd,
  a2aSpawn,
} from "../../protocol/lophn-agent/a2a.ts";
import { agentCallRead } from "../../protocol/lophn-agent/calls.ts";
import {
  type ContentBlock,
  textBlocks,
} from "../../protocol/lophn-agent/content-block.ts";
import { a2aSpawnRemote } from "../../protocol/lophn-agent/mail.ts";
import {
  MESSAGE_IMAGE_CALL_MAX_BYTES,
  messageImagePrepare,
} from "../../protocol/lophn-agent/message-images.ts";
import {
  WORKSPACE_KINDS,
  workspaceNameSchema,
} from "../../protocol/lophn-agent/workspaces.ts";
import { uploadAttachments } from "./send.ts";
import {
  type CommandContext,
  type CommandResult,
  defineCommand,
} from "./types.ts";
import { parseDuration } from "./wait.ts";

// 본문은 글 하나다. `--image <path>`는 file을 image block으로 더한다: 받는 쪽에 읽기 허락을 주지 않고 값을 싣는다.
export const bodyFields = {
  body: z.string().min(1),
  image: z.array(z.string().min(1)).default([]),
};

function fail(code: LophnError["code"], message: string): Result<never> {
  return err({ code, message });
}

// lophn tool로 부르면 그 session이 읽을 수 있는 file만 싣는다(file tool과 같은 검사). binary는 process cwd 기준이고 막지 않는다.
async function imageBlock(
  path: string,
  ctx: CommandContext,
): Promise<Result<ContentBlock>> {
  let real: string;
  if (ctx.resolveRead !== undefined) {
    const allowed = await ctx.resolveRead(path);
    if (!allowed.ok) return allowed;
    real = allowed.value;
  } else {
    try {
      real = await realpath(resolve(ctx.cwd ?? ".", path));
    } catch {
      return fail("not_found", `image not found: ${path}`);
    }
  }
  const info = await stat(real).catch(() => null);
  if (info === null) return fail("not_found", `image not found: ${path}`);
  if (!info.isFile()) return fail("invalid_input", `not a file: ${path}`);
  if (info.size > MESSAGE_IMAGE_CALL_MAX_BYTES) {
    return fail(
      "invalid_input",
      `image is larger than ${MESSAGE_IMAGE_CALL_MAX_BYTES} bytes: ${path}`,
    );
  }
  const prepared = await ctx.core.read(messageImagePrepare, {
    data_base64: (await readFile(real)).toString("base64"),
  });
  return prepared.ok
    ? ok({
        type: "image",
        mimeType: prepared.value.mimeType,
        blob: prepared.value.blob,
      })
    : prepared;
}

export async function bodyOf(
  input: { body: string; image: string[] },
  ctx: CommandContext,
): Promise<Result<ContentBlock[]>> {
  const blocks = textBlocks(input.body);
  for (const path of input.image) {
    const block = await imageBlock(path, ctx);
    if (!block.ok) return block;
    blocks.push(block.value);
  }
  return ok(blocks);
}

const WAIT_POLL_MS = 1_000;
const WAIT_DEFAULT_MS = 30 * 60_000;

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((done) => {
    const timer = setTimeout(done, ms);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        done();
      },
      { once: true },
    );
  });
}

// `spawn --wait`: 자식의 call이 끝날 때까지 행을 읽고 결과 글을 돌려준다. 끝나면(결과, 실패, 시간 넘김) 자식을 끝낸다: 한 번 부르고 버리는
// 자식이라 남기면 팀 상한을 채운다. 명령이 중간에 죽으면 자식과 call은 남고, 같은 `--idempotency-key`로 다시 부르면 그 call을 이어 기다린다.
async function awaitChild(
  spawned: { session: string; call: string },
  timeoutMs: number,
  ctx: CommandContext,
): Promise<Result<CommandResult>> {
  const until = ctx.clock.nowMs() + timeoutMs;
  const endChild = () =>
    ctx.core.command(
      a2aSessionEnd,
      { session: spawned.session },
      { key: `${ctx.key}:end` },
    );
  for (;;) {
    const read = await ctx.core.read(agentCallRead, { call: spawned.call });
    if (!read.ok) return read;
    const { state, fail_reason, result } = read.value.call;
    if (state !== "accepted") {
      await endChild();
      const content = { ...spawned, state, fail_reason, result };
      return state === "done"
        ? ok({ summary: result ?? "", content, text: result ?? "" })
        : ok({
            summary: `call ${spawned.call} ${state}`,
            content,
            failed: `the child did not return a result: ${fail_reason ?? state}`,
          });
    }
    if (ctx.signal.aborted) {
      return fail(
        "unavailable",
        `interrupted; session ${spawned.session} is still working on call ${spawned.call}`,
      );
    }
    if (ctx.clock.nowMs() >= until) {
      await endChild();
      return fail(
        "unavailable",
        `no result within the timeout; session ${spawned.session} was ended`,
      );
    }
    await sleep(WAIT_POLL_MS, ctx.signal);
  }
}

const spawn = defineCommand({
  name: "spawn",
  summary: "Open a new session of an agent under you and hand it work",
  description:
    "Open a new session of an agent as your child and give it the body as its first input; returns the session and call IDs. The child does the work itself and its final message of that turn comes back to you by itself as new input; do not poll and do not wait in a loop, end your turn. It can reach only its parent (you), its siblings and its own children, and it uses `ask` when it is unsure; the question goes to you (`lophn ask answer`). " +
    'agent is the handle (see agent list). --workspace is a JSON object, {"project": name}, {"app": slug} or {"home": true}; without it the child opens in your own workspace. ' +
    "--as peer|stage says what it is to you: peer (default) is a worker splitting the same job as you, in your group; stage is a child that will coordinate more children or takes the next step, which starts its own group. " +
    "--worktree new|inherit|<wkt_id> sets its git worktree when it opens in a project (inherit by default). " +
    "--credential <id|label|email> picks the provider account the child uses and --account <id|label|email|default> the Claude Code or Codex account (without them, the account in use now); the child keeps that account for its whole life. See `lophn provider list` and `lophn harness account list`. " +
    "body is text; repeat --image <path> to attach an image file (png, jpeg, gif or webp, under 180 KB) from a folder this session can read; the child gets the image itself and no read access to the file. " +
    "--wait is for scripts: the command blocks until the child's turn ends, prints the child's final message, and ends the child (--timeout 90s|5m|2h, 30m by default; on timeout the child is ended and the command fails). The result does not come to you as input, the child gets no tab, and it runs unattended: nobody answers its questions. If the command is killed, run it again with the same --idempotency-key to keep waiting on the same child instead of opening a new one. Without --wait never block on a child. " +
    "The team is limited in size and depth (conflict when full): do the work yourself or ask your parent. " +
    "To hand work to a coding agent the person will continue in a terminal, use `lophn tab open --coding <harness> --handoff <text>`. " +
    "--on <computer> opens the child on another computer of the person (machine computers): agent is a handle from agent list --on there, --workspace by its cross-computer id (project pri_…, app slug or home; without it, your own workspace). Only text goes; repeat --attach <path> to upload local files with it. It returns at once even when that computer is off; the child counts in your team here, cannot spawn itself, and problems there (no such agent, the person there skipped it) come back later as the call failing.",
  input: z.strictObject({
    agent: z.string().min(1),
    workspace: workspaceNameSchema.optional(),
    as: z.enum(["peer", "stage"]).optional(),
    worktree: z.union([z.enum(["new", "inherit"]), idSchema("wkt")]).optional(),
    credential: z.string().min(1).optional(),
    account: z.string().min(1).optional(),
    ...bodyFields,
    attach: z.array(z.string().min(1)).max(32).default([]),
    on: z.string().min(1).optional(),
    wait: z.boolean().optional(),
    timeout: z.string().min(2).max(12).optional(),
  }),
  positional: ["agent"],
  effect: "read",
  routes: [
    a2aSpawn,
    a2aSpawnRemote,
    messageImagePrepare,
    transfersSend,
    agentCallRead,
    a2aSessionEnd,
  ],
  workspaces: WORKSPACE_KINDS,
  run: async (input, ctx) => {
    const { on, attach, as: relation, account, wait, timeout, ...rest } = input;
    if (timeout !== undefined && wait !== true) {
      return fail("invalid_input", "--timeout goes with --wait");
    }
    let timeoutMs = WAIT_DEFAULT_MS;
    if (timeout !== undefined) {
      const parsed = parseDuration(timeout);
      if (!parsed.ok) return parsed;
      timeoutMs = parsed.value;
    }
    if (on !== undefined) {
      if (wait === true) {
        return fail("invalid_input", "--wait is not supported with --on");
      }
      if (input.image.length > 0) {
        return fail("invalid_input", "only text goes to another computer");
      }
      if (input.worktree !== undefined) {
        return fail("invalid_input", "--worktree is not supported with --on");
      }
      if (input.credential !== undefined || account !== undefined) {
        return fail(
          "invalid_input",
          "--credential and --account are not supported with --on; accounts are per computer",
        );
      }
      const attachments =
        attach.length > 0 ? await uploadAttachments(on, attach, ctx) : null;
      if (attachments !== null && !attachments.ok) return attachments;
      const spawned = await ctx.core.read(a2aSpawnRemote, {
        agent: input.agent,
        ...(input.workspace === undefined
          ? {}
          : { workspace: input.workspace }),
        machine: on,
        body: textBlocks(input.body),
        ...(attachments === null ? {} : { attachments: attachments.value }),
        dedup: ctx.key,
      });
      if (!spawned.ok) return spawned;
      return ok({
        summary: `session ${spawned.value.session} opening on ${on}, call ${spawned.value.call}`,
        content: spawned.value,
      });
    }
    if (attach.length > 0) {
      return fail(
        "invalid_input",
        "--attach uploads files to another computer and requires --on <computer>; on this computer pass an image with --image",
      );
    }
    const body = await bodyOf(input, ctx);
    if (!body.ok) return body;
    const { image: _image, body: _text, ...local } = rest;
    const spawned = await ctx.core.command(
      a2aSpawn,
      {
        ...local,
        ...(relation === undefined ? {} : { relation }),
        ...(account === undefined ? {} : { harness_account: account }),
        ...(wait === true ? { wait: true } : {}),
        body: body.value,
        dedup: ctx.key,
      },
      { key: ctx.key },
    );
    if (!spawned.ok) return spawned;
    if (wait === true) return awaitChild(spawned.value, timeoutMs, ctx);
    return ok({
      summary: `session ${spawned.value.session} opened, call ${spawned.value.call}`,
      content: spawned.value,
    });
  },
});

const message = defineCommand({
  name: "message",
  summary: "Send a message to a live session you can reach",
  description:
    "Send body to a session that is alive (open and taking input): your parent, one of your children or a sibling (session list shows who you can reach and their state). A busy session gets it on its next turn. " +
    "Not reachable (a grandchild, a cousin, anyone else) is forbidden. A dead session is a conflict: resume it if it is your child, otherwise spawn a new one. " +
    "When you message your own child, its final message of that turn comes back to you by itself as new input. A message to your parent or a sibling never gets an automatic answer: if you want one, say so and the receiver messages you back. " +
    "Do not open a new session to report or to ask something of a session that exists. " +
    "body is text; repeat --image <path> to attach an image file (png, jpeg, gif or webp, under 180 KB) from a folder this session can read; the receiver gets the image itself and no read access to the file. " +
    "A child opened on another computer with `spawn --on` is messaged the same way, by its session ID, text only. " +
    "If the result has waiting: tui, the receiver is a coding agent the person is using in a terminal (TUI) and lophn does not type into it: the message waits until the person switches that tab to chat view. It has not been read yet; tell the person if it matters.",
  input: z.strictObject({ session: idSchema("ses"), ...bodyFields }),
  positional: ["session"],
  effect: "read",
  routes: [a2aMessage, messageImagePrepare],
  workspaces: WORKSPACE_KINDS,
  run: async (input, ctx) => {
    const body = await bodyOf(input, ctx);
    if (!body.ok) return body;
    const sent = await ctx.core.command(
      a2aMessage,
      { session: input.session, body: body.value, dedup: ctx.key },
      { key: ctx.key },
    );
    if (!sent.ok) return sent;
    const { call, state, fail_reason, waiting } = sent.value;
    return ok({
      summary:
        fail_reason !== null
          ? `message ${call} failed: ${fail_reason}`
          : waiting === "tui"
            ? `message ${call} is ${state} but not delivered: the receiver runs in a terminal (TUI), so it waits until the person switches that tab to chat view`
            : `message ${call} is ${state}`,
      content: {
        call,
        state,
        fail_reason,
        ...(waiting === undefined ? {} : { waiting }),
      },
    });
  },
});

const resume = defineCommand({
  name: "resume",
  summary: "Reopen a dead child of yours and hand it work",
  description:
    "Reopen a dead (archived) child of yours and give it body as new input. It keeps its conversation and continues where it stopped. Only your own children can be resumed (session list shows their state): resuming your parent, a sibling or any session a person opened is forbidden, so spawn a new one instead. " +
    "A live session is a conflict: message it. Not reachable is forbidden. A session whose workspace is archived is a conflict; a session on another computer cannot be resumed (invalid_input). " +
    "When you resume your own child, its final message of that turn comes back to you by itself as new input, as with message. " +
    "body is text; repeat --image <path> to attach an image file as in message.",
  input: z.strictObject({ session: idSchema("ses"), ...bodyFields }),
  positional: ["session"],
  effect: "read",
  routes: [a2aResume, messageImagePrepare],
  workspaces: WORKSPACE_KINDS,
  run: async (input, ctx) => {
    const body = await bodyOf(input, ctx);
    if (!body.ok) return body;
    const sent = await ctx.core.command(
      a2aResume,
      { session: input.session, body: body.value, dedup: ctx.key },
      { key: ctx.key },
    );
    if (!sent.ok) return sent;
    const { call, state, fail_reason } = sent.value;
    return ok({
      summary:
        fail_reason === null
          ? `session ${input.session} resumed, call ${call} is ${state}`
          : `resume ${call} failed: ${fail_reason}`,
      content: { call, state, fail_reason },
    });
  },
});

const end = defineCommand({
  name: "session.end",
  summary: "End a session under you and everything under it",
  description:
    "End a session you spawned (or anyone under it) and every open session under it, leaves first, as archiving does; returns the ended session IDs. You cannot end your parent, siblings or yourself (forbidden).",
  input: z.strictObject({ session: idSchema("ses") }),
  positional: ["session"],
  effect: "read",
  routes: [a2aSessionEnd],
  workspaces: WORKSPACE_KINDS,
  run: async (input, ctx) => {
    const done = await ctx.core.command(a2aSessionEnd, input, { key: ctx.key });
    if (!done.ok) return done;
    return ok({
      summary: `${done.value.ended.length} sessions ended`,
      content: done.value,
    });
  },
});

const answer = defineCommand({
  name: "ask.answer",
  summary: "Answer a question or approval request from your child",
  description:
    "Answer an `ask` from one of your children, with the call ID shown in the input you received. A question takes --body. A request to approve running something takes --allow (once) or --reject (--body is the reason). " +
    "closed: true means the ask already ended and the answer was not delivered.",
  input: z.strictObject({
    call: idSchema("cal"),
    body: z.string().optional(),
    image: z.array(z.string().min(1)).default([]),
    allow: z.boolean().optional(),
    reject: z.boolean().optional(),
  }),
  positional: ["call"],
  effect: "read",
  routes: [a2aAskAnswer, messageImagePrepare],
  workspaces: WORKSPACE_KINDS,
  run: async (input, ctx) => {
    if (input.allow === true && input.reject === true) {
      return fail("invalid_input", "use either --allow or --reject");
    }
    const decision =
      input.allow === true
        ? "allow"
        : input.reject === true
          ? "reject"
          : undefined;
    // 결정만 보내는 답은 글이 없어도 된다(reject의 이유는 선택).
    if (decision === undefined && (input.body ?? "") === "") {
      return fail("invalid_input", "body is required");
    }
    const body = await bodyOf({ ...input, body: input.body ?? "" }, ctx);
    if (!body.ok) return body;
    const sent = await ctx.core.command(
      a2aAskAnswer,
      {
        call: input.call,
        body: body.value,
        ...(decision === undefined ? {} : { decision }),
      },
      { key: ctx.key },
    );
    if (!sent.ok) return sent;
    return ok({
      summary: sent.value.closed ? "the ask is closed" : "answer delivered",
      content: sent.value,
    });
  },
});

export const A2A_COMMANDS = [spawn, message, resume, end, answer];
