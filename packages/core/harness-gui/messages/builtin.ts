import type { HarnessGuiAdapter } from "../../../protocol/acp/mod.ts";
import { type HarnessClient, harnessClient } from "./client.ts";
import { loopback } from "./endpoint.ts";
import { type ServeDeps, serveHarness } from "./serve.ts";

// 내장 adapter를 메시지 계약으로 감싼다. 같은 process에서 두 끝을 곧바로 이어 plugin harness와 같은 길을 탄다.
// `spawn`·`clock`·`ids`는 메시지에 실리지 않는 core의 값이다: 호출이 올 때마다 그 호출의 값을 harness 쪽에 건넨다.
// 두 끝이 같은 turn 안에서 이어져 있어 `serveHarness`가 그 호출의 값을 읽는 때까지 다른 호출이 끼지 않는다.
export function builtinGuiAdapter(
  harness: string,
  adapter: HarnessGuiAdapter,
): HarnessClient {
  const { core, harness: peer } = loopback();
  let current: Partial<ServeDeps> = {};
  const live = <K extends keyof ServeDeps>(key: K): ServeDeps[K] => {
    const value = current[key];
    if (value === undefined) throw new Error(`no call has handed over ${key}`);
    return value;
  };
  serveHarness(harness, adapter, peer, {
    get spawn() {
      return live("spawn");
    },
    get clock() {
      return live("clock");
    },
    get ids() {
      return live("ids");
    },
  });
  const client = harnessClient(core, {
    harness,
    handoff: adapter.handoff,
    catalog_scope: adapter.catalogScope,
    capabilities: {
      sessions: adapter.capabilities?.sessions === true,
      ...(adapter.capabilities?.sessionActions
        ? { session_actions: true }
        : {}),
      rewind_preview: adapter.capabilities?.rewindPreview === true,
      mention_items: adapter.capabilities?.mentionItems === true,
    },
  });
  return {
    ...client,
    fetchCatalog(options) {
      current = { spawn: options.spawn };
      return client.fetchCatalog(options);
    },
    start(options) {
      current = {
        spawn: options.spawn,
        clock: options.clock,
        ids: options.ids,
      };
      return client.start(options);
    },
  };
}
