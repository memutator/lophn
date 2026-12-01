import { turnFailureSchema } from "./turn-failure.ts";
import { z } from "zod";
import { idSchema } from "../base/ids.ts";
import { defineCommand } from "../base/route.ts";
import {
  atSchema,
  blobSizeSchema,
  seqSchema,
  sha256Schema,
} from "../base/values.ts";
import {
  turnElapsedOutputSchema,
  turnElapsedSchema,
  turnLimitsSchema,
  turnModeSchema,
  turnOutcomeOutputSchema,
  turnOutcomeSchema,
} from "./turn-values.ts";

const turnRef = { turn: idSchema("trn") };
const stateSeq = { state_seq: seqSchema };

// queue의 입력이 turn이 되는 순간이다. 행이 이때 생기므로 compare가 없다.
const startTurnInputSchema = z
  .strictObject({
    id: idSchema("trn"),
    session: idSchema("ses"),
    input_message: idSchema("msg"),
    basis: sha256Schema,
    // 준비한 basis blob의 크기. 있으면 command가 영구 참조를 등록한다.
    basis_size: blobSizeSchema.optional(),
    // 고정한 resolved agent 전체 값의 blob(hash는 blob 바이트의 hash이고 기준의 resolved.hash와 다르다).
    // 두 칸은 함께 오고, 있으면 command가 영구 참조를 등록한다.
    resolved: sha256Schema.optional(),
    resolved_size: blobSizeSchema.optional(),
    limits: turnLimitsSchema,
    mode: turnModeSchema,
    // 이 turn이 쓴 provider credential. session에 그 provider의 고정이 없으면 이것으로 고정한다(첫 turn 때의 active).
    // 이미 다른 credential로 고정돼 있으면 conflict다.
    credential: z
      .strictObject({ provider: idSchema("pvd"), credential: idSchema("crd") })
      .optional(),
  })
  .refine(
    (value) =>
      (value.resolved === undefined) === (value.resolved_size === undefined),
    { message: "resolved and resolved_size come together" },
  );

const checkpointTurnInputSchema = z.strictObject({
  ...turnRef,
  elapsed: turnElapsedSchema,
  // turn 안 이력(model에 보낸 이 turn의 진행)을 준비한 blob. 있으면 이 turn의 이력 참조를 이 값으로 바꾼다.
  // 다음 turn이 이 이력을 이전 대화에 그대로 이어 붙여 앞 turn의 prompt cache를 읽는다.
  history: sha256Schema.optional(),
  history_size: blobSizeSchema.optional(),
});

const finishTurnInputSchema = z.strictObject({
  ...turnRef,
  outcome: turnOutcomeSchema,
  result: sha256Schema,
  // 준비한 result blob의 크기. 있으면 command가 영구 참조를 등록한다.
  result_size: blobSizeSchema.optional(),
  // 실패한 turn의 원인(`turn-failure.ts`). 원인을 모르는 실패는 비운다.
  failure: turnFailureSchema.optional(),
});

// 사람이 멈추는 것만 있다. 켤 때와 session 끝남은 command 없이 core가 interrupted로 닫는다. child가 사라지는
// 것은 `interruptTurns`가 닫는다.
const stopTurnInputSchema = z.strictObject({
  ...turnRef,
  request_key: z.string().min(1),
  reason: z.literal("user_stopped"),
});

const stateSeqCompareSchema = z.strictObject(stateSeq);

export const startTurn = defineCommand({
  resource: "turns",
  method: "start",
  name: "StartTurn",
  changes: [],
  input: startTurnInputSchema,
  output: z.object({
    id: idSchema("trn"),
    state: z.literal("running"),
    state_seq: seqSchema,
    started_at: atSchema,
    basis: sha256Schema,
  }),
  actors: ["machine"],
  errors: ["conflict", "forbidden", "unavailable", "unauthorized", "not_found"],
});

export const checkpointTurn = defineCommand({
  resource: "turns",
  method: "checkpoint",
  name: "CheckpointTurn",
  changes: [],
  input: checkpointTurnInputSchema,
  output: z.object({
    id: idSchema("trn"),
    // 사람이 멈춘 turn은 이력만 싣는 checkpoint를 받아 finished로 돌려준다.
    state: z.enum(["running", "finished"]),
    state_seq: seqSchema,
    elapsed: turnElapsedOutputSchema,
  }),
  compare: stateSeqCompareSchema,
  actors: ["machine"],
  errors: [
    "conflict",
    "invalid_input",
    "unauthorized",
    "forbidden",
    "not_found",
  ],
});

export const finishTurn = defineCommand({
  resource: "turns",
  method: "finish",
  name: "FinishTurn",
  changes: [],
  input: finishTurnInputSchema,
  output: z.object({
    id: idSchema("trn"),
    state: z.literal("finished"),
    state_seq: seqSchema,
    outcome: turnOutcomeOutputSchema,
    result: sha256Schema,
    finished_at: atSchema,
  }),
  compare: stateSeqCompareSchema,
  actors: ["machine"],
  errors: [
    "conflict",
    "invalid_input",
    "unauthorized",
    "forbidden",
    "not_found",
  ],
});

export const stopTurn = defineCommand({
  resource: "turns",
  method: "stop",
  name: "StopTurn",
  changes: [],
  input: stopTurnInputSchema,
  output: z.object({
    id: idSchema("trn"),
    state: z.literal("finished"),
    state_seq: seqSchema,
    outcome: turnOutcomeOutputSchema,
    result: sha256Schema,
    finished_at: atSchema,
    replayed: z.boolean(),
  }),
  compare: stateSeqCompareSchema,
  actors: ["user", "machine"],
  errors: [
    "conflict",
    "forbidden",
    "unauthorized",
    "invalid_input",
    "not_found",
  ],
});

// agent runtime child가 사라졌다(crash·교체). 그 child가 돌리던 turn 전부를 interrupted(restarted)로 닫는다.
// core 안 machine만 쓴다.
export const interruptTurns = defineCommand({
  resource: "turns",
  method: "interrupt",
  name: "InterruptTurns",
  changes: [],
  input: z.strictObject({}),
  output: z.object({ interrupted: z.number().int() }),
  actors: ["machine"],
  errors: ["forbidden", "internal"],
});

// session의 자동 전달 보류를 걸거나 푼다(roadmap `session-activity.md` "Stop과 대기열"). 사람이 Esc로 멈추면 걸리고(lophn turn은
// StopTurn이 같은 쓰기에서 건다), 보류된 동안 들어온 입력은 줄에 서서 session을 깨우지 않는다. 사람이 새 메시지를 보내거나 이어 하기를 누르면
// 풀린다. 이미 그 상태면 바뀌는 것이 없다.
export const holdSessionInputs = defineCommand({
  resource: "turns",
  method: "hold",
  name: "HoldSessionInputs",
  // 바뀜은 `SessionHoldChanged`를 받은 core가 `StateChanged{sessions}`로 알린다(Esc의 StopTurn도 같은 길이다).
  changes: [],
  input: z.strictObject({
    session: idSchema("ses"),
    held: z.boolean(),
  }),
  output: z.object({ held: z.boolean() }),
  actors: ["user", "machine"],
  errors: ["forbidden", "not_found"],
});

export const TURN_COMMANDS = [
  startTurn,
  checkpointTurn,
  finishTurn,
  stopTurn,
  holdSessionInputs,
  interruptTurns,
] as const;
