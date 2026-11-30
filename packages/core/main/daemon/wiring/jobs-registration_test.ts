import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import type { Tx } from "../../../../protocol/server/mod.ts";
import { appsSchemaSteps } from "../../../apps/registration/schema.ts";
import { releasesSchemaSteps } from "../../../apps/releases/schema.ts";
import { jobEventPolicyPort } from "../../../jobs/ports.ts";
import { objectGraphRead } from "../../../object-graph/ports.ts";
import { LEDGER_SCHEMA_STEPS } from "../../../storage/ledger/schema.ts";
import { createCoreRegistration } from "./jobs-registration.ts";

const APP = "app_01hzzzzzzzzzzzzzzzzzzzzzza";

// 보관한 앱은 선언한 event를 내지 못한다: 선언이 그대로여도 event job이 깨어나면 보관한 앱에 일이 간다.
test("event policy: an app declares an event only while the object graph says it is active", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec("create table schema_migrations (version integer primary key)");
    for (const step of [
      ...LEDGER_SCHEMA_STEPS,
      ...appsSchemaSteps,
      ...releasesSchemaSteps,
    ]) {
      db.exec(step.sql);
    }
    db.prepare(
      `INSERT INTO apps (id, slug, name, description, run_enabled, revision, status)
       VALUES (?, 'masup', 'masup', 'x', 0, '1', 'active')`,
    ).run(APP);
    db.prepare(
      `INSERT INTO releases (id, app, number, code_commit, bundle_hash, declaration_hash,
         data_schema, data_changes, created_by, created_at, status, activated_at, declaration, facts)
       VALUES ('rel_01hzzzzzzzzzzzzzzzzzzzzzza', ?, 1, ?, ?, ?, 0, '[]', 'user', '2026-01-01T00:00:00.000Z', 'active', '2026-01-01T00:00:00.000Z', ?, '{}')`,
    ).run(
      APP,
      "c".repeat(40),
      "b".repeat(64),
      "d".repeat(64),
      JSON.stringify({ events: [{ name: "usage.limit" }] }),
    );
    let state: "active" | "archived" | "missing" = "active";
    const sql = {
      get: (text: string, params: never[]) =>
        db.prepare(text).get(...params) as never,
      all: (text: string, params: never[]) =>
        db.prepare(text).all(...params) as never,
    };
    const tx = {
      sql,
      port: (key: unknown) =>
        key === objectGraphRead ? { state: () => state } : undefined,
    } as unknown as Tx;
    const registration = createCoreRegistration().ports.find(
      (one) => one.key === jobEventPolicyPort,
    )!;
    const policy = registration.create(tx) as {
      declares(app: string, event: string): boolean;
    };
    assert.equal(policy.declares(APP, "usage.limit"), true);
    assert.equal(policy.declares(APP, "other.event"), false);
    state = "archived";
    assert.equal(policy.declares(APP, "usage.limit"), false);
  } finally {
    db.close();
  }
});
