import assert from "node:assert/strict";
import { test } from "node:test";
import { ok } from "../../base/mod.ts";
import type { LedgerReference, ObjectDeclarations } from "./declare.ts";
import { previewObject } from "./preview.ts";
import { createObjectRegistry } from "./registry.ts";

// 지우기 확인 창의 숫자다. 한 object가 참조 둘에 걸려도(조건 둘에 맞는 job) 한 번만 세야 사람이 지워질 것을 부풀려 읽지 않는다.
test("미리 보기는 참조 둘에 걸린 object를 kind마다 한 번만 센다", async () => {
  const reference = (name: string, ids: string[]): LedgerReference => ({
    name,
    from: "job",
    to: "app",
    by: "id",
    table: "jobs",
    column: name,
    on_delete: "cascade",
    on_archive: "keep",
    find: () => ids.map((id) => ({ id, label: id })),
  });
  const declarations: ObjectDeclarations[] = [
    {
      kinds: [
        {
          kind: "job",
          lives: "ledger",
          lifecycle: ["delete"],
          label: (_q, id) => id,
          erase: () => ok(undefined),
        },
      ],
      references: [
        reference("jobs.by_creator", ["j1", "j2"]),
        reference("jobs.by_tool", ["j2", "j3"]),
      ],
    },
    {
      kinds: [
        {
          kind: "app",
          lives: "ledger",
          lifecycle: ["delete"],
          label: (_q, id) => id,
          erase: () => ok(undefined),
        },
      ],
    },
  ];
  const registry = createObjectRegistry(declarations);
  assert.ok(registry.ok);
  const previewed = await previewObject(
    {
      q: {} as never,
      registry: registry.value,
      settings: { get: () => undefined },
      cleanups: [],
    },
    { kind: "app", id: "a1" },
    "delete",
  );
  assert.ok(previewed.ok);
  // 참조마다 센 group은 그대로 겹쳐 있고, kind 합계는 j1, j2, j3 셋이다.
  assert.deepEqual(
    previewed.value.groups.map((group) => [group.reference, group.count]),
    [
      ["jobs.by_creator", 2],
      ["jobs.by_tool", 2],
    ],
  );
  assert.deepEqual(previewed.value.objects, [
    { outcome: "removed", kind: "job", count: 3 },
  ]);
});
