// harness가 turn을 실패로 끝냈을 때 ACP `turn_ended.error`. lophn 안의 오류(`internal`)가 아니라 harness가 알린 실패라 원인을 같이 싣는다.
// 원인이 없으면 화면이 code만 보고 "lophn internal error"라고 말한다.
import { redactCredentials } from "../../base/telemetry/log.ts";
import {
  failureOfHarnessReport,
  type TurnFailure,
  type TurnFailureClass,
} from "../../protocol/lophn-agent/turn-failure.ts";

export type HarnessTurnError = {
  code: "unavailable";
  message: string;
  failure: TurnFailure;
};

export type HarnessCause = {
  source: "provider" | "harness" | "transport";
  class: TurnFailureClass;
  code: string | null;
  http_status: number | null;
};

const RUNTIME: HarnessCause = {
  source: "harness",
  class: "runtime",
  code: null,
  http_status: null,
};

export function harnessTurnError(
  message: string,
  cause: HarnessCause = RUNTIME,
): HarnessTurnError {
  const text = redactCredentials(message);
  return {
    code: "unavailable",
    message: text,
    failure: failureOfHarnessReport(
      cause,
      text
        .replace(/\s*\n\s*/g, " ")
        .trim()
        .slice(0, 300),
    ),
  };
}

// adapter가 turn을 닫을 때 받는 오류. lophn 안의 오류는 `failure` 없이 `internal`이다.
export type TurnEndError = {
  code: string;
  message: string;
  failure?: TurnFailure;
};
