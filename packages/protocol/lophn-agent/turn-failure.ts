// 실패한 turn의 원인 하나와 session의 마지막 종료 결과다(roadmap `session-activity.md` "실패 결과"). run-loop와 harness가 같은 모양으로
// 확정하고 ledger(turn 행, session 기록), `TurnEnded`, snapshot, 대화, 부모 call의 실패 글이 이 값을 읽는다. raw payload, stderr 전체,
// credential은 담지 않는다.
import { z } from "zod";
import { idSchema } from "../base/ids.ts";
import { atSchema } from "../base/values.ts";
import type { ModelOutcome } from "./model-call-values.ts";

// 누가 실패를 일으켰나. transport는 응답을 받기 전의 연결 실패다.
export const TURN_FAILURE_SOURCES = [
  "provider",
  "harness",
  "transport",
  "lophn",
] as const;

// 다음 조치가 같은 실패끼리 묶은 공통 분류다. 화면 문구는 이 값으로 고른다.
export const TURN_FAILURE_CLASSES = [
  // 구독·계정의 사용량 한도. 한도가 풀리거나 다른 계정으로 바꿔야 한다.
  "usage_limit",
  // 짧은 시간의 요청 수 제한. 잠시 뒤 다시 하면 된다.
  "rate_limit",
  // 로그인·key가 거절됐다.
  "sign_in",
  "model_unavailable",
  "context_limit",
  // provider가 요청을 받아들이지 않았다(잘못된 요청, 거부).
  "rejected",
  // 응답을 끝까지 읽지 못했다(stream 한도, 잘린 응답).
  "response",
  "connection",
  // harness process가 실행 중에 끝났거나 harness가 turn을 실패로 끝냈다.
  "runtime",
  // model·계정·plugin 설정 때문에 시작하지 못했다.
  "configuration",
  "internal",
  "unknown",
] as const;

export type TurnFailureClass = (typeof TURN_FAILURE_CLASSES)[number];

const fields = {
  source: z.enum(TURN_FAILURE_SOURCES),
  class: z.enum(TURN_FAILURE_CLASSES),
  // 관측한 원본 code(`usage_limit_reached`, `stream_line_limit`). 받지 못했으면 null이다.
  code: z
    .string()
    .regex(/^[A-Za-z0-9_.:-]{1,80}$/)
    .nullable(),
  http_status: z.number().int().min(100).max(599).nullable(),
  // 사람과 agent가 읽는 한 줄. 화면은 `class`로 자기 말의 문구를 고른다.
  message: z.string().min(1).max(500),
};
export const turnFailureSchema = z.strictObject(fields);
export const turnFailureOutputSchema = z.object(fields);
export type TurnFailure = z.infer<typeof turnFailureSchema>;

// session 기록의 마지막 종료 결과. 사람이 탭에서 친 turn(ledger turn 행이 없다)도 든다. 대화 이력은 CLI가 가진다.
const lastTurnFields = {
  turn: idSchema("trn").nullable(),
  outcome: z.enum(["completed", "failed", "interrupted"]),
  at: atSchema,
  failure: turnFailureOutputSchema.nullable(),
};
export const sessionLastTurnSchema = z.strictObject({
  ...lastTurnFields,
  failure: turnFailureSchema.nullable(),
});
export const sessionLastTurnOutputSchema = z.object(lastTurnFields);
export type SessionLastTurn = z.infer<typeof sessionLastTurnSchema>;

const CLASS_TEXT: Record<TurnFailureClass, string> = {
  usage_limit: "The account's usage limit is reached",
  rate_limit: "The provider is rate limiting requests",
  sign_in: "The provider rejected the sign-in or key",
  model_unavailable: "The model is not available",
  context_limit: "The conversation is too long for the model",
  rejected: "The provider rejected the request",
  response: "The model's response could not be read to the end",
  connection: "The connection to the provider failed",
  runtime: "The coding agent stopped the turn",
  configuration: "The turn could not start with the current settings",
  internal: "lophn hit an internal error",
  unknown: "The turn failed",
};

