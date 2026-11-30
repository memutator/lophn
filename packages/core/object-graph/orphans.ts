import { readdir } from "node:fs/promises";
import type { Result } from "../../base/mod.ts";
import type { SettingsReader } from "../../protocol/config/mod.ts";
import { OBJECT_KINDS, type ObjectRef } from "../../protocol/objects/kinds.ts";
import type { Query } from "./declare.ts";
import type { ObjectCleanup } from "./ports.ts";
import type { ObjectRegistry } from "./registry.ts";
import { createObjectGraphRead } from "./state.ts";

// 기동 뒤 고아 찾기다. 지우기는 commit 뒤 정리(설정 줄, 폴더, secret)가 기동 사이에 끊기거나 세 번 다시 해도 실패하면 자리가 남는다.
// 선언을 다 아는 그래프가 "대상이 없는 참조"를 한 번에 찾아 치운다. 지움은 이미 일어났고 신호도 그때 났으므로 `ObjectRemoved`는 내지 않고,
// 정리는 한 번만 부른다(실패는 log. 다시 하기에 올리지 않는다. 다음 기동이 다시 걷는다).
export type OrphanSweepDeps = {
  registry: ObjectRegistry;
  // ledger 읽기 한 번. 읽다가 던지면 못 읽은 것이다.
  read<T>(fn: (q: Query) => T): Result<T>;
  settings: () => SettingsReader;
  settingsUpdate: (
    changes: readonly { key: string; action: "set"; value: unknown }[],
  ) => Result<{ rejected: readonly unknown[] }>;
  cleanups: readonly ObjectCleanup[];
  log: (event: string, fields: Record<string, unknown>) => void;
};

const keyOf = (ref: ObjectRef) => `${ref.kind}\u0000${ref.id}`;

export async function sweepOrphans(
  deps: OrphanSweepDeps,
): Promise<{ settings: number; cleanups: number }> {
  const { registry } = deps;
  const declared = OBJECT_KINDS.filter(
    (kind) => registry.kind(kind) !== undefined,
  );

  // 후보: 설정이 담은 id와 정리의 자리에 남은 id. 있는지는 아래에서 한 번에 본다.
  const candidates = new Map<string, ObjectRef>();
  const found = new Map<ObjectCleanup, readonly string[]>();
  const settings = deps.settings();
  for (const kind of declared) {
    for (const reference of registry.settings(kind)) {
      for (const id of reference.targets?.(settings) ?? []) {
        candidates.set(keyOf({ kind, id }), { kind, id });
      }
    }
  }
  for (const entry of deps.cleanups) {
    if (
      entry.on !== "removed" ||
      entry.orphans === undefined ||
      registry.kind(entry.kind) === undefined
    ) {
      continue;
    }
    try {
      const ids = await entry.orphans();
      found.set(entry, ids);
      for (const id of ids) {
        candidates.set(keyOf({ kind: entry.kind, id }), {
          kind: entry.kind,
          id,
        });
      }
    } catch (thrown) {
      deps.log("orphans_not_listed", {
        name: entry.name,
        error: String(thrown),
      });
    }
  }
  if (candidates.size === 0) return { settings: 0, cleanups: 0 };

  const read = deps.read((q) => {
    const graph = createObjectGraphRead(q, registry);
    return [...candidates.values()].filter(
      (ref) => graph.state(ref) === "missing",
    );
  });
  if (!read.ok) {
    deps.log("orphans_not_read", { code: read.error.code });
    return { settings: 0, cleanups: 0 };
  }

  const cleaned = { settings: 0, cleanups: 0 };
  for (const ref of read.value) {
    if (cleanSettings(deps, ref)) cleaned.settings += 1;
    for (const [entry, ids] of found) {
      if (entry.kind !== ref.kind || !ids.includes(ref.id)) continue;
      if (await cleanFiles(deps, entry, ref.id)) cleaned.cleanups += 1;
    }
  }
  if (read.value.length > 0) deps.log("orphans_swept", cleaned);
  return cleaned;
}

// 그 object를 담은 것으로 `targets`가 말한 설정 줄만 뺀다. `targets`가 없는 참조(사람이 손으로 쓴 값이 섞이는 것)는 건드리지 않는다.
// 지운 object마다 한 번 쓴다(run의 `settle`과 같다).
function cleanSettings(deps: OrphanSweepDeps, ref: ObjectRef): boolean {
  const settings = deps.settings();
  const changes = deps.registry
    .settings(ref.kind)
    .filter(
      (one) =>
        one.on_delete === "cascade" &&
        one.targets?.(settings).includes(ref.id) === true,
    )
    .flatMap((one) => one.remove(settings, ref.id));
  if (changes.length === 0) return false;
  try {
    const written = deps.settingsUpdate(changes);
    if (written.ok && written.value.rejected.length === 0) return true;
    deps.log("orphan_settings_not_cleaned", {
      kind: ref.kind,
      id: ref.id,
      error: written.ok ? "rejected" : written.error.code,
    });
  } catch (thrown) {
    deps.log("orphan_settings_not_cleaned", {
      kind: ref.kind,
      id: ref.id,
      error: String(thrown),
    });
  }
  return false;
}

async function cleanFiles(
  deps: OrphanSweepDeps,
  entry: ObjectCleanup,
  id: string,
): Promise<boolean> {
  try {
    const done = await entry.run(id);
    if (done.ok) return true;
    deps.log("orphan_cleanup_failed", {
      name: entry.name,
      id,
      code: done.error.code,
    });
  } catch (thrown) {
    deps.log("orphan_cleanup_failed", {
      name: entry.name,
      id,
      code: "threw",
      error: String(thrown),
    });
  }
  return false;
}

// 폴더 이름이 그 kind의 id 꼴인 하위 폴더들이다(`ObjectCleanup.orphans`의 자리 읽기). 폴더가 없으면 비었다. 다른 오류는 던진다.
export async function idFolders(
  parent: string,
  idShape: { safeParse(value: string): { success: boolean } },
): Promise<string[]> {
  const entries = await readdir(parent, { withFileTypes: true }).catch(
    (thrown: NodeJS.ErrnoException) => {
      if (thrown.code === "ENOENT") return [];
      throw thrown;
    },
  );
  return entries
    .filter(
      (entry) => entry.isDirectory() && idShape.safeParse(entry.name).success,
    )
    .map((entry) => entry.name);
}
