import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ok } from "../../../../base/mod.ts";
import {
  assignmentOf,
  BLOB_CAPACITY_MAX_BYTES,
  objectPathFor,
  purposesPathFor,
  unreferencedPathFor,
} from "../mod.ts";
import { trimCapacity } from "./gc.ts";
import { runMaintenanceGc } from "./maintenance.ts";

const purposesPath = (root: string, hash: string) => {
  const path = purposesPathFor(root, hash);
  assert.ok(path.ok);
  return path.value;
};
const markerPath = (root: string, hash: string) => {
  const path = unreferencedPathFor(root, hash);
  assert.ok(path.ok);
  return path.value;
};

async function put(path: string, body: string): Promise<void> {
  await mkdir(path.slice(0, path.lastIndexOf("/")), { recursive: true });
  await writeFile(path, body);
}

// 본문이 있는 hash의 목적 기록은 용량 정리의 근거라 남아야 하고, 본문이 없다고
// 확인된 hash의 기록만 지운다.
test("정지 유지보수는 본문이 없는 hash의 기록만 지우고 있는 hash의 기록은 남긴다", async () => {
  const root = await mkdtemp(join(tmpdir(), "maintenance-gc-"));
  try {
    const kept = "a1".padEnd(64, "0");
    const collected = "b2".padEnd(64, "0");
    const orphan = "c3".padEnd(64, "0");
    const nowMs = 10_000_000;
    const purpose = `${JSON.stringify({ purpose: "other" })}\n`;
    const marked = (atMs: number) =>
      `${JSON.stringify({ unreferenced_at_ms: atMs })}\n`;
    for (const hash of [kept, collected, orphan]) {
      await put(purposesPath(root, hash), purpose);
    }
    await put(objectPathFor(root, kept), "kept");
    await put(objectPathFor(root, collected), "collected");
    await put(markerPath(root, kept), marked(nowMs));
    await put(markerPath(root, collected), marked(0));
    await put(markerPath(root, orphan), marked(0));

    const outcome = await runMaintenanceGc({
      root,
      conditions: () => ({
        preparationsBlocked: true,
        commandsBlocked: true,
        writerStopped: true,
      }),
      fields: () => [],
      listReferenceRows: async () => ok([]),
      nowMs: () => nowMs,
      graceMs: 1_000,
    });
    assert.deepStrictEqual(outcome, {
      ok: true,
      value: { deleted: [collected], blocked: [], failed: [] },
    });

    const exists = existsSync;
    assert.ok(exists(objectPathFor(root, kept)));
    assert.ok(exists(purposesPath(root, kept)));
    assert.ok(exists(markerPath(root, kept)));
    for (const hash of [collected, orphan]) {
      assert.ok(!exists(objectPathFor(root, hash)));
      assert.ok(!exists(purposesPath(root, hash)));
      assert.ok(!exists(markerPath(root, hash)));
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("trimCapacity는 512MB를 넘긴 model_call·tool_call 참조 blob을 오래된 것부터 지우고 permanent·준비 중·유예 안 미참조 blob은 남긴다", async () => {
  const cap = BLOB_CAPACITY_MAX_BYTES.model_call_body;
  // 4개(preparing + oldest + older + newest) 합이 상한을 넘고, 가장 오래된 2개를 지우면 상한 안으로 들어온다.
  const chunk = Math.floor(cap / 3);
  const oldestModel = "11".padEnd(64, "0");
  const olderTool = "22".padEnd(64, "0");
  const newestModel = "33".padEnd(64, "0");
  const sharedPermanent = "44".padEnd(64, "0");
  const preparingBlob = "55".padEnd(64, "0");
  const unrefInGrace = "66".padEnd(64, "0");

  const rules = [
    {
      owner_kind: "message",
      field: "body",
      retention: { kind: "permanent" as const },
    },
    {
      owner_kind: "model_call",
      field: "input",
      retention: {
        kind: "capacity" as const,
        category: "model_call_body" as const,
      },
    },
    {
      owner_kind: "tool_call",
      field: "output",
      retention: {
        kind: "capacity" as const,
        category: "model_call_body" as const,
      },
    },
  ];
  // permanent와 capacity가 같은 hash를 참조해도 permanent가 이겨야 한다.
  const assignment = assignmentOf(
    rules,
    [
      { hash: oldestModel, owner_kind: "model_call", field: "input" },
      { hash: olderTool, owner_kind: "tool_call", field: "output" },
      { hash: newestModel, owner_kind: "model_call", field: "input" },
      { hash: sharedPermanent, owner_kind: "message", field: "body" },
      { hash: sharedPermanent, owner_kind: "tool_call", field: "output" },
      { hash: preparingBlob, owner_kind: "model_call", field: "input" },
    ],
    new Map([[unrefInGrace, "input"]]),
  );
  assert.equal(assignment.get(sharedPermanent)?.permanent, true);
  assert.equal(assignment.get(oldestModel)?.permanent, false);
  assert.equal(assignment.get(olderTool)?.permanent, false);

  const removed: string[] = [];
  const nowMs = 10_000_000;
  const outcome = await trimCapacity(
    {
      root: "/tmp/unused",
      listInstalled: async () =>
        ok([
          // 총 capacity(non-permanent) 사용량: 4 * chunk + unrefInGrace(1024) > cap (초과분 ~ 2*chunk + 1024)
          {
            hash: sharedPermanent,
            observedAtMs: 1,
            registeredAtMs: 1,
            sizeBytes: chunk,
          },
          {
            hash: preparingBlob,
            observedAtMs: 2,
            registeredAtMs: 2,
            sizeBytes: chunk,
          },
          {
            hash: unrefInGrace,
            observedAtMs: 3,
            registeredAtMs: 3,
            sizeBytes: 1024,
          },
          {
            hash: oldestModel,
            observedAtMs: 10,
            registeredAtMs: 10,
            sizeBytes: chunk,
          },
          {
            hash: olderTool,
            observedAtMs: 20,
            registeredAtMs: 20,
            sizeBytes: chunk,
          },
          {
            hash: newestModel,
            observedAtMs: 30,
            registeredAtMs: 30,
            sizeBytes: chunk,
          },
        ]),
      listReferences: async () =>
        ok([
          { hash: oldestModel },
          { hash: olderTool },
          { hash: newestModel },
          { hash: sharedPermanent },
          { hash: preparingBlob },
        ]),
      listUnreferenced: async () => ok(new Map([[unrefInGrace, nowMs - 100]])),
      preparationRefs: async () => ok([{ hash: preparingBlob }]),
      removeBlob: async (hash) => {
        removed.push(hash);
        return ok(undefined);
      },
      listTmp: async () => ok([]),
      removeTmp: async () => ok(undefined),
      nowMs: () => nowMs,
      graceMs: 10_000,
    },
    assignment,
  );
  assert.ok(outcome.ok, JSON.stringify(outcome));
  // oldestModel + olderTool이 지워져 상한 아래로 줄어들고, permanent·preparing·유예 안 미참조·최신은 남는다.
  assert.deepStrictEqual(outcome.value.deleted, [oldestModel, olderTool]);
  assert.deepStrictEqual(removed, [oldestModel, olderTool]);
});

test("용량 정리로 본문 blob 파일이 지워진 model_call_output과 tool_call_output을 읽으면 unavailable로 깔끔하게 답한다", async () => {
  const { turnBodyRead } = await import(
    "../../../lophn-agent/run-loop/turn-body-reads.ts"
  );
  const { err } = await import("../../../../base/mod.ts");
  const hash = "ab".repeat(32);
  const read = turnBodyRead({
    snapshot: (fn) =>
      fn(
        {
          get: (sql: string) => {
            if (
              sql.includes("from model_calls") ||
              sql.includes("from tool_calls")
            ) {
              return {
                id: "mcl_01hzzzzzzzzzzzzzzzzzzzzzza",
                turn: "trn_01hzzzzzzzzzzzzzzzzzzzzzza",
                hash,
              };
            }
            if (sql.includes("from blob_refs")) {
              return { hash, size_bytes: 128 };
            }
            return undefined;
          },
          all: () => [],
        } as never,
        "1",
      ),
    bytes: async () => err({ code: "not_found", message: "evicted" }),
  });
  for (const [kind, id] of [
    ["model_call_output", "mcl_01hzzzzzzzzzzzzzzzzzzzzzza"],
    ["tool_call_output", "tcl_01hzzzzzzzzzzzzzzzzzzzzzza"],
  ] as const) {
    const res = await read.handle(
      { actor: "machine", principal: "machine:test" } as never,
      { kind, id },
    );
    assert.equal(res.ok, false);
    assert.equal(res.error.code, "unavailable");
  }
});
