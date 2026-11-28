import { z } from "zod";
import { withReadCommon } from "../base/envelope.ts";
import { idSchema } from "../base/ids.ts";
import { defineCommand, defineMemory, defineRead } from "../base/route.ts";
import { machineIdSchema } from "../machine/mod.ts";
import { agentCardSchema } from "./agent-definitions.ts";
import {
  callDecisionSchema,
  callSentSchema,
  remoteWorkspaceSchema,
  SENDABLE_SESSION_STATES,
} from "./calls.ts";
import { contentBlocksSchema } from "./content-block.ts";
import { workspaceNameSchema, workspaceOutputSchema } from "./workspaces.ts";

// agent가 다른 컴퓨터에서 부를 수 있는 것(열린 session, agent 명함)을 읽는 길이다. 보내는 컴퓨터의 core가 agent 대신 받는 컴퓨터의
// `a2a/*`를 기기 자격으로 부른다. 받는 컴퓨터는 이 기계에서 private인 workspace의 것을 내주지 않는다. 누구를 부를지는 지침이 정한다.

// 기계를 건너는 workspace의 표시다. project는 기계 사이의 정체(`pri_`)와 이름이다. 앱은 앱 id와 slug다.
export const remoteWorkspaceOutputSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("home") }),
  z.object({
    kind: z.literal("project"),
    identity: idSchema("pri"),
    name: z.string(),
  }),
  z.object({ kind: z.literal("app"), app: idSchema("app"), name: z.string() }),
]);
export type RemoteWorkspaceOutput = z.infer<typeof remoteWorkspaceOutputSchema>;

export const remoteSessionSchema = z.object({
  session: idSchema("ses"),
  handle: z.string(),
  name: z.string(),
  title: z.string().nullable(),
  workspace: remoteWorkspaceOutputSchema,
  state: z.enum(SENDABLE_SESSION_STATES),
  last_active_at: z.string().nullable(),
});
export type RemoteSession = z.infer<typeof remoteSessionSchema>;

// 받는 쪽(다른 컴퓨터의 core만 부른다). 둘 다 not_found를 내지 않는다: 보내는 쪽은 not_found를 "이 route를 모르는 옛 판"으로 읽는다.
export const a2aSessions = defineMemory({
  resource: "a2a",
  method: "sessions",
  name: "a2a.sessions",
  input: z.strictObject({}),
  output: z.object({ sessions: z.array(remoteSessionSchema) }),
  actors: ["user"],
  errors: ["invalid_input", "forbidden"],
});

// 없는 workspace와 private workspace는 똑같이 `{found: false, cards: []}`다(있는지를 알리지 않는다).
export const a2aAgents = defineMemory({
  resource: "a2a",
  method: "agents",
  name: "a2a.agents",
  input: z.strictObject({ workspace: remoteWorkspaceSchema }),
  output: z.object({ found: z.boolean(), cards: z.array(agentCardSchema) }),
  actors: ["user"],
  errors: ["invalid_input", "forbidden", "unavailable"],
});

const machineOutput = z.object({ machine: machineIdSchema, name: z.string() });

// 보내는 쪽(agent session). `machine`은 명단의 다른 컴퓨터(이름, `mch_`, `dev_`)다.
export const machinesSessions = defineMemory({
  resource: "machines",
  method: "sessions",
  name: "machines.sessions",
  input: z.strictObject({ machine: z.string().min(1) }),
  output: z.object({
    machine: machineOutput,
    sessions: z.array(remoteSessionSchema),
  }),
  actors: ["agent"],
  errors: ["invalid_input", "forbidden", "not_found", "unavailable"],
});

// workspace가 없으면 부른 session의 workspace다.
export const machinesAgents = defineMemory({
  resource: "machines",
  method: "agents",
  name: "machines.agents",
  input: z.strictObject({
    machine: z.string().min(1),
    workspace: workspaceNameSchema.optional(),
  }),
  output: z.object({
    machine: machineOutput,
    workspace: remoteWorkspaceSchema,
    found: z.boolean(),
    cards: z.array(agentCardSchema),
  }),
  actors: ["agent"],
  errors: ["invalid_input", "forbidden", "not_found", "unavailable"],
});

export const A2A_LIST_ROUTES = [
  a2aSessions,
  a2aAgents,
  machinesSessions,
  machinesAgents,
] as const;

// agent가 다른 session과 말하는 동사다(spawn, message). 닿는 범위는 부모, 자식, 형제이고(Router가 검사한다) 부모가 준 일의 결과는 받은 session의
// turn이 끝날 때 저절로 부모에게 돌아간다. 그래서 agent가 답 방식이나 답 명령을 고르지 않는다.
const verbErrors = [
  "invalid_input",
  "forbidden",
  "not_found",
  "conflict",
  "unavailable",
  "unauthorized",
] as const;

