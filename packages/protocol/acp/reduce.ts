import type {
  AcpEntry,
  AcpItem,
  AcpMessageItem,
  AcpToolItem,
} from "./items.ts";
import type {
  AcpChildState,
  AcpChildUpdate,
  AcpState,
  AcpTurn,
  AcpUpdate,
} from "./state.ts";

// 갱신을 상태에 접는 순수 함수다. 같은 갱신을 두 번 접어도 같은 상태이고(항목은 id로 한 번만 든다),
// 순번이 빠지거나 글의 offset이 맞지 않으면 `reread`를 세워 snapshot을 다시 읽게 한다.
// subagent 대화(`children`)는 같은 reducer로 한 층만 접는다(손자도 바깥 `children`에 평평하게 든다).
// snapshot 이전에 일어난 갱신을 snapshot 위에 다시 접는 일을 막는 것(어디까지가 snapshot에 든 갱신인지)은 읽는 쪽의 몫이다.

// reduce.ts는 `@lophn/agent` 사본으로 runtime import 없이 vendor되므로 items.ts의 ACP_TOOL_BODY_LIMIT 값을 여기 둔다.
const TOOL_BODY_LIMIT = 65_536;

export const EMPTY_ACP_CHILD_STATE: AcpChildState = {
  seq: 0,
  items: [],
  turn: null,
  queued: [],
  pending: { approval: null, question: null },
  writing: null,
  dropped: { model_call: null, turn: null },
  session: null,
  plan: null,
  reread: false,
};

export const EMPTY_ACP_STATE: AcpState = {
  ...EMPTY_ACP_CHILD_STATE,
  children: {},
  tasks: [],
  draft: null,
};

/** turn 꼬리의 항목 id. turn마다 하나다. */
export function acpNoticeId(turn: string): string {
  return `end-${turn}`;
}

/** 권한 거부 알림 항목 id. 거부된 tool call마다 하나다. */
export function acpPermissionDeniedId(toolCall: string): string {
  return `denied-${toolCall}`;
}

/**
 * 끝난 turn의 두 시간. wall은 시작부터 끝까지이고, active를 모르면(coding agent) wall을 active로 쓴다.
 * 시작도 모르면 둘 다 0이다.
 */
export function acpTurnTimes(
  startedAt: string | null,
  finishedAt: string,
  activeMs: number | null,
): { active_ms: number; waited_ms: number } {
  const wall =
    startedAt === null
      ? null
      : Math.max(0, Date.parse(finishedAt) - Date.parse(startedAt));
  const active = activeMs ?? wall ?? 0;
  return {
    active_ms: active,
    waited_ms: wall === null ? 0 : Math.max(0, wall - active),
  };
}

const running = (turn: AcpTurn | null): turn is AcpTurn =>
  turn !== null && turn.phase !== "ended";

function known(state: AcpChildState, id: string): boolean {
  return (
    state.items.some(
      (item) =>
        item.id === id ||
        (item.kind === "hidden" && item.items.some((inner) => inner.id === id)),
    ) || state.queued.some((queued) => queued.id === id)
  );
}

/** 항목 하나를 순번 자리에 든다. 이미 있는 id는 무시하고, 다음 순번을 건너뛰면 다시 읽게 한다. */
function put(state: AcpChildState, item: AcpItem): AcpChildState {
  if (known(state, item.id)) return state;
  const items = [...state.items, item].sort((a, b) => a.seq - b.seq);
  return {
    ...state,
    items,
    seq: Math.max(state.seq, item.seq),
    reread: state.reread || item.seq > state.seq + 1,
  };
}

/** 사람이 답할 것이 남았으면 waiting이다. */
function settle(state: AcpChildState): AcpChildState {
  const turn = state.turn;
  if (!running(turn)) return state;
  const phase =
    state.pending.approval !== null || state.pending.question !== null
      ? "waiting"
      : "working";
  return phase === turn.phase ? state : { ...state, turn: { ...turn, phase } };
}

/** 그 model 호출의 흘러나온 글을 버린다. 늦은 조각이 새 글로 보이지 않게 기억한다. */
function dropWriting(state: AcpChildState, modelCall: string): AcpChildState {
  return {
    ...state,
    writing: state.writing?.model_call === modelCall ? null : state.writing,
    dropped: { ...state.dropped, model_call: modelCall },
  };
}

function mapTool(
  state: AcpChildState,
  match: (item: AcpToolItem) => boolean,
  change: (item: AcpToolItem) => AcpToolItem,
): AcpChildState {
  let found = false;
  const items = state.items.map((item): AcpItem => {
    if (item.kind !== "tool" || !match(item)) return item;
    found = true;
    return change(item);
  });
  return found ? { ...state, items } : state;
}

