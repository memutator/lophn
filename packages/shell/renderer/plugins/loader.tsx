// 켜진 plugin의 ui 입구 module을 창에 싣고 registry에 올린다. plugin 하나만 바꿔 끼운다: `ui.url`(hash가 든 주소)이 바뀐 plugin만
// 다시 import하고 `replacePlugin`으로 그 plugin의 등록만 갈아 끼운다. 주소가 같으면(설정만 바뀌었으면) 등록은 그대로고 설정 값만 바뀐다.
// 격리는 없다: plugin code는 창의 realm에서 shell과 함께 돈다. 믿은 plugin만 오른다(core가 `state: "on"`으로 가린다).
import * as React from "react";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
} from "react";
import * as jsxRuntime from "react/jsx-runtime";
import type { Clock } from "../../../base/mod.ts";
import { appCallTool } from "../../../protocol/apps/calls/call.ts";
import {
  type AppContribution,
  type Contribution,
  type FailureCode,
  failureKind,
  PLUGIN_UI_HOST_GLOBAL,
  type PluginEntry,
  type PluginId,
  type PluginUiHost,
  pluginsList,
  type SlotName,
  type SlotRegistration,
  valuePlaceSlot,
} from "../../../protocol/plugins/mod.ts";
import { MENTION_SOURCE_SLOT } from "../conversation/mentions/source.ts";
import type { CoreSource } from "../desktop/connection/connection.ts";
import {
  readRoute,
  readsOf,
  useFollowedRead,
} from "../desktop/connection/core-read.ts";
import {
  APP_CONVERTERS,
  type AppConverter,
  type AppConverterContext,
  CONVERTERS,
  type ConverterContext,
} from "./converters.ts";
import {
  reportFailure,
  reportRegistrations,
  reportRendered,
  startPluginReports,
} from "./report.ts";
import { useSlotSessionMetadata } from "./session-metadata.ts";
import { setPluginSettings } from "./settings.ts";
import { useSlotRegistry } from "./slot.tsx";

// plugin의 ui module은 `react`를 따로 묶지 않고 이것을 읽는다(hook이 shell tree에서 돌게).
(globalThis as Record<string, unknown>)[PLUGIN_UI_HOST_GLOBAL] = {
  react: React,
  jsxRuntime,
  pluginUi: Object.freeze({ useSlotSessionMetadata }),
} satisfies PluginUiHost;

// 실은 module. `pluginExport`가 읽는다. 창 하나에 하나인 module 값이다(window-slots.ts의 `windowSlots`와 같은 까닭).
const modules = new Map<PluginId, Record<string, unknown>>();

/** 실은 plugin의 ui module의 named export. 실리지 않았거나 없으면 undefined다. */
export function pluginExport(plugin: PluginId, name: string): unknown {
  return modules.get(plugin)?.[name];
}

// "켜진 plugin을 모두 실었다". 목록을 처음 읽었거나 읽기가 실패했고, 싣는 중인 plugin이 없을 때 true다.
// 저장한 선택(고른 보기, 고른 viewer)이 사라졌다고 정하기 전에 기다릴 때 쓴다: 창을 띄운 직후에는 아직 싣지 않은 plugin의 등록이 없다.
let listRead = false;
const loading = new Set<string>();
const loadedListeners = new Set<() => void>();
// 목록의 마지막 읽기에서 본 plugin마다의 entry. 믿지 않거나 바뀐 plugin은 등록이 없어 탭이 이유를 보인다.
const entries = new Map<PluginId, PluginEntry>();

const setListRead = (value: boolean) => {
  listRead = value;
  notifyLoaded();
};
const notifyLoaded = () => {
  for (const listener of [...loadedListeners]) listener();
};

export function pluginsLoaded(): boolean {
  return listRead && loading.size === 0;
}

function subscribeLoaded(listener: () => void): () => void {
  loadedListeners.add(listener);
  return () => {
    loadedListeners.delete(listener);
  };
}

/** 목록에서 본 그 plugin의 entry. 아직 읽지 않았거나 없는 plugin이면 undefined다. */
export function usePluginEntry(plugin: string): PluginEntry | undefined {
  return useSyncExternalStore(subscribeLoaded, () =>
    entries.get(plugin as PluginId),
  );
}

export function usePluginsLoaded(): boolean {
  return useSyncExternalStore(subscribeLoaded, pluginsLoaded);
}

const WATCHED = [...readsOf(pluginsList, {}), "settings" as const];

// place가 slot 이름이다. component 말고는 기여 종류가 자리를 정한다.
const KIND_SLOT: Partial<
  Record<Contribution["kind"] | AppContribution["kind"], SlotName>
> = {
  sidebar_panel: "shell.sidebar_panel",
  tab_kind: "shell.tab_kind",
  command: "shell.command",
  file_viewer: "shell.file_viewer",
  sidebar_view: "shell.sidebar_view",
  tray: "shell.tray",
  attachment_source: MENTION_SOURCE_SLOT,
};

