import assert from "node:assert/strict";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { err, ok } from "../../base/mod.ts";
import type { Id } from "../../protocol/base/ids.ts";
import { workflowRunDeskKey } from "../../protocol/coordinator/mod.ts";
import type { AgentAtWorkspace } from "../../protocol/lophn-agent/mod.ts";
import { createSql } from "../storage/ledger/sqlite.ts";
import { parseDeclaration } from "../workflows/declaration.ts";
import {
  COORDINATOR_AGENT_RUNTIMES_SCHEMA_STEP,
  COORDINATOR_START_OPTIONS_STEP,
  COORDINATOR_RUNS_SCHEMA_STEP,
} from "./schema.ts";
import {
  type CoordinatorDefinition,
  createCoordinatorService,
} from "./service.ts";
import { insertRun, loadRun, runOrigin, runHarnessChoice } from "./store.ts";

const PROJECT = "prj_01hzzzzzzzzzzzzzzzzzzzzzz1" as Id<"prj">;
const AGENT = {
  agent: "agt_1",
  workspace: { kind: "project", id: PROJECT },
} as unknown as AgentAtWorkspace;

function setup(definition: Partial<CoordinatorDefinition>) {
  const done: string[] = [];
  let sent = "";
  let n = 0;
  const service = createCoordinatorService(
    {
      project: async () => ok({ id: PROJECT, name: "docs" }),
      parse: parseDeclaration,
      definition: async () =>
        ok({
          name: "translate",
          id: "wfl_01hzzzzzzzzzzzzzzzzzzzzzz1",
          folder: "/data/workflows/translate",
          declaration:
            "coordinator: claude\ninputs:\n  locale:\n    type: text\n    label: Locale\n    required: true\n",
          doc: "Translate every catalog.",
          ...definition,
        }),
      agent: async (_project, handle, choice) => {
        if (handle === "reviewer") {
          return choice === "deep" || choice === undefined
            ? ok({
                ...AGENT,
                multipleRuntimes: true,
                agent: "agt_review" as AgentAtWorkspace["agent"],
              })
            : err({ code: "invalid_input", message: "unknown runtime choice" });
        }
        return handle === "claude"
          ? ok(AGENT)
          : err({ code: "not_found", message: "agent not found" });
      },
      open: async () => {
        done.push("open");
        return ok(undefined);
      },
      showTab: (_agent, _session, workflow) => done.push(`tab:${workflow}`),
      send: async (_session, _message, text) => {
        done.push("send");
        sent = text;
        return ok(undefined);
      },
      record: async (run) => {
        done.push("record");
        return ok({ ...run, started_at: "2026-12-08T00:00:00.000Z" });
      },
    },
    {
      newId: (prefix: string) => `${prefix}_${String(++n).padStart(26, "0")}`,
    } as never,
  );
  return { service, done, sent: () => sent };
}

// run이 잘못 열리면 사람의 대화와 token이 든다: coordinator가 없는 정의, 지침이 없는 정의, 틀린 입력은 session을 열기 전에 막는다.
test("a coordinator run opens one session with the playbook and inputs, and nothing opens for a definition that is not startable", async () => {
  const good = setup({});
  const started = await good.service.start({
    workflow: "docs/translate",
    inputs: { locale: "ko" },
    text: "",
  });
  assert.ok(started.ok, JSON.stringify(started));
  // 탭은 그 run의 workflow desk(`<정의 id>:<run session id>`)로 요청한다.
  assert.deepStrictEqual(good.done, [
    "open",
    "record",
    "send",
    `tab:${workflowRunDeskKey("wfl_01hzzzzzzzzzzzzzzzzzzzzzz1", started.value.session)}`,
  ]);
  assert.deepStrictEqual(started.value.inputs, { locale: "ko" });
  assert.match(good.sent(), /Translate every catalog\./);
  assert.match(good.sent(), /"locale": "ko"/);
  assert.match(good.sent(), /\/data\/workflows\/translate/);

  for (const [definition, inputs, code] of [
    [{ declaration: "steps: {}\n" }, { locale: "ko" }, "conflict"],
    [{ doc: null }, { locale: "ko" }, "conflict"],
    [{}, {}, "invalid_input"],
    [{ declaration: "coordinator: nobody\n" }, {}, "not_found"],
  ] as const) {
    const bad = setup(definition);
    const refused = await bad.service.start({
      workflow: "docs/translate",
      inputs,
      text: "",
    });
    assert.ok(
      !refused.ok && refused.error.code === code,
      JSON.stringify(refused),
    );
    assert.deepStrictEqual(bad.done, []);
  }
});

