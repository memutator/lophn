import { setDispatchHold } from "../run-loop/hold.ts";
import { createHash } from "node:crypto";
import { err, ok, type Result } from "../../../base/mod.ts";
import {
  blocksSummary,
  type ContentBlock,
  contentOfBlocks,
  contentOfShell,
  MESSAGE_BODY_FIELD,
  MESSAGE_CONTENT_MAX_BYTES,
  MESSAGE_BODY_OWNER_KIND,
  MESSAGE_CONTENT_PURPOSE,
  recordMessage,
  recordShellMessage,
  sendMessage,
  serializeMessageContent,
} from "../../../protocol/lophn-agent/mod.ts";
import type {
  CallFrom,
  CallRef,
  CallReply,
  InputDelivery,
} from "../../../protocol/lophn-agent/mod.ts";
import type {
  CommandDefinition,
  Input,
  RequestContext,
  Sql,
  Tx,
} from "../../../protocol/server/mod.ts";
import type { Id } from "../../../protocol/base/ids.ts";
import { parseActor } from "../../../protocol/base/mod.ts";
import type {
  RoutedInput,
  SessionDirectory,
  UiActionInput,
} from "../../router/ports.ts";
import type { ReceivedMessage } from "../../../protocol/lophn-agent/received-messages.ts";
import type { PermanentBlobReference } from "../../../protocol/storage/mod.ts";
import type { AgentEvent } from "../../../protocol/events/mod.ts";
import { createCheckpoint, hiddenRanges, inHiddenRange } from "./rewind/mod.ts";
import { reject, requireUser, sessionNotFound } from "./guards.ts";
import { registerImageRefs } from "./message-images.ts";
import { checkUiAction } from "../surfaces/action.ts";
import { actionContent } from "../surfaces/content.ts";
import { markAnswered } from "../surfaces/store.ts";
import { loadSession, messageRowOf, receivedMessageOf } from "./model.ts";
import { titleOnReceive } from "./session-title.ts";

// 등록 순서: 입력 검사 → 상태 재검사 → CAS 비교 → 쓰기 → event. 짧은 transaction
// 하나다. 실패하면 이전 판 전체가 유지된다. 같은 ID의 재전송은 내용이 같으면 이전
// 결과, 다르면 conflict다. 본문은 값으로 받는다. core가 redaction을 거쳐 blob으로
// 준비해 두었고, 이 command가 같은 transaction에서 그 blob의 영구 참조를 등록한다.
// 준비 증거는 같은 값에서 정해진다: 정규 직렬화의 hash·크기, 보낸 자격의
// principal, 본문 purpose. 살아 있는 준비가 없으면 등록이 거절되어 전체가 되돌아간다.

// 사람 메시지를 session의 queue에 넣는 Router 입구다(`core/router`의 `route`가 이 모양을 만족한다).
// 같은 Tx 안에서 부르고, 실패하면 접수한 메시지도 함께 되돌아간다.
type MessageRouter = {
  route(
    tx: Tx,
    input: {
      from: CallFrom;
      to: { session: Id<"ses"> };
      reply: CallReply;
      body: ContentBlock[];
      refs: CallRef[];
      via?: { app: Id<"app">; slug: string } | null;
      reply_to: null;
      dedup: null;
      kind: "message";
      delivery: InputDelivery;
      message: Id<"msg">;
      unattended?: boolean;
      ui_action?: UiActionInput;
    },
  ): Result<{ session: string | null }>;
};

export type SendMessageDeps = {
  router: MessageRouter;
  // session의 받는 길과 `accepting`(archive나 workspace 보관이면 false)을 본다.
  directory: {
    find(tx: Tx, session: Id<"ses">): ReturnType<SessionDirectory["find"]>;
    // 앱의 slug(앱 화면이 보낸 메시지의 이름표를 얼린다). 없는 앱은 null이다.
    app(tx: Tx, id: string): { slug: string } | null;
  };
  // commit 뒤에 Bus로 낸다. `!` 명령 기록(ShellRan)이 쓴다.
  publish?: (tx: Tx, event: AgentEvent) => void;
};

export type BodyBlob = {
  hash: string;
  evidence: {
    preparation: string;
    principal: string;
    purpose: string;
    hash: string;
    size_bytes: number;
  };
};

