import type { PluginFailure } from "../../protocol/plugins/mod.ts";
import type { PluginBackends, StartMode } from "./backends.ts";
import type { PluginBundles } from "./bundle.ts";
import { PLUGIN_COPIES_FOLDER, pruneCopies } from "./copies.ts";
import type { PluginFs } from "./fs.ts";
import type { PluginHost } from "./host.ts";

// 켜진(`on`) plugin만 싣는다: ui를 묶고 backend를 띄운다. 켜지지 않았으면 backend를 멈춘다.
// 목록이 바뀔 때마다 `reconcile`이 모든 plugin을 이 규칙에 맞춘다. 같은 일을 겹쳐 하지 않게 한 줄로 이어 돌린다.
// 승인 사본(`copies.ts`)은 켜진 plugin의 지금 hash 것 하나만 둔다: hash가 바뀌거나 꺼지거나 폴더가 사라지면 옛 사본을 지운다.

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
  dataRoot: string;
  fs: PluginFs;
}): PluginLifecycle {
  const seen = new Set<string>();
  let chain: Promise<unknown> = Promise.resolve();
  const serial = <T>(run: () => Promise<T>): Promise<T> => {
    const next = chain.then(run, run);
    chain = next.catch(() => undefined);
    return next;
  };

  const prune = (plugin: string, keep: string | null) =>
    pruneCopies({ dataRoot: deps.dataRoot, plugin, keep, fs: deps.fs });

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
      await prune(plugin, null);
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
      await prune(plugin, null);
      return { bundle, backend: "none" };
    }
    if (source.backend === null || entry.sha256 === null) {
      await deps.backends.stop(plugin);
      await prune(plugin, entry.sha256);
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
    await prune(plugin, entry.sha256);
    return { bundle, backend };
  }

  return {
    apply: (plugin, mode = "ensure") => serial(() => applyNow(plugin, mode)),
    reconcile: () =>
      serial(async () => {
        const ids = new Set([
          ...seen,
          ...deps.host
            .entries()
            .filter((entry) => entry.owner.kind === "machine")
            .map((entry) => entry.id),
        ]);
        for (const id of ids) await applyNow(id, "ensure");
        // core가 꺼진 사이 폴더가 사라진 plugin의 사본도 지운다.
        const copied = await deps.fs.list(
          `${deps.dataRoot}/${PLUGIN_COPIES_FOLDER}`,
        );
        for (const folder of copied ?? []) {
          if (!ids.has(folder.name)) await prune(folder.name, null);
        }
      }),
    stopAll: () =>
      serial(async () => {
        await deps.backends.stopAll();
      }),
  };
}
