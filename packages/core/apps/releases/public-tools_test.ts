import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import type { ReleaseRecord } from "../../../protocol/apps/mod.ts";
import type { Tx } from "../../../protocol/server/mod.ts";
import type { AppDeclaration } from "../declaration/mod.ts";
import { appsSchemaSteps } from "../registration/schema.ts";
import { type UsagePorts, usagePorts } from "../usage/mod.ts";
import {
  contractChangesOf,
  diffReleaseContracts,
  removedPublicOf,
} from "./public-tools.ts";
import { releasesSchemaSteps } from "./schema.ts";
import { insertRelease } from "./store.ts";

type Tool = AppDeclaration["commands"][number];

const tool = (
  name: string,
  pub: boolean,
  effect: Tool["effect"] = "read",
  inputSchema: Tool["inputSchema"] = null,
): Tool => ({
  name,
  description: name,
  inputSchema,
  effect,
  public: pub,
});

const decl = (partial: Partial<AppDeclaration>): AppDeclaration => ({
  name: "Target",
  description: "Target app",
  operations: [],
  commands: [],
  permissions: [],
  app_connections: [],
  sdk_dependencies: [],
  ...partial,
});

test("공개였다가 비공개가 된 tool도 지운 것이다", () => {
  const before = [tool("a", true), tool("b", true), tool("c", false)];
  const after = [tool("a", false), tool("b", true, "write"), tool("d", true)];
  assert.deepStrictEqual(removedPublicOf(before, after), ["a"]);
});

test("diffReleaseContracts detects removed and canonical-JSON-changed commands, skills, and events", () => {
  const prev = decl({
    commands: [
      tool("keep", true),
      tool("change_schema", true, "read", {
        type: "object",
        properties: { q: { type: "string" } },
      }),
      tool("drop_cmd", true),
      tool("priv", false),
    ],
    skills: [
      { name: "guide", public: true, commands: ["keep"] },
      { name: "old_skill", public: true, commands: ["drop_cmd"] },
    ],
    events: [
      {
        name: "created",
        description: "item created",
        payloadSchema: {
          type: "object",
          properties: { id: { type: "string" } },
        },
      },
      {
        name: "deleted",
        description: "item deleted",
        payloadSchema: { type: "object" },
      },
    ],
  });
  const next = decl({
    commands: [
      tool("keep", true),
      tool("change_schema", true, "read", {
        type: "object",
        properties: { q: { type: "string" }, limit: { type: "integer" } },
      }),
      tool("priv", false, "write"),
    ],
    skills: [
      { name: "guide", public: true, commands: ["keep", "change_schema"] },
      { name: "old_skill", public: false, commands: [] },
    ],
    events: [
      {
        name: "created",
        description: "item created",
        payloadSchema: {
          type: "object",
          properties: { id: { type: "integer" } },
        },
      },
    ],
  });

  assert.deepStrictEqual(diffReleaseContracts(prev, next), [
    { surface: "command", name: "change_schema", change: "changed" },
    { surface: "command", name: "drop_cmd", change: "removed" },
    { surface: "skill", name: "guide", change: "changed" },
    { surface: "skill", name: "old_skill", change: "removed" },
    { surface: "event", name: "created", change: "changed" },
    { surface: "event", name: "deleted", change: "removed" },
  ]);
});