// 본문 값의 blob 증거. 준비한 쪽(core)과 같은 정규 직렬화를 쓰므로 같은 값은 항상
// 같은 hash다. 재전송의 지문도 값으로 정해져 준비 참조의 수명과 상관없다.
export function bodyBlob(principal: string, content: unknown): BodyBlob {
  const bytes = serializeMessageContent(content);
  const hash = createHash("sha256").update(bytes).digest("hex");
  return {
    hash,
    evidence: {
      preparation: hash,
      principal,
      purpose: MESSAGE_CONTENT_PURPOSE,
      hash,
      size_bytes: bytes.length,
    },
  };
}

function registerBody(
  tx: Tx,
  message: string,
  seq: string,
  body: BodyBlob,
  existing?: PermanentBlobReference,
): Result<void> {
  const registered = tx.registerBlobRef({
    owner_kind: MESSAGE_BODY_OWNER_KIND,
    owner_key: message,
    field: MESSAGE_BODY_FIELD,
    registered_seq: seq,
    source:
      existing === undefined
        ? { kind: "prepared", blob: body.evidence }
        : { kind: "existing", reference: existing },
  });
  return registered.ok ? ok(undefined) : registered;
}

// 이 session에 도는 turn이 있는지. steer가 도는 turn 안으로 들어가는지 가른다.
function hasRunningTurn(tx: Tx, session: string): boolean {
  return (
    tx.sql.get(
      "select 1 as found from turns where session = ? and state = 'running'",
      [session],
    ) !== undefined
  );
}

// 접수한 메시지의 순서 칸이다. ledger event 없이 쓰므로 표 안에서 이어 센다.
function nextCreatedSeq(tx: Tx): number {
  const row = tx.sql.get(
    "select coalesce(max(created_seq), 0) + 1 as next from messages",
    [],
  );
  return row === undefined ? 1 : Number(row["next"]);
}

type SentMessage = { message: string; state_seq: string };

type HumanMessage = {
  id: string;
  session: string;
  content: ContentBlock[];
  delivery: InputDelivery;
  refs: CallRef[];
  unattended: boolean;
  // 앱 화면이 보낸 메시지의 이름표(`<앱 id>|<slug>`). 사람 메시지에만 있고 보낸 쪽이나 model이 받는 글을 바꾸지 않는다.
  origin_app?: string;
  // `!` 명령 기록이면 그 본문. content는 비어 있고, queue·checkpoint·제목은 이 기록에 해당하지 않는다.
  shell?: ReturnType<typeof contentOfShell>;
  // 보내는 화면이 아는 마지막 사람 메시지. 없으면 검사하지 않는다.
  seen?: string | null;
  // surface의 단추를 누른 메시지면 그 단추와 묶인 값. 본문이 글 뒤에 `ui_action` part를 가진다.
  ui_action?: UiActionInput;
};

// 보내는 화면이 못 본 사람 메시지가 그 뒤에 있으면 거절한다(다른 기기가 먼저 보냈다). 합치지 않는다: 화면이
// 다시 읽고 사람이 다시 보낸다. `!` 명령 기록은 사람 말이 아니고, rewind가 숨긴 메시지는 화면에 없어 세지 않는다.
function changedElsewhere(
  tx: Tx,
  session: string,
  seen: string | null,
): Result<void> {
  let after = 0;
  if (seen !== null) {
    const row = tx.sql.get(
      "select created_seq from messages where id = ? and session = ?",
      [seen, session],
    );
    if (row === undefined)
      return reject("invalid_input", "unknown seen message");
    after = Number(row["created_seq"]);
  }
  const hidden = hiddenRanges(tx, session);
  const newer = tx.sql
    .all(
      `select created_seq from messages
       where session = ? and from_kind = 'human' and shell = 0 and created_seq > ?`,
      [session, after],
    )
    .some((row) => !inHiddenRange(hidden, String(row["created_seq"])));
  return newer
    ? err({
        code: "conflict",
        message: "this conversation changed on another device",
        details: { reason: "changed_elsewhere" },
      })
    : ok(undefined);
}