test("workflow runtime choices belong to participants and carry through the local run's team", async () => {
  const definition = {
    declaration: `coordinator: claude
agents: [reviewer]
inputs:
  worker: { type: agent, default: reviewer-home, when: { field: enabled, truthy: true } }
  enabled: { type: boolean, default: false }
`,
  };
  const { service, done, sent } = setup(definition);
  const rejected: Record<string, string>[] = [
    { "reviewer-home": "deep" },
    { reviewer: "missing" },
    {},
  ];
  for (const agent_runtimes of rejected) {
    const result = await service.start({
      workflow: "docs/translate",
      text: "",
      agent_runtimes,
    });
    assert.ok(!result.ok && result.error.code === "invalid_input");
    assert.deepStrictEqual(done, []);
  }
  const result = await service.start({
    workflow: "docs/translate",
    text: "",
    agent_runtimes: { reviewer: "deep" },
  });
  assert.ok(result.ok);
  assert.deepStrictEqual(result.value.agent_runtimes, { agt_review: "deep" });
  assert.match(sent(), /selected by the person: \{"reviewer":"deep"\}/);
  assert.doesNotMatch(sent(), /--harness-choice/);
  const delegated = await service.start({
    agent_runtimes: { reviewer: null },
    workflow: "docs/translate",
    text: "",
  });
  assert.ok(delegated.ok);
  assert.equal(delegated.value.agent_runtimes, undefined);
  assert.match(sent(), /runtime you may choose: \["reviewer"\]/);
  assert.match(sent(), /agent card <agent>/);
  assert.match(sent(), /--harness-choice <key>/);
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(COORDINATOR_RUNS_SCHEMA_STEP.sql);
    db.exec(`CREATE TABLE sessions (id TEXT PRIMARY KEY, spawned_by TEXT, project TEXT);
      INSERT INTO coordinator_runs VALUES ('old', 'old-project', 'old-workflow', 'translate', '{}', '2026-12-08T00:00:00Z');`);
    db.exec(COORDINATOR_AGENT_RUNTIMES_SCHEMA_STEP.sql);
    db.exec(COORDINATOR_START_OPTIONS_STEP.sql);
    const sql = createSql(db, () => true);
    assert.equal(loadRun(sql, "old")?.agent_runtimes, undefined);
    insertRun(sql, result.value);
    sql.run(
      "INSERT INTO sessions VALUES (?, NULL, ?), ('child', ?, ?), ('grandchild', 'child', ?), ('other', 'child', 'elsewhere')",
      [result.value.session, PROJECT, result.value.session, PROJECT, PROJECT],
    );
    assert.deepEqual(loadRun(sql, result.value.session), result.value);
    assert.equal(
      runOrigin(sql, "grandchild")?.desk,
      workflowRunDeskKey(result.value.workflow_id, result.value.session),
    );
    assert.deepEqual(runOrigin(sql, "other"), {
      run: result.value.session,
      workflow: result.value.workflow_id,
      desk: undefined,
    });
    assert.equal(runHarnessChoice(sql, "child", PROJECT, "agt_review"), "deep");
    assert.equal(
      runHarnessChoice(sql, "child", "other-project", "agt_review"),
      undefined,
    );
    assert.equal(
      runHarnessChoice(sql, "other-run", PROJECT, "agt_review"),
      undefined,
    );
  } finally {
    db.close();
  }
});