test("contractChangesOf counts unique external users without leaking external workspace identities (P12)", () => {
  const db = new DatabaseSync(":memory:");
  for (const step of [...appsSchemaSteps, ...releasesSchemaSteps]) {
    db.exec(step.sql);
  }
  db.exec(
    `CREATE TABLE invocations (app TEXT, caller_kind TEXT, operation TEXT, session TEXT)`,
  );
  const APP = "app_01hzzzzzzzzzzzzzzzzzzzzzza";
  const SUB_APP = "app_01hzzzzzzzzzzzzzzzzzzzzzzb";
  const ARCHIVED_APP = "app_01hzzzzzzzzzzzzzzzzzzzzzzc";
  const PRJ = "prj_01hzzzzzzzzzzzzzzzzzzzzzza";

  for (const [appId, slug, status] of [
    [APP, "ledger", "active"],
    [SUB_APP, "dash", "active"],
    [ARCHIVED_APP, "retired", "archived"],
  ]) {
    db.prepare(
      `INSERT INTO apps VALUES (?, ?, ?, 'd', NULL, NULL, NULL, ?, '1', ?)`,
    ).run(appId, slug, slug, status === "archived" ? 0 : 1, status);
  }
  const sql = {
    run: (text: string, params: never[]) => db.prepare(text).run(...params),
    get: (text: string, params: never[]) =>
      db.prepare(text).get(...params) as Record<string, never> | undefined,
    all: (text: string, params: never[]) =>
      db.prepare(text).all(...params) as Record<string, never>[],
  };
  const putActive = (
    appId: string,
    relId: string,
    declaration: AppDeclaration,
  ) => {
    const rec = {
      id: relId,
      app: appId,
      number: 1,
      code_commit: "0".repeat(40),
      bundle_hash: "0".repeat(64),
      declaration_hash: "0".repeat(64),
      data_schema: 0,
      data_changes: [],
      created_by: "agent:ses_01hzzzzzzzzzzzzzzzzzzzzzza",
      created_at: "2026-10-16T00:00:00.000Z",
      status: "prepared",
    } as unknown as ReleaseRecord;
    insertRelease({ sql }, rec, JSON.stringify(declaration), {} as never);
    db.prepare(
      "UPDATE releases SET status = 'active', activated_at = ? WHERE id = ?",
    ).run(rec.created_at, rec.id);
  };

  putActive(
    APP,
    "rel_01hzzzzzzzzzzzzzzzzzzzzzz1",
    decl({
      commands: [tool("list", true)],
      skills: [{ name: "usage", public: true, commands: ["list"] }],
      events: [
        {
          name: "posted",
          description: "posted",
          payloadSchema: { type: "object" },
        },
      ],
    }),
  );
  putActive(
    SUB_APP,
    "rel_01hzzzzzzzzzzzzzzzzzzzzzz2",
    decl({
      app_connections: [{ app: APP, commands: ["list"], reason: "sync" }],
      subscriptions: [
        { source: "ledger", event: "posted" },
        // remote subscription must be ignored
        { source: "ledger", event: "posted", machine: "laptop" },
      ],
    }),
  );
  putActive(
    ARCHIVED_APP,
    "rel_01hzzzzzzzzzzzzzzzzzzzzzz3",
    decl({
      app_connections: [{ app: APP, commands: ["list"], reason: "old" }],
      subscriptions: [{ source: "ledger", event: "posted" }],
    }),
  );

  const ports: UsagePorts = {
    sessionWorkspace: () => null,
    declaredToolUsers: () => [
      { tool: "list", workspace: null }, // Home job -> counts as 1
      { tool: "list", workspace: { kind: "app", id: APP as never } }, // self -> ignored
    ],
    declaredEventSubscribers: () => [
      { event: "posted", workspace: { kind: "project", id: PRJ as never } },
    ],
  };
  const tx = {
    sql,
    port: (key: unknown) => {
      if (key === usagePorts) return ports;
      throw new Error("unknown port");
    },
  } as unknown as Pick<Tx, "sql" | "port">;

  const next = decl({ commands: [], skills: [], events: [] });
  const result = contractChangesOf(tx, APP, next);
  assert.ok(result.ok);
  assert.deepStrictEqual(result.value, [
    {
      surface: "command",
      name: "list",
      change: "removed",
      external_user_count: 2,
    },
    {
      surface: "skill",
      name: "usage",
      change: "removed",
      // 받는 자리는 배포 목록(전역·harness·workspace·agent)에서 오고 core 메인 thread가 채운다(`release.prepare`).
      external_user_count: 0,
    },
    {
      surface: "event",
      name: "posted",
      change: "removed",
      external_user_count: 2,
    },
  ]);
  // P12: no external workspace IDs or names appear in serialized contract_changes
  const serialized = JSON.stringify(result.value);
  assert.ok(!serialized.includes(SUB_APP));
  assert.ok(!serialized.includes(PRJ));
  assert.ok(!serialized.includes("dash"));
});
