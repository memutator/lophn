// 방언 하나를 `HarnessGuiAdapter`로 만든다. Antigravity와 plugin의 ACP harness(선언만의 것, backend가 방언을 준 것)가 같은 함수를 쓴다.
// 대화를 한 번에 한 쪽 process만 쥐는 restart harness이고 catalog는 전역 설정을 따른다(`global`). TUI를 끄는 것은 PTY에 Ctrl+C를 친다.

import type { Result } from "../../../base/result.ts";
import type {
  AcpTerminal,
  HarnessGuiAdapter,
} from "../../../protocol/acp/mod.ts";
import type { AcpDialect } from "./dialect.ts";
import { fetchAcpCatalog, startAcpDialectSession } from "./index.ts";

export type AcpHarnessIo = {
  // 사람의 home. catalog가 작업 폴더 없이 session을 열 때 쓴다.
  home: string;
  // 이미지 첨부를 읽는다.
  readFile(path: string): Promise<Uint8Array>;
  requestTimeoutMs?: number;
  stopTimeouts?: { cancelMs?: number; closeMs?: number; exitMs?: number };
};

export type AcpHarness = HarnessGuiAdapter & { catalogScope: "global" };

export function createAcpHarness(options: {
  dialect: AcpDialect;
  io: AcpHarnessIo;
}): AcpHarness {
  const { dialect, io } = options;
  return {
    handoff: "restart",
    catalogScope: "global",
    capabilities: { sessions: true },
    fetchCatalog(call) {
      return fetchAcpCatalog({
        dialect,
        home: io.home,
        ...(call.cwd === undefined ? {} : { cwd: call.cwd }),
        spawn: call.spawn,
        signal: call.signal,
      });
    },
    start({ cwd, resume, args, carry, launch, session, spawn, clock, ids }) {
      return startAcpDialectSession({
        dialect,
        cwd,
        ...(resume === undefined ? {} : { resume }),
        ...(args === undefined ? {} : { args }),
        ...(carry === undefined ? {} : { carry }),
        ...(launch === undefined ? {} : { launch }),
        session,
        spawn,
        clock,
        ids,
        readFile: io.readFile,
        ...(io.requestTimeoutMs === undefined
          ? {}
          : { requestTimeoutMs: io.requestTimeoutMs }),
        ...(io.stopTimeouts === undefined
          ? {}
          : { stopTimeouts: io.stopTimeouts }),
      });
    },
    // TUI는 Ctrl+C를 두 번 눌러야 끝나는 것이 많다(첫 번은 입력을 지우거나 도는 일을 멈추고 안내만 낸다). foreground가 끝난 뒤에야
    // resolve해서 한 대화를 두 process가 같이 쥐지 않는다.
    exitTui(terminal: AcpTerminal) {
      return new Promise<Result<void>>((resolve) => {
        let presses = 0;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const deadline = setTimeout(
          () =>
            finish({
              ok: false,
              error: {
                code: "unavailable",
                message: `${dialect.label} did not exit after Ctrl+C.`,
              },
            }),
          5000,
        );
        const off = terminal.onForegroundExit(() =>
          finish({ ok: true, value: undefined }),
        );
        function finish(result: Result<void>) {
          clearTimeout(timer);
          clearTimeout(deadline);
          off();
          resolve(result);
        }
        function press() {
          if (terminal.state() === "shell") {
            return finish({ ok: true, value: undefined });
          }
          if (presses >= 4) return;
          presses += 1;
          terminal.type("\x03");
          timer = setTimeout(press, 400);
        }
        press();
      });
    },
  };
}