function failureOf(
  entry: PluginEntry,
  code: FailureCode,
  place: string,
  contribution: string | null,
  thrown: unknown,
) {
  return {
    kind: failureKind(code, { builtin: false, pluginOff: false }),
    plugin: entry.owner.kind === "machine" ? entry.id : null,
    app: entry.owner.kind === "app" ? entry.owner.app : null,
    contribution,
    place,
    code,
    message: thrown instanceof Error ? thrown.message : String(thrown),
    trace: thrown instanceof Error ? (thrown.stack ?? null) : null,
    plugin_sha256: entry.sha256,
    contract_version: entry.contract,
  };
}

const cssUrl = (jsUrl: string) => jsUrl.replace(/ui\.js$/, "ui.css");

function exportOf(module: Record<string, unknown>, name: string): unknown {
  const value = module[name];
  if (
    typeof value !== "function" &&
    (typeof value !== "object" || value === null)
  ) {
    throw new Error(`ui module has no export named ${name}`);
  }
  return value;
}

interface Loaded {
  // ui가 있으면 `ui.url`, ui 없이 `attachment_source`만 있으면 `no-ui:<sha256>`.
  key: string;
  core: CoreSource;
  link: HTMLLinkElement | null;
}

const hasAttachmentSource = (entry: PluginEntry): boolean =>
  entry.contributes.some(
    (contribution) => contribution.kind === "attachment_source",
  );

/**
 * 창이 켜진 plugin의 ui를 싣는다. 화면은 그리지 않는다. 창 범위의 core 하나가 있는 곳에 한 번 둔다.
 * report(실패·console·등록 상태)도 여기서 시작한다.
 */
