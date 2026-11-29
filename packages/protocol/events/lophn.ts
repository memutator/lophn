// 밖에 내는 `lophn` event의 이름과 payload 목록이다. 듣는 쪽(앱 선언의 구독, 앱 화면 `useEvent`, event로 도는 job,
// `lophn monitor --event`, flow `onEvent`, plugin)이 검사에 쓰는 목록은 이 file 하나다.
// payload는 id, 종류 enum, 작은 수만 싣는다. 제목·메시지·tool 입력·명령 줄·터미널 출력·file 이름은 허락된 read로 읽는다.
import { z } from "zod";
import { idSchema } from "../base/ids.ts";
import {
  APP_DATA_CHANGED_EVENT,
  dataChangedPayloadSchema,
  WORKTREE_CHANGED_EVENT,
  worktreeChangedPayloadSchema,
} from "../apps/events.ts";
import {
  APP_CALL_SETTLED_EVENT,
  callSettledPayloadSchema,
} from "../lophn-agent/app-calls.ts";
import {
  SESSION_EVENTS,
  sessionInfoSchema,
} from "../lophn-agent/session-lifecycle.ts";
import {
  type Workspace,
  workspaceOutputSchema,
} from "../lophn-agent/workspaces.ts";

export type LophnEventSpec = {
  payload: z.ZodType;
  // reach: 그 event의 workspace에 call 정책으로 닿는 구독자 모두(session.*와 같다).
  // app: 한 앱에만 간다(call.settled, data.changed). job·monitor·flow의 때가 아니다.
  to: "reach" | "app";
  // route: 어느 route 정의의 `emits`가 낸다(check가 본다). core: route 밖에서 core가 낸다.
  from: "route" | "core";
  // 보이는 범위를 정하는 workspace. 없으면 payload.workspace다. null은 Home(기계 전체의 일도 Home으로 본다).
  scope?: (payload: never) => Workspace | null;
};

const workspace = workspaceOutputSchema.nullable();
const id = idSchema;
const name = z.string().min(1);
const startedBy = z.enum(["user", "job", "workflow", "agent"]);
const route = { to: "reach", from: "route" } as const;
const core = { to: "reach", from: "core" } as const;

const session = id("ses");

// workflow event의 공통 칸. workspace는 instance의 project다.
const workflowBase = {
  instance: id("wfi"),
  workflow: name,
  project: id("prj"),
  started_by: startedBy,
  workspace,
};

const sessionEvents = Object.fromEntries(
  SESSION_EVENTS.map((event) => [
    event,
    { payload: sessionInfoSchema, ...core },
  ]),
) as Record<
  (typeof SESSION_EVENTS)[number],
  { payload: typeof sessionInfoSchema; to: "reach"; from: "core" }
>;

