import { coordinatorStart } from "../../protocol/coordinator/mod.ts";
import type { ReaderRegistration } from "../storage/ledger/mod.ts";
import { recordCommand, runsRead } from "./ledger.ts";

type LedgerRegistration = {
  commands?: readonly unknown[];
  reads?: readonly unknown[];
  // StartCoordinatorRun은 ledger를 직접 쓰지 않는다. handler는 core 조립이 붙인다.
  memoryRoutes?: readonly unknown[];
};

// service.ts를 import하지 않는다. Worker가 이 file을 싣는다. 표의 schema step은 낸 step 목록의 끝(WIRINGS 맨 뒤 wiring)에 있다.
export function createLedgerRegistration(
  _environment?: unknown,
): LedgerRegistration {
  return {
    commands: [recordCommand],
    reads: [runsRead(() => null)],
    memoryRoutes: [coordinatorStart],
  };
}

export function createReaderRegistration(
  answer: Parameters<typeof runsRead>[0],
): ReaderRegistration {
  return { reads: [runsRead(answer)], ports: new Map<unknown, unknown>() };
}
