import {
  harnessAccountSignIn,
  harnessAccountSignInCancel,
  harnessAccountSignInCode,
  harnessAccountSignInState,
  harnessAccountSync,
} from "../../protocol/coding-agent/harness-accounts.ts";
import type { ReaderRegistration } from "../storage/ledger/mod.ts";
import {
  createHarnessAccountCommands,
  createHarnessAccountReads,
} from "./commands.ts";

// 표는 worktrees wiring의 schema step(낸 step 목록의 끝)이 만든다. 로그인은 CLI process를 띄우므로 core 조립의 memory handler다.
export function createLedgerRegistration() {
  const commands = createHarnessAccountCommands();
  const reads = createHarnessAccountReads();
  return {
    commands: [
      commands.use,
      commands.rename,
      commands.renameDefault,
      commands.record,
      commands.remove,
    ],
    reads: [reads.list],
    memoryRoutes: [
      harnessAccountSignIn,
      harnessAccountSignInState,
      harnessAccountSignInCode,
      harnessAccountSignInCancel,
      harnessAccountSync,
    ],
  };
}

export function createReaderRegistration(): ReaderRegistration {
  const reads = createHarnessAccountReads();
  return { reads: [reads.list], ports: new Map<unknown, unknown>() };
}
