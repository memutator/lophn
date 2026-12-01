import { turnFailureSchema } from "./turn-failure.ts";
import { z } from "zod";
import { harnessSessionIdSchema } from "../base/harness-session-id.ts";
import { idSchema } from "../base/ids.ts";
import { defineCommand } from "../base/route.ts";
import { seqSchema } from "../base/values.ts";
import { harnessRuntimeSchema } from "./agent-values.ts";
import { agentIdSchema } from "./workspaces.ts";

// core 안 harness 실행(터미널 GUI 탭과 background 실행)이 ledger를 고치는 machine command와 기록 모양이다.
// 모든 route는 runtime이 harness인 session이 아니면 `forbidden`이다.

// 도는 turn에서 harness가 낸 메시지를 ledger에 남기는 조각 모양이다. 글과 harness가 쓴 tool(`harness_tool`)만 받는다.
export const recordPartSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("text"), text: z.string() }),
  z.strictObject({
    kind: z.literal("harness_tool"),
    name: z.string().min(1),
    summary: z.string(),
    status: z.enum(["running", "done", "failed"]),
  }),
]);
export type HarnessRecordPart = z.infer<typeof recordPartSchema>;

// harness session id가 어떻게 기록에 닿았나: 기록을 열면서 알았다(created), TUI 대화를 hook이 알려 들여왔다(adopted), 다시 이어 열었다(resumed),
// fork로 새 id가 생겼다(forked).
export const harnessIdOriginSchema = z.enum([
  "created",
  "adopted",
  "resumed",
  "forked",
]);
export type HarnessIdOrigin = z.infer<typeof harnessIdOriginSchema>;

// harness가 알려 준 session id를 그 기록의 사슬에 잇는다. core 안 실행기가 machine 자격으로 부른다. 지금 id와 같으면 그대로고, 다른 기록이
// 이미 그 id를 가졌으면 `conflict`다(한 harness id는 기록 하나).
export const linkHarnessSession = defineCommand({
  resource: "harness",
  method: "link_session",
  name: "LinkHarnessSession",
  changes: [],
  input: z.strictObject({
    session: idSchema("ses"),
    harness_id: harnessSessionIdSchema,
    origin: harnessIdOriginSchema,
  }),
  output: z.strictObject({ state_seq: seqSchema }),
  compare: z.strictObject({}),
  actors: ["machine"],
  errors: ["invalid_input", "forbidden", "not_found", "conflict"],
});

// 카드(Recent 줄)에 싣는 값이다. cleanAgentTitle을 지난 글이고 비면 null이다.
const cardFields = {
  // epoch ms. hook이나 GUI가 그 대화를 알린 때.
  at: z.number().int().nonnegative(),
  title: z.string().max(4096).nullable(),
  name: z.string().max(4096).nullable(),
  cwd: z.string().max(4096),
  folder_ref: z.string().max(4096),
};

// harness id로 기록을 찾고 없으면 연다: hook이나 GUI가 알려 준 대화를 기록 하나로 들여온다. 있으면 그 `ses_`를 돌려주고(보관한 기록이
// 팀 밖의 것이면 다시 연다) 카드만 채운다. 새 기록은 그 harness의 내장 coding agent(`coding_<harness>`)의 팀원 꼴 행이다. `project`가
// `home`이면 Home의 것이다.
export const adoptHarnessSession = defineCommand({
  resource: "harness",
  method: "adopt_session",
  name: "AdoptHarnessSession",
  changes: [],
  input: z.strictObject({
    // runtime 이름(`claude-code`).
    harness: harnessRuntimeSchema,
    harness_id: harnessSessionIdSchema,
    project: z.union([idSchema("prj"), z.literal("home")]),
    worktree_id: idSchema("wkt").nullable(),
    // 새 기록의 계정(`hac_`, null은 기본 로그인). 있는 기록의 계정은 바뀌지 않는다.
    account: z.string().min(1).max(200).nullable(),
    ...cardFields,
  }),
  output: z.strictObject({
    id: idSchema("ses"),
    created: z.boolean(),
    state_seq: seqSchema,
  }),
  compare: z.strictObject({}),
  actors: ["machine"],
  errors: ["invalid_input", "forbidden", "not_found", "conflict"],
});

// 알려진 기록의 카드를 채운다. `title`·`name`·`cwd`·`folder_ref`가 없으면 시각만 올린다.
export const noteHarnessSession = defineCommand({
  resource: "harness",
  method: "note_session",
  name: "NoteHarnessSession",
  changes: [],
  input: z.strictObject({
    session: idSchema("ses"),
    at: cardFields.at,
    card: z
      .strictObject({
        title: cardFields.title,
        name: cardFields.name,
        cwd: cardFields.cwd,
        folder_ref: cardFields.folder_ref,
      })
      .optional(),
  }),
  output: z.strictObject({ state_seq: seqSchema }),
  compare: z.strictObject({}),
  actors: ["machine"],
  errors: ["invalid_input", "forbidden", "not_found"],
});