export function PluginLoader({
  core,
  window: windowId,
  clock,
  appOnly = false,
}: {
  core: CoreSource;
  window: string;
  clock: Clock;
  appOnly?: boolean;
}) {
  const registry = useSlotRegistry();
  const { loaded: read } = useFollowedRead(
    (source) => readRoute(source, pluginsList, {}),
    WATCHED,
    "plugins-list",
  );
  const current = useRef(new Map<PluginId, Loaded>());
  const apps = useRef(new Map<string, string>());

  useEffect(
    () => startPluginReports({ core, window: windowId, clock }),
    [core, windowId, clock],
  );

  // 등록 상태(`on`/`fallback`)가 바뀔 때마다 창의 전체 목록을 올린다.
  useEffect(() => {
    let last = "";
    return registry.subscribe(() => {
      const list = [...current.current.keys()].flatMap((plugin) =>
        registry.states(plugin).map((one) => ({ ...one, plugin })),
      );
      const text = JSON.stringify(list);
      if (text === last) return;
      last = text;
      reportRegistrations(list);
    });
  }, [registry]);

  useLayoutEffect(() => {
    if (read.state === "loading") return;
    if (read.state === "failed") {
      setListRead(true);
      return;
    }
    const listed = read.value.plugins;
    entries.clear();
    for (const entry of listed) entries.set(entry.id, entry);
    setPluginSettings(
      Object.fromEntries(listed.map((entry) => [entry.id, entry.settings])),
    );
    const appEntries = listed.filter(
      (entry) => entry.owner.kind === "app" && entry.state === "on",
    );
    const appIds = new Set(appEntries.map((entry) => entry.id));
    for (const id of apps.current.keys()) {
      if (appIds.has(id)) continue;
      registry.replacePlugin(id, []);
      apps.current.delete(id);
    }
    for (const entry of appEntries) {
      if (entry.owner.kind !== "app") continue;
      const { app, release } = entry.owner;
      const signature = JSON.stringify([
        release,
        entry.name,
        entry.contributes,
      ]);
      if (apps.current.get(app) === signature) continue;
      apps.current.set(app, signature);
      const ctx: AppConverterContext = {
        app,
        core,
        release,
        name: entry.name,
        async callApp(command, input) {
          const called = await readRoute(core, appCallTool, {
            target: { mode: "live", app, release },
            kind: "command",
            name: command,
            input,
            caller: { kind: "person", view_session: windowId },
          });
          if (!called.ok || called.value.outcome.status !== "succeeded") {
            throw new Error(`app command ${command} is unavailable`);
          }
        },
      };
      const registrations: SlotRegistration[] = [];
      for (const contribution of entry.contributes as AppContribution[]) {
        const convert = APP_CONVERTERS[contribution.kind] as AppConverter<
          AppContribution["kind"]
        >;
        try {
          registrations.push(...convert(contribution, ctx));
        } catch (thrown) {
          reportFailure(
            failureOf(
              entry,
              "declaration_invalid",
              contribution.kind === "value"
                ? valuePlaceSlot(contribution.place)
                : (KIND_SLOT[contribution.kind] ?? contribution.kind),
              contribution.id,
              thrown,
            ),
          );
        }
      }
      registry.replacePlugin(app, registrations);
    }
    const wanted = new Map<PluginId, PluginEntry>();
    for (const entry of listed) {
      if (
        !appOnly &&
        entry.owner.kind === "machine" &&
        entry.state === "on" &&
        (entry.ui !== null || hasAttachmentSource(entry))
      ) {
        wanted.set(entry.id, entry);
      }
    }
    for (const [plugin, one] of current.current) {
      if (wanted.has(plugin)) continue;
      registry.replacePlugin(plugin, []);
      one.link?.remove();
      modules.delete(plugin);
      current.current.delete(plugin);
    }
    for (const entry of wanted.values()) {
      const key =
        entry.ui !== null ? entry.ui.url : `no-ui:${entry.sha256 ?? ""}`;
      const before = current.current.get(entry.id);
      if (before?.key === key && before.core === core) continue;
      const mine: Loaded = { key, core, link: before?.link ?? null };
      current.current.set(entry.id, mine);
      if (entry.ui === null) {
        mine.link?.remove();
        mine.link = null;
        modules.delete(entry.id);
        registerAttachmentSources(entry);
        continue;
      }
      const token = `${entry.id}@${key}`;
      loading.add(token);
      void load(entry as PluginEntry & { ui: { url: string } }, mine).finally(
        () => {
          loading.delete(token);
          notifyLoaded();
        },
      );
    }
    setListRead(true);

    // ui 입구가 없는 켜진 plugin도 `attachment_source` 기여는 module을 싣지 않고 등록한다.
    function registerAttachmentSources(entry: PluginEntry) {
      const registrations: SlotRegistration[] = [];
      const sha256 = entry.sha256 ?? "";
      let ok = true;
      const convert = CONVERTERS.attachment_source;
      for (const contribution of entry.contributes as Contribution[]) {
        if (
          contribution.kind !== "attachment_source" ||
          convert === undefined
        ) {
          continue;
        }
        try {
          registrations.push(
            ...convert(contribution, {
              plugin: entry.id,
              name: entry.name,
              sha256,
              core,
              exportOf: () => {
                throw new Error("plugin has no ui entry");
              },
            }),
          );
        } catch (thrown) {
          ok = false;
          reportFailure(
            failureOf(
              entry,
              "declaration_invalid",
              MENTION_SOURCE_SLOT,
              contribution.id,
              thrown,
            ),
          );
        }
      }
      registry.replacePlugin(entry.id, registrations);
      done(entry, ok);
    }

    async function load(
      entry: PluginEntry & { ui: { url: string } },
      mine: Loaded,
    ) {
      // 다시 읽은 목록이 이 plugin을 바꾸거나 내렸으면 이 결과는 버린다.
      const stale = () => current.current.get(entry.id) !== mine;
      let ok = true;
      let module: Record<string, unknown>;
      try {
        module = (await import(/* @vite-ignore */ entry.ui.url)) as Record<
          string,
          unknown
        >;
      } catch (thrown) {
        if (stale()) return;
        registry.replacePlugin(entry.id, []);
        modules.delete(entry.id);
        reportFailure(
          failureOf(entry, "bundle_failed", "bundle", null, thrown),
        );
        done(entry, false);
        return;
      }
      if (stale()) return;
      modules.set(entry.id, module);
      mine.link?.remove();
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = cssUrl(entry.ui.url);
      // ui.css가 없는 plugin도 있다.
      link.onerror = () => link.remove();
      document.head.append(link);
      mine.link = link;

      const registrations: SlotRegistration[] = [];
      const sha256 = entry.sha256 ?? "";
      for (const contribution of entry.contributes as Contribution[]) {
        const convert = CONVERTERS[contribution.kind] as
          | ((
              contribution: Contribution,
              ctx: ConverterContext,
            ) => SlotRegistration[])
          | undefined;
        if (convert === undefined) continue;
        try {
          registrations.push(
            ...convert(contribution, {
              plugin: entry.id,
              name: entry.name,
              sha256,
              core,
              exportOf: (name) => exportOf(module, name),
            }),
          );
        } catch (thrown) {
          ok = false;
          reportFailure(
            failureOf(
              entry,
              "declaration_invalid",
              contribution.kind === "component"
                ? contribution.slot
                : (KIND_SLOT[contribution.kind] ?? contribution.kind),
              contribution.id,
              thrown,
            ),
          );
        }
      }
      registry.replacePlugin(entry.id, registrations);
      done(entry, ok);
    }

    // 갈아 끼운 뒤 다음 frame까지 이 plugin의 등록이 하나도 넘어지지 않았으면 그렸다고 본다.
    function done(entry: PluginEntry, ok: boolean) {
      requestAnimationFrame(() => {
        if (entry.sha256 === null) return;
        reportRendered({
          plugin: entry.id,
          sha256: entry.sha256,
          ok:
            ok && registry.states(entry.id).every((one) => one.state === "on"),
        });
      });
    }
  }, [read, registry, core, windowId, appOnly]);

  // 이 loader가 내려가면 실은 것을 모두 내린다.
  useEffect(() => {
    const loadedNow = current.current;
    const appRegistrations = apps.current;
    return () => {
      for (const [plugin, one] of loadedNow) {
        registry.replacePlugin(plugin, []);
        one.link?.remove();
        modules.delete(plugin);
      }
      loadedNow.clear();
      for (const app of appRegistrations.keys())
        registry.replacePlugin(app, []);
      appRegistrations.clear();
    };
  }, [registry]);

  return null;
}
