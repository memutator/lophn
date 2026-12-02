import type { z } from "zod";
import { type Clock, compareVersions } from "../../base/mod.ts";
import {
  type Contribution,
  type FailureCode,
  type FailureKind,
  failureKind,
  PLUGIN_CONTRACT_VERSION,
  PLUGIN_FAILURE_MESSAGE_MAX,
  PLUGIN_LOG_TEXT_MAX,
  type PluginFailure,
  type PluginLogLine,
  pluginFailureSchema,
  pluginLogLineSchema,
  valuePlaceSlot,
} from "../../protocol/plugins/mod.ts";
import type { PluginFs } from "./fs.ts";

// plugin의 실패와 log의 file이다(`<data root>/logs/plugins/<id>.failures.jsonl`, `<id>.jsonl`).
// 앱 log(`protocol/apps/app-log.ts`)와 같은 꼴이다: 줄마다 JSON 하나, 넘으면 `.1`로 돌리고(앞 `.1`은 버린다), 읽을 때는 `.1`, 본 file 순이다.
// 쓰기 전에 제품 redactor로 가린다. file에는 가린 글만 간다.

export const PLUGIN_RECORD_FILE_MAX_BYTES = 2 * 1024 * 1024;
const TRACE_MAX = 8000;
const RING = 50;
const READ_DEFAULT = 200;

const LOG_FOLDER = "logs/plugins";

export type FailureRecordInput = {
  plugin: string | null;
  app?: string | null;
  contribution?: string | null;
  // 없으면 기여 종류로 정한다(`failurePlace`). 이름을 한 곳에서 정해야 같은 실패가 같은 꼴로 남는다.
  place?: string;
  code: FailureCode;
  message: string;
  trace?: string | null;
  kind?: FailureKind;
  // 없으면(undefined) 그 plugin의 지금 값이다. null은 값이 없다는 뜻이다.
  plugin_sha256?: string | null;
  contract_version?: string | null;
  window?: string | null;
};

export type FailureQuery = {
  plugin?: string;
  since?: string;
  limit?: number;
};

export type PluginFailures = {
  record(input: FailureRecordInput): Promise<PluginFailure>;
  read(query: FailureQuery): Promise<{
    failures: PluginFailure[];
    truncated: boolean;
  }>;
  // 그 hash에서 가장 최근의 실패다(메모리 표).
  latest(plugin: string, sha256: string | null): PluginFailure | null;
  // 그 hash의 실패 전부(최근 50개).
  inHash(plugin: string, sha256: string | null): PluginFailure[];
  // core가 뜬 뒤 file에서 메모리 표를 채운다.
  seed(plugin: string): Promise<void>;
};

export type PluginLogs = {
  append(
    plugin: string,
    line: Omit<PluginLogLine, "at" | "window"> & { window?: string | null },
  ): Promise<void>;
  read(query: {
    plugin: string;
    source?: "ui" | "backend";
    since?: string;
    limit?: number;
  }): Promise<{ lines: PluginLogLine[]; truncated: boolean }>;
};

export type RecordDeps = {
  dataRoot: string;
  fs: PluginFs;
  clock: Clock;
  redact: (text: string) => string;
  lophnVersion: string;
  // 그 plugin의 지금 hash·선언 판·꺼짐이다. 아직 모르면 undefined다.
  info(
    plugin: string,
  ):
    | { sha256: string | null; contract: string | null; off: boolean }
    | undefined;
  contributionOf(plugin: string, id: string): Contribution | undefined;
  // 실패 하나를 적은 뒤에 부른다(그 plugin의 problem 한 줄이 바뀐다).
  onRecord?(): void;
};

// 실패 file과 log file은 같은 규칙으로 돌려 쓴다. 쓰기는 한 줄로 이어 rotation이 겹치지 않게 한다.
function createStore(deps: Pick<RecordDeps, "fs">) {
  let tail: Promise<unknown> = Promise.resolve();
  return {
    append(path: string, line: string): Promise<void> {
      const run = async () => {
        const bytes = new TextEncoder().encode(line).length;
        if ((await deps.fs.size(path)) + bytes > PLUGIN_RECORD_FILE_MAX_BYTES) {
          await deps.fs.rename(path, `${path}.1`);
        }
        await deps.fs.appendText(path, line);
      };
      const next = tail.then(run, run);
      tail = next.catch(() => undefined);
      return next;
    },
    drain(): Promise<void> {
      return tail.then(() => undefined);
    },
    async lines<S extends z.ZodType>(path: string, schema: S) {
      await tail;
      const out: z.output<S>[] = [];
      for (const file of [`${path}.1`, path]) {
        const text = await deps.fs.readText(file);
        if (text === null) continue;
        for (const row of text.split("\n")) {
          if (row === "") continue;
          try {
            const parsed = schema.safeParse(JSON.parse(row));
            if (parsed.success) out.push(parsed.data);
          } catch {
            // 깨진 줄은 건너뛴다.
          }
        }
      }
      return out;
    },
  };
}

function tailOf<T extends { at: string }>(
  rows: T[],
  query: { since?: string; limit?: number },
): { rows: T[]; truncated: boolean } {
  const limit = query.limit ?? READ_DEFAULT;
  const kept = rows.filter(
    (row) => query.since === undefined || row.at >= query.since,
  );
  return {
    rows: kept.slice(Math.max(0, kept.length - limit)),
    truncated: kept.length > limit,
  };
}

