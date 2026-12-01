import { z } from "zod";
import { idSchema } from "../base/ids.ts";
import { defineCommand } from "../base/route.ts";

// 받은 result call의 결과에 싣는 메타데이터다. 결과 글은 turn이 끝날 때 마지막 응답 글로 붙고(`architecture/agent-call.md`), 이 명령은 글 말고
// 산출물 경로(refs), 구조화 값(data), workflow step이면 다음 step(next)을 그 call에 적어 둔다. 같은 turn에서 다시 부르면 준 칸만 덮는다.
export const CALL_RESULT_REFS_MAX = 100;
export const callResultRefsSchema = z
  .array(z.string().min(1).max(1024))
  .max(CALL_RESULT_REFS_MAX);
export const callResultDataSchema = z.json();
export const callResultNextSchema = z.array(z.string().min(1).max(63)).min(1);
// next의 task가 이 갈래에서 같은 agent의 session을 이어 쓸지(`same`) 새로 열지(`new`, 기본). `next`와 함께만 받는다.
export const callResultSessionSchema = z.enum(["new", "same"]);

// workflow 정책이 `next`를 그 자리에서 검사한 결과다: next의 step마다 시작할지 기다릴지 붙을지. workflow call이 아니거나 next를 주지 않았으면 null이다.
export const callResultNextOutcomeSchema = z.object({
  task: z.string(),
  step: z.string(),
  outcome: z.enum(["started", "waiting", "attached", "cancelled"]),
  waiting_for: z.array(z.object({ task: z.string(), state: z.string() })),
});
export type CallResultNextOutcome = z.infer<typeof callResultNextOutcomeSchema>;

// 이 session이 가져가 일하는 열린 result call 하나에 적는다. 둘 이상이면 `call`이 있어야 하고(없으면 invalid_input), 없으면 invalid_input이다.
// `next`는 workflow call에만 받는다: 없는 step이면 invalid_input이고 아무것도 적지 않는다.
export const a2aResult = defineCommand({
  resource: "a2a",
  method: "result",
  name: "SetCallResult",
  changes: [],
  input: z.strictObject({
    call: idSchema("cal").optional(),
    refs: callResultRefsSchema.optional(),
    data: callResultDataSchema.optional(),
    next: callResultNextSchema.optional(),
    session: callResultSessionSchema.optional(),
  }),
  output: z.object({
    call: idSchema("cal"),
    next: z.array(callResultNextOutcomeSchema).nullable(),
  }),
  compare: z.strictObject({}),
  actors: ["agent"],
  errors: [
    "invalid_input",
    "forbidden",
    "not_found",
    "conflict",
    "unavailable",
    "unauthorized",
  ],
});

export const CALL_RESULT_ROUTES = [a2aResult] as const;
