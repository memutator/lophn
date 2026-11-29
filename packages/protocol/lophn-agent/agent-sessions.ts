import { z } from "zod";
import { withReadCommon } from "../base/envelope.ts";
import { idSchema } from "../base/ids.ts";
import { defineCommand, defineRead } from "../base/route.ts";
import { readCursorSchema, seqSchema } from "../base/values.ts";
import { harnessRuntimeSchema } from "./agent-values.ts";
import { modelChoiceOutputSchema } from "./models.ts";
import {
  compactionOutputSchema,
  forkOriginOutputSchema,
  sessionTitleSchema,
} from "./sessions.ts";
import { permissionModeSchema } from "./turn-values.ts";
import {
  agentIdSchema,
  workspaceOutputSchema,
  workspaceSchema,
} from "./workspaces.ts";

// session 수명은 열림과 archive 둘이다. 지움은 상태가 아니라 record가 사라지는 것이다.
// archive, delete, fork, rename, compact, change model은 모양이 같아 sessions.ts 것을 쓴다.
const SESSION_LIFECYCLES = ["open", "archived"] as const;
const sessionLifecycleSchema = z.enum(SESSION_LIFECYCLES);

const SESSION_ARCHIVED_CHOICES = ["exclude", "include", "only"] as const;
const commandErrors = [
  "invalid_input",
  "forbidden",
  "not_found",
  "conflict",
  "unauthorized",
] as const;

const readErrors = [
  "invalid_input",
  "unauthorized",
  "forbidden",
  "not_found",
  "unavailable",
] as const;

// session이 provider마다 고정한 credential이다. 지정해 열었으면 explicit, 첫 turn 때의 active를 잡았으면 default_snapshot이다.
// 한 번 정하면 바뀌지 않는다: prompt cache가 계정마다 따로라 도중에 바꾸면 지난 맥락 전부를 다시 비싸게 보낸다.
export const SESSION_CREDENTIAL_SOURCES = [
  "explicit",
  "default_snapshot",
] as const;
export const sessionCredentialSchema = z.object({
  provider: idSchema("pvd"),
  credential: idSchema("crd"),
  source: z.enum(SESSION_CREDENTIAL_SOURCES),
});
export type SessionCredential = z.infer<typeof sessionCredentialSchema>;

// 계정을 가리키는 값: id(`crd_`·`hac_`), id 앞머리, 이름(label), 이메일. 둘 이상 맞으면 invalid_input(ambiguous)이다.
export const accountRefSchema = z
  .string()
  .max(200)
  .transform((value) => value.trim())
  .pipe(z.string().min(1));

const workspaceSessionObject = z.object({
  id: idSchema("ses"),
  agent: agentIdSchema,
  // null이면 home이다. session을 열 때 정해지고 바뀌지 않는다.
  workspace: workspaceOutputSchema.nullable(),
  title: sessionTitleSchema.nullable(),
  lifecycle: sessionLifecycleSchema,
  forked_from: forkOriginOutputSchema.nullable(),
  // null이면 agent 기본값을 따른다. 다음 turn부터 resolve한다.
  model_selection: modelChoiceOutputSchema.nullable(),
  compaction: compactionOutputSchema.nullable(),
  // 이 session의 권한 단계. 사람만 바꾼다. 낮추면 다음 tool 호출부터 닿는다.
  permission_mode: permissionModeSchema,
  // 다른 workspace의 session이 불러 열린 session이면 그 workspace. home에 열린 그런 session은 폴더를 읽지 않는다.
  called_from: workspaceOutputSchema.nullable(),
  // `spawn`으로 열린 session이면 연 session(팀의 부모). 열 때 정해 바뀌지 않는다. null이면 팀 밖이거나 팀의 root다.
  spawned_by: idSchema("ses").nullable(),
  // 앱이 열었으면 그 앱. 앱은 자기가 연 session만 끝낼 수 있다. 앱 화면이 연 session은 turn 끝 알림을 거른다. 열 때 정해 바뀌지 않는다.
  opened_by_app: idSchema("app").nullable(),
  // runtime이 harness인 agent의 session이면 그 harness. 열 때 정해 바뀌지 않는다.
  harness: harnessRuntimeSchema.nullable(),
  // worktree에 묶인 project session이면 그 worktree id. 열 때 정해 바뀌지 않는다.
  worktree_id: idSchema("wkt").nullable().optional(),
  // lophn session이 provider마다 고정한 credential. 첫 turn 전까지만 정할 수 있다.
  credentials: z.array(sessionCredentialSchema),
  // Claude Code·Codex session이 쓰는 그 harness의 계정. null이면 사람의 기본 로그인이다. 열 때 정해 바뀌지 않는다.
  harness_account: idSchema("hac").nullable(),
  state_seq: seqSchema,
});

// extend는 refine을 단 schema에 못 쓰므로 refine을 따로 둔다.
const forkOriginIsOther = {
  check: (value: z.infer<typeof workspaceSessionObject>) =>
    value.forked_from === null || value.forked_from.session !== value.id,
  message: { message: "fork origin is the session itself" },
};

export const workspaceSessionSchema = workspaceSessionObject.refine(
  forkOriginIsOther.check,
  forkOriginIsOther.message,
);
export type WorkspaceSession = z.infer<typeof workspaceSessionSchema>;

