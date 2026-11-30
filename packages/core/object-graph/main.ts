import { type Clock, err, ok, type Result } from "../../base/mod.ts";
import type { SettingsReader } from "../../protocol/config/mod.ts";
import type { ObjectKind, ObjectRef } from "../../protocol/objects/kinds.ts";
import { createOwnedTables } from "../../protocol/objects/owned.ts";
import { objectRemove } from "../../protocol/objects/routes.ts";
import type { AuthenticatedContext } from "../../protocol/server/mod.ts";
import type { Writer } from "../storage/ledger/mod.ts";
import {
  OBJECTS_CHANGED_TOPIC,
  type ObjectCleanup,
  type ObjectGraphMain,
  type ObjectsChanged,
} from "./ports.ts";
import { type OrphanSweepDeps, sweepOrphans } from "./orphans.ts";
import { previewObject } from "./preview.ts";
import type { ObjectRegistry } from "./registry.ts";

// 실패한 정리를 다시 하는 간격이다. 셋 다 실패하면 포기하고 남은 것은 고아 찾기가 걷는다(새 표 없이 process 안에서만 다시 한다).
export const RETRY_DELAYS_MS = [5_000, 60_000, 600_000] as const;

type SettingWrite = { key: string; action: "set"; value: unknown };

export type ObjectGraphMainDeps = {
  registry: ObjectRegistry;
  // 설정은 config wiring이 채우는 칸이라 부를 때 읽는다.
  settings: () => SettingsReader;
  settingsUpdate: (
    changes: readonly SettingWrite[],
  ) => Result<{ rejected: readonly unknown[] }>;
  publish: (event: {
    type: "ObjectRemoved";
    subject: string;
    at: string;
    payload: { kind: ObjectKind };
  }) => void;
  clock: Clock;
  newKey: () => string;
  // `objects.remove`를 낼 core 안 자격이다.
  context: AuthenticatedContext;
  // 쓰기 앞 처리기를 다 접은 writer다. 층이 다 생긴 뒤에 채워지므로 부를 때 읽는다.
  writer: () => Writer;
  log: (event: string, fields: Record<string, unknown>) => void;
  // timer를 건다. 돌려준 함수로 끈다.
  schedule: (delayMs: number, run: () => void) => () => void;
};

