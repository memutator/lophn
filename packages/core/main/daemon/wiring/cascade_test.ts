import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { test } from "node:test";

import { ok } from "../../../../base/mod.ts";
import { removeProviderCredential } from "../../../../protocol/lophn-agent/providers.ts";
import { workflowFolder } from "../../../../protocol/workflows/mod.ts";
import {
  FOLLOW_UP_SESSION_SCHEMA_STEP,
  listFollowUps,
  WORKSPACE_LIFECYCLE_SCHEMA_STEP,
} from "../../../follow-ups/mod.ts";
import { openConnection } from "../../../storage/ledger/mod.ts";
import { WORKFLOW_DEFINITIONS_SCHEMA_STEP } from "../../../workflows/definitions.ts";
import { cascadeWiring } from "./cascade.ts";
import type { WiringContext } from "./context.ts";

const PRJ = "prj_01h00000000000000000000001";
const PVD = "pvd_01h00000000000000000000001";
const CRD = "crd_01h00000000000000000000001";

// 계정을 이름으로 가리키는 workflow는 계정을 지워도 그대로 남아 깨지므로, 지운 뒤 그 project에 고치라는 follow-up이 정확히 한 번 남아야 한다.
test("workflow가 label로 가리키는 provider 계정을 later로 지우면 그 project에 follow-up 하나가 생기고 같은 요청을 다시 보내도 둘째가 생기지 않는다", async () => {
  const root = await mkdtemp(`${tmpdir()}/lophn-account-cascade-`);
  try {
    const ledgerPath = `${root}/lophn.db`;
    const opened = openConnection(ledgerPath);
    assert.ok(opened.ok);
    try {
      // follow-up 표를 만드는 step이 옛 표를 옮기며 읽는다.
      opened.value.exec(`
        CREATE TABLE sdk_reviews (id TEXT PRIMARY KEY, created_at TEXT NOT NULL);
        CREATE TABLE sdk_features (
          id TEXT PRIMARY KEY, review TEXT, app TEXT, title TEXT, proposal TEXT,
          note_file TEXT, state TEXT, outcome TEXT, state_at TEXT
        );
      `);
      opened.value.exec(WORKSPACE_LIFECYCLE_SCHEMA_STEP.sql);
      opened.value.exec(FOLLOW_UP_SESSION_SCHEMA_STEP.sql);
      opened.value.exec(WORKFLOW_DEFINITIONS_SCHEMA_STEP.sql);
      opened.value.exec(`
        CREATE TABLE projects (id TEXT PRIMARY KEY, name TEXT NOT NULL);
        CREATE TABLE provider_credentials (id TEXT PRIMARY KEY, label TEXT, account TEXT);
        INSERT INTO projects VALUES ('${PRJ}', 'Shop');
        INSERT INTO provider_credentials VALUES ('${CRD}', 'Work', NULL);
        INSERT INTO workflow_definitions VALUES ('wfl_01h00000000000000000000001', '${PRJ}', 'deploy');
      `);
    } finally {
      opened.value.close();
    }
    const folder = workflowFolder(root, PRJ, "deploy");
    await mkdir(folder, { recursive: true });
    await writeFile(
      `${folder}/workflow.yaml`,
      "steps:\n  build:\n    credential: Work\n",
    );

    const clock = {
      now: () => "2026-02-01T00:00:00.000Z",
      nowMs: () => Date.parse("2026-02-01T00:00:00.000Z"),
    };
    let n = 1;
    const random = {
      fill(bytes: Uint8Array) {
        bytes.fill(n++);
      },
    };
    const built = await cascadeWiring().build!({
      ledgerPath,
      root: { path: root },
      clock,
      random,
      bus: { publish: () => {} },
      // 같은 선언에서 나오는 미리 보기는 object graph 시험이 본다. 여기서는 계정의 이름만 준다.
      objects: {
        cleanup: () => {},
        preview: (
          _q: unknown,
          ref: { kind: string; id: string },
          action: string,
        ) =>
          Promise.resolve(
            ok({
              action,
              target: { ...ref, label: "Work" },
              groups: [],
              objects: [],
            }),
          ),
      },
      peek: {},
      telemetry: { logger: { warn: () => {}, error: () => {} } },
      writer: { command: () => Promise.resolve(ok({ result: {} })) },
    } as unknown as WiringContext);
    assert.ok(built.ok);

    const send = (replayed: boolean) =>
      built.value.writer!({
        command: () =>
          Promise.resolve(
            ok({
              result: { provider: {}, removed_credential: CRD },
              replayed,
            }),
          ),
      } as never).command(
        {
          actor: "user",
          principal: "user:local",
          scope: { operations: [], targets: {} },
          conditions: {},
          credential_ref: "user",
        } as never,
        {
          command: removeProviderCredential.name,
          input: { provider: PVD, credential: CRD, clean_up: "later" },
        } as never,
      );

    assert.ok((await send(false)).ok);
    assert.ok((await send(true)).ok);

    const read = openConnection(ledgerPath);
    assert.ok(read.ok);
    const items = listFollowUps(read.value.sql, { origin: "cascade" });
    read.value.close();
    assert.strictEqual(items.length, 1);
    assert.deepStrictEqual(items[0]!.workspace, { kind: "project", id: PRJ });
    assert.strictEqual(items[0]!.source_ref, `provider_account:${CRD}`);
    assert.ok(items[0]!.body.includes("deploy"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