function textBlocks(text: string): AcpMessageItem["content"] {
  return text === "" ? [] : [{ type: "text", text }];
}

/** 자식 대화에도 접히는 갱신을 접는다. 바깥 상태의 `children`·`tasks`는 `reduceAcp`가 맡는다. */
function reduceChild(
  state: AcpChildState,
  update: AcpChildUpdate,
): AcpChildState {
  switch (update.type) {
    case "message_added":
      // steer로 받은 메시지는 도는 turn이 가져간 것이다.
      return put(
        state,
        update.item.kind === "message" &&
          update.item.delivery === "steer" &&
          update.item.turn === null &&
          running(state.turn)
          ? { ...update.item, turn: state.turn.id }
          : update.item,
      );
    case "message_queued":
      return known(state, update.queued.id)
        ? state
        : { ...state, queued: [...state.queued, update.queued] };
    case "message_removed":
      return {
        ...state,
        queued: state.queued.filter((queued) => queued.id !== update.message),
      };
    case "message_taken": {
      const turn = update.turn ?? (running(state.turn) ? state.turn.id : null);
      const queued = state.queued.find((one) => one.id === update.message);
      if (queued === undefined) {
        // 이미 대화에 든 메시지는 가져간 turn만 적는다.
        return {
          ...state,
          items: state.items.map((item) =>
            item.kind === "message" &&
            item.id === update.message &&
            item.turn === null
              ? { ...item, turn }
              : item,
          ),
        };
      }
      return put(
        {
          ...state,
          queued: state.queued.filter((one) => one.id !== queued.id),
        },
        {
          kind: "message",
          id: queued.id,
          seq: update.seq,
          at: queued.at,
          actor: queued.sender === undefined ? "user" : "received",
          sender: queued.sender ?? null,
          ...(queued.via === undefined ? {} : { via: queued.via }),
          ...(queued.ui_action === undefined
            ? {}
            : { ui_action: queued.ui_action }),
          call: queued.call ?? null,
          reply_to: queued.reply_to ?? null,
          delivery: update.delivery,
          turn,
          content: queued.content,
          reasoning: null,
          complete: true,
          origin: null,
        },
      );
    }
    case "turn_started": {
      if (state.turn?.id === update.turn) return state;
      const stale = state.writing;
      return {
        ...state,
        turn: {
          id: update.turn,
          phase: "working",
          started_at: update.at,
          elapsed: { active_ms: 0, at: update.at },
        },
        writing: stale !== null && stale.turn !== update.turn ? null : stale,
        dropped:
          stale !== null && stale.turn !== update.turn
            ? { ...state.dropped, model_call: stale.model_call }
            : state.dropped,
      };
    }
    case "turn_resumed":
      return state.turn?.id !== update.turn
        ? state
        : {
            ...state,
            turn: {
              ...state.turn,
              elapsed: { active_ms: update.active_ms, at: update.at },
            },
          };
    case "turn_ended": {
      const startedAt =
        state.turn?.id === update.turn ? state.turn.started_at : null;
      const times = acpTurnTimes(startedAt, update.at, update.active_ms);
      let next: AcpChildState = {
        ...state,
        turn: {
          id: update.turn,
          phase: "ended",
          started_at: startedAt,
          elapsed: null,
        },
        pending: { approval: null, question: null },
        writing: state.writing?.turn === update.turn ? null : state.writing,
        dropped: { ...state.dropped, turn: update.turn },
      };
      for (const { message, seq } of update.messages) {
        next = put(next, {
          kind: "message",
          id: message,
          seq,
          at: update.at,
          actor: "agent",
          sender: null,
          call: null,
          reply_to: null,
          delivery: "next_turn",
          turn: update.turn,
          content: [],
          reasoning: null,
          complete: false,
          origin: null,
        });
      }
      next = put(next, {
        kind: "notice",
        id: acpNoticeId(update.turn),
        seq: update.seq,
        at: update.at,
        turn: update.turn,
        notice:
          update.outcome === "failed" && update.error !== null
            ? { type: "error", ...update.error }
            : { type: "turn_end", outcome: update.outcome, ...times },
      });
      // 끝난 turn의 본문을 아직 모르는 message는 snapshot이 채운다.
      const incomplete = next.items.some(
        (item) => item.kind === "message" && !item.complete,
      );
      return incomplete ? { ...next, reread: true } : next;
    }
    case "writing_streamed": {
      if (
        state.dropped.model_call === update.model_call ||
        state.dropped.turn === update.turn
      ) {
        return state;
      }
      const base =
        state.writing?.model_call === update.model_call
          ? state.writing
          : {
              turn: update.turn,
              model_call: update.model_call,
              text: "",
              reasoning: "",
              at: update.at,
            };
      const current = base[update.kind];
      // 앞 글 길이를 넘는 offset은 붙이지 않는다. 겹친 조각은 겹치지 않은 부분만 붙는다.
      if (update.offset > current.length) {
        return { ...state, writing: base, reread: true };
      }
      const end = update.offset + update.text.length;
      return {
        ...state,
        writing:
          end <= current.length
            ? base
            : {
                ...base,
                [update.kind]:
                  current + update.text.slice(current.length - update.offset),
              },
      };
    }
    case "message_recorded": {
      const writing =
        update.model_call !== null &&
        state.writing?.model_call === update.model_call
          ? state.writing
          : null;
      const after =
        update.model_call === null
          ? state
          : dropWriting(state, update.model_call);
      return put(after, {
        kind: "message",
        id: update.message,
        seq: update.seq,
        at: update.at,
        actor: "agent",
        sender: null,
        call: null,
        reply_to: null,
        delivery: "next_turn",
        turn: update.turn,
        content: update.body?.content ?? textBlocks(writing?.text ?? ""),
        reasoning:
          update.body !== null
            ? update.body.reasoning
            : writing === null || writing.reasoning === ""
              ? null
              : { text: writing.reasoning, duration_ms: null },
        ...(update.body?.surfaces === undefined ||
        update.body.surfaces.length === 0
          ? {}
          : { surfaces: update.body.surfaces }),
        ...(update.body?.widgets === undefined ||
        update.body.widgets.length === 0
          ? {}
          : { widgets: update.body.widgets }),
        complete: update.body !== null,
        origin: null,
      });
    }
    case "tool_started": {
      const writing = state.writing;
      const cleared =
        writing !== null && writing.turn === update.item.turn
          ? dropWriting(state, writing.model_call)
          : state;
      return put(cleared, update.item);
    }
    case "tool_ended":
      return mapTool(
        state,
        (item) => item.id === update.tool_call,
        (item) => {
          const detail = update.detail ?? item.detail;
          const startedAt =
            detail.kind === "subagent" && detail.started_at
              ? detail.started_at
              : item.at;
          return {
            ...item,
            state: update.state,
            duration_ms: Math.max(
              0,
              Date.parse(update.at) - Date.parse(startedAt),
            ),
            detail,
            body: update.body ?? item.body,
          };
        },
      );
    case "tool_detail_changed":
      return mapTool(
        state,
        (item) => item.id === update.tool_call,
        (item) => ({ ...item, detail: update.detail }),
      );
    case "tool_body_appended":
      return mapTool(
        state,
        (item) => item.id === update.tool_call,
        (item) => {
          const body = item.body ?? {
            input: null,
            output: null,
            truncated: false,
          };
          const prev = body[update.part] ?? "";
          if (prev.length >= TOOL_BODY_LIMIT) {
            return body.truncated
              ? item
              : { ...item, body: { ...body, truncated: true } };
          }
          const combined = prev + update.text;
          const over = combined.length > TOOL_BODY_LIMIT;
          return {
            ...item,
            body: {
              ...body,
              [update.part]: over
                ? combined.slice(0, TOOL_BODY_LIMIT)
                : combined,
              truncated: body.truncated || over,
            },
          };
        },
      );
    case "approval_opened":
      // snapshot 이전의 approval_opened가 이미 닫힌 승인 위에 늦게 접히면 죽은 카드가 되살아난다.
      if (known(state, update.approval.id)) return state;
      return settle({
        ...state,
        pending: { ...state.pending, approval: update.approval },
      });
    case "approval_closed": {
      const approval = state.pending.approval;
      if (approval?.id !== update.request) {
        // 연 갱신을 놓쳤다.
        return known(state, update.request)
          ? state
          : { ...state, reread: true };
      }
      return settle(
        put(
          { ...state, pending: { ...state.pending, approval: null } },
          {
            kind: "approval",
            id: update.request,
            seq: update.seq,
            at: update.at,
            subject: approval.subject,
            outcome: update.outcome,
            choice: update.choice,
            reason: update.reason,
            mode: update.mode,
          },
        ),
      );
    }
    case "question_asked": {
      if (state.pending.question?.group === update.group) return state;
      if (
        state.items.some(
          (item) =>
            item.kind === "tool" &&
            item.detail.kind === "question" &&
            item.detail.group === update.group &&
            item.detail.outcome !== null,
        )
      ) {
        return state;
      }
      const asked = {
        group: update.group,
        tool_call: update.tool_call,
        questions: update.questions,
      };
      return settle(
        mapTool(
          { ...state, pending: { ...state.pending, question: asked } },
          (item) =>
            item.id === update.tool_call && item.detail.kind === "question",
          (item) => ({
            ...item,
            detail: {
              kind: "question",
              group: update.group,
              outcome: null,
              lines: [],
            },
          }),
        ),
      );
    }
    case "question_resolved": {
      const asked = state.pending.question;
      const lines = (
        asked?.group === update.group ? (asked.questions ?? []) : []
      ).map((question) => ({ header: question.header, answer: null }));
      const resolved = mapTool(
        state,
        (item) =>
          item.detail.kind === "question" &&
          item.detail.group === update.group &&
          item.detail.outcome === null,
        (item) =>
          item.detail.kind === "question"
            ? {
                ...item,
                detail: { ...item.detail, outcome: update.outcome, lines },
              }
            : item,
      );
      return settle(
        asked?.group === update.group
          ? { ...resolved, pending: { ...resolved.pending, question: null } }
          : resolved,
      );
    }
    case "session_changed": {
      // 첫 갱신은 칸을 다 싣는다(source의 약속). 그것을 놓쳤으면 snapshot을 다시 읽는다.
      if (state.session === null) {
        return "capabilities" in update.session
          ? {
              ...state,
              session: update.session as NonNullable<AcpChildState["session"]>,
            }
          : { ...state, reread: true };
      }
      // A harness can announce the new id before it knows that session's title.
      const switched =
        update.session.cli_session !== undefined &&
        update.session.cli_session !== state.session.cli_session;
      return {
        ...state,
        session: {
          ...state.session,
          ...(switched ? { title: null } : {}),
          ...update.session,
        },
      };
    }
    case "plan_changed":
      return { ...state, plan: { entries: update.entries } };
    case "notice_added":
      return put(state, update.item);
    case "hidden_added": {
      if (known(state, update.item.id)) return state;
      const hidden = new Set(update.item.items.map((item) => item.id));
      // 앞서 숨은 구간은 새 구간이 평평하게 품으므로 따로 두지 않는다.
      return put(
        {
          ...state,
          items: state.items.filter(
            (item) =>
              !hidden.has(item.id) &&
              !(
                item.kind === "hidden" &&
                item.items.every((inner) => hidden.has(inner.id))
              ),
          ),
        },
        update.item,
      );
    }
    case "hidden_restored": {
      const hidden = state.items.find(
        (item) => item.kind === "hidden" && item.id === update.hidden,
      );
      if (hidden?.kind !== "hidden") return state;
      return {
        ...state,
        items: [
          ...state.items.filter((item) => item !== hidden),
          ...hidden.items,
        ].sort((a, b) => a.seq - b.seq),
      };
    }
    case "origin_set": {
      const set = (item: AcpEntry): AcpEntry =>
        item.kind === "message" && item.id === update.message
          ? { ...item, origin: update.origin }
          : item;
      return {
        ...state,
        items: state.items.map(
          (item): AcpItem =>
            item.kind === "hidden"
              ? { ...item, items: item.items.map(set) }
              : set(item),
        ),
      };
    }
  }
}

export function reduceAcp(state: AcpState, update: AcpUpdate): AcpState {
  switch (update.type) {
    case "child_update": {
      const before = state.children[update.child];
      const after = reduceChild(before ?? EMPTY_ACP_CHILD_STATE, update.update);
      if (before === after) return state;
      return {
        ...state,
        children: { ...state.children, [update.child]: after },
        reread: state.reread || after.reread,
      };
    }
    case "tasks_changed":
      return { ...state, tasks: update.tasks };
    case "hold_changed": {
      // 보류가 없으면 칸도 없다(snapshot과 같은 모양).
      if (update.held) return { ...state, held: true };
      const { held: _held, ...rest } = state;
      return rest;
    }
    case "draft_set":
      return { ...state, draft: { key: update.key, content: update.content } };
    case "session_reset":
      return {
        ...EMPTY_ACP_STATE,
        ...(state.opening === true ? { opening: true } : {}),
        seq: state.seq,
        session: state.session,
        reread: state.reread,
      };
    default: {
      const { children, tasks, draft, ...child } = state;
      const next = reduceChild(child, update);
      return next === child ? state : { ...next, children, tasks, draft };
    }
  }
}