// 목록은 session마다 마지막 활동 시각을 더 준다. 화면이 session마다 turn을 읽지 않게 한다.
export const workspaceSessionListItemSchema = workspaceSessionObject
  .extend({
    // 마지막 turn이 끝난(없으면 시작한) 시각. turn이 없으면 null이다.
    last_active_at: z.string().nullable(),
  })
  .refine(forkOriginIsOther.check, forkOriginIsOther.message);
export type WorkspaceSessionListItem = z.infer<
  typeof workspaceSessionListItemSchema
>;

export const workspaceSessionOpen = defineCommand({
  resource: "sessions",
  method: "open",
  name: "OpenSession",
  changes: [{ name: "sessions", id: (_input, output) => output.id }],
  input: z.strictObject({
    id: idSchema("ses"),
    agent: agentIdSchema,
    workspace: workspaceSchema.nullable(),
    title: sessionTitleSchema.optional(),
    worktree_id: idSchema("wkt").optional(),
    // 이 session이 쓸 provider 계정. 그 provider의 model을 쓰는 동안 이 계정으로 고정된다.
    credential: accountRefSchema.optional(),
    // Claude Code·Codex agent의 session이 쓸 그 harness 계정. 없으면 그 harness의 active다.
    harness_account: accountRefSchema.optional(),
  }),
  output: z.object({
    id: idSchema("ses"),
    lifecycle: z.literal("open"),
    workspace: workspaceOutputSchema.nullable(),
    worktree_id: idSchema("wkt").nullable().optional(),
    state_seq: seqSchema,
  }),
  compare: z.strictObject({}),
  actors: ["user"],
  errors: [...commandErrors],
});

// 열렸지만 아직 turn도 받은 메시지도 없는 lophn session의 provider 계정을 정한다. 시작한 session은 conflict, harness session은
// invalid_input이다.
export const changeSessionCredential = defineCommand({
  resource: "sessions",
  method: "change-credential",
  name: "ChangeSessionCredential",
  changes: [{ name: "sessions", id: (_input, output) => output.id }],
  input: z.strictObject({
    session: idSchema("ses"),
    credential: accountRefSchema,
  }),
  output: z.object({
    id: idSchema("ses"),
    credentials: z.array(sessionCredentialSchema),
    state_seq: seqSchema,
  }),
  compare: z.strictObject({ state_seq: seqSchema }),
  actors: ["user"],
  errors: [...commandErrors],
});

// 앱 화면이 연 session. `opened_by_app`을 다는 길은 이것뿐이다(앱은 자기가 연 session만 끝낼 수 있어 사람 자격의 OpenSession이 표시를 달 수
// 있으면 안 된다). core의 앱 wiring이 앱을 정해 core 안 machine 자격으로 부른다.
export const workspaceSessionAppOpen = defineCommand({
  resource: "sessions",
  method: "app-open",
  name: "OpenAppSession",
  changes: [{ name: "sessions", id: (_input, output) => output.id }],
  input: z.strictObject({
    id: idSchema("ses"),
    agent: agentIdSchema,
    workspace: workspaceSchema,
    app: idSchema("app"),
  }),
  output: z.object({
    id: idSchema("ses"),
    lifecycle: z.literal("open"),
    workspace: workspaceOutputSchema.nullable(),
    state_seq: seqSchema,
  }),
  compare: z.strictObject({}),
  actors: ["machine"],
  errors: [...commandErrors],
});

export const workspaceSessionRead = defineRead({
  resource: "sessions",
  method: "read",
  name: "ReadSession",
  input: z.strictObject({ session: idSchema("ses") }),
  output: withReadCommon(z.object({ session: workspaceSessionSchema })),
  reads: [{ name: "sessions", id: (input) => input.session }],
  actors: ["user", "agent", "machine"],
  errors: [...readErrors],
});

export const workspaceSessionList = defineRead({
  resource: "sessions",
  method: "list",
  name: "ListSessions",
  input: z.strictObject({
    agent: agentIdSchema,
    workspace: workspaceSchema.nullable(),
    archived: z.enum(SESSION_ARCHIVED_CHOICES).optional(),
    cursor: readCursorSchema.optional(),
  }),
  output: withReadCommon(
    z.object({ sessions: z.array(workspaceSessionListItemSchema) }),
  ),
  reads: ["sessions"],
  actors: ["user", "agent", "machine"],
  errors: [...readErrors],
});

export const workspaceSessionCompactRequests = defineRead({
  resource: "sessions",
  method: "compact-requests",
  name: "ListSessionCompactRequests",
  input: z.strictObject({}),
  output: withReadCommon(
    z.object({
      requests: z.array(
        z.object({
          session: idSchema("ses"),
          agent: agentIdSchema,
          workspace: workspaceOutputSchema.nullable(),
          request_seq: seqSchema,
        }),
      ),
    }),
  ),
  actors: ["machine"],
  errors: [...readErrors],
});

export const WORKSPACE_SESSION_ROUTES = [
  workspaceSessionOpen,
  workspaceSessionAppOpen,
  changeSessionCredential,
  workspaceSessionRead,
  workspaceSessionList,
  workspaceSessionCompactRequests,
] as const;
