import assert from "node:assert/strict";
import { test } from "node:test";
import { acpSnapshot, EMPTY_ACP_STATE } from "../../../protocol/acp/mod.ts";
import { codingSessionsSwitch } from "../../../protocol/coding-agent/relay.ts";
import { createEventClient } from "../../../shell/renderer/desktop/connection/events/client.ts";
import {
  createFakeSource,
  fakeAnswer,
} from "../../../shell/renderer/desktop/connection/events/fake-source.ts";
import { codingOf } from "./coding.ts";

const TERMINAL = "trm_01h455vb4pex5v6nkc6gd5f001";
const PROJECT = "prj_01h455vb4pex5v6nkc6gd5f001";

test("a coding conversation coalesces live AcpUpdated bursts per frame and notifies listeners once", async () => {
  const fake = createFakeSource({
    snapshots: [],
    consents: [],
    answers: [fakeAnswer(acpSnapshot, { ...EMPTY_ACP_STATE, seq: 3 })],
  });
  const source = codingOf(createEventClient(fake)).source({
    terminal: TERMINAL,
    coding: { harness: "claude", label: "Claude Code", project: PROJECT, cwd: "/work/phroner" },
  });
  let notifications = 0;
  let resolveFrame: (() => void) | null = null;
  const stop = source.changed!(() => {
    notifications += 1;
    resolveFrame?.();
    resolveFrame = null;
  });

  const first = await source.acp(TERMINAL);
  assert.ok(first.ok && first.value.seq === 3 && first.value.draft === null);
  notifications = 0;

  const nextFrame = new Promise<void>((resolve) => {
    resolveFrame = resolve;
  });
  fake.emitEvent({
    type: "AcpUpdated",
    terminal: TERMINAL,
    subject: null,
    at: new Date().toISOString(),
    payload: {
      terminal: TERMINAL,
      update: {
        type: "draft_set",
        key: "k1",
        content: [{ type: "text", text: "first" }],
      },
    },
  });
  fake.emitEvent({
    type: "AcpUpdated",
    terminal: TERMINAL,
    subject: null,
    at: new Date().toISOString(),
    payload: {
      terminal: TERMINAL,
      update: {
        type: "draft_set",
        key: "k2",
        content: [{ type: "text", text: "second" }],
      },
    },
  });
  // Still buffered before the frame flushes.
  assert.equal(notifications, 0);
  const before = await source.acp(TERMINAL);
  assert.ok(before.ok && before.value.draft === null);

  await nextFrame;
  assert.equal(notifications, 1);
  const next = await source.acp(TERMINAL);
  assert.ok(next.ok && next.value.draft?.key === "k2");
  stop();
});

test("StateChanged snapshot reload drops stale pending live updates before applying the new snapshot", async () => {
  let snapshotReads = 0;
  const fake = createFakeSource({
    snapshots: [],
    consents: [],
    answers: [
      fakeAnswer(acpSnapshot, () => {
        snapshotReads += 1;
        return {
          ...EMPTY_ACP_STATE,
          seq: snapshotReads === 1 ? 1 : 10,
        };
      }),
    ],
  });
  const source = codingOf(createEventClient(fake)).source({
    terminal: TERMINAL,
    coding: { harness: "claude", label: "Claude Code", project: PROJECT, cwd: "/work/phroner" },
  });
  let resolveReload: (() => void) | null = null;
  const stop = source.changed!(() => {
    resolveReload?.();
    resolveReload = null;
  });

  const first = await source.acp(TERMINAL);
  assert.ok(first.ok && first.value.seq === 1);

  const reloaded = new Promise<void>((resolve) => {
    resolveReload = resolve;
  });
  // Queue a live update, then immediately trigger a snapshot reload before the frame fires.
  fake.emitEvent({
    type: "AcpUpdated",
    terminal: TERMINAL,
    subject: null,
    at: new Date().toISOString(),
    payload: {
      terminal: TERMINAL,
      update: {
        type: "draft_set",
        key: "stale",
        content: [{ type: "text", text: "stale" }],
      },
    },
  });
  fake.emitEvent({
    type: "StateChanged",
    subject: null,
    at: new Date().toISOString(),
    payload: {
      changes: [{ name: "coding_sessions", id: null }],
    },
  });

  await reloaded;
  await new Promise((resolve) => setTimeout(resolve, 10));
  const after = await source.acp(TERMINAL);
  assert.ok(after.ok && after.value.seq === 10 && after.value.draft === null);
  stop();
});

test("switching a view always says the person confirmed", async () => {
  const seen: unknown[] = [];
  const fake = createFakeSource({
    snapshots: [],
    consents: [],
    answers: [
      fakeAnswer(codingSessionsSwitch, (input) => {
        seen.push(input);
        return { ok: true as const };
      }),
    ],
  });
  const stops = { turn: false, tasks: 0, queued: 1 };
  const done = await codingOf(createEventClient(fake)).switchView(TERMINAL, "gui", stops);
  assert.deepEqual(done, { ok: true, value: undefined });
  assert.equal(seen.length, 1);
  assert.deepEqual({ ...(seen[0] as object), key: "" }, {
    terminal: TERMINAL,
    to: "gui",
    confirmed: true,
    stops,
    key: "",
  });
  assert.ok((seen[0] as { key: string }).key.length > 0);
});

test("codingFeed retries loading snapshot after a failed read instead of returning the cached error forever", async () => {
  let attempts = 0;
  const base = createFakeSource({ snapshots: [], consents: [] });
  const fake = {
    ...base,
    call(input: Parameters<typeof base.call>[0]) {
      if (input.resource === acpSnapshot.resource && input.method === acpSnapshot.method) {
        attempts += 1;
        if (attempts < 3) {
          return Promise.resolve({
            ok: false as const,
            error: { code: "unavailable", message: "redaction pending" },
          });
        }
        return Promise.resolve({
          ok: true as const,
          value: { ...EMPTY_ACP_STATE, seq: 7 },
        });
      }
      return base.call(input);
    },
  };
  const source = codingOf(createEventClient(fake)).source({
    terminal: TERMINAL,
    coding: { harness: "claude", label: "Claude Code", project: PROJECT, cwd: "/work/phroner" },
  });
  const stop = source.changed!(() => {});

  const first = await source.acp(TERMINAL);
  assert.deepEqual(first, { ok: false, code: "unavailable" });
  assert.equal(attempts, 1);

  const second = await source.acp(TERMINAL);
  assert.deepEqual(second, { ok: false, code: "unavailable" });
  assert.equal(attempts, 2);

  const third = await source.acp(TERMINAL);
  assert.ok(third.ok && third.value.seq === 7);
  assert.equal(attempts, 3);
  stop();
});