export const LOPHN_EVENTS = {
  ...sessionEvents,
  [WORKTREE_CHANGED_EVENT]: {
    payload: worktreeChangedPayloadSchema,
    ...core,
    scope: (p: z.infer<typeof worktreeChangedPayloadSchema>) => ({
      kind: "project",
      id: p.projectId,
    }),
  },
  [APP_CALL_SETTLED_EVENT]: {
    payload: callSettledPayloadSchema,
    to: "app",
    from: "core",
  },
  [APP_DATA_CHANGED_EVENT]: {
    payload: dataChangedPayloadSchema,
    to: "app",
    from: "core",
  },

  // 대화(lophn·harness runtime의 session)
  "turn.started": {
    payload: z.strictObject({ session, turn: id("trn"), workspace }),
    ...core,
  },
  "turn.ended": {
    payload: z.strictObject({
      session,
      turn: id("trn"),
      outcome: z.enum(["completed", "failed", "interrupted"]),
      workspace,
    }),
    ...core,
  },
  "message.received": {
    payload: z.strictObject({
      session,
      message: id("msg"),
      from: z.enum(["human", "agent", "app", "program", "remote"]),
      call: id("cal").nullable(),
      steer: z.boolean(),
      workspace,
    }),
    ...core,
  },
  "tool_call.started": {
    payload: z.strictObject({
      session,
      turn: id("trn"),
      tool_call: id("tcl"),
      tool: name,
      workspace,
    }),
    ...core,
  },
  "tool_call.ended": {
    payload: z.strictObject({
      session,
      turn: id("trn"),
      tool_call: id("tcl"),
      tool: name,
      outcome: z.enum(["ok", "error", "denied", "cancelled"]),
      workspace,
    }),
    ...core,
  },
  "permission.requested": {
    payload: z.strictObject({
      session,
      turn: id("trn"),
      request: id("apr"),
      tool_call: id("tcl"),
      subject: name,
      to_parent: z.boolean(),
      workspace,
    }),
    ...core,
  },
  "permission.resolved": {
    payload: z.strictObject({
      session,
      request: id("apr"),
      outcome: z.enum(["allow", "reject", "cancelled"]),
      workspace,
    }),
    ...core,
  },
  "question.asked": {
    payload: z.strictObject({
      session,
      turn: id("trn"),
      question: id("qgr"),
      tool_call: id("tcl"),
      to_parent: z.boolean(),
      workspace,
    }),
    ...core,
  },
  "question.resolved": {
    payload: z.strictObject({
      session,
      question: id("qgr"),
      outcome: z.enum([
        "submitted",
        "cancelled",
        "human_message",
        "parent_reply",
      ]),
      workspace,
    }),
    ...core,
  },
  "compact.started": {
    payload: z.strictObject({
      session,
      turn: id("trn").nullable(),
      workspace,
    }),
    ...core,
  },
  "compact.ended": {
    payload: z.strictObject({ session, ok: z.boolean(), workspace }),
    ...core,
  },

  // 앱
  "app.created": {
    payload: z.strictObject({ app: id("app"), workspace }),
    ...route,
  },
  "app.archived": {
    payload: z.strictObject({ app: id("app"), workspace }),
    ...route,
  },
  "app.deleted": {
    payload: z.strictObject({ app: id("app"), workspace }),
    ...route,
  },
  "app.started": {
    payload: z.strictObject({
      app: id("app"),
      release: id("rel"),
      mode: z.enum(["live", "preview"]),
      workspace,
    }),
    ...core,
  },
  "app.stopped": {
    payload: z.strictObject({
      app: id("app"),
      release: id("rel"),
      mode: z.enum(["live", "preview"]),
      workspace,
    }),
    ...core,
  },
  "app.unavailable": {
    payload: z.strictObject({
      app: id("app"),
      release: id("rel").nullable(),
      reason: name,
      workspace,
    }),
    ...core,
  },
  "release.prepared": {
    payload: z.strictObject({
      app: id("app"),
      release: id("rel").nullable(),
      ok: z.boolean(),
      workspace,
    }),
    ...route,
  },
  "release.activated": {
    payload: z.strictObject({
      app: id("app"),
      release: id("rel"),
      workspace,
    }),
    ...core,
  },
  "release.activation_failed": {
    payload: z.strictObject({
      app: id("app"),
      release: id("rel"),
      workspace,
    }),
    ...core,
  },
  "preview.started": {
    payload: z.strictObject({ app: id("app"), workspace }),
    ...route,
  },
  "preview.ended": {
    payload: z.strictObject({ app: id("app"), workspace }),
    ...route,
  },
  "app.rewound": {
    payload: z.strictObject({
      app: id("app"),
      rewind: id("rwd"),
      workspace,
    }),
    ...route,
  },
  "activation.consent_requested": {
    payload: z.strictObject({
      app: id("app"),
      release: id("rel"),
      workspace,
    }),
    ...core,
  },
  "activation.consent_closed": {
    payload: z.strictObject({
      app: id("app"),
      release: id("rel"),
      outcome: z.enum(["allow", "reject", "cancelled"]),
      workspace,
    }),
    ...core,
  },
  "notice.posted": {
    payload: z.strictObject({
      notice: id("ntc"),
      app: id("app").nullable(),
      kind: name,
      workspace,
    }),
    ...core,
  },
  "lophn.updated": {
    payload: z.strictObject({
      from: name.nullable(),
      to: name,
      workspace: z.null(),
    }),
    ...route,
  },

  // 일
  "job.run_started": {
    payload: z.strictObject({
      job: id("job"),
      job_run: id("jbr"),
      action: z.enum(["agent_run", "tool_run", "workflow_start"]),
      session: session.nullable(),
      instance: id("wfi").nullable(),
      workspace,
    }),
    ...core,
  },
  "job.run_ended": {
    payload: z.strictObject({
      job: id("job"),
      job_run: id("jbr"),
      state: z.enum(["done", "failed", "cancelled"]),
      workspace,
    }),
    ...core,
  },
  "job.run_held": {
    payload: z.strictObject({
      job: id("job"),
      job_run: id("jbr"),
      workspace,
    }),
    ...core,
  },
  "workflow.started": {
    payload: z.strictObject(workflowBase),
    ...route,
  },
  "workflow.step_handed": {
    payload: z.strictObject({
      ...workflowBase,
      step: name,
      to: z.enum(["agent", "human"]),
      session: session.nullable(),
    }),
    ...core,
  },
  "workflow.escalated": {
    payload: z.strictObject({ ...workflowBase, step: name.nullable() }),
    ...route,
  },
  "workflow.human_answered": {
    payload: z.strictObject({ ...workflowBase, step: name.nullable() }),
    ...core,
  },
  "workflow.reported": {
    payload: z.strictObject({ ...workflowBase, step: name }),
    ...route,
  },
  "workflow.ended": {
    payload: z.strictObject({
      ...workflowBase,
      outcome: z.enum(["completed", "stopped"]),
    }),
    ...core,
  },
  "project.created": {
    payload: z.strictObject({ project: id("prj"), workspace }),
    ...route,
  },
  "project.archived": {
    payload: z.strictObject({ project: id("prj"), workspace }),
    ...route,
  },
  "project_command.changed": {
    payload: z.strictObject({
      project: id("prj"),
      command: name.nullable(),
      change: z.enum([
        "added",
        "updated",
        "removed",
        "reordered",
        "imported",
        "settings",
      ]),
      workspace,
    }),
    ...route,
  },
  "project_command.started": {
    payload: z.strictObject({
      project: id("prj"),
      command: name,
      run: id("pcr"),
      worktree: id("wkt").nullable(),
      workspace,
    }),
    ...core,
  },
  "project_command.ended": {
    payload: z.strictObject({
      project: id("prj"),
      command: name,
      run: id("pcr"),
      status: z.enum(["succeeded", "failed", "stopped", "timed_out"]),
      exit_code: z.number().int().nullable(),
      ended_by: z
        .enum(["process", "user", "agent", "timeout", "shutdown"])
        .nullable(),
      workspace,
    }),
    ...core,
  },

  // 이 컴퓨터의 창
  "window.opened": {
    payload: z.strictObject({ window: name, workspace: z.null() }),
    ...core,
  },
  "window.closed": {
    payload: z.strictObject({ window: name, workspace: z.null() }),
    ...core,
  },
  "window.focused": {
    payload: z.strictObject({ window: name, workspace: z.null() }),
    ...core,
  },
  "workspace.viewed": {
    payload: z.strictObject({ window: name, workspace }),
    ...core,
  },
  "tab.opened": {
    payload: z.strictObject({
      window: name,
      tab: name,
      kind: name,
      workspace,
    }),
    ...core,
  },
  "tab.closed": {
    payload: z.strictObject({
      window: name,
      tab: name,
      kind: name,
      workspace,
    }),
    ...core,
  },
  "presence.away": {
    payload: z.strictObject({ workspace: z.null() }),
    ...core,
  },
  "presence.back": {
    payload: z.strictObject({
      host: z.enum(["desktop", "phone", "computer"]),
      workspace: z.null(),
    }),
    ...core,
  },

  // 밖
  "machine.connected": {
    payload: z.strictObject({ machine: id("mch"), workspace: z.null() }),
    ...core,
  },
  "machine.disconnected": {
    payload: z.strictObject({ machine: id("mch"), workspace: z.null() }),
    ...core,
  },
  "file.received": {
    payload: z.strictObject({
      machine: id("mch"),
      transfer: id("trf"),
      files: z.number().int(),
      workspace: z.null(),
    }),
    ...core,
  },
  "mail.received": {
    payload: z.strictObject({
      machine: id("mch"),
      mail: id("mal"),
      kind: z.enum(["call", "reply"]),
      session: session.nullable(),
      workspace,
    }),
    ...core,
  },
  "handoff.received": {
    payload: z.strictObject({
      machine: id("mch"),
      handoff: name,
      workspace,
    }),
    ...core,
  },
  "account.state_changed": {
    payload: z.strictObject({
      provider: name,
      credential: id("crd"),
      state: z.enum(["available", "rejected", "usage_wait", "revoked"]),
      reason: z
        .enum(["authentication", "quota", "plan_access", "refresh_revoked"])
        .nullable(),
      until: z.string().nullable(),
      workspace: z.null(),
    }),
    ...route,
  },
  "account.activated": {
    payload: z.strictObject({
      kind: z.enum(["provider", "harness"]),
      provider: name.nullable(),
      harness: name.nullable(),
      // `crd_`나 `hac_`이고 null은 사람의 기본 로그인이다.
      account: z.union([id("crd"), id("hac")]).nullable(),
      workspace: z.null(),
    }),
    ...route,
  },
} satisfies Record<string, LophnEventSpec>;

