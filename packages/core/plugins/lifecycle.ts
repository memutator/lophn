import type { PluginFailure } from "../../protocol/plugins/mod.ts";
import type { PluginBackends, StartMode } from "./backends.ts";
import type { PluginBundles } from "./bundle.ts";
import type { PluginHost } from "./host.ts";

// 켜진(`on`) plugin만 싣는다: ui를 묶고 backend를 띄운다. 켜지지 않았으면 backend를 멈춘다.
// 목록이 바뀔 때마다 `reconcile`이 모든 plugin을 이 규칙에 맞춘다. 같은 일을 겹쳐 하지 않게 한 줄로 이어 돌린다.

export type ApplyResult = {
  bundle: "ok" | "none" | PluginFailure;
  backend: "started" | "none" | PluginFailure;
};

export type PluginLifecycle = {
  apply(plugin: string, mode?: StartMode): Promise<ApplyResult>;
  reconcile(): Promise<void>;
  stopAll(): Promise<void>;
};

export function createPluginLifecycle(deps: {
  host: PluginHost;
  bundles: PluginBundles;
  backends: PluginBackends;
}): PluginLifecycle {
  const seen = new Set<string>();
  let chain: Promise<unknown> = Promise.resolve();
  const serial = <T>(run: () => Promise<T>): Promise<T> => {
    const next = chain.then(run, run);
    chain = next.catch(() => undefined);
    return next;
  };

  async function applyNow(
    plugin: string,
    mode: StartMode,
  ): Promise<ApplyResult> {
    seen.add(plugin);
    const stopped: ApplyResult = { bundle: "none", backend: "none" };
    const on = () => {
      const entry = deps.host.entry(plugin);
      return entry?.state === "on" ? entry : undefined;
    };
    if (on() === undefined) {
      await deps.backends.stop(plugin);
      return stopped;
    }
    const built = await deps.bundles.get(plugin);
    const bundle: ApplyResult["bundle"] =
      built === "none" ? "none" : "js" in built ? "ok" : built;
    // 묶는 사이 file이 바뀌었으면 plugin은 `changed`가 되어 있다.
    const entry = on();
    const source = deps.host.source(plugin);
    if (entry === undefined || source === undefined) {
      await deps.backends.stop(plugin);
      return { bundle, backend: "none" };
    }
    if (source.backend === null || entry.sha256 === null) {
      await deps.backends.stop(plugin);
      return { bundle, backend: "none" };
    }
    const backend = await deps.backends.start(
      plugin,
      {
        dir: source.dir,
        entry: source.backend,
        sha256: entry.sha256,
        contract: entry.contract,
      },
      mode,
    );
    return { bundle, backend };
  }

  return {
    apply: (plugin, mode = "ensure") => serial(() => applyNow(plugin, mode)),
    reconcile: () =>
      serial(async () => {
        const ids = new Set([
          ...seen,
          ...deps.host.entries().map((entry) => entry.id),
        ]);
        for (const id of ids) await applyNow(id, "ensure");
      }),
    stopAll: () =>
      serial(async () => {
        await deps.backends.stopAll();
      }),
  };
}
