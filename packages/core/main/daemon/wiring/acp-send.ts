// AcpSend: 입력 꼴마다 지금 있는 route로 보낸다. 부른 사람의 자격(who)을 그대로 넘겨 그 route가 권한을 본다.
// core 안 machine 자격으로 대신 부르면 SendMessage 권한이 없는 호출자도 AcpSend로는 보낼 수 있게 된다.
import { err, ok, type Result } from "../../../../base/mod.ts";
import type { AcpInput } from "../../../../protocol/acp/mod.ts";

// ledger 기록(`session`)으로 가는 입력. 탭(`terminal`)의 입력은 handle로 가고 여기 오지 않는다.
export type LedgerInput = AcpInput & { session: string };
import type { ContentBlock } from "../../../../protocol/lophn-agent/content-block.ts";
import { isDevicePrincipal } from "./app-principal.ts";
import type {
  CommandRoute,
  MemoryRoute,
} from "../../../../protocol/base/route.ts";
import { turnRequestDecide } from "../../../../protocol/approvals/turn-request.ts";
import { askAnswer } from "../../../../protocol/lophn-agent/ask-tool.ts";
import {
  editQueued,
  moveQueued,
  recordShellMessage,
  removeQueued,
  sendMessage,
  steerQueuedNow,
} from "../../../../protocol/lophn-agent/inputs.ts";
import { workspaceSessionRead } from "../../../../protocol/lophn-agent/agent-sessions.ts";
import { BUILTIN_COMMAND_IDS } from "../../../../protocol/lophn-agent/commands.ts";
import { blocksOfContent } from "../../../../protocol/lophn-agent/message-content.ts";
import { messageBody } from "../../../../protocol/lophn-agent/messages.ts";
import { receivedMessageList } from "../../../../protocol/lophn-agent/received-messages.ts";
import {
  sessionRewind,
  sessionRewindPreview,
} from "../../../../protocol/lophn-agent/session-rewinds.ts";
import {
  changeSessionMode,
  changeSessionModel,
  forkSession,
  renameSession,
  requestSessionCompact,
} from "../../../../protocol/lophn-agent/sessions.ts";
import { turnRead } from "../../../../protocol/lophn-agent/turn-reads.ts";
import {
  holdSessionInputs,
  stopTurn,
} from "../../../../protocol/lophn-agent/turns.ts";
import type { AuthenticatedContext } from "../../../../protocol/server/mod.ts";
import type { CommandEnvelope } from "../../../storage/ledger/mod.ts";
import type { CommandRun } from "../../../lophn-agent/tools/shell/run.ts";
import { AGENT_MODES, LOPHN_COMMAND_FACES } from "./acp-build.ts";

/** `AcpSend`의 답. fork가 연 새 session이다. */
export type AcpSent = { session?: string };