// 사람이 Recent 줄에 정한 이름을 쓰고 고정한다. null이면 이름을 비우고 고정을 푼다(다음 hook 이름이 다시 들어온다).
export const renameHarnessSession = defineCommand({
  resource: "harness",
  method: "rename_session",
  name: "RenameHarnessSession",
  changes: [],
  input: z.strictObject({
    session: idSchema("ses"),
    name: z.string().trim().min(1).max(200).nullable(),
  }),
  output: z.strictObject({ state_seq: seqSchema }),
  compare: z.strictObject({}),
  actors: ["machine"],
  errors: ["invalid_input", "forbidden", "not_found"],
});

// 터미널 GUI 탭(harness-gui)의 팀원 session을 연다. core 안 GUI 연결이 machine 자격으로 부른다. agent를 주지 않으면
// 그 harness의 내장 coding agent이고 workspace는 그 탭의 project다. 그 CLI session id의 기록이 이미 있으면 새로 열지 않고 그 기록의
// id를 돌려준다(그래서 출력 `id`가 입력 `id`와 다를 수 있다).
export const openHarnessMember = defineCommand({
  resource: "harness",
  method: "open_member",
  name: "OpenHarnessMember",
  changes: [],
  input: z.strictObject({
    id: idSchema("ses"),
    harness: harnessRuntimeSchema,
    project: idSchema("prj"),
    // 생략하면 그 harness의 내장 coding agent다. custom harness agent 프로필로 열 때 지정한다.
    agent: agentIdSchema.optional(),
    // 그 탭 CLI 자신의 session id. 아직 모르면 null이다.
    external_session_id: harnessSessionIdSchema.nullable(),
    // worktree에서 연 탭이면 그 worktree. session에 고정되어 권한 범위·활성 turn 가드·팀 상속이 그 checkout을 본다.
    worktree_id: idSchema("wkt").optional(),
    // 그 탭이 쓰는 Claude Code·Codex 계정(`default`는 사람의 기본 로그인). 없으면 그 harness의 active다.
    harness_account: z.string().trim().min(1).max(200).optional(),
  }),
  output: z.strictObject({ id: idSchema("ses"), state_seq: seqSchema }),
  compare: z.strictObject({}),
  actors: ["machine"],
  errors: ["invalid_input", "forbidden", "not_found", "conflict"],
});

// harness session의 turn이 받은 result call에 답하지 못하고 끝났다(멈춤, 실패, 탭이나 handle이 닫힘, turn이 열리지 않음). call을
// failed(receiver_ended)로 닫아 보낸 쪽에 돌려준다. session은 열린 채 남아 archive가 닫아 주지 않으므로 따로 닫는다. 이미 닫힌 call이면
// `failed: false`다.
export const failHarnessMemberCall = defineCommand({
  resource: "harness",
  method: "fail_call",
  name: "FailHarnessMemberCall",
  changes: [],
  input: z.strictObject({
    session: idSchema("ses"),
    call: idSchema("cal"),
  }),
  output: z.strictObject({ failed: z.boolean() }),
  compare: z.strictObject({}),
  actors: ["machine"],
  errors: ["forbidden", "not_found", "unavailable"],
});

// 사람이 탭(TUI·GUI)에서 직접 친 turn이 끝났다. ledger turn 행이 없는 turn이라 session 기록의 마지막 종료 결과만 남긴다(대화 이력은 CLI가
// 가진다). core가 연 turn은 FinishTurn이 같은 칸을 쓴다.
export const noteHarnessTurnEnd = defineCommand({
  resource: "harness",
  method: "note_turn_end",
  name: "NoteHarnessTurnEnd",
  changes: [
    { name: "sessions", id: (input: { session: string }) => input.session },
  ],
  input: z.strictObject({
    session: idSchema("ses"),
    outcome: z.enum(["completed", "failed", "interrupted"]),
    failure: turnFailureSchema.nullable(),
  }),
  output: z.strictObject({ state_seq: seqSchema }),
  compare: z.strictObject({}),
  actors: ["machine"],
  errors: ["invalid_input", "forbidden", "not_found"],
});

export const HARNESS_HOST_ROUTES = [
  linkHarnessSession,
  adoptHarnessSession,
  noteHarnessSession,
  noteHarnessTurnEnd,
  renameHarnessSession,
  openHarnessMember,
  failHarnessMemberCall,
] as const;