// 실패 한 줄의 place는 기여 종류가 정한다.
export function failurePlace(contribution: Contribution | undefined): string {
  switch (contribution?.kind) {
    case "subscription":
      return `event:${contribution.event}`;
    case "hook":
      return `hook:${contribution.point}`;
    case "value":
      return valuePlaceSlot(contribution.place);
    case "harness":
      return `harness:${contribution.id}`;
    case "attachment_source":
      return `attachment:${contribution.id}`;
    default:
      return "backend";
  }
}

export function createPluginFailures(deps: RecordDeps): PluginFailures {
  const store = createStore(deps);
  const ring = new Map<string, PluginFailure[]>();
  const file = (plugin: string) =>
    `${deps.dataRoot}/${LOG_FOLDER}/${plugin}.failures.jsonl`;
  const remember = (failure: PluginFailure) => {
    if (failure.plugin === null) return;
    const list = ring.get(failure.plugin) ?? [];
    list.push(failure);
    if (list.length > RING) list.shift();
    ring.set(failure.plugin, list);
  };

  async function pluginsWithFiles(): Promise<string[]> {
    const names = (await deps.fs.list(`${deps.dataRoot}/${LOG_FOLDER}`)) ?? [];
    const ids = new Set<string>();
    for (const entry of names) {
      const match = /^(.+)\.failures\.jsonl(\.1)?$/.exec(entry.name);
      if (match) ids.add(match[1] as string);
    }
    return [...ids];
  }

  return {
    async record(input) {
      const info = input.plugin === null ? undefined : deps.info(input.plugin);
      const declared =
        input.contract_version !== undefined
          ? input.contract_version
          : (info?.contract ?? null);
      const contribution =
        input.plugin !== null && input.contribution
          ? deps.contributionOf(input.plugin, input.contribution)
          : undefined;
      const failure = pluginFailureSchema.parse({
        at: deps.clock.now(),
        kind:
          input.kind ??
          failureKind(input.code, {
            builtin: input.plugin === null,
            pluginOff: info?.off === true,
          }),
        plugin: input.plugin,
        app: input.app ?? null,
        contribution: input.contribution ?? null,
        place: input.place ?? failurePlace(contribution),
        code: input.code,
        message: deps
          .redact(input.message)
          .slice(0, PLUGIN_FAILURE_MESSAGE_MAX),
        trace:
          input.trace === undefined || input.trace === null
            ? null
            : deps.redact(input.trace).slice(0, TRACE_MAX),
        plugin_sha256:
          input.plugin_sha256 !== undefined
            ? input.plugin_sha256
            : (info?.sha256 ?? null),
        lophn_version: deps.lophnVersion,
        contract_version: declared,
        contract_changed:
          declared !== null &&
          compareVersions(declared, PLUGIN_CONTRACT_VERSION) < 0,
        window: input.window ?? null,
      });
      remember(failure);
      deps.onRecord?.();
      if (failure.plugin !== null) {
        await store.append(
          file(failure.plugin),
          `${JSON.stringify(failure)}\n`,
        );
      }
      return failure;
    },
    async read(query) {
      await store.drain();
      const ids =
        query.plugin === undefined ? await pluginsWithFiles() : [query.plugin];
      const all: PluginFailure[] = [];
      for (const id of ids) {
        all.push(...(await store.lines(file(id), pluginFailureSchema)));
      }
      all.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
      const { rows, truncated } = tailOf(all, query);
      return { failures: rows, truncated };
    },
    latest(plugin, sha256) {
      const list = ring.get(plugin) ?? [];
      for (let i = list.length - 1; i >= 0; i -= 1) {
        if (list[i]?.plugin_sha256 === sha256) return list[i] ?? null;
      }
      return null;
    },
    inHash(plugin, sha256) {
      return (ring.get(plugin) ?? []).filter(
        (failure) => failure.plugin_sha256 === sha256,
      );
    },
    async seed(plugin) {
      const rows = await store.lines(file(plugin), pluginFailureSchema);
      ring.set(plugin, rows.slice(-RING));
    },
  };
}

export function createPluginLogs(
  deps: Pick<RecordDeps, "dataRoot" | "fs" | "clock" | "redact">,
): PluginLogs {
  const store = createStore(deps);
  const file = (plugin: string) =>
    `${deps.dataRoot}/${LOG_FOLDER}/${plugin}.jsonl`;
  return {
    async append(plugin, line) {
      const row = pluginLogLineSchema.parse({
        at: deps.clock.now(),
        source: line.source,
        level: line.level,
        text: deps.redact(line.text).slice(0, PLUGIN_LOG_TEXT_MAX),
        window: line.window ?? null,
      });
      await store.append(file(plugin), `${JSON.stringify(row)}\n`);
    },
    async read(query) {
      const all = (
        await store.lines(file(query.plugin), pluginLogLineSchema)
      ).filter(
        (row) => query.source === undefined || row.source === query.source,
      );
      const { rows, truncated } = tailOf(all, query);
      return { lines: rows, truncated };
    },
  };
}