// harness GUI adapter가 `!`로 시작하는 사람 입력을 shell 명령으로 돌린다(text·resource와 맨 앞 resource_link까지 본다).
function isBangShellContent(content: readonly ContentBlock[]): boolean {
  const joined = content
    .flatMap((block) =>
      block.type === "text" || block.type === "resource" ? [block.text] : [],
    )
    .join("\n")
    .trimStart();
  if (joined.startsWith("!")) return true;
  const first = content[0];
  if (first?.type === "resource_link") {
    return (
      first.name.trimStart().startsWith("!") ||
      first.uri
        .replace(/^file:\/\//, "")
        .trimStart()
        .startsWith("!")
    );
  }
  return false;
}

/**
 * coding session(harness GUI)의 입력은 ledger route를 거치지 않고 handle로 바로 간다. 기기가 보낸 입력이면
 * shell 실행(`run_shell`과 `!` 글)은 터미널 입력이 허락된 기기(폰은 항상 허용)만 받는다.
 * 권한 mode 바꾸기(`set_mode`)는 원격 기기에서도 허용한다.
 */
export function checkCodingInputScope(
  who: AuthenticatedContext,
  input: AcpInput,
  granted: (principal: string) => boolean,
): Result<void> {
  // `post_surface`는 core가 CLI의 surface를 검사한 뒤 handle에 넘기는 입력이다. 화면이 보낸 것은 검사를 건너뛴 surface다.
  if (input.type === "post_surface") {
    return err({
      code: "forbidden",
      message: "a surface is posted only through lophn ui",
    });
  }
  if (!isDevicePrincipal(who)) return ok(undefined);
  if (
    input.type === "run_shell" ||
    ((input.type === "send" || input.type === "edit_queued") &&
      isBangShellContent(input.content))
  ) {
    if (!granted(who.principal)) {
      return err({
        code: "forbidden",
        message: "terminal input is not granted for this device",
      });
    }
  }
  return ok(undefined);
}

export type AcpSendDeps = {
  command(
    who: AuthenticatedContext,
    envelope: CommandEnvelope,
  ): Promise<Result<unknown>>;
  read(
    who: AuthenticatedContext,
    route: { resource: string; method: string },
    input: unknown,
  ): Promise<Result<unknown>>;
  memory(
    who: AuthenticatedContext,
    route: { resource: string; method: string },
    input: unknown,
  ): Promise<Result<unknown>>;
  newId(prefix: "msg" | "ses" | "rwd"): string;
  /**
   * 부른 쪽이 메시지에 그 앱의 이름표(`via_app`)를 달 수 있나. 이 컴퓨터의 shell은 sender view에서 정해 덮으므로 늘 된다. 기기는
   * 그 앱의 앱 화면을 열어 두었을 때만이다(아니면 이름표 없이 사람의 메시지로 간다).
   */
  mayLabel(who: AuthenticatedContext, app: string): boolean;
  // 사람의 `!`. 명령은 승인 없이 agent의 shell.run과 같은 실행기로 돌린다.
  shell: {
    // 그 session의 기본 폴더. home이거나 session이 없으면 undefined.
    folderOf(session: string): string | undefined;
    env(session: string): Record<string, string>;
    run(input: {
      command: string;
      cwd: string;
      env: Record<string, string>;
      timeoutMs: number;
    }): Promise<Result<CommandRun>>;
    nowMs(): number;
  };
};

// 사람의 `!` 명령 시간 제한. 사람이 고르는 칸은 없다.
const SHELL_TIMEOUT_MS = 120_000;

// 화면 catalog의 `conversation.body.skill-command-request`와 같은 글이다. core는 design을 import하지 못해 복사했다.
const skillRequest = (skill: string) =>
  `Use the "${skill}" skill for this request.`;

const invalid = () =>
  err({ code: "invalid_input" as const, message: "invalid input" });
const unavailable = () =>
  err({
    code: "unavailable" as const,
    message: "not supported by lophn agents",
  });

export function createAcpSend(deps: AcpSendDeps) {
  // retry를 다시 눌러도 같은 메시지 id와 key로 보내 core가 한 번만 접수한다.
  const retryIds = new Map<string, string>();
  // 같은 key로 다시 보내도 같은 id로 가야 core가 한 번만 접수한다(fork의 새 session, rewind, 명령 메시지).
  const keyedIds = new Map<string, string>();
  // 같은 key로 다시 보내면 명령을 다시 돌리지 않고 처음 결과를 돌려준다. 실패한 시도는 남기지 않는다.
  const shellRuns = new Map<string, Promise<Result<AcpSent>>>();
  const idFor = (prefix: "msg" | "ses" | "rwd", key: string) => {
    const same = `${prefix}:${key}`;
    let id = keyedIds.get(same);
    if (id === undefined) {
      id = deps.newId(prefix);
      keyedIds.set(same, id);
    }
    return id;
  };

  const commandResult = async (
    who: AuthenticatedContext,
    route: CommandRoute,
    input: unknown,
    key: string,
    compare: unknown,
  ): Promise<Result<unknown>> => {
    const parsed = route.input.safeParse(input);
    if (!parsed.success) return invalid();
    const done = await deps.command(who, {
      command: route.name,
      input: parsed.data,
      idempotency_key: key,
      compare,
      prepared: [],
    });
    return done.ok ? ok((done.value as { result?: unknown }).result) : done;
  };

  const command = async (
    who: AuthenticatedContext,
    route: CommandRoute,
    input: unknown,
    key: string,
    compare: unknown,
  ): Promise<Result<AcpSent>> => {
    const done = await commandResult(who, route, input, key, compare);
    return done.ok ? ok({}) : done;
  };

  const memory = async (
    who: AuthenticatedContext,
    route: MemoryRoute,
    input: unknown,
  ): Promise<Result<AcpSent>> => {
    const parsed = route.input.safeParse(input);
    if (!parsed.success) return invalid();
    const done = await deps.memory(who, route, parsed.data);
    return done.ok ? ok({}) : done;
  };

  const runShell = async (
    who: AuthenticatedContext,
    input: Extract<LedgerInput, { type: "run_shell" }>,
  ): Promise<Result<AcpSent>> => {
    // 명령을 돌리기 전에 저장 권한을 본다. 돌린 뒤에 거절되면 효과만 남는다.
    if (!who.scope.operations.includes(recordShellMessage.name)) {
      return err({
        code: "forbidden" as const,
        message: "operation forbidden",
      });
    }
    if (input.command.trim() === "") return invalid();
    const read = await deps.read(who, workspaceSessionRead, {
      session: input.session,
    });
    if (!read.ok) return read;
    const cwd = deps.shell.folderOf(input.session);
    if (cwd === undefined) {
      return err({
        code: "invalid_input" as const,
        message: "this session has no folder",
      });
    }
    const started = deps.shell.nowMs();
    const ran = await deps.shell.run({
      command: input.command,
      cwd,
      env: deps.shell.env(input.session),
      timeoutMs: SHELL_TIMEOUT_MS,
    });
    if (!ran.ok) return ran;
    // 출력의 redaction은 저장 앞 단계가 한다(message-body.ts). 끝내지 못하면 저장하지 않는다.
    return await command(
      who,
      recordShellMessage,
      {
        id: idFor("msg", input.key),
        session: input.session,
        command: input.command,
        exit_code: ran.value.exit_code,
        timed_out: ran.value.timed_out,
        stdout: ran.value.stdout,
        stderr: ran.value.stderr,
        truncated: ran.value.stdout_truncated || ran.value.stderr_truncated,
        duration_ms: Math.max(0, Math.round(deps.shell.nowMs() - started)),
      },
      `acp-run-shell-${input.key}`,
      {},
    );
  };

  const stateSeqOf = async (
    who: AuthenticatedContext,
    turn: string,
  ): Promise<Result<{ state_seq: number; input_message: string }>> => {
    const read = await deps.read(who, turnRead, { turn });
    if (!read.ok) return read;
    return ok(
      (read.value as { turn: { state_seq: number; input_message: string } })
        .turn,
    );
  };

  const sessionStateSeq = async (
    who: AuthenticatedContext,
    session: string,
  ): Promise<Result<unknown>> => {
    const read = await deps.read(who, workspaceSessionRead, { session });
    if (!read.ok) return read;
    return ok(
      (read.value as { session: { state_seq: unknown } }).session.state_seq,
    );
  };

  // fork와 rewind가 고른 메시지의 순번을 찾는다. message가 null이면 마지막 메시지다.
  const messageSeq = async (
    who: AuthenticatedContext,
    session: string,
    message: string | null,
  ): Promise<Result<unknown>> => {
    const all: { id: string; created_seq: unknown }[] = [];
    let cursor: string | undefined;
    for (;;) {
      const page = await deps.read(who, receivedMessageList, {
        session,
        ...(cursor === undefined ? {} : { cursor }),
      });
      if (!page.ok) return page;
      const value = page.value as {
        messages: { id: string; created_seq: unknown }[];
        next_cursor?: string | null;
      };
      all.push(...value.messages);
      if (value.next_cursor === null || value.next_cursor === undefined) break;
      cursor = value.next_cursor;
    }
    const point =
      message === null ? all.at(-1) : all.find((one) => one.id === message);
    return point === undefined ? invalid() : ok(point.created_seq);
  };

  return async (
    who: AuthenticatedContext,
    input: LedgerInput,
  ): Promise<Result<AcpSent>> => {
    switch (input.type) {
      case "send":
        return await command(
          who,
          sendMessage,
          {
            id: input.id,
            session: input.session,
            content: input.content,
            delivery: input.delivery,
            refs: [],
            // 앱 화면이 보낸 것이면 그 앱. shell main이 sender view에서 정해 덮는다(이름표일 뿐이다).
            ...(input.via_app === undefined ||
            !deps.mayLabel(who, input.via_app)
              ? {}
              : { via_app: input.via_app }),
            ...(input.seen === undefined ? {} : { seen: input.seen }),
            ...(input.ui_action === undefined
              ? {}
              : { ui_action: input.ui_action }),
          },
          input.key,
          {},
        );
      case "resume":
        return await command(
          who,
          holdSessionInputs,
          { session: input.session, held: false },
          crypto.randomUUID(),
          {},
        );
      case "stop": {
        const turn = await stateSeqOf(who, input.turn);
        if (!turn.ok) return turn;
        return await command(
          who,
          stopTurn,
          { turn: input.turn, request_key: input.key, reason: "user_stopped" },
          input.key,
          { state_seq: turn.value.state_seq },
        );
      }
      case "retry": {
        const turn = await stateSeqOf(who, input.turn);
        if (!turn.ok) return turn;
        const body = await deps.read(who, messageBody, {
          message: turn.value.input_message,
        });
        if (!body.ok) return body;
        const stored = (
          body.value as { content: Parameters<typeof blocksOfContent>[0] }
        ).content;
        const parts = blocksOfContent(stored);
        if (parts.length === 0) return invalid();
        const actionPart = stored.parts.find(
          (part) => part.kind === "ui_action",
        );
        const ui_action =
          actionPart === undefined
            ? undefined
            : {
                surface: actionPart.surface_id,
                revision: actionPart.revision,
                component: actionPart.component,
                action: actionPart.action,
                context: actionPart.context,
              };
        let id = retryIds.get(input.turn);
        if (id === undefined) {
          id = deps.newId("msg");
          retryIds.set(input.turn, id);
        }
        return await command(
          who,
          sendMessage,
          {
            id,
            session: input.session,
            content: parts,
            delivery: "next_turn",
            refs: [],
            ...(ui_action === undefined ? {} : { ui_action }),
          },
          `retry-turn-${input.turn}`,
          {},
        );
      }
      case "answer":
        return await memory(who, askAnswer, {
          session: input.session,
          tool_call: input.tool_call,
          answers: input.answers,
        });
      case "decide":
        // core 승인에는 harness의 plan 승인(`mode`)이 없다.
        if (input.choice.kind === "mode") return invalid();
        return await memory(who, turnRequestDecide, {
          session: input.session,
          request: input.request,
          choice: input.choice,
        });
      case "send_queued": {
        // harness의 입력 queue는 따로라 도는 turn에 올릴 수 없다. 거절하지 않으면 늘 conflict로 답해 이유가 틀린다.
        const read = await deps.read(who, workspaceSessionRead, {
          session: input.session,
        });
        if (!read.ok) return read;
        if ((read.value as { session: { harness: unknown } }).session.harness) {
          return err({
            code: "unavailable" as const,
            message: "a harness session takes queued messages after its turn",
          });
        }
        return await memory(who, steerQueuedNow, {
          session: input.session,
          message: input.message,
        });
      }
      case "remove_queued":
        return await memory(who, removeQueued, {
          session: input.session,
          message: input.message,
        });
      case "edit_queued":
        return await memory(who, editQueued, {
          session: input.session,
          message: input.message,
          content: input.content,
        });
      case "move_queued":
        return await memory(who, moveQueued, {
          session: input.session,
          message: input.message,
          direction: input.direction,
        });
      case "set_model": {
        // model id는 `<provider id>/<model name>`이다(acp-build의 acpModelId). provider id에는 `/`가 없다.
        const cut = input.model.indexOf("/");
        if (cut <= 0) return invalid();
        const seq = await sessionStateSeq(who, input.session);
        if (!seq.ok) return seq;
        return await command(
          who,
          changeSessionModel,
          {
            session: input.session,
            model: {
              provider: input.model.slice(0, cut),
              model_name: input.model.slice(cut + 1),
              option_values: input.options,
            },
          },
          `acp-set-model-${input.key}`,
          { state: "open", state_seq: seq.value },
        );
      }
      case "set_mode": {
        if (!AGENT_MODES.some((mode) => mode.id === input.mode)) {
          return invalid();
        }
        const seq = await sessionStateSeq(who, input.session);
        if (!seq.ok) return seq;
        return await command(
          who,
          changeSessionMode,
          { session: input.session, mode: input.mode },
          `acp-set-mode-${input.key}`,
          { state_seq: seq.value },
        );
      }
      case "run_command": {
        // 내장 명령과 그 별칭은 화면이 `opens`로 처리한다. 나머지는 skill 이름이고 목록은 다시 읽지 않는다.
        if (
          (BUILTIN_COMMAND_IDS as readonly string[]).includes(input.name) ||
          Object.values(LOPHN_COMMAND_FACES).some((face) =>
            face.aliases.includes(input.name),
          )
        ) {
          return invalid();
        }
        const request = skillRequest(input.name);
        return await command(
          who,
          sendMessage,
          {
            id: idFor("msg", input.key),
            session: input.session,
            content: [
              {
                type: "text",
                text:
                  input.argument === ""
                    ? request
                    : `${request}\n\n${input.argument}`,
              },
            ],
            delivery: "next_turn",
            refs: [],
          },
          `acp-run-command-${input.key}`,
          {},
        );
      }
      case "rewind": {
        const choice = input.files ? "restore_all" : "messages_only";
        const preview = await deps.read(who, sessionRewindPreview, {
          session: input.session,
          checkpoint: input.message,
          choice,
        });
        if (!preview.ok) return preview;
        const id = idFor("rwd", input.key);
        const applied = await commandResult(
          who,
          sessionRewind,
          {
            id,
            session: input.session,
            checkpoint: input.message,
            choice,
            accept_remaining: true,
            preview_hash: (preview.value as { preview_hash: string })
              .preview_hash,
            summary_call: null,
            files: [],
            apps: input.apps,
          },
          `rewind-${id}`,
          { session_state: "open", active_turn: null, applying_rewind: null },
        );
        if (!applied.ok) return applied;
        return (applied.value as { outcome?: string } | undefined)?.outcome ===
          "blocked"
          ? err({ code: "conflict" as const, message: "rewind blocked" })
          : ok({});
      }
      case "fork": {
        const seq = await messageSeq(who, input.session, input.message);
        if (!seq.ok) return seq;
        const id = idFor("ses", input.key);
        const forked = await command(
          who,
          forkSession,
          { id, source: input.session, through_seq: seq.value },
          `acp-fork-${input.key}`,
          {},
        );
        return forked.ok ? ok({ session: id }) : forked;
      }
      case "compact": {
        const seq = await sessionStateSeq(who, input.session);
        if (!seq.ok) return seq;
        return await command(
          who,
          requestSessionCompact,
          { session: input.session },
          `acp-compact-${input.key}`,
          { state: "open", state_seq: seq.value },
        );
      }
      case "rename": {
        const title = input.title.trim();
        if (title === "") return invalid();
        const seq = await sessionStateSeq(who, input.session);
        if (!seq.ok) return seq;
        return await command(
          who,
          renameSession,
          { session: input.session, title },
          `acp-rename-${input.key}`,
          { state_seq: seq.value },
        );
      }
      case "run_shell": {
        const same = `${input.session}:${input.key}`;
        let done = shellRuns.get(same);
        if (done === undefined) {
          done = runShell(who, input);
          shellRuns.set(same, done);
        }
        const result = await done;
        if (!result.ok) shellRuns.delete(same);
        return result;
      }
      case "refresh_usage":
        return ok({});
      case "stop_child":
      case "steer_child":
      case "stop_task":
      case "background_tool":
      case "stop_shell":
      case "set_toggle":
      case "set_goal":
      case "use_role":
      case "open_session":
        return unavailable();
      // GUI(harness) 탭 handle에만 넘기는 입력이다. lophn session은 받지 않는다(coding session의 것은 `checkCodingInputScope`가 막는다).
      case "post_surface":
        return invalid();
    }
  };
}