// 새 session을 내 자식으로 열고 첫 입력을 준다. 받는 workspace를 빼면 부른 session의 workspace다.
export const a2aSpawn = defineCommand({
  resource: "a2a",
  method: "spawn",
  name: "SpawnSession",
  changes: ["sessions"],
  input: z.strictObject({
    agent: z.string().min(1),
    workspace: workspaceNameSchema.optional(),
    body: contentBlocksSchema,
    // 이 자식이 부모에게 무엇인지(`TabRelation`의 peer·stage). 같은 workspace면 그 뜻대로 부모 탭 곁에 열린다. 없으면 peer다.
    relation: z.enum(["peer", "stage"]).optional(),
    // worktree 정책: "new"(새 worktree 생성), "inherit"(부모 상속, 기본), 또는 명시적 worktree id.
    worktree: z
      .union([z.literal("new"), z.literal("inherit"), idSchema("wkt")])
      .optional(),
    // 보낸 쪽 tool call ID. 같은 호출을 다시 보내도 session이 하나만 생긴다.
    dedup: z.string().min(1),
  }),
  output: z.object({ session: idSchema("ses"), call: idSchema("cal") }),
  compare: z.strictObject({}),
  actors: ["agent"],
  errors: [...verbErrors],
});

// 살아 있는 session에 말을 넣는다. 닿지 않으면 forbidden, 죽었으면 conflict다. 도는 turn이 있으면 다음 turn에 들어간다.
export const a2aMessage = defineCommand({
  resource: "a2a",
  method: "message",
  name: "MessageSession",
  changes: [],
  input: z.strictObject({
    session: idSchema("ses"),
    body: contentBlocksSchema,
    dedup: z.string().min(1),
  }),
  output: callSentSchema,
  compare: z.strictObject({}),
  actors: ["agent"],
  errors: [...verbErrors],
});

// 죽은(보관된) session을 그 자리에서 다시 열고 말을 넣는다. 닿는 session이어야 하고 산 session이면 conflict다. 결과는 message와 같은 규칙이다.
export const a2aResume = defineCommand({
  resource: "a2a",
  method: "resume",
  name: "ResumeSession",
  changes: ["sessions"],
  input: z.strictObject({
    session: idSchema("ses"),
    body: contentBlocksSchema,
    dedup: z.string().min(1),
  }),
  output: callSentSchema,
  compare: z.strictObject({}),
  actors: ["agent"],
  errors: [...verbErrors],
});

// 자기 엄격한 자손 하나와 그 밑의 열린 session을 잎부터 archive처럼 닫는다.
export const a2aSessionEnd = defineCommand({
  resource: "a2a",
  method: "session_end",
  name: "EndSession",
  changes: ["sessions"],
  input: z.strictObject({ session: idSchema("ses") }),
  output: z.object({ ended: z.array(idSchema("ses")) }),
  compare: z.strictObject({}),
  actors: ["agent"],
  errors: [...verbErrors],
});

// 자식의 질문(`ask`)이나 shell 승인에 부모가 답한다. 승인 call의 답은 결정이 있어야 하고 다른 ask의 답은 결정을 싣지 못한다.
export const a2aAskAnswer = defineCommand({
  resource: "a2a",
  method: "ask_answer",
  name: "AnswerChildAsk",
  changes: [],
  input: z.strictObject({
    call: idSchema("cal"),
    body: contentBlocksSchema,
    decision: callDecisionSchema.optional(),
  }),
  output: z.object({ delivered: z.boolean(), closed: z.boolean() }),
  compare: z.strictObject({}),
  actors: ["agent"],
  errors: [...verbErrors],
});

export const SESSION_RELATIONS = ["parent", "child", "sibling"] as const;
export type SessionRelation = (typeof SESSION_RELATIONS)[number];
// working은 도는 turn이 있는 것, idle은 입력을 받을 수 있고 쉬는 것, dead는 입력을 받지 못하는 것(보관됨, 터미널이 끝난 GUI 탭 팀원)이다.
export const SESSION_LIST_STATES = ["working", "idle", "dead"] as const;
export type SessionListState = (typeof SESSION_LIST_STATES)[number];
// 마지막 agent 메시지 글을 이만큼 자른다(workflow 보고와 같은 길이).
export const LAST_ANSWER_MAX_CHARS = 160;

// 닿는 session(부모, 자식, 형제)만 보인다. 보이는데 못 부르는 session이 없다.
export const a2aSessionList = defineRead({
  resource: "a2a",
  method: "session_list",
  name: "ListReachableSessions",
  input: z.strictObject({}),
  output: withReadCommon(
    z.object({
      sessions: z.array(
        z.object({
          session: idSchema("ses"),
          // agent의 주소(handle)와 보이는 이름이다.
          agent: z.string(),
          name: z.string(),
          title: z.string().nullable(),
          workspace: workspaceOutputSchema.nullable(),
          relation: z.enum(SESSION_RELATIONS),
          state: z.enum(SESSION_LIST_STATES),
          last_answer: z.string().nullable(),
        }),
      ),
    }),
  ),
  reads: ["sessions"],
  actors: ["agent"],
  errors: [
    "invalid_input",
    "unauthorized",
    "forbidden",
    "not_found",
    "unavailable",
  ],
});

export const A2A_VERB_ROUTES = [
  a2aSpawn,
  a2aMessage,
  a2aResume,
  a2aSessionEnd,
  a2aAskAnswer,
  a2aSessionList,
] as const;
