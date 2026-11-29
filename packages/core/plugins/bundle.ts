import type { Result } from "../../base/mod.ts";
import type { PluginFailure } from "../../protocol/plugins/mod.ts";
import { hashPluginFolder } from "./folder.ts";
import type { PluginFs } from "./fs.ts";
import type { PluginHost } from "./host.ts";
import type { FailureRecordInput } from "./records.ts";

// ui 묶음이다. 묶는 것은 자식 process(`ui-build.ts`)이고 이 module은 그것을 부르는 port와 묶기 앞뒤의 hash 확인을 가진다.
// 묶는 사이 agent가 file을 고쳐 승인하지 않은 code가 창에 서지 않게, 묶기 앞과 뒤에 폴더 hash를 다시 재서 승인한 hash와 견준다(둔 묶음을 줄 때도 앞에서 잰다).
// 다르면 그 묶음을 버리고 plugin을 다시 읽는다(`changed`가 된다). 묶음은 메모리에 `(plugin, sha256)`로 둔다.

export type Bundle = { js: string; css: string | null };

// `ui-build.ts`를 띄우는 port다. test는 가짜를 끼운다.
export type UiBuilder = (input: {
  dir: string;
  ui: string;
}) => Promise<Result<Bundle, string>>;

export type PluginBundles = {
  // 켜진 plugin의 지금 hash의 묶음이다. ui가 없거나 켜지지 않았으면 "none"이다.
  get(plugin: string): Promise<Bundle | "none" | PluginFailure>;
};

export function createPluginBundles(deps: {
  host: Pick<PluginHost, "entry" | "source" | "rescan">;
  fs: PluginFs;
  build: UiBuilder;
  failures: { record(input: FailureRecordInput): Promise<PluginFailure> };
}): PluginBundles {
  const cache = new Map<string, { sha256: string; bundle: Bundle }>();
  const running = new Map<string, Promise<Bundle | "none" | PluginFailure>>();

  const failed = (plugin: string, sha256: string, message: string) =>
    deps.failures.record({
      plugin,
      place: "bundle",
      code: "bundle_failed",
      message,
      plugin_sha256: sha256,
    });
  // 승인한 뒤 file이 바뀌었다. 묶음(만든 것이든 둔 것이든)을 버리고 plugin을 다시 읽는다: `changed`가 된다.
  const changed = async (plugin: string, sha256: string) => {
    cache.delete(plugin);
    const failure = await failed(
      plugin,
      sha256,
      "plugin files changed since they were approved; the bundle was dropped",
    );
    await deps.host.rescan(plugin);
    return failure;
  };
  const intact = async (dir: string, sha256: string) =>
    (await hashPluginFolder(dir, deps.fs)).sha256 === sha256;

  async function make(
    plugin: string,
    sha256: string,
    dir: string,
    ui: string,
  ): Promise<Bundle | PluginFailure> {
    const built = await deps.build({ dir, ui });
    if (!built.ok) return await failed(plugin, sha256, built.error);
    if (!(await intact(dir, sha256))) return await changed(plugin, sha256);
    cache.set(plugin, { sha256, bundle: built.value });
    return built.value;
  }

  return {
    async get(plugin) {
      const entry = deps.host.entry(plugin);
      const source = deps.host.source(plugin);
      if (
        entry?.state !== "on" ||
        entry.sha256 === null ||
        source?.ui == null
      ) {
        return "none";
      }
      // 둔 묶음을 줄 때도 지금 폴더가 승인한 hash와 같은지 본다.
      if (!(await intact(source.dir, entry.sha256))) {
        return await changed(plugin, entry.sha256);
      }
      const cached = cache.get(plugin);
      if (cached?.sha256 === entry.sha256) return cached.bundle;
      const key = `${plugin}:${entry.sha256}`;
      const ongoing = running.get(key);
      if (ongoing !== undefined) return await ongoing;
      const sha256 = entry.sha256;
      const started = make(plugin, sha256, source.dir, source.ui).finally(() =>
        running.delete(key),
      );
      running.set(key, started);
      return await started;
    },
  };
}
