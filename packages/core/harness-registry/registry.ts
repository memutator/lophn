// harness 등록: 터미널 탭이 알아보고 hook을 놓고 신호를 읽는 harness의 단 하나의 목록이다. 내장 25개와 켜진 plugin의 `harness` 기여가
// 같은 자리에 선다(`plugin.<plugin>.<기여 id>`). 승인 안 됨·바뀜·꺼짐·계약 판이 다른 plugin의 harness는 서지 않는다: hook 설치는 사람의
// harness 설정 file을 쓰는 일이라 승인한 선언만 쓴다.
import { join } from "node:path";
import {
  HARNESS_ADAPTERS,
  HARNESS_RUNTIMES,
  type HarnessAdapter,
  runtimeOfHarness,
} from "../../protocol/coding-agent/harness-adapter.ts";
import type { HarnessId } from "../../protocol/coding-agent/harness-id.ts";
import type { PluginFailures } from "../plugins/records.ts";
import type { PluginHost } from "../plugins/host.ts";
import type { HarnessGuiAdapter } from "../harness-gui/adapter.ts";
import { pathOutsideHome } from "./paths.ts";

// plugin의 icon은 `<img>`가 그리는 data URL로 싣는다. 이보다 크면 싣지 않는다.
export const HARNESS_ICON_MAX_BYTES = 32 * 1024;

// plugin harness가 쓸 수 있는 hook 형식이다. 나머지(toml_block·yaml_hooks·script_dir·plugin_file)는 설치 code가 내장 harness 하나에
// 맞춰 표시와 본문을 고정해 둔 것이라 plugin harness가 쓰면 다른 harness와 겹치거나 맞지 않는 file을 쓴다.
const PLUGIN_HOOK_FORMATS = ["json", "jsonc", "managed_json"] as const;

export type HarnessEntry = {
  // 내장 id(`claude`) 또는 `plugin.<plugin>.<기여 id>`.
  id: HarnessId;
  label: string;
  owner:
    | { kind: "builtin" }
    | { kind: "plugin"; plugin: string; sha256: string };
  // plugin의 icon SVG를 `data:image/svg+xml;base64,…`로 담았다. 내장은 null이다(창의 vendor icon).
  icon_svg: string | null;
  // id·label을 채운 터미널 칸.
  terminal: HarnessAdapter;
  // 내장 다섯은 `builtinGui`의 것이고 plugin은 `attachGui`가 붙인다.
  gui: HarnessGuiAdapter | null;
  // agent 정의의 runtime 이름. 내장은 `claude-code` 등, plugin은 `runtime: true`이고 gui가 있을 때 id다.
  runtime: string | null;
};

export type HarnessRegistry = {
  list(): readonly HarnessEntry[];
  entry(id: string): HarnessEntry | null;
  byRuntime(runtime: string): HarnessEntry | null;
  subscribe(listener: () => void): () => void;
  // plugin의 adapter를 붙이고 뗀다. 내장 id와 GUI를 선언하지 않은 harness에는 아무 일도 하지 않는다.
  attachGui(id: string, adapter: HarnessGuiAdapter | null): void;
};

export type HarnessRegistryDeps = {
  builtinGui: Readonly<Record<string, HarnessGuiAdapter>>;
  // plugin wiring이 아직 서지 않았거나 없으면 null이다. 등록이 먼저 서므로 처음 쓸 때 읽고 그 뒤로 지켜본다.
  plugins(): Pick<PluginHost, "list" | "source" | "subscribe"> | null;
  failures(): Pick<PluginFailures, "record"> | null;
  // plugin 폴더 안 file이다. 없으면 던진다.
  readFile(path: string): Uint8Array;
};

type Built = { entry: HarnessEntry; declaresGui: boolean };

