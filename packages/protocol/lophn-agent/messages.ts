import { z } from "zod";
import { defineCommand, defineRead } from "../base/route.ts";
import { idSchema } from "../base/ids.ts";
import { seqSchema, sha256Schema } from "../base/values.ts";
import { withReadCommon } from "../base/envelope.ts";
import { contentBlocksSchema } from "./content-block.ts";
import {
  messageContentInputSchema,
  messageContentSchema,
  userContentBlocksSchema,
} from "./message-content.ts";

const commandErrors = [
  "invalid_input",
  "unauthorized",
  "forbidden",
  "not_found",
  "conflict",
  "unavailable",
] as const;
// agent의 답을 그 session의 기록에 남긴다. 받은 message와 같은 봉투로 쓴다: 보낸 쪽은 그 session
// 자신(`from: agent`)이고 `turn`은 답한 turn이다. 도는 turn의 session만 받는다.
const recordMessageInputSchema = z.strictObject({
  id: idSchema("msg"),
  session: idSchema("ses"),
  turn: idSchema("trn"),
  // agent는 글·앱 카드, machine은 글·reasoning을 낸다(owner가 자격으로 고른다).
  content: messageContentInputSchema,
});
export const recordMessage = defineCommand({
  resource: "messages",
  method: "record",
  name: "RecordMessage",
  changes: [],
  input: recordMessageInputSchema,
  output: z.object({ message: idSchema("msg"), state_seq: seqSchema }),
  actors: ["agent", "machine"],
  errors: commandErrors,
});
// 확정 메시지 하나의 본문. 허용된 읽는 쪽(사람, 그 assignment의 agent, machine)만
// 읽고, 범위 밖 메시지는 없는 메시지와 똑같이 not_found다. 본문 blob은 core가 읽고
// hash를 확인한 뒤 값으로 돌려준다.
export const messageBodyInputSchema = z.strictObject({
  message: idSchema("msg"),
});
const messageBodyOutputSchema = withReadCommon(
  z.object({
    message: idSchema("msg"),
    session: idSchema("ses"),
    body: sha256Schema,
    size_bytes: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    content: messageContentSchema,
  }),
);
export const messageBody = defineRead({
  resource: "messages",
  method: "body",
  name: "ReadMessageBody",
  input: messageBodyInputSchema,
  output: messageBodyOutputSchema,
  actors: ["user", "agent", "machine"],
  errors: commandErrors.filter((code) => code !== "conflict"),
});

// 아직 turn이 가져가지 않은 사람 메시지의 본문을 바꾼다. 본문 값은 보낸 때와 같은 길로
// redaction과 blob 준비를 거쳐 command가 같은 transaction에서 새 영구 참조를 등록한다.
export const editQueuedMessage = defineCommand({
  resource: "messages",
  method: "edit_queued",
  name: "EditQueuedMessage",
  changes: [],
  input: z.strictObject({
    session: idSchema("ses"),
    message: idSchema("msg"),
    content: userContentBlocksSchema,
  }),
  output: z.strictObject({
    message: idSchema("msg"),
    // redaction을 거친 block. 부르는 쪽(wiring)이 queue의 본문도 같은 값으로 바꾼다.
    content: contentBlocksSchema,
  }),
  compare: z.strictObject({}),
  actors: ["machine"],
  errors: commandErrors,
});

// 사람 메시지의 대기 순서를 옮기거나, 지정한 running turn의 steer로 승격한다.
export const moveQueuedMessage = defineCommand({
  resource: "messages",
  method: "move_queued",
  name: "MoveQueuedMessage",
  changes: [],
  input: z.discriminatedUnion("direction", [
    z.strictObject({
      session: idSchema("ses"),
      message: idSchema("msg"),
      direction: z.enum(["up", "down"]),
    }),
    z.strictObject({
      session: idSchema("ses"),
      message: idSchema("msg"),
      direction: z.literal("steer"),
      turn: idSchema("trn"),
    }),
  ]),
  output: z.strictObject({ message: idSchema("msg") }),
  compare: z.strictObject({}),
  actors: ["machine"],
  errors: commandErrors,
});

export const MESSAGE_ROUTES = [
  recordMessage,
  messageBody,
  editQueuedMessage,
  moveQueuedMessage,
] as const;

// owner는 링크 존재·같은 session/assignment/turn·최초 반영 transaction·blob
// 영구 참조 등록·authenticated actor·보존 request의 사람 선택·idempotency를 검사한다.
// redaction과 blob 준비는 core가 command 앞에서 한다.