// 사람 메시지를 session 기록에 쓴다. queue에 넣는 것(Router)은 부른 쪽이 한다. `existingBody`가 있으면 본문
// blob은 이미 저장되고 참조가 등록된 값이다(다른 concern이 사람 한 번의 요청에서 만든 요청; request.ts).
// 없으면 core가 준비한 blob의 준비 증거로 영구 참조를 등록한다. 같은 메시지를 다시 부르면 `replayed`다.
function writeHuman(
  tx: Tx,
  ctx: RequestContext,
  input: HumanMessage,
  existingBody: PermanentBlobReference | undefined,
): Result<{ replayed: boolean; state_seq: string }> {
  const user = requireUser(ctx);
  if (!user.ok) return user;
  const shell = input.shell !== undefined;
  const text = blocksSummary(input.content);
  const body = bodyBlob(
    ctx.principal,
    input.shell ??
      (input.ui_action === undefined
        ? contentOfBlocks(input.content)
        : actionContent(input.content, input.ui_action)),
  );
  if (existingBody !== undefined && existingBody.hash !== body.hash) {
    return reject("invalid_input", "the stored body is not this content");
  }
  const existing = tx.sql.get(
    "select session, body, from_kind, created_seq from messages where id = ?",
    [input.id],
  );
  if (existing !== undefined) {
    const same =
      String(existing["session"]) === input.session &&
      String(existing["body"]) === body.hash &&
      String(existing["from_kind"]) === "human";
    return same
      ? ok({
          replayed: true,
          state_seq: String(existing["created_seq"]),
        })
      : reject("conflict", "message id already used for other input");
  }
  const session = loadSession(tx, input.session);
  if (session === undefined) return sessionNotFound();
  if (input.seen !== undefined) {
    const stale = changedElsewhere(tx, session.id, input.seen);
    if (!stale.ok) return stale;
  }
  const firstRequest =
    tx.sql.get(
      `select 1 as found from messages
     where session = ? and from_kind = 'human' and delivery = 'next_turn'
       and shell = 0
     limit 1`,
      [session.id],
    ) === undefined;
  const seq = nextCreatedSeq(tx);
  tx.sql.run(
    `insert into messages (id, session, from_kind, from_ref, call, reply_to,
       refs, delivery, unattended, shell, origin_app, turn, body, created_seq, created_at, state_seq)
     values (?, ?, 'human', null, null, null, ?, ?, ?, ?, ?, null, ?, ?, ?, ?)`,
    [
      input.id,
      session.id,
      JSON.stringify(input.refs),
      input.delivery,
      input.unattended ? 1 : 0,
      shell ? 1 : 0,
      input.origin_app ?? null,
      body.hash,
      seq,
      tx.now(),
      seq,
    ],
  );
  const registered = registerBody(
    tx,
    input.id,
    String(seq),
    body,
    existingBody,
  );
  if (!registered.ok) return registered;
  // 명령 기록은 turn을 여는 입력이 아니라 checkpoint도 제목도 만들지 않는다.
  if (shell) return ok({ replayed: false, state_seq: String(seq) });
  const images = registerImageRefs(
    tx,
    input.id,
    String(seq),
    ctx.principal,
    input.content,
  );
  if (!images.ok) return images;
  // 도는 turn 안으로 들어간 steer는 checkpoint가 아니다.
  const checkpoint = createCheckpoint(tx, {
    id: input.id,
    session: session.id,
    from_kind: "human",
    delivery: input.delivery,
    copied_from: null,
  });
  if (!checkpoint.ok) return checkpoint;
  // 제목은 첫 사람 request를 접수하는 같은 transaction에서 정한다. 상태 seq는 바꾸지 않는다: 바로 이어
  // 보낸 다음 입력이 낡은 seq로 충돌하지 않게 한다.
  const title = titleOnReceive({
    title: session.title,
    first_request: firstRequest,
    delivery: input.delivery === "steer" ? "steer" : "next_turn",
    text,
  });
  if (title !== session.title) {
    tx.sql.run("update sessions set title = ? where id = ?", [
      title,
      session.id,
    ]);
  }
  return ok({ replayed: false, state_seq: String(seq) });
}

