import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { createKnownSecretRegistry } from "../../base/redaction/mod.ts";
import type { Id } from "../../protocol/base/mod.ts";
import {
  MESSAGE_BODY_FIELD,
  MESSAGE_BODY_OWNER_KIND,
} from "../../protocol/lophn-agent/mod.ts";
import type { ReadSnapshot, Sql } from "../../protocol/server/mod.ts";
import { turnSchemaSteps } from "../lophn-agent/run-loop/schema.ts";
import { conversationTestSteps } from "../lophn-agent/session/test-steps.ts";
import { toolsSchemaSteps } from "../lophn-agent/tools/mod.ts";
import { appSenderSchemaSteps } from "../router/app-sender-schema.ts";
import { mailSchemaSteps } from "../router/mail-schema.ts";
import { remoteSenderCallsSchemaSteps } from "../router/remote-sender-schema.ts";
import { ROUTER_SCHEMA_STEPS } from "../router/schema.ts";
import { objectPathFor } from "../storage/blobs/mod.ts";
import {
  KNOWN_SECRETS,
  type KnownSecretMatch,
  LEDGER_SCHEMA_STEPS,
} from "../storage/ledger/mod.ts";
import { createSql } from "../storage/ledger/sqlite.ts";
import { createWorkflowReads } from "./reads.ts";
import { appendLine, insertInstance } from "./store.ts";
import { applyWorkflowSchema } from "./test-ledger.ts";

const PRJ = "prj_01hzzzzzzzzzzzzzzzzzzzzzza" as Id<"prj">;
const OTHER_PRJ = "prj_01hzzzzzzzzzzzzzzzzzzzzzzb" as Id<"prj">;
const WFI = "wfi_01hzzzzzzzzzzzzzzzzzzzzzza" as Id<"wfi">;
const WFI_OTHER = "wfi_01hzzzzzzzzzzzzzzzzzzzzzzb" as Id<"wfi">;
const SES_MAIN = "ses_01hzzzzzzzzzzzzzzzzzzzzzza" as Id<"ses">;
const SES_CHILD = "ses_01hzzzzzzzzzzzzzzzzzzzzzzb" as Id<"ses">;
const SES_OTHER = "ses_01hzzzzzzzzzzzzzzzzzzzzzzc" as Id<"ses">;
const AT = "2026-11-23T00:00:00.000Z";
const HASH_ZERO = "0".repeat(64);
const CTX = { actor: "user:person" } as never;

function openDb(dbPath = ":memory:"): { db: DatabaseSync; sql: Sql } {
  const db = new DatabaseSync(dbPath);
  const steps = [
    ...LEDGER_SCHEMA_STEPS.filter(
      (step) => step.id === "erase-windows" || step.id === "blob-refs",
    ),
    ...conversationTestSteps,
    ...turnSchemaSteps,
    ...toolsSchemaSteps,
    ...ROUTER_SCHEMA_STEPS,
    appSenderSchemaSteps.find(
      (step) => step.id === "router.app-sender.agent-calls",
    )!,
    ...remoteSenderCallsSchemaSteps,
    ...mailSchemaSteps,
  ];
  for (const step of steps) db.exec(step.sql);
  applyWorkflowSchema(db);
  return { db, sql: createSql(db, () => true) };
}

function snapshotOf(sql: Sql, known?: KnownSecretMatch): ReadSnapshot {
  return {
    sql,
    as_of_seq: "1",
    port<T>(key: unknown): T {
      if (key === KNOWN_SECRETS && known !== undefined) return known as T;
      throw new Error("unregistered read port");
    },
  };
}

function writeBlob(
  root: string,
  content: unknown,
): {
  hash: string;
  size: number;
} {
  const bytes = new TextEncoder().encode(JSON.stringify(content));
  const hash = createHash("sha256").update(bytes).digest("hex");
  const target = objectPathFor(root, hash);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, bytes);
  return { hash, size: bytes.byteLength };
}

