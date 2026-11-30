import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { manualClock } from "../../../base/mod.ts";
import type { Tx } from "../../../protocol/server/mod.ts";
import { domainsSchemaSteps } from "../../main/daemon/wiring/domains-retire.ts";
import { createObjectRegistry } from "../../object-graph/registry.ts";
import { createObjectGraphTx } from "../../object-graph/remove.ts";
import { afterCommit } from "../../storage/ledger/mod.ts";
import { applyMigrations } from "../../storage/migration/mod.ts";
import { OBJECT_REMOVALS_SCHEMA_STEP } from "../../object-graph/schema.ts";
import { LEDGER_SCHEMA_STEPS } from "../../storage/ledger/schema.ts";
import { ARTIFACT_OBJECTS } from "../../projects/artifacts/objects.ts";
import { ANNOTATION_OBJECTS } from "./objects.ts";
import {
  annotationPreviewBundleSchemaSteps,
  annotationSchemaSteps,
} from "./schema.ts";

const PROJECT = "prj_01hzzzzzzzzzzzzzzzzzzzzzza";
const OTHER_PROJECT = "prj_01hzzzzzzzzzzzzzzzzzzzzzzb";
const APP = "app_01hzzzzzzzzzzzzzzzzzzzzzza";

// 같은 이름의 artifact는 workspace마다 따로 있다. 한 workspace의 artifact를 지우면서 다른 workspace의 annotation까지 지우면 사람이 단 메모가 사라진다.
test("artifact를 지우면 그 workspace의 그 이름 artifact에 단 annotation만 지워지고 다른 workspace의 같은 이름 artifact와 앱에 단 annotation은 남는다", async () => {
  const dir = mkdtempSync(join(tmpdir(), "lophn-annotation-objects-"));
  try {
    const path = `${dir}/ledger.sqlite`;
    const applied = await applyMigrations(
      path,
      [
        ...LEDGER_SCHEMA_STEPS,
        OBJECT_REMOVALS_SCHEMA_STEP,
        ...domainsSchemaSteps,
        ...annotationSchemaSteps,
        ...annotationPreviewBundleSchemaSteps,
      ],
      { clock: manualClock(0) },
    );
    assert.ok(applied.ok);
    const db = new DatabaseSync(path);
    const batch = db.prepare(
      `INSERT INTO annotation_batches (id, target_kind, app, project, artifact, sent_at, sent_by)
       VALUES (?, ?, ?, ?, ?, 't', 'user')`,
    );
    batch.run("anb_1", "artifact", null, PROJECT, "orders");
    batch.run("anb_2", "artifact", null, OTHER_PROJECT, "orders");
    batch.run("anb_3", "artifact", null, PROJECT, "other");
    batch.run("anb_4", "artifact", APP, null, "orders");
    batch.run("anb_5", "app", APP, null, null);
    for (const [id, owner] of [
      ["ann_1", "anb_1"],
      ["ann_2", "anb_2"],
      ["ann_3", "anb_3"],
      ["ann_4", "anb_4"],
      ["ann_5", "anb_5"],
    ] as const) {
      db.prepare(
        `INSERT INTO annotations (id, batch, n, kind, note, element, rect, view)
         VALUES (?, ?, 1, 'element', 'note', '{}', '{}', '{}')`,
      ).run(id, owner);
    }
    const sql = {
      run: (text: string, params: never[]) => {
        const result = db.prepare(text).run(...params);
        return {
          changes: result.changes,
          lastInsertRowid: result.lastInsertRowid,
        };
      },
      get: (text: string, params: never[]) =>
        db.prepare(text).get(...params) as Record<string, never> | undefined,
      all: (text: string, params: never[]) =>
        db.prepare(text).all(...params) as Record<string, never>[],
    };
    const tx = {
      sql,
      now: () => "2026-11-30T00:00:00.000Z",
      port: (key: unknown) => {
        if (key !== afterCommit) throw new Error("unexpected port");
        return { push: () => undefined };
      },
    } as unknown as Tx;
    const registry = createObjectRegistry([
      ARTIFACT_OBJECTS,
      ANNOTATION_OBJECTS,
    ]);
    assert.ok(registry.ok);

    const removed = createObjectGraphTx(tx, registry.value).remove({
      kind: "artifact",
      id: `${PROJECT}/orders`,
    });
    assert.ok(removed.ok);

    const left = db
      .prepare("SELECT id FROM annotations ORDER BY id")
      .all()
      .map((row) => String(row["id"]));
    assert.deepEqual(left, ["ann_2", "ann_3", "ann_4", "ann_5"]);
    // 비게 된 묶음도 같이 간다.
    assert.deepEqual(
      db
        .prepare("SELECT id FROM annotation_batches ORDER BY id")
        .all()
        .map((row) => String(row["id"])),
      ["anb_2", "anb_3", "anb_4", "anb_5"],
    );
    db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