// SendMessage의 본체. 사람 메시지는 접수할 때 session 기록에 쓰고 Router(`from: human`)를 거쳐 queue에
// 들어간다. queue에 넣는 것이 실패하면 쓴 메시지도 같은 transaction이라 함께 되돌아간다.
function sendWith(
  deps: SendMessageDeps,
  tx: Tx,
  ctx: RequestContext,
  input: Input<typeof sendMessage>,
  existingBody: PermanentBlobReference | undefined,
): Result<SentMessage> {
  // archive한 session과 보관한 workspace(project나 앱)의 session은 새 입력을 받지 않는다.
  const target = deps.directory.find(tx, input.session as Id<"ses">);
  if (target === null) return sessionNotFound();
  if (!target.accepting) {
    return reject("conflict", "this session takes no new input");
  }
  // 도는 turn이 없으면 steer도 다음 turn의 입력이다.
  const delivery: InputDelivery =
    input.delivery === "steer" && hasRunningTurn(tx, input.session)
      ? "steer"
      : "next_turn";
  const unattended = input.unattended === true;
  // 앱 화면이 보낸 메시지의 이름표는 그 앱이 있어야 얼린다(slug를 보낼 때의 것으로).
  let via: { app: Id<"app">; slug: string } | null = null;
  if (input.via_app !== undefined) {
    const app = deps.directory.app(tx, input.via_app);
    if (app === null) return reject("not_found", "app not found");
    via = { app: input.via_app as Id<"app">, slug: app.slug };
  }
  if (input.ui_action !== undefined) {
    const accepted = checkUiAction(
      tx.sql,
      input.session,
      input.ui_action,
      input.id,
    );
    if (!accepted.ok) return accepted;
  }
  const written = writeHuman(
    tx,
    ctx,
    {
      ...input,
      delivery,
      unattended,
      ...(via === null ? {} : { origin_app: `${via.app}|${via.slug}` }),
    },
    existingBody,
  );
  if (!written.ok) return written;
  if (written.value.replayed) {
    return ok({ message: input.id, state_seq: written.value.state_seq });
  }
  // 사람이 새로 말하면 Esc가 건 보류가 풀린다. 보류된 입력이 이 메시지 앞에 간다(queue의 `hold`).
  if (!unattended) setDispatchHold(tx, deps.publish, input.session, false);
  if (input.ui_action !== undefined) {
    markAnswered(
      tx.sql,
      input.session,
      input.ui_action.surface,
      input.ui_action.revision,
      input.id,
    );
  }
  const routed = deps.router.route(tx, {
    from: { kind: "human" },
    to: { session: input.session as Id<"ses"> },
    reply: "none",
    body: input.content,
    refs: input.refs,
    reply_to: null,
    dedup: null,
    kind: "message",
    delivery,
    message: input.id as Id<"msg">,
    unattended,
    via,
    ...(input.ui_action === undefined ? {} : { ui_action: input.ui_action }),
  });
  if (!routed.ok) return routed;
  return ok({ message: input.id, state_seq: written.value.state_seq });
}

// 사람이 `!`로 돌린 명령을 session 기록에 쓴다. writeHuman과 같은 쓰기이고 Router에 넣지 않는다: turn을 열지 않고
// 다음 turn이 가져간다. 출력은 prepare 단계(message-body.ts)가 redaction을 거친 값으로 바꾸어 두었다.
function recordShell(
  deps: SendMessageDeps,
  tx: Tx,
  ctx: RequestContext,
  input: Input<typeof recordShellMessage>,
): Result<SentMessage> {
  const target = deps.directory.find(tx, input.session as Id<"ses">);
  // 다른 컴퓨터에서 도는 팀원의 자리는 이 컴퓨터의 session이 아니다(shell은 그 컴퓨터에서 돈다).
  if (target === null || target.runs_on !== null) return sessionNotFound();
  if (!target.accepting) {
    return reject("conflict", "this session takes no new input");
  }
  const { id, session, duration_ms, ...ran } = input;
  const shell = contentOfShell(ran);
  if (serializeMessageContent(shell).length > MESSAGE_CONTENT_MAX_BYTES) {
    return reject("invalid_input", "shell output is too large");
  }
  const written = writeHuman(
    tx,
    ctx,
    {
      id,
      session,
      content: [],
      delivery: "next_turn",
      refs: [],
      unattended: false,
      shell,
    },
    undefined,
  );
  if (!written.ok) return written;
  if (!written.value.replayed) {
    deps.publish?.(tx, {
      session,
      type: "ShellRan",
      at: tx.now(),
      payload: { message: id, ...ran, duration_ms },
    } as AgentEvent);
  }
  return ok({ message: id, state_seq: written.value.state_seq });
}