// main thread의 object graph다: commit 뒤 정리, process 안 표, 설정 참조, 신호, 미리 보기. writer Worker에는 없는 것들이라
// tx 안 실행(`remove.ts`)과 나눈다.
export function createObjectGraphMain(deps: ObjectGraphMainDeps): {
  main: ObjectGraphMain;
  writer(inner: Writer): Writer;
  // 기동 뒤 한 번 부른다(기동 사이에 끊긴 정리와 설정 줄을 걷는다). `ctx.objects`에는 없다.
  sweepOrphans(read: OrphanSweepDeps["read"]): ReturnType<typeof sweepOrphans>;
  close(): void;
} {
  const { registry } = deps;
  const cleanups: ObjectCleanup[] = [];
  const owned = createOwnedTables();
  const timers = new Set<() => void>();
  let closed = false;

  const cleanupsOf = (kind: ObjectKind, on: ObjectCleanup["on"]) =>
    cleanups.filter((entry) => entry.kind === kind && entry.on === on);

  async function attempt(entry: ObjectCleanup, id: string): Promise<boolean> {
    try {
      const done = await entry.run(id);
      if (done.ok) return true;
      deps.log("cleanup_failed", {
        name: entry.name,
        id,
        code: done.error.code,
      });
    } catch (thrown) {
      deps.log("cleanup_failed", {
        name: entry.name,
        id,
        code: "threw",
        error: String(thrown),
      });
    }
    return false;
  }

  function retry(entry: ObjectCleanup, id: string, index: number): void {
    if (index >= RETRY_DELAYS_MS.length) {
      deps.log("cleanup_gave_up", { name: entry.name, id });
      return;
    }
    if (closed) return;
    const cancel = deps.schedule(RETRY_DELAYS_MS[index]!, () => {
      timers.delete(cancel);
      void attempt(entry, id).then((done) => {
        if (!done) retry(entry, id, index + 1);
      });
    });
    timers.add(cancel);
  }

  async function runCleanup(entry: ObjectCleanup, id: string): Promise<void> {
    if (!(await attempt(entry, id))) retry(entry, id, 0);
  }

  function writeSettings(
    changes: readonly SettingWrite[],
    failure: string,
    ref: ObjectRef,
  ): void {
    if (changes.length === 0) return;
    try {
      const written = deps.settingsUpdate(changes);
      if (!written.ok || written.value.rejected.length > 0) {
        deps.log(failure, {
          kind: ref.kind,
          id: ref.id,
          error: written.ok ? "rejected" : written.error.code,
        });
      }
    } catch (thrown) {
      deps.log(failure, {
        kind: ref.kind,
        id: ref.id,
        error: String(thrown),
      });
    }
  }

  // 지운 object마다 설정을 한 번 쓴다: 두 object가 같은 key를 고칠 때 앞의 변경을 덮지 않는다.
  async function settle(changed: ObjectsChanged): Promise<void> {
    for (const ref of changed.removed) {
      owned.removed(ref);
      for (const entry of cleanupsOf(ref.kind, "removed")) {
        await runCleanup(entry, ref.id);
      }
      const settings = deps.settings();
      writeSettings(
        registry
          .settings(ref.kind)
          .filter((one) => one.on_delete === "cascade")
          .flatMap((one) => one.remove(settings, ref.id)),
        "settings_not_cleaned",
        ref,
      );
    }
    for (const [objects, on] of [
      [changed.archived, "archived"],
      [changed.restored, "restored"],
    ] as const) {
      for (const ref of objects) {
        for (const entry of cleanupsOf(ref.kind, on)) {
          await runCleanup(entry, ref.id);
        }
      }
    }
    for (const { ref, change } of changed.renamed) {
      const settings = deps.settings();
      writeSettings(
        registry
          .settings(ref.kind)
          .filter((one) => one.on_rename === "follow" && one.rename)
          .flatMap((one) => one.rename!(settings, ref.id, change)),
        "settings_not_renamed",
        ref,
      );
    }
    // 정리가 실패해도 낸다: 듣는 쪽(shell의 창 배치 등)은 정리와 상관없이 지워진 object를 놓아야 한다.
    for (const ref of changed.removed) {
      deps.publish({
        type: "ObjectRemoved",
        subject: ref.id,
        at: deps.clock.now(),
        payload: { kind: ref.kind },
      });
    }
  }

  return {
    main: {
      cleanup(entry) {
        if (cleanups.some((one) => one.name === entry.name)) {
          throw new Error(`object cleanup name is taken: ${entry.name}`);
        }
        // 참조와 정리는 미리 보기의 `reference` key를 같이 쓴다.
        if (registry.hasReferenceName(entry.name)) {
          throw new Error(
            `object cleanup name is a reference name: ${entry.name}`,
          );
        }
        if (registry.kind(entry.kind) === undefined) {
          throw new Error(`object cleanup kind is not declared: ${entry.kind}`);
        }
        cleanups.push(entry);
      },
      owned: (kind, options) => owned.table(kind, options),
      async remove(ref) {
        const done = await deps.writer().command(deps.context, {
          command: objectRemove.name,
          input: ref,
          idempotency_key: deps.newKey(),
          compare: {},
          prepared: [],
        });
        if (!done.ok) return err(done.error);
        return ok(done.value.result as { removed: ObjectRef[] });
      },
      preview: (q, ref, action) =>
        previewObject(
          { q, registry, settings: deps.settings(), cleanups },
          ref,
          action,
        ),
    },
    // commit 뒤 topic을 받는 쓰기 앞 처리기다. 첫 시도는 응답 앞에 기다린다(앱 지우기가 하던 commit 뒤 정리와 같다). replay에는 할 일이 없다.
    writer(inner) {
      return {
        ...inner,
        async command(auth, envelope) {
          const done = await inner.command(auth, envelope);
          if (!done.ok || done.value.replayed) return done;
          const topics = (done.value.after_commit ?? []).filter(
            (action) => action.topic === OBJECTS_CHANGED_TOPIC,
          );
          if (topics.length === 0) return done;
          const merged: ObjectsChanged = {
            removed: [],
            archived: [],
            restored: [],
            renamed: [],
          };
          for (const action of topics) {
            const one = action.data as ObjectsChanged;
            merged.removed.push(...one.removed);
            merged.archived.push(...one.archived);
            merged.restored.push(...one.restored);
            merged.renamed.push(...one.renamed);
          }
          await settle(merged);
          return done;
        },
      };
    },
    sweepOrphans: (read) =>
      sweepOrphans({
        registry,
        read,
        settings: deps.settings,
        settingsUpdate: deps.settingsUpdate,
        cleanups,
        log: deps.log,
      }),
    close() {
      closed = true;
      for (const cancel of timers) cancel();
      timers.clear();
    },
  };
}