// 원인의 한 줄. code와 HTTP status가 있으면 뒤에 붙인다.
export function failureLine(
  failure: Pick<TurnFailure, "class" | "code" | "http_status">,
  detail?: string,
): string {
  const facts = [
    ...(failure.code === null ? [] : [failure.code]),
    ...(failure.http_status === null ? [] : [`HTTP ${failure.http_status}`]),
  ];
  const head = `${CLASS_TEXT[failure.class]}${facts.length === 0 ? "" : ` (${facts.join(", ")})`}`;
  const line =
    detail === undefined || detail.trim() === ""
      ? head
      : `${head}: ${detail.trim()}`;
  return line.length > 500 ? `${line.slice(0, 499)}…` : line;
}

function failure(
  source: TurnFailure["source"],
  klass: TurnFailureClass,
  code: string | null,
  http_status: number | null,
  detail?: string,
): TurnFailure {
  const safe =
    code !== null && /^[A-Za-z0-9_.:-]{1,80}$/.test(code) ? code : null;
  const status =
    http_status !== null && http_status >= 100 && http_status <= 599
      ? http_status
      : null;
  return {
    source,
    class: klass,
    code: safe,
    http_status: status,
    message: failureLine(
      { class: klass, code: safe, http_status: status },
      detail,
    ),
  };
}

const CONNECTION_PATHS: ReadonlySet<string> = new Set([
  "connection_failed",
  "idle_timeout",
  "stream_read_error",
  "stream_eof_pending_frame",
  "stream_eof_without_completion",
]);

// model 호출 하나의 결과에서 원인을 읽는다. 실패나 잘린 응답이 아니면 null이다. lophn이 둔 stream 한도로 잘렸으면 HTTP가 200이어도
// lophn의 응답 처리 실패다.
export function failureOfModelOutcome(
  outcome: ModelOutcome,
): TurnFailure | null {
  const path = outcome.evidence?.verdict_path ?? null;
  const status = outcome.http_status;
  if (outcome.kind === "partial") {
    if (path !== null && path.endsWith("_limit")) {
      return failure("lophn", "response", path, status);
    }
    return failure(
      "provider",
      "response",
      outcome.finish_reason ?? path,
      status,
    );
  }
  if (outcome.kind !== "failed") return null;
  const code = outcome.provider_code ?? path ?? outcome.code;
  if (path !== null && CONNECTION_PATHS.has(path)) {
    return failure("transport", "connection", path, status);
  }
  switch (outcome.code) {
    case "credential_unavailable":
      return failure(
        "provider",
        status === 402 || status === 429
          ? "usage_limit"
          : status === 401 || status === 403
            ? "sign_in"
            : "configuration",
        code,
        status,
      );
    case "temporary":
      return failure(
        "provider",
        status === 429 ? "rate_limit" : "unknown",
        code,
        status,
      );
    case "model_unavailable":
      return failure("provider", "model_unavailable", code, status);
    case "context_exceeded":
      return failure("provider", "context_limit", code, status);
    case "invalid_request":
    case "image_rejected":
    case "refused":
      return failure("provider", "rejected", code, status);
    default:
      return failure("provider", "unknown", code, status);
  }
}

// harness가 turn을 실패로 끝낸 오류(ACP `turn_ended.error`). harness가 원인을 이미 줬으면 그대로다. 글은 harness가 준 것이다.
export function failureOfHarness(error: {
  code: string;
  message: string;
  failure?: TurnFailure | undefined;
}): TurnFailure {
  if (error.failure !== undefined) return error.failure;
  return failure(
    "harness",
    "runtime",
    error.code,
    null,
    error.message.slice(0, 300),
  );
}

// harness adapter가 harness의 오류에서 고른 원인. 분류할 근거가 없으면 `harness`·`runtime`이다.
export function failureOfHarnessReport(
  cause: {
    source: "provider" | "harness" | "transport";
    class: TurnFailureClass;
    code: string | null;
    http_status: number | null;
  },
  detail: string,
): TurnFailure {
  return failure(
    cause.source,
    cause.class,
    cause.code,
    cause.http_status,
    detail,
  );
}

// lophn 안에서 생긴 실패. `class`는 부르는 쪽이 안다.
export function failureOfLophn(
  klass: TurnFailureClass,
  code: string | null,
  detail?: string,
): TurnFailure {
  return failure("lophn", klass, code, null, detail);
}
