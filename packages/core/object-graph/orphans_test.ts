import assert from "node:assert/strict";
import { test } from "node:test";
import { err, ok, type Result } from "../../base/mod.ts";
import type {
  ObjectDeclarations,
  Query,
  SettingsReference,
} from "./declare.ts";
import { sweepOrphans } from "./orphans.ts";
import type { ObjectCleanup } from "./ports.ts";
import { createObjectRegistry } from "./registry.ts";

// 고아 찾기는 사람의 설정 줄과 폴더를 지우는 일이라 지우면 안 되는 것(있는 object, 선언 밖 kind, id 꼴이 아닌 값, targets가 없는 참조,
// ledger를 못 읽은 때)을 건드리지 않는지를 본다.
function setup(options: { readable?: boolean } = {}) {
  const alive = new Set(["app_alive"]);
  const settings: { pins: string[]; rules: string[] } = {
    pins: ["app_alive", "app_gone", "slug-gone"],
    rules: ["app_gone/tool"],
  };
  const reader = {
    get: (setting: { key: string }) => settings[setting.key as "pins"],
  };
  const pins: SettingsReference = {
    name: "test.pins",
    to: "app",
    by: "id",
    key: "pins",
    on_delete: "cascade",
    // id 꼴만 낸다(slug는 사람이 손으로 쓴 값일 수 있다).
    targets: (read) =>
      (read.get({ key: "pins" } as never) as unknown as string[]).filter(
        (one) => one.startsWith("app_"),
      ),
    find: () => 0,
    remove: (read, app) => [
      {
        key: "pins",
        action: "set",
        value: (
          read.get({ key: "pins" } as never) as unknown as string[]
        ).filter((one) => one !== app),
      },
    ],
  };
  // targets가 없는 참조는 지운 앱의 줄을 `remove`로 알아도 고아 찾기는 건드리지 않는다.
  const rules: SettingsReference = {
    name: "test.rules",
    to: "app",
    by: "id",
    key: "rules",
    on_delete: "cascade",
    find: () => 0,
    remove: () => [{ key: "rules", action: "set", value: [] }],
  };
  // 선언되지 않은 kind(job)의 참조다.
  const jobPins: SettingsReference = {
    ...pins,
    name: "test.job_pins",
    to: "job",
    key: "job_pins",
    targets: () => ["job_gone"],
  };
  const declarations: ObjectDeclarations[] = [
    {
      kinds: [
        {
          kind: "app",
          lives: "ledger",
          lifecycle: ["delete"],
          label: (_q, id) => (alive.has(id) ? id : null),
        },
      ],
      settings: [pins, rules, jobPins],
    },
  ];
  const registry = createObjectRegistry(declarations);
  assert.ok(registry.ok);

  const folders = ["app_alive", "app_gone", "not-an-id"];
  const cleaned: string[] = [];
  const cleanup = (
    name: string,
    kind: ObjectCleanup["kind"],
    extra: Partial<ObjectCleanup>,
  ): ObjectCleanup => ({
    kind,
    name,
    on: "removed",
    run(id) {
      cleaned.push(`${name}:${id}`);
      return Promise.resolve(ok(undefined));
    },
    ...extra,
  });
  const cleanups: ObjectCleanup[] = [
    // 자리에 id 꼴이 아닌 이름이 섞이면 그 정리의 `orphans`가 걸러 내지 않은 것이다. 여기서는 목록을 그대로 믿는다.
    cleanup("test.folder", "app", {
      orphans: () =>
        Promise.resolve(folders.filter((one) => one.startsWith("app_"))),
    }),
    // `orphans`가 없는 정리는 후보를 만들지 않는다.
    cleanup("test.no_orphans", "app", {}),
    // 목록을 읽다 던지는 정리는 건너뛴다.
    cleanup("test.throws", "app", {
      orphans: () => Promise.reject(new Error("boom")),
    }),
    // 선언되지 않은 kind의 정리다.
    cleanup("test.job_folder", "job", {
      orphans: () => Promise.resolve(["job_gone"]),
    }),
  ];

  const written: { key: string; value: unknown }[] = [];
  const logs: string[] = [];
  const deps = {
    registry: registry.value,
    read: <T>(fn: (q: Query) => T): Result<T> =>
      options.readable === false
        ? err({ code: "unavailable", message: "no ledger" })
        : ok(fn({} as Query)),
    settings: () => reader as never,
    settingsUpdate: (changes: readonly { key: string; value: unknown }[]) => {
      for (const change of changes) {
        written.push({ key: change.key, value: change.value });
        (settings as Record<string, unknown>)[change.key] = change.value;
      }
      return ok({ rejected: [] });
    },
    cleanups,
    log: (event: string) => logs.push(event),
  };
  return { deps, settings, written, cleaned, logs };
}

test("지워진 object의 남은 설정 줄과 정리 자리만 치우고 나머지는 건드리지 않는다", async () => {
  const world = setup();
  const swept = await sweepOrphans(world.deps);
  assert.deepEqual(swept, { settings: 1, cleanups: 1 });
  // 있는 앱과 id 꼴이 아닌 값은 남고 targets가 없는 규칙과 선언 밖 kind의 줄은 그대로다.
  assert.deepEqual(world.settings.pins, ["app_alive", "slug-gone"]);
  assert.deepEqual(world.settings.rules, ["app_gone/tool"]);
  assert.deepEqual(
    world.written.map((one) => one.key),
    ["pins"],
  );
  // 정리는 지워진 앱의 자리만, 한 번 돈다. 있는 앱·`orphans`가 없는 정리·던진 정리·선언 밖 kind는 돌지 않는다.
  assert.deepEqual(world.cleaned, ["test.folder:app_gone"]);
  assert.ok(world.logs.includes("orphans_not_listed"));
  assert.ok(world.logs.includes("orphans_swept"));
});

test("ledger를 읽지 못하면 아무것도 치우지 않는다", async () => {
  const world = setup({ readable: false });
  assert.deepEqual(await sweepOrphans(world.deps), {
    settings: 0,
    cleanups: 0,
  });
  assert.deepEqual(world.written, []);
  assert.deepEqual(world.cleaned, []);
  assert.ok(world.logs.includes("orphans_not_read"));
});
