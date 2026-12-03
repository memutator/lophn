import assert from "node:assert/strict";
import { test } from "node:test";
import { formatTaskKey, taskRows, taskShownOf } from "./rules.ts";

test("formatTaskKey strips first-attempt suffix and formats retries cleanly", () => {
  assert.equal(formatTaskKey("implement"), "implement");
  assert.equal(formatTaskKey("implement#1"), "implement");
  assert.equal(formatTaskKey("implement#2"), "implement · #2");
  assert.equal(formatTaskKey("review/human#1"), "review");
  assert.equal(formatTaskKey("review/agent#3"), "review · #3");
});

test("taskShownOf and taskRows map caught flow task failures to handled while keeping blocked runs serious", () => {
  const failedTask = {
    key: "probe",
    step: null,
    kind: "agent",
    state: "failed" as const,
    assignee: null,
    started_at: "2026-10-22T00:00:00.000Z",
    seq: 1,
  };

  assert.equal(taskShownOf(failedTask, "running"), "blocked");
  assert.equal(
    taskShownOf(failedTask, "running", {
      flow: true,
      derivedStatus: "working",
    }),
    "handled",
  );
  assert.equal(
    taskShownOf(failedTask, "ended", {
      flow: true,
      derivedStatus: "ended",
    }),
    "handled",
  );
  assert.equal(
    taskShownOf(failedTask, "running", {
      flow: true,
      derivedStatus: "blocked",
    }),
    "blocked",
  );
  assert.equal(
    taskShownOf({ ...failedTask, step: "probe" }, "running", {
      flow: false,
      derivedStatus: "working",
    }),
    "blocked",
  );

  const detail = {
    instance: { state: "ended" as const },
    tasks: [failedTask],
    lines: [],
  };
  assert.equal(taskRows(detail)[0]?.shown, "blocked");
  assert.equal(
    taskRows(detail, { flow: true, derivedStatus: "ended" })[0]?.shown,
    "handled",
  );
});
