import type { Clock } from "../../base/mod.ts";
import {
  type AppContribution,
  appContributionSchema,
  type Contribution,
  effectiveSettings,
  type Issue,
  type PluginEntry,
  type PluginFailure,
  type PluginTrustEntry,
  pluginUiUrl,
} from "../../protocol/plugins/mod.ts";
import {
  type Discovered,
  discoverPlugin,
  discoverPlugins,
  readPluginFolder,
} from "./folder.ts";
import type { PluginFs } from "./fs.ts";
import type { FailureRecordInput } from "./records.ts";

// 기계가 가진 plugin의 목록이다. 폴더 발견, 믿음(`plugins.trust`), 끔(`plugins.off`), 설정 값으로 한 줄(`PluginEntry`)씩 만들어 메모리에 둔다.
// 폴더를 지켜보지 않는다. 다시 읽는 때는 `rescan`뿐이다: core가 뜰 때, `plugins/reload`·`trust`·`untrust`·`set_enabled`, 설정 `plugins.*`가 바뀔 때.
// 상태 한 줄의 앞뒤: off > invalid > untrusted > changed > on.

export type PluginSource = {
  dir: string;
  bundled?: boolean;
  // 선언이 적은 입구(폴더 안 상대 경로)다.
  ui: string | null;
  backend: string | null;
  issues: Issue[];
};

export type AppPluginSource = {
  app: string;
  release: string;
  name: string;
  description: string;
  contributes: readonly unknown[];
};

export function appEntryOf(source: AppPluginSource, at: string) {
  const contributes: AppContribution[] = [];
  const issues: string[] = [];
  const seen = new Set<string>();
  source.contributes.forEach((raw, index) => {
    const parsed = appContributionSchema.safeParse(raw);
    const path = `contributes.${index}`;
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const field = issue.path.length ? `.${issue.path.join(".")}` : "";
        issues.push(`${path}${field}: ${issue.message}`);
      }
      return;
    }
    // 옮긴 sidebar·tray는 옛 화면 key를 공유한다. 같은 종류에 두 번 설 때만 버린다.
    const key = `${parsed.data.kind}:${parsed.data.id}`;
    if (seen.has(key)) {
      issues.push(`${path}.id: duplicate contribution id`);
    } else {
      seen.add(key);
      contributes.push(parsed.data);
    }
  });
  return {
    id: source.app,
    owner: { kind: "app", app: source.app, release: source.release },
    name: source.name,
    description: source.description,
    enabled: true,
    state: contributes.length > 0 ? "on" : "invalid",
    contract: null,
    sha256: null,
    trusted_sha256: null,
    ui: null,
    contributes,
    settings: {},
    problem:
      issues.length === 0
        ? null
        : {
            kind: "contract",
            code: "declaration_invalid",
            message: issues.join("; "),
            at,
          },
  } as const satisfies PluginEntry;
}

export type PluginHost = {
  // 켜진(`on`) plugin이다. 기여는 선언 검사를 지난 것이다.
  list(): PluginEntry[];
  // 꺼졌거나 믿지 않거나 틀린 것까지 모두다.
  entries(): PluginEntry[];
  entry(plugin: string): PluginEntry | undefined;
  source(plugin: string): PluginSource | undefined;
  appValueContribution(
    app: string,
    id: string,
  ):
    | {
        release: string;
        contribution: Extract<AppContribution, { kind: "value" }>;
      }
    | undefined;
  rescanApps(): Promise<void>;
  contributionOf(plugin: string, id: string): Contribution | undefined;
  // 목록이 바뀌었다. 돌려준 함수로 푼다.
  subscribe(listener: () => void): () => void;
  // id를 주면 그 plugin만 다시 읽고(새 폴더도 된다) 없으면 전부다.
  rescan(plugin?: string): Promise<void>;
  // 폴더는 다시 읽지 않고 한 줄들만 다시 만든다(새 실패가 problem이 될 때). 바뀌었으면 `StateChanged plugins`만 낸다.
  refresh(): void;
  // 목록이 그대로여도 `StateChanged plugins`를 낸다(backend 상태가 바뀔 때).
  notify(): void;
};

