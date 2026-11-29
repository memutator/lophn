import assert from "node:assert/strict";
import { test } from "node:test";
import { ok } from "../../base/mod.ts";
import type { LedgerReference, ObjectDeclarations } from "./declare.ts";
import { createObjectGraphMain } from "./main.ts";
import { createObjectRegistry } from "./registry.ts";

const kind = (name: "app" | "job", erase: boolean) => ({
  kind: name,
  lives: "ledger" as const,
  lifecycle: ["delete" as const],
  label: (_q: unknown, id: string) => id,
  ...(erase ? { erase: () => ok(undefined) } : {}),
});

const reference = (name: string): LedgerReference => ({
  name,
  from: "job",
  to: "app",
  by: "id",
  table: "jobs",
  column: "app",
  on_delete: "cascade",
  on_archive: "keep",
  find: () => [],
});

// 그래프가 지우는 kind(kind가 있는 cascade의 from)에 erase가 없으면 지웠다고 알리고 ObjectRemoved까지 내는데 행이 남는다.
test("kind가 있는 cascade로 지우는 kind에 erase가 없는 선언은 registry가 받지 않는다", () => {
  const declarations = (erase: boolean): ObjectDeclarations[] => [
    { kinds: [kind("app", true), kind("job", erase)] },
    { references: [reference("jobs.jobs.app")] },
  ];
  const rejected = createObjectRegistry(declarations(false));
  assert.ok(!rejected.ok);
  assert.match(rejected.error.message, /jobs\.jobs\.app/);
  assert.ok(createObjectRegistry(declarations(true)).ok);
});

// 참조와 정리는 미리 보기의 reference key를 같이 써서 이름이 겹치면 두 줄이 섞인다.
test("정리의 이름이 참조의 이름과 같으면 등록하지 못한다", () => {
  const registry = createObjectRegistry([
    { kinds: [kind("app", true), kind("job", true)] },
    { references: [reference("jobs.jobs.app")] },
  ]);
  assert.ok(registry.ok);
  const { main } = createObjectGraphMain({
    registry: registry.value,
  } as never);
  const cleanup = (name: string) => ({
    kind: "app" as const,
    name,
    on: "removed" as const,
    run: () => Promise.resolve(ok(undefined)),
  });
  assert.throws(() => main.cleanup(cleanup("jobs.jobs.app")), /reference name/);
  main.cleanup(cleanup("apps.folder"));
});