// core를 켤 때 queue에 되돌려 놓을 입력이다(사람 메시지, agent·앱의 call, 답, reaction). queue는 메모리라 꺼지면 사라지는데, 아직 turn이
// 가져가지 않은 접수 기록은 남는다. 접수 순서로 돌려준다. Fork 복사본도 turn이 비어 있어서, Fork한 session은 자기 turn이 가져간 마지막
// 메시지보다 뒤에 접수한 것만 센다. rewind가 숨긴 구간의 메시지는 뺀다. unattended 입력은 run의 입력이고, 켤 때 다시 돌면 이미 실패로
// 닫힌 run 뒤에 attended turn이 생겨 바깥 효과가 두 번 난다(그 call은 Router가 켤 때 닫는다).
export function unstartedMessages(
  sql: Pick<Sql, "get" | "all">,
): ReceivedMessage[] {
  const rows = sql.all(
    `select m.*
     from messages m join sessions s on s.id = m.session
     where m.turn is null and s.lifecycle = 'open'
       and m.unattended = 0 and m.shell = 0
       and (s.forked_from_session is null or m.created_seq > (
         select max(c.created_seq) from messages c
         where c.session = s.id and c.turn is not null))
     order by m.created_seq`,
    [],
  );
  const hidden = new Map<string, ReturnType<typeof hiddenRanges>>();
  return rows
    .filter((row) => {
      const session = String(row["session"]);
      if (!hidden.has(session)) {
        hidden.set(session, hiddenRanges({ sql }, session));
      }
      return !inHiddenRange(hidden.get(session)!, String(row["created_seq"]));
    })
    .map((row) => receivedMessageOf(messageRowOf(row)));
}

// 되돌린 접수 기록을 queue 입력으로 만든다. 받은 봉투로 입력 종류를 가린다. 봉투로 가리지 못하는 program 알림은 되돌리지 않는다(null).
export function restoredInput(
  message: ReceivedMessage,
  body: ContentBlock[],
): RoutedInput | null {
  const base = {
    from: message.from,
    call: message.call as Id<"cal"> | null,
    reply_to: message.reply_to as Id<"cal"> | null,
    body,
    refs: message.refs,
    delivery: "next_turn" as const,
    message: message.id as Id<"msg">,
    reply: null,
    outcome: null,
    event: null,
    notice: null,
    workflow: message.workflow as RoutedInput["workflow"],
    unattended: false,
  };
  if (message.from.kind === "human") {
    return {
      ...base,
      kind: "message",
      via: (message.via ?? null) as RoutedInput["via"],
    };
  }
  if (message.event !== null) {
    return { ...base, kind: "reaction", event: message.event };
  }
  if (message.reply_to !== null) {
    return {
      ...base,
      kind: "reply",
      outcome: {
        state: message.fail_reason === null ? "done" : "failed",
        reason: message.fail_reason,
      },
    };
  }
  if (message.call !== null) {
    return { ...base, kind: "call", reply: message.reply };
  }
  return null;
}

// 그 session에 다음 turn을 열 미소비 입력(worker reply, 사람·program 메시지 등)이 대기 중인지.
// shell 기록, fork 복사본, rewind로 숨긴 메시지, 이미 닫힌 수신 call은 제외한다.
export function hasUnstartedSessionMessages(
  sql: Pick<Sql, "get" | "all">,
  session: string,
): boolean {
  const hasCallsTable =
    sql.get(
      "select 1 as found from sqlite_master where type = 'table' and name = 'agent_calls' limit 1",
      [],
    ) !== undefined;
  const rows = sql.all(
    `select m.created_seq
     from messages m join sessions s on s.id = m.session
     where m.session = ? and m.turn is null and s.lifecycle = 'open'
       and m.shell = 0
       and (s.forked_from_session is null or m.created_seq > (
         select max(c.created_seq) from messages c
         where c.session = s.id and c.turn is not null))
       ${
         hasCallsTable
           ? `and not (
         m.call is not null and m.reply_to is null
         and exists (
           select 1 from agent_calls ac
           where ac.call = m.call and ac.state <> 'accepted'
         ))`
           : ""
       }`,
    [session],
  );
  if (rows.length === 0) return false;
  const hidden = hiddenRanges({ sql }, session);
  return rows.some((row) => !inHiddenRange(hidden, String(row["created_seq"])));
}