function seedSession(
  sql: Sql,
  input: {
    id: Id<"ses">;
    agent: string;
    project: Id<"prj">;
    parent?: Id<"ses"> | null;
    origin?: {
      project: Id<"prj">;
      workflow: string;
      instance: Id<"wfi">;
      step: string;
    } | null;
    seq: number;
  },
): void {
  sql.run(
    `INSERT INTO sessions
      (id, agent, project, workspace_kind, workspace_id, lifecycle, spawned_by, workflow_origin, created_seq, state_seq)
     VALUES (?, ?, ?, 'project', ?, 'open', ?, ?, ?, ?)`,
    [
      input.id,
      input.agent,
      input.project,
      input.project,
      input.parent ?? null,
      input.origin ? JSON.stringify(input.origin) : null,
      input.seq,
      input.seq,
    ],
  );
}

test("sessions tree builds parent/child links, redacts and truncates 160-char previews, and exposes last_error", () => {
  const root = mkdtempSync(join(tmpdir(), "lophn-wf-reads-"));
  const { db, sql } = openDb(join(root, "lophn.db"));
  try {
    insertInstance(sql, {
      id: WFI,
      project: PRJ,
      workflow: "eval-loop",
      input: "go",
      participants: {},
      steps: [],
      started_by: { kind: "user" },
      created_at: AT,
    });

    // Main session + spawned child (cross-project workspace) + unrelated session
    seedSession(sql, {
      id: SES_MAIN,
      agent: "lophn",
      project: PRJ,
      origin: {
        project: PRJ,
        workflow: "eval-loop",
        instance: WFI,
        step: "run",
      },
      seq: 1,
    });
    seedSession(sql, {
      id: SES_CHILD,
      agent: "coding_codex",
      project: OTHER_PRJ,
      parent: SES_MAIN,
      origin: {
        project: PRJ,
        workflow: "eval-loop",
        instance: WFI,
        step: "run",
      },
      seq: 2,
    });
    seedSession(sql, {
      id: SES_OTHER,
      agent: "lophn",
      project: PRJ,
      origin: {
        project: PRJ,
        workflow: "eval-loop",
        instance: WFI_OTHER,
        step: "run",
      },
      seq: 3,
    });

    // Long assistant message (>160 chars) with a known secret placed right across the 160-char boundary
    const secret = "TOP_SECRET_WORKFLOW_TOKEN_9876543210";
    const longText = `${"alpha ".repeat(25)}token=${secret} trailing details beyond one hundred sixty characters`;
    const blob = writeBlob(root, {
      schema_version: 1,
      parts: [{ kind: "text", text: longText }],
    });
    sql.run(
      `INSERT INTO messages (id, session, from_kind, from_ref, refs, delivery, turn, body, created_seq, created_at, state_seq)
       VALUES ('msg_a1', ?, 'agent', ?, '[]', 'next_turn', 'trn_m1', ?, 1, ?, 1)`,
      [SES_MAIN, SES_MAIN, blob.hash, AT],
    );
    sql.run(
      `INSERT INTO blob_refs (owner_kind, owner_key, field, hash, size_bytes, registered_seq)
       VALUES (?, 'msg_a1', ?, ?, ?, 1)`,
      [MESSAGE_BODY_OWNER_KIND, MESSAGE_BODY_FIELD, blob.hash, blob.size],
    );

    // Child session latest turn failed -> last_error set
    sql.run(
      `INSERT INTO turns (id, session, input_message, state, basis, started_at, limits, mode, finished_at, outcome_kind, outcome_reason, result, state_seq)
       VALUES ('trn_c1', ?, 'msg_c1', 'finished', ?, ?, '{"stall_ms":300000}', 'unattended', ?, 'failed', 'model_error', ?, 1)`,
      [SES_CHILD, HASH_ZERO, AT, AT, HASH_ZERO],
    );

    const registry = createKnownSecretRegistry();
    registry.register([secret]);
    const readyKnown: KnownSecretMatch = {
      match: (t) => registry.match(t),
      prefixFrom: (t) => registry.prefixFrom(t),
      ready: true,
    };
    const unreadyKnown: KnownSecretMatch = {
      match: (t) => registry.match(t),
      prefixFrom: (t) => registry.prefixFrom(t),
      ready: false,
    };

    const reads = createWorkflowReads();
    const res = reads.read.handle(snapshotOf(sql, readyKnown), CTX, {
      instance: WFI,
    });
    assert.ok(res.ok);
    const sessions = res.value.sessions!;
    assert.equal(sessions.length, 2);

    const main = sessions.find((s) => s.session === SES_MAIN)!;
    assert.equal(main.parent, null);
    assert.deepEqual(main.workspace, { kind: "project", id: PRJ });
    assert.equal(main.state, "idle");
    assert.equal(main.last_error, null);
    assert.ok(main.last_assistant_preview !== null);
    assert.ok(main.last_assistant_preview.length <= 160);
    assert.ok(main.last_assistant_preview.endsWith("…"));
    assert.ok(!main.last_assistant_preview.includes(secret));
    assert.ok(!main.last_assistant_preview.includes("TOP_SECRET"));

    const child = sessions.find((s) => s.session === SES_CHILD)!;
    assert.equal(child.parent, SES_MAIN);
    assert.deepEqual(child.workspace, { kind: "project", id: OTHER_PRJ });
    assert.equal(child.last_error, "model_error");
    assert.equal(child.last_assistant_preview, null);

    // Fail-closed when KNOWN_SECRETS is not ready yet: preview and error must not leak unredacted text
    const unready = reads.read.handle(snapshotOf(sql, unreadyKnown), CTX, {
      instance: WFI,
    });
    assert.ok(unready.ok);
    assert.equal(unready.value.sessions![0]!.last_assistant_preview, null);
    assert.equal(unready.value.sessions![1]!.last_error, null);

    // Later completed turn clears last_error
    sql.run(
      `INSERT INTO turns (id, session, input_message, state, basis, started_at, limits, mode, finished_at, outcome_kind, outcome_reason, result, state_seq)
       VALUES ('trn_c2', ?, 'msg_c2', 'finished', ?, ?, '{"stall_ms":300000}', 'unattended', ?, 'completed', 'answer_completed', ?, 2)`,
      [SES_CHILD, HASH_ZERO, AT, AT, HASH_ZERO],
    );
    const recovered = reads.read.handle(snapshotOf(sql, readyKnown), CTX, {
      instance: WFI,
    });
    assert.ok(recovered.ok);
    assert.equal(recovered.value.sessions![1]!.last_error, null);
  } finally {
    db.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test("refs extracts deduplicated explicit report refs in order independent of line cursor", () => {
  const { db, sql } = openDb();
  try {
    insertInstance(sql, {
      id: WFI,
      project: PRJ,
      workflow: "eval-loop",
      input: "go",
      participants: {},
      steps: [],
      started_by: { kind: "user" },
      created_at: AT,
    });
    const seq1 = appendLine(sql, WFI, AT, {
      kind: "report",
      by: { kind: "agent", session: SES_MAIN },
      step: "spec",
      task: "spec",
      text: "wrote spec",
      next: ["run"],
      session: "new",
      refs: ["specs/exp-01.md", "notes/context.txt"],
    });
    appendLine(sql, WFI, AT, {
      kind: "report",
      by: { kind: "agent", session: SES_MAIN },
      step: "run",
      task: "run",
      text: "no refs on this report",
      next: ["report"],
      session: "new",
    });
    appendLine(sql, WFI, AT, {
      kind: "report",
      by: { kind: "agent", session: SES_MAIN },
      step: "report",
      task: "report",
      text: "final report",
      next: [],
      session: "new",
      refs: ["notes/context.txt", "reports/final.md"],
    });

    const reads = createWorkflowReads();
    // Even with cursor past seq1, refs still reflects all explicit report refs of the instance.
    const res = reads.read.handle(snapshotOf(sql), CTX, {
      instance: WFI,
      cursor: seq1,
    });
    assert.ok(res.ok);
    assert.deepEqual(res.value.refs, [
      "specs/exp-01.md",
      "notes/context.txt",
      "reports/final.md",
    ]);
  } finally {
    db.close();
  }
});

test("inputs_json round-trips through ReadWorkflowInstance and ListWorkflowInstances summaries", () => {
  const { db, sql } = openDb();
  try {
    const inputs = {
      env: "prod",
      limit: 5,
      dry_run: false,
      tags: ["smoke", "nightly"],
      reviewer: "coding_codex",
    };
    insertInstance(sql, {
      id: WFI,
      project: PRJ,
      workflow: "release-check",
      input: "run release check",
      inputs,
      participants: {},
      steps: [],
      started_by: { kind: "user" },
      created_at: AT,
    });
    insertInstance(sql, {
      id: WFI_OTHER,
      project: PRJ,
      workflow: "legacy-wf",
      input: "no inputs",
      participants: {},
      steps: [],
      started_by: { kind: "user" },
      created_at: AT,
    });

    const reads = createWorkflowReads();
    const readWithInputs = reads.read.handle(snapshotOf(sql), CTX, {
      instance: WFI,
    });
    assert.ok(readWithInputs.ok);
    assert.deepStrictEqual(readWithInputs.value.instance.inputs, inputs);

    const readWithoutInputs = reads.read.handle(snapshotOf(sql), CTX, {
      instance: WFI_OTHER,
    });
    assert.ok(readWithoutInputs.ok);
    assert.equal(readWithoutInputs.value.instance.inputs, undefined);

    const listed = reads.list.handle(snapshotOf(sql), CTX, { project: PRJ });
    assert.ok(listed.ok);
    const byId = new Map(listed.value.instances.map((i) => [i.id, i]));
    assert.deepStrictEqual(byId.get(WFI)?.inputs, inputs);
    assert.equal(byId.get(WFI_OTHER)?.inputs, undefined);
  } finally {
    db.close();
  }
});

test("ReadWorkflowInstance reports code_changed when workflow folder diverges from code_snapshot and omits it for one_off", () => {
  const root = mkdtempSync(join(tmpdir(), "lophn-reads-code-changed-"));
  const { db, sql } = openDb();
  try {
    const wfDir = join(root, "projects", PRJ, "workflows", "nightly");
    mkdirSync(wfDir, { recursive: true });
    const yamlContent = "flow_sdk: 1.0.0\n";
    const initialFlow = 'import { report } from "@lophn/flow";\n';
    writeFileSync(join(wfDir, "workflow.yaml"), yamlContent, "utf8");
    writeFileSync(join(wfDir, "flow.ts"), initialFlow, "utf8");

    const sha = (s: string) =>
      createHash("sha256").update(Buffer.from(s, "utf8")).digest("hex");
    const manifest = JSON.stringify({
      version: 1,
      files: [
        {
          path: "flow.ts",
          blob_id: sha(initialFlow),
          size_bytes: Buffer.byteLength(initialFlow, "utf8"),
        },
        {
          path: "workflow.yaml",
          blob_id: sha(yamlContent),
          size_bytes: Buffer.byteLength(yamlContent, "utf8"),
        },
      ],
    });

    insertInstance(sql, {
      id: WFI,
      project: PRJ,
      workflow: "nightly",
      input: "run",
      code_snapshot: manifest,
      participants: {},
      steps: [],
      started_by: { kind: "user" },
      created_at: AT,
    });
    insertInstance(sql, {
      id: WFI_OTHER,
      project: PRJ,
      workflow: "one-off",
      input: "run once",
      one_off: true,
      code_snapshot: manifest,
      participants: {},
      steps: [],
      started_by: { kind: "user" },
      created_at: AT,
    });

    const reads = createWorkflowReads({ dataRoot: root });
    const unchanged = reads.read.handle(snapshotOf(sql), CTX, {
      instance: WFI,
    });
    assert.ok(unchanged.ok);
    assert.equal(unchanged.value.code_changed, false);

    writeFileSync(
      join(wfDir, "flow.ts"),
      `${initialFlow}// updated on disk\n`,
      "utf8",
    );
    const changed = reads.read.handle(snapshotOf(sql), CTX, { instance: WFI });
    assert.ok(changed.ok);
    assert.equal(changed.value.code_changed, true);

    const oneOff = reads.read.handle(snapshotOf(sql), CTX, {
      instance: WFI_OTHER,
    });
    assert.ok(oneOff.ok);
    assert.equal(oneOff.value.code_changed, undefined);
  } finally {
    db.close();
    rmSync(root, { recursive: true, force: true });
  }
});