export function createHarnessRegistry(
  deps: HarnessRegistryDeps,
): HarnessRegistry {
  const listeners = new Set<() => void>();
  const attached = new Map<string, HarnessGuiAdapter>();
  // 같은 plugin·hash·기여·글의 실패는 한 번만 적는다. 다시 지을 때마다 적으면 file이 같은 줄로 찬다.
  const reported = new Set<string>();
  let host: ReturnType<HarnessRegistryDeps["plugins"]> = null;

  const builtin: HarnessEntry[] = Object.values(HARNESS_ADAPTERS).map(
    (adapter) => {
      const runtime = runtimeOfHarness(adapter.id);
      return {
        id: adapter.id,
        label: adapter.label,
        owner: { kind: "builtin" },
        icon_svg: null,
        terminal: adapter,
        gui: deps.builtinGui[adapter.id] ?? null,
        runtime: (HARNESS_RUNTIMES as readonly string[]).includes(runtime)
          ? runtime
          : null,
      };
    },
  );

  function refuse(
    plugin: string,
    sha256: string,
    contribution: string,
    message: string,
  ): void {
    const key = `${plugin}\0${sha256}\0${contribution}\0${message}`;
    if (reported.has(key)) return;
    reported.add(key);
    void deps
      .failures()
      ?.record({
        plugin,
        contribution,
        place: `harness:${contribution}`,
        code: "declaration_invalid",
        message,
        plugin_sha256: sha256,
      })
      .catch(() => undefined);
  }

  function iconOf(
    plugin: string,
    sha256: string,
    contribution: string,
    icon: string | undefined,
  ): string | null {
    const dir = host?.source(plugin)?.dir;
    if (icon === undefined || dir === undefined) return null;
    try {
      const bytes = deps.readFile(join(dir, icon));
      if (bytes.length > HARNESS_ICON_MAX_BYTES) {
        refuse(plugin, sha256, contribution, "icon is larger than 32 KiB");
        return null;
      }
      return `data:image/svg+xml;base64,${Buffer.from(bytes).toString("base64")}`;
    } catch {
      refuse(plugin, sha256, contribution, `icon ${icon} cannot be read`);
      return null;
    }
  }

  function fromPlugins(): Built[] {
    const out: Built[] = [];
    for (const plugin of host?.list() ?? []) {
      // 승인한 선언만 쓴다. 승인 안 됨·바뀜·꺼짐·틀린 plugin의 harness는 감지·hook 설치·신호 어디에도 쓰이지 않는다.
      if (plugin.state !== "on" || plugin.owner.kind !== "machine") continue;
      if (plugin.sha256 === null) continue;
      for (const c of plugin.contributes) {
        if (c.kind !== "harness") continue;
        const id = `plugin.${plugin.id}.${c.id}`;
        const sha256 = plugin.sha256;
        const outside = pathOutsideHome(c.terminal);
        if (outside !== null) {
          refuse(
            plugin.id,
            sha256,
            c.id,
            `${outside} is not a relative path inside the home folder`,
          );
          continue;
        }
        const format = c.terminal.hook?.format;
        if (
          format !== undefined &&
          !(PLUGIN_HOOK_FORMATS as readonly string[]).includes(format)
        ) {
          refuse(
            plugin.id,
            sha256,
            c.id,
            `hook format ${format} is only for built-in harnesses`,
          );
          continue;
        }
        // `lophn hook`은 core를 부르지 않는 CLI process라 plugin 표를 모른다. stdout은 쓰지 않는다.
        if (Object.keys(c.terminal.stdout).length > 0) {
          refuse(
            plugin.id,
            sha256,
            c.id,
            "stdout is not used for plugin harnesses",
          );
        }
        const declaresGui = c.gui !== null;
        out.push({
          declaresGui,
          entry: {
            id,
            label: c.label,
            owner: { kind: "plugin", plugin: plugin.id, sha256 },
            icon_svg: iconOf(plugin.id, sha256, c.id, c.icon),
            terminal: { id, label: c.label, ...c.terminal, stdout: {} },
            gui: null,
            runtime: c.runtime && declaresGui ? id : null,
          },
        });
      }
    }
    return out;
  }

  let plugged: Built[] = [];
  let entries: HarnessEntry[] = builtin;

  // gui는 붙인 adapter를 따라 바뀌므로 목록은 지을 때마다 합친다.
  function compose(): HarnessEntry[] {
    return [
      ...builtin,
      ...plugged.map(({ entry, declaresGui }) => {
        const gui = declaresGui ? (attached.get(entry.id) ?? null) : null;
        return {
          ...entry,
          gui,
          runtime:
            entry.runtime !== null && gui === null ? null : entry.runtime,
        };
      }),
    ];
  }

  function notify(): void {
    for (const listener of [...listeners]) listener();
  }

  function rebuild(): void {
    plugged = fromPlugins();
    for (const id of [...attached.keys()]) {
      if (!plugged.some(({ entry }) => entry.id === id)) attached.delete(id);
    }
    const next = compose();
    const changed =
      JSON.stringify(next.map(({ gui, ...rest }) => [rest, gui !== null])) !==
      JSON.stringify(entries.map(({ gui, ...rest }) => [rest, gui !== null]));
    entries = next;
    if (changed) notify();
  }

  // plugin host가 서면 한 번 지켜보기 시작한다.
  function connect(): void {
    if (host !== null) return;
    host = deps.plugins();
    if (host === null) return;
    host.subscribe(rebuild);
    rebuild();
  }

  return {
    list() {
      connect();
      return entries;
    },
    entry(id) {
      connect();
      return entries.find((one) => one.id === id) ?? null;
    },
    byRuntime(runtime) {
      connect();
      return entries.find((one) => one.runtime === runtime) ?? null;
    },
    subscribe(listener) {
      connect();
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    attachGui(id, adapter) {
      connect();
      if (
        !plugged.some(
          ({ entry, declaresGui }) => entry.id === id && declaresGui,
        )
      ) {
        return;
      }
      if (adapter === null) attached.delete(id);
      else attached.set(id, adapter);
      entries = compose();
      notify();
    },
  };
}
