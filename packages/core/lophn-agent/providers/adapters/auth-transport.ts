// 인증 transport(secret 전송 부착). adapter의 이
// 파일만 secret 전송 부착을 machine credential으로 부른다.
// API key 값은 transport callback 메모리에서만 산다. 결과·오류·log·turn loop·
// ModelCall blob에는 값이나 header가 남지 않는다.

import { err, ok, type Result } from "../../../../base/mod.ts";
import type { SecretFileSendInput } from "../../../../protocol/secrets/mod.ts";

export type SecretAttachLike = {
  send(
    input: SecretFileSendInput,
    // 값은 callback 인자로만 넘긴다. 결과에는 전송 여부뿐이다.
    transmit: (
      value: Uint8Array | string,
    ) => Promise<Result<{ sent: boolean }>>,
    // refresh: 요청이 401을 받아 token을 새로 받아 달라는 것이다.
    options?: { refresh?: boolean },
  ): Promise<Result<{ sent: boolean }>>;
};

// invoice가 아니다. protocol이 명시하는 인증 header 종류다.
export type AuthKind = "api_key" | "bearer";

export type TransportSendDecision =
  | {
      readonly kind: "send";
      readonly url?: string;
      readonly headers?: Record<string, string>;
      readonly body?: string;
    }
  | {
      readonly kind: "abort";
      readonly reason: string;
    };

export type TransportRequest = {
  // endpoint는 API base다. adapter가 표의 path를 붙인다.
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string;
  // 사람 취소와 시도 기한이다. 전송과 body 읽기를 함께 끊는다.
  signal?: AbortSignal;
  // 인증 준비·401 토큰 갱신 등 비동기 대기가 끝난 직후 최종 송신 바로 앞에서
  // 원본 창 본문 사용 가능 여부를 확정한다. 무공유 요청은 undefined다.
  prepareSend?: () => Promise<TransportSendDecision>;
};

// 인증 부착·401 갱신 뒤 실제 wire 송신 직전 경계에서 prepareSend를 평가한다.
// 호출이 throw하거나 abort를 돌려주면 송신하지 않고 fail closed로 중단한다.
export async function resolveTransportBeforeSend(
  request: TransportRequest,
): Promise<Result<TransportRequest>> {
  if (request.prepareSend === undefined) return ok(request);
  let decision: TransportSendDecision;
  try {
    decision = await request.prepareSend();
  } catch {
    return err({
      code: "unavailable",
      message: "pre-send verification failed",
      details: { transport: "aborted_before_send" },
    });
  }
  if (decision.kind === "abort") {
    return err({
      code: "unavailable",
      message: decision.reason,
      details: {
        transport: request.signal?.aborted ? "aborted" : "aborted_before_send",
      },
    });
  }
  const headers =
    decision.headers === undefined
      ? { ...request.headers }
      : { ...request.headers, ...decision.headers };
  return ok({
    ...request,
    url: decision.url ?? request.url,
    headers,
    body: decision.body ?? request.body,
    prepareSend: undefined,
  });
}

// 응답 body는 둘 중 하나다. 성공 SSE는 stream으로 흘려 parser가 읽고, 그 밖의
// 응답(오류·JSON batch)은 크기 상한 안에서 한 덩어리 json 문자열로 읽는다.
// 두 길은 동시에 쓰지 않는다.
export type TransportResponse = {
  status: number;
  headers: Headers;
  // SSE body 전체. 크기 상한과 frame 파싱은 parser가 맡는다.
  stream: ReadableStream<Uint8Array> | null;
  // stream이 아닌 응답의 상한 안 본문. 분류에 쓰고 보존하지 않는다.
  json: string | null;
};

export type Transport = (
  request: TransportRequest,
) => Promise<Result<TransportResponse>>;

export type AuthTransport = {
  // 인증 header를 붙여 실제 전송을 부른다. credential 부착 지점은 이 send 하나다.
  send(request: TransportRequest): Promise<Result<TransportResponse>>;
};

export function createAuthTransport(options: {
  attach: SecretAttachLike;
  transport: Transport;
  // context는 caller 주장을 믿지 않는다. supervisor가 주입하고 attach가 재검사한다.
  context: SecretFileSendInput["context"];
  // secret 이름과 목적지. core가 같은 이름의 provider endpoint origin과 대조한다.
  use: SecretFileSendInput["use"];
  // 전송 기준 operation. 허용 목적지와 판이 다르면 fail closed다.
  operation: string;
  headerName: string;
  kind: AuthKind;
}): AuthTransport {
  return {
    async send(request) {
      const first = await sendOnce(request, false);
      // 만료 5분 전에만 갱신하므로 요청 중에 만료되면 401을 받는다. token을 새로 받아 한 번만 다시 보낸다. 갱신할 수
      // 없으면(API key, 거절) 첫 401을 그대로 돌려준다. 401은 stream이 없고 본문을 이미 읽었다.
      if (!first.ok || first.value.status !== 401) return first;
      const second = await sendOnce(request, true);
      if (!second.ok) {
        if (
          second.error.details?.transport === "aborted" ||
          second.error.details?.transport === "aborted_before_send"
        ) {
          return second;
        }
        return first;
      }
      return second;
    },
  };

  async function sendOnce(
    request: TransportRequest,
    refresh: boolean,
  ): Promise<Result<TransportResponse>> {
    let response: TransportResponse | undefined;
    const transmit = async (
      value: Uint8Array | string,
    ): Promise<Result<{ sent: boolean }>> => {
      // 인증 준비(최초 또는 401 갱신)가 끝난 직후 최종 송신 경계에서 원본 창 본문 허용 여부를 확정한다.
      const resolved = await resolveTransportBeforeSend(request);
      if (!resolved.ok) return resolved;
      // header 값은 이 callback 메모리에서만 산다(Pi식 attach 밖 반출 없음).
      const headers = { ...resolved.value.headers };
      headers[options.headerName] = kindValue(options.kind, value);
      const sent = await options.transport({ ...resolved.value, headers });
      if (!sent.ok) return sent;
      response = sent.value;
      return ok({ sent: true });
    };
    const input: SecretFileSendInput = {
      context: options.context,
      use: options.use,
      operation: options.operation,
      // body는 전송 근거다. header 값과 credential 값은 여기 없다.
      body: { url: request.url, method: request.method },
    };
    const sent = await options.attach.send(
      input,
      transmit,
      refresh ? { refresh: true } : undefined,
    );
    // 전송 실패·허용 거절은 그대로. 오류에 header 값·credential 값은 없다.
    if (!sent.ok) return sent;
    if (response === undefined) {
      // transmit이 부르지 않았다는 것은 attach가 잘못 응답한 것이다.
      return err({ code: "internal", message: "전송 응답이 없다" });
    }
    return ok(response);
  }
}

function kindValue(kind: AuthKind, value: Uint8Array | string): string {
  const text =
    typeof value === "string" ? value : new TextDecoder().decode(value);
  if (kind === "bearer") return `Bearer ${text}`;
  return text;
}