export type HostDeps = {
  dataRoot: string;
  /** 설치본에 포함된 plugin의 id와 경로. 데이터 폴더에서는 이 id의 code를 가져오지 않는다. */
  bundled?: ReadonlyMap<string, string>;
  fs: PluginFs;
  clock: Clock;
  apps(): Promise<readonly AppPluginSource[]>;
  trust(): readonly PluginTrustEntry[];
  off(): readonly string[];
  // `plugin-settings/<id>.json`의 저장된 값이다.
  storedSettings(plugin: string): Promise<Record<string, unknown>>;
  failures: {
    record(input: FailureRecordInput): Promise<PluginFailure>;
    latest(plugin: string, sha256: string | null): PluginFailure | null;
  };
  // `StateChanged plugins`다.
  publish(): void;
};

export function createPluginHost(deps: HostDeps): PluginHost {
  const found = new Map<string, Discovered>();
  const stored = new Map<string, Record<string, unknown>>();
  let entries = new Map<string, PluginEntry>();
  let apps = new Map<string, ReturnType<typeof appEntryOf>>();
  const listeners = new Set<() => void>();
  // 틀린 선언의 실패는 hash(와 글)마다 한 번만 적는다. 다시 읽을 때마다 적으면 file이 같은 줄로 찬다.
  const reported = new Set<string>();
  let chain: Promise<unknown> = Promise.resolve();

  function build(one: Discovered): PluginEntry {
    const bundled = deps.bundled?.has(one.id) === true;
    const trusted = bundled
      ? undefined
      : deps.trust().find((entry) => entry.plugin === one.id);
    const enabled = !deps.off().includes(one.id);
    const state: PluginEntry["state"] = !enabled
      ? "off"
      : one.problem !== null
        ? "invalid"
        : bundled
          ? "on"
          : trusted === undefined
            ? "untrusted"
            : trusted.sha256 !== one.sha256
              ? "changed"
              : "on";
    const decl = one.declaration;
    const rawFailure = deps.failures.latest(one.id, one.sha256);
    // 지금 lophn이 선언과 contract를 정상으로 읽었으면 이전 판의 declaration·contract 실패 기록은 문제로 보이지 않는다.
    const failure =
      rawFailure !== null &&
      one.problem === null &&
      (rawFailure.code === "contract_version" ||
        rawFailure.code === "declaration_invalid")
        ? null
        : rawFailure;
    const contributes = decl?.contributes ?? [];
    return {
      id: one.id,
      owner: { kind: "machine" },
      name: decl?.name ?? one.id,
      description: decl?.description ?? null,
      contract: one.contract,
      enabled,
      ...(bundled ? { bundled: true } : {}),
      state,
      sha256: one.sha256,
      trusted_sha256: trusted?.sha256 ?? null,
      ui:
        state === "on" && decl?.ui !== undefined && one.sha256 !== null
          ? { url: pluginUiUrl(one.id, one.sha256, "ui.js") }
          : null,
      contributes,
      settings: effectiveSettings(contributes, stored.get(one.id) ?? {}),
      problem:
        failure === null
          ? null
          : {
              kind: failure.kind,
              code: failure.code,
              message: failure.message,
              at: failure.at,
            },
    };
  }

  function rebuild(): boolean {
    const next = new Map<string, PluginEntry>();
    for (const one of [...found.values()].sort((a, b) =>
      a.id < b.id ? -1 : 1,
    )) {
      next.set(one.id, build(one));
    }
    const changed =
      JSON.stringify([...next.values()]) !==
      JSON.stringify([...entries.values()]);
    entries = next;
    return changed;
  }

  async function reportInvalid(ones: readonly Discovered[]): Promise<void> {
    for (const one of ones) {
      if (one.problem === null) continue;
      const message = one.issues
        .map((issue) =>
          issue.path === "" ? issue.message : `${issue.path}: ${issue.message}`,
        )
        .join("; ");
      const key = `${one.id}\0${one.sha256}\0${message}`;
      if (reported.has(key)) continue;
      reported.add(key);
      await deps.failures.record({
        plugin: one.id,
        place: "declaration",
        code: one.problem,
        message,
        plugin_sha256: one.sha256,
        contract_version: one.contract,
      });
    }
  }

  async function run(plugin: string | undefined): Promise<void> {
    let touched: Discovered[];
    if (plugin === undefined) {
      touched = await discoverPlugins(deps.dataRoot, deps.fs, deps.bundled);
      for (const [id, dir] of deps.bundled ?? []) {
        const one = await readPluginFolder(dir, id, deps.fs);
        if (one !== null) touched.push(one);
      }
      found.clear();
      stored.clear();
    } else {
      const dir = deps.bundled?.get(plugin);
      const one =
        dir === undefined
          ? await discoverPlugin(deps.dataRoot, plugin, deps.fs)
          : await readPluginFolder(dir, plugin, deps.fs);
      touched = one === null ? [] : [one];
      found.delete(plugin);
      stored.delete(plugin);
    }
    for (const one of touched) {
      found.set(one.id, one);
      stored.set(one.id, await deps.storedSettings(one.id));
    }
    await reportInvalid(touched);
    if (rebuild()) {
      deps.publish();
      for (const listener of [...listeners]) listener();
    }
  }

  function serial(run: () => Promise<void>): Promise<void> {
    const next = chain.then(run);
    chain = next.catch(() => undefined);
    return next;
  }

  async function scanApps(): Promise<void> {
    const sources = await deps.apps();
    const next = new Map(
      sources
        .toSorted((a, b) => a.app.localeCompare(b.app))
        .map((source) => {
          const entry = appEntryOf(source, deps.clock.now());
          const before = apps.get(source.app);
          if (before?.problem && entry.problem !== null) {
            const { at } = before.problem;
            const stable = { ...entry, problem: { ...entry.problem, at } };
            if (JSON.stringify(stable) === JSON.stringify(before)) {
              return [source.app, before] as const;
            }
          }
          return [source.app, entry] as const;
        }),
    );
    if (
      JSON.stringify([...next.values()]) === JSON.stringify([...apps.values()])
    )
      return;
    apps = next;
    for (const listener of [...listeners]) listener();
    deps.publish();
  }

  const all = () => [...entries.values(), ...apps.values()];
  return {
    list: () => all().filter((e) => e.state === "on"),
    entries: all,
    entry: (plugin) => entries.get(plugin) ?? apps.get(plugin),
    appValueContribution(app, id) {
      const entry = apps.get(app);
      const contribution = entry?.contributes.find(
        (one): one is Extract<AppContribution, { kind: "value" }> =>
          one.kind === "value" && one.id === id,
      );
      return entry && contribution
        ? { release: entry.owner.release, contribution }
        : undefined;
    },
    rescanApps: () => serial(scanApps),
    source(plugin) {
      const one = found.get(plugin);
      return one === undefined
        ? undefined
        : {
            dir: one.dir,
            ...(deps.bundled?.has(plugin) ? { bundled: true } : {}),
            ui: one.declaration?.ui ?? null,
            backend: one.declaration?.backend ?? null,
            issues: one.issues,
          };
    },
    contributionOf: (plugin, id) =>
      found.get(plugin)?.declaration?.contributes.find((c) => c.id === id),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    rescan: (plugin) => serial(() => run(plugin)),
    refresh() {
      if (rebuild()) deps.publish();
    },
    notify() {
      deps.publish();
    },
  };
}