export type LophnEventName = keyof typeof LOPHN_EVENTS;
export type LophnEventPayload<E extends LophnEventName> = z.infer<
  (typeof LOPHN_EVENTS)[E]["payload"]
>;

export const LOPHN_EVENT_NAMES = Object.keys(LOPHN_EVENTS) as LophnEventName[];

export function isLophnEvent(candidate: string): candidate is LophnEventName {
  return Object.hasOwn(LOPHN_EVENTS, candidate);
}

// to가 reach인 event의 보이는 범위. 구독자(job·wait·flow·앱)의 workspace에서 mayReachWorkspace로 본다.
// payload는 내기 전에 schema를 지난 값이다.
export function lophnEventScope(
  event: LophnEventName,
  payload: unknown,
): Workspace | null {
  const spec: LophnEventSpec = LOPHN_EVENTS[event];
  if (spec.to === "app") return null;
  if (spec.scope !== undefined) {
    return (spec.scope as (payload: unknown) => Workspace | null)(payload);
  }
  return (payload as { workspace: Workspace | null }).workspace;
}

// job·monitor·flow가 때로 받을 수 있는 이름(to가 reach인 것). 오류 글에 목록으로 싣는다.
export const LISTENABLE_LOPHN_EVENTS = LOPHN_EVENT_NAMES.filter(
  (event) => LOPHN_EVENTS[event].to === "reach",
);

// route 정의의 `emits` 항목. payload가 null이면 이번에는 내지 않는다.
// method 꼴이라 입력·결과 type이 다른 route 정의도 한 목록(Route)에 든다.
export type RouteEmit<I = unknown, O = unknown> = {
  [E in LophnEventName]: {
    event: E;
    payload(input: I, output: O): LophnEventPayload<E> | null;
  };
}[LophnEventName];

export function resolveEmits(
  emits: readonly RouteEmit[] | undefined,
  input: unknown,
  output: unknown,
): { event: LophnEventName; payload: unknown }[] {
  const resolved: { event: LophnEventName; payload: unknown }[] = [];
  for (const emit of emits ?? []) {
    const payload = emit.payload(input, output);
    if (payload !== null) resolved.push({ event: emit.event, payload });
  }
  return resolved;
}

export type LophnEvents = {
  // 기다리지 않는다. 실패는 log 한 줄이다(내기 실패로 command가 실패하지 않는다).
  publish<E extends LophnEventName>(
    event: E,
    payload: LophnEventPayload<E>,
  ): void;
};
