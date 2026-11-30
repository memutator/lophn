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

export function createAntigravityAdapter(
  io: AntigravityIo,
): AntigravityAdapter {
  return createAcpHarness({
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
