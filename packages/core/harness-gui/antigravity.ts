// Antigravity(`agy`) adapter. `createAcpHarness`(plugin의 ACP harness도 쓰는 같은 함수)에 `AntigravityDialect`를 끼운 것이다.

import { access, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import type {
  HarnessCatalogResult,
  HarnessLaunchConfig,
} from "../../protocol/acp/mod.ts";
import { createAcpHarness } from "./acp-client/harness.ts";
import {
  createAntigravityDialect,
  type ReactiveWakeupTimers,
} from "./acp-client/index.ts";
import type { HarnessGuiAdapter } from "./adapter.ts";

export type { HarnessCatalogResult, HarnessLaunchConfig };

export type AntigravityAdapter = HarnessGuiAdapter & {
  catalogScope: "global";
};

/** adapter가 파일 시스템에 닿는 길. 이미지 첨부를 읽고 agy 대화 file이 있는지만 본다. 쓰는 길은 없다. test가 바꾼다. */
export type AntigravityIo = {
  /** 사람의 home. `<home>/.gemini/antigravity-cli/conversations/<id>.db`가 대화 하나다. */
  home: string;
  readFile(path: string): Promise<Uint8Array>;
  exists(path: string): Promise<boolean>;
  /** Optional timing overrides for fast deterministic tests. */
  loadReplayQuietPeriodMs?: number;
  childPollIntervalMs?: number;
  reactiveTimers?: Partial<ReactiveWakeupTimers>;
  requestTimeoutMs?: number;
  stopTimeouts?: { cancelMs?: number; closeMs?: number; exitMs?: number };
};

const SKIP_PERMISSIONS = "--dangerously-skip-permissions";

export function createAntigravityAdapter(
  io: AntigravityIo,
): AntigravityAdapter {
  const adapter = createAcpHarness({
    dialect: createAntigravityDialect({
      home: io.home,
      exists: io.exists,
      ...(io.loadReplayQuietPeriodMs === undefined
        ? {}
        : { loadReplayQuietPeriodMs: io.loadReplayQuietPeriodMs }),
      ...(io.childPollIntervalMs === undefined
        ? {}
        : { childPollIntervalMs: io.childPollIntervalMs }),
      ...(io.reactiveTimers === undefined
        ? {}
        : { reactiveTimers: io.reactiveTimers }),
    }),
    io: {
      home: io.home,
      readFile: io.readFile,
      ...(io.requestTimeoutMs === undefined
        ? {}
        : { requestTimeoutMs: io.requestTimeoutMs }),
      ...(io.stopTimeouts === undefined
        ? {}
        : { stopTimeouts: io.stopTimeouts }),
    },
  });
  return {
    ...adapter,
    // 사람이 없는 실행은 물을 곳이 없다. agy는 거절 한 번에 turn 전체를 버리므로 처음부터 묻지 않게 띄운다.
    // flag는 띄우는 process에만 얹는다. carry와 TUI 명령으로 옮겨 가 사람이 여는 탭까지 묻지 않게 되지 않도록.
    start: (options) =>
      adapter.start(
        options.terminal !== null
          ? options
          : {
              ...options,
              spawn: (command, args, spawnOptions) =>
                options.spawn(
                  command,
                  args[0] === "acp" && !args.includes(SKIP_PERMISSIONS)
                    ? [...args, SKIP_PERMISSIONS]
                    : args,
                  spawnOptions,
                ),
            },
      ),
  };
}

export const antigravityAdapter = createAntigravityAdapter({
  home: homedir(),
  readFile,
  exists: (path) =>
    access(path).then(
      () => true,
      () => false,
    ),
});
