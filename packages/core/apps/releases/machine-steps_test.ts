import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { test } from "node:test";
import {
  FOLLOW_UP_MACHINE_STEP_SCHEMA_STEP,
  FOLLOW_UP_SESSION_SCHEMA_STEP,
  insertFollowUp,
  listFollowUps,
  reportFollowUp,
  WORKSPACE_LIFECYCLE_SCHEMA_STEP,
} from "../../follow-ups/mod.ts";
import { openConnection } from "../../storage/ledger/mod.ts";
import { sdkReviewSchemaSteps } from "../sdk-status/schema.ts";
import { openMachineStepFollowUps } from "./machine-steps.ts";

const APP = "app_01hzzzzzzzzzzzzzzzzzzzzz01";
const OTHER = "app_01hzzzzzzzzzzzzzzzzzzzzz02";

// 표를 다시 만드는 step이 사람의 follow-up을 잃으면 안 되고, 컴퓨터마다 확인할 일은 끝낸 뒤 다시 따라가도 또 열리면 안 된다.
test("the origin step keeps existing follow-ups, and a machine step opens once per app even after it is done", async () => {
  const root = await mkdtemp(`${tmpdir()}/lophn-machine-steps-`);
  const opened = openConnection(`${root}/lophn.db`);
  assert.ok(opened.ok);
  try {
    for (const step of [
      ...sdkReviewSchemaSteps,
      WORKSPACE_LIFECYCLE_SCHEMA_STEP,
      FOLLOW_UP_SESSION_SCHEMA_STEP,
    ]) {
      opened.value.exec(step.sql);
    }
    let seq = 1;
    const tx = {
      sql: opened.value.sql,
      now: () => "2026-12-06T00:00:00.000Z",
      newId: (prefix: string) =>
        `${prefix}_01hzzzzzzzzzzzzzzzzzzzz${String(seq++).padStart(3, "0")}`,
    };
    const kept = insertFollowUp(tx, {
      workspace: { kind: "app", id: APP as never },
      origin: "app_sdk",
      source_ref: "app-ui-2.13.0.md",
      title: "Use icons",
      body: "Proposal",
      session: "ses_01hzzzzzzzzzzzzzzzzzzzzz01" as never,
    });
    opened.value.exec(FOLLOW_UP_MACHINE_STEP_SCHEMA_STEP.sql);
    assert.deepStrictEqual(listFollowUps(tx.sql), [kept]);

    const steps = [
      { id: "ffmpeg", title: "Install ffmpeg", check: "Run ffmpeg -version." },
    ];
    const first = openMachineStepFollowUps(tx, {
      app: APP,
      release: "r4",
      steps,
    });
    assert.equal(first.length, 1);
    assert.equal(first[0]?.origin, "machine_step");
    assert.match(first[0]!.body, /Run ffmpeg -version\./);
    assert.equal(
      reportFollowUp(tx, first[0]!.id, "done", "installed")?.state,
      "done",
    );
    assert.deepStrictEqual(
      openMachineStepFollowUps(tx, { app: APP, release: "r5", steps }),
      [],
    );
    assert.equal(
      openMachineStepFollowUps(tx, { app: OTHER, release: "r2", steps }).length,
      1,
    );
  } finally {
    opened.value.close();
    await rm(root, { recursive: true, force: true });
  }
});