// 사람의 단추 한 번으로 새 session을 여는 요청이다(request.ts). Router가 session을 열고 입력을 넣은 뒤
// 그 session에 사람 메시지를 쓴다.

// agent의 답을 그 session의 기록에 남긴다. 받은 메시지와 같은 봉투로 쓴다: 보낸 쪽은 그 session 자신이고
// `turn`은 답한 turn이다. 쓰는 쪽은 runtime(machine)이거나 그 session 자신의 agent이고, turn은 이 session에서
// 도는 중이어야 한다. 같은 메시지를 다시 부르면 이전 결과다. queue에는 넣지 않는다: 답은 자기 session의 입력이
// 아니다.
function recordAgent(
  tx: Tx,
  ctx: RequestContext,
  input: Input<typeof recordMessage>,
): Result<{ message: string; state_seq: string }> {
  const actor = parseActor(ctx.actor);
  const allowed =
    actor?.kind === "machine" ||
    (actor?.kind === "agent" && actor.id === input.session);
  if (!allowed) {
    return reject(
      "forbidden",
      "only the session's own agent records its reply",
    );
  }
  const turn = tx.sql.get("select session, state from turns where id = ?", [
    input.turn,
  ]);
  if (turn === undefined || String(turn["session"]) !== input.session) {
    return reject("not_found", "turn not found");
  }
  const body = bodyBlob(ctx.principal, input.content);
  const existing = tx.sql.get(
    `select session, body, from_kind, from_ref, turn, created_seq
     from messages where id = ?`,
    [input.id],
  );
  if (existing !== undefined) {
    const same =
      String(existing["session"]) === input.session &&
      String(existing["body"]) === body.hash &&
      String(existing["from_kind"]) === "agent" &&
      String(existing["from_ref"]) === input.session &&
      String(existing["turn"]) === input.turn;
    return same
      ? ok({ message: input.id, state_seq: String(existing["created_seq"]) })
      : reject("conflict", "message id already used for other input");
  }
  if (String(turn["state"]) !== "running") {
    return reject("conflict", "the turn is finished");
  }
  if (loadSession(tx, input.session) === undefined) return sessionNotFound();
  const written = insertAgentMessage(tx, { ...input, body });
  return written.ok
    ? ok({ message: input.id, state_seq: written.value })
    : written;
}

// agent 답을 session 기록에 쓴다(보낸 쪽은 그 session 자신). 답 글(`recordAgent`)과 surface 올리기가 같은 열을 쓴다.
// 반환은 접수 순서다.
export function insertAgentMessage(
  tx: Tx,
  input: { id: string; session: string; turn: string; body: BodyBlob },
): Result<string> {
  const seq = nextCreatedSeq(tx);
  tx.sql.run(
    `insert into messages (id, session, from_kind, from_ref, call, reply_to,
       refs, delivery, turn, body, created_seq, created_at, state_seq)
     values (?, ?, 'agent', ?, null, null, '[]', 'next_turn', ?, ?, ?, ?, ?)`,
    [
      input.id,
      input.session,
      input.session,
      input.turn,
      input.body.hash,
      seq,
      tx.now(),
      seq,
    ],
  );
  const registered = registerBody(tx, input.id, String(seq), input.body);
  return registered.ok ? ok(String(seq)) : registered;
}

export function createMessageCommands(deps: SendMessageDeps): {
  send: CommandDefinition<typeof sendMessage>;
  record: CommandDefinition<typeof recordMessage>;
  shell: CommandDefinition<typeof recordShellMessage>;
} {
  return {
    send: {
      route: sendMessage,
      handle(tx, ctx, input: Input<typeof sendMessage>) {
        return sendWith(deps, tx, ctx, input, undefined);
      },
    },
    shell: {
      route: recordShellMessage,
      handle: (tx, ctx, input: Input<typeof recordShellMessage>) =>
        recordShell(deps, tx, ctx, input),
    },
    record: {
      route: recordMessage,
      handle: (tx, ctx, input: Input<typeof recordMessage>) =>
        recordAgent(tx, ctx, input),
    },
  };
}
