import assert from "node:assert/strict";
import { cp, readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  createPluginRig,
  flushAll,
} from "../../../tests/support/plugins/rig.ts";
import { err, manualClock, ok } from "../../base/mod.ts";
import {
  ATTACHMENT_RESOLVE_MS,
  ATTACHMENT_SEARCH_MS,
  ATTACHMENT_TEXT_MAX_BYTES,
} from "../../protocol/plugins/mod.ts";
import type { AuthenticatedContext } from "../../protocol/server/mod.ts";
import { createPluginReports } from "./reports.ts";
import { createPluginRoutes } from "./routes.ts";

const FOLDER = fileURLToPath(
  new URL(
    "../../../tests/support/plugins/fake-attachment-source/",
    import.meta.url,
  ),
);

const closers: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of closers.splice(0)) await close();
});

const who = (actor: string, principal = "local"): AuthenticatedContext => ({
  principal,
  actor,
  scope: { operations: [], targets: {} },
  conditions: {},
  credential_ref: "ref",
});
const person = who("user");
const device = who("user", "device:other-computer");
const agent = who("agent:ses_01JABCDEFGHJKMNPQRSTVWXYZ0", "agent");

type RecordedAnswers = {
  search: Record<string, unknown>;
  resolve: Record<string, unknown>;
};

async function prepare() {
  const answers = JSON.parse(
    await readFile(join(FOLDER, "answers.json"), "utf8"),
  ) as RecordedAnswers;
  const rig = await createPluginRig({
    other: {
      backend: true,
      contributes: [
        { kind: "value", id: "badge", place: "session_badge", title: "Badge" },
      ],
    },
    "untrusted-src": {
      backend: true,
      contributes: [
        { kind: "attachment_source", id: "items", title: "Untrusted" },
      ],
    },
    "off-src": {
      backend: true,
      contributes: [{ kind: "attachment_source", id: "items", title: "Off" }],
    },
  });
  closers.push(rig.close);
  await cp(FOLDER, rig.dirOf("fake-attachment-source"), { recursive: true });
  await rig.host.rescan("fake-attachment-source");

  await rig.approve("fake-attachment-source");
  await rig.approve("other");
  await rig.approve("off-src");
  await rig.setOff("off-src", true);
  await rig.lifecycle.apply("fake-attachment-source", "retry");
  await rig.lifecycle.apply("other", "retry");

  const timers = { set: () => 0, clear: () => undefined };
  const routes = createPluginRoutes({
    dataRoot: rig.root,
    host: rig.host,
    callApp: () =>
      Promise.resolve(err({ code: "unavailable", message: "no app" })),
    backends: rig.backends,
    failures: rig.failures,
    logs: {
      append: async () => undefined,
      read: async () => ({ lines: [], truncated: false }),
    },
    values: { list: () => [], set: () => null, clear: () => undefined },
    bundles: { get: async () => "none" } as never,
    lifecycle: rig.lifecycle,
    reports: createPluginReports(timers),
    fs: rig.fs,
    timers,
    clock: manualClock(Date.UTC(2026, 0, 1)),
    trust: { get: () => [], save: () => ok(undefined) },
    off: { get: () => [], save: () => ok(undefined) },
    isDevice: (ctx) => ctx.principal.startsWith("device:"),
    attached: () => false,
  });
  const reads = new Map(routes.reads);
  const call = (route: string, ctx: AuthenticatedContext, input: unknown) => {
    const handler = reads.get(route);
    assert.ok(handler !== undefined, `missing handler for ${route}`);
    return handler(ctx, input);
  };

  rig.onReceive = (child, message) => {
    if (message.type === "attachment_search") {
      const query = message.query as string;
      if (query === "hang") return;
      child.emit({
        type: "attachment_result",
        call: message.call,
        result: answers.search[query] ?? { items: [] },
      });
    } else if (message.type === "attachment_resolve") {
      const id = message.id as string;
      if (id === "hang") return;
      if (id === "throw") {
        child.emit({
          type: "fail",
          contribution: message.contribution,
          message: "boom",
          call: message.call,
        });
        return;
      }
      child.emit({
        type: "attachment_result",
        call: message.call,
        result: answers.resolve[id],
      });
    }
  };

  return { rig, call };
}

test("기기 자격과 사람이 아닌 호출은 forbidden, 꺼졌거나 믿지 않은 plugin과 다른 기여는 not_found이며 어느 경우에도 backend에 메시지가 가지 않는다", async () => {
  const { rig, call } = await prepare();
  const receivedCount = () =>
    rig.children.reduce(
      (sum, child) =>
        sum +
        child.received.filter(
          (m) =>
            m.type === "attachment_search" || m.type === "attachment_resolve",
        ).length,
      0,
    );

  const denied: [
    string,
    string,
    AuthenticatedContext,
    Record<string, unknown>,
    string,
  ][] = [
    [
      "device search",
      "plugins/attachment_search",
      device,
      {
        plugin: "fake-attachment-source",
        contribution: "notes",
        query: "",
        limit: 5,
      },
      "forbidden",
    ],
    [
      "device resolve",
      "plugins/attachment_resolve",
      device,
      {
        plugin: "fake-attachment-source",
        contribution: "notes",
        id: "note-url",
      },
      "forbidden",
    ],
    [
      "agent search",
      "plugins/attachment_search",
      agent,
      {
        plugin: "fake-attachment-source",
        contribution: "notes",
        query: "",
        limit: 5,
      },
      "forbidden",
    ],
    [
      "agent resolve",
      "plugins/attachment_resolve",
      agent,
      {
        plugin: "fake-attachment-source",
        contribution: "notes",
        id: "note-url",
      },
      "forbidden",
    ],
    [
      "untrusted search",
      "plugins/attachment_search",
      person,
      { plugin: "untrusted-src", contribution: "items", query: "", limit: 5 },
      "not_found",
    ],
    [
      "off resolve",
      "plugins/attachment_resolve",
      person,
      { plugin: "off-src", contribution: "items", id: "1" },
      "not_found",
    ],
    [
      "non-attachment_source contribution search",
      "plugins/attachment_search",
      person,
      { plugin: "other", contribution: "badge", query: "", limit: 5 },
      "not_found",
    ],
    [
      "non-attachment_source contribution resolve",
      "plugins/attachment_resolve",
      person,
      { plugin: "other", contribution: "badge", id: "1" },
      "not_found",
    ],
    [
      "unknown contribution",
      "plugins/attachment_resolve",
      person,
      {
        plugin: "fake-attachment-source",
        contribution: "missing",
        id: "note-url",
      },
      "not_found",
    ],
  ];

  for (const [label, route, ctx, input, expected] of denied) {
    const res = await call(route, ctx, input);
    assert.equal(res.ok, false, label);
    assert.equal(res.error.code, expected, label);
  }
  assert.equal(receivedCount(), 0);

  // 정상 호출: limit까지 자르고, plugin에는 친 글·한도·고른 id만 가며, url이 없으면 lophn-attachment uri를 짓는다.
  const searched = await call("plugins/attachment_search", person, {
    plugin: "fake-attachment-source",
    contribution: "notes",
    query: "many",
    limit: 2,
  });
  assert.equal(searched.ok, true);
  assert.deepEqual(searched.value, {
    items: [
      { id: "m-1", title: "Item 1" },
      { id: "m-2", title: "Item 2" },
    ],
  });

  const withUrl = await call("plugins/attachment_resolve", person, {
    plugin: "fake-attachment-source",
    contribution: "notes",
    id: "note-url",
  });
  assert.equal(withUrl.ok, true);
  assert.deepEqual(withUrl.value, {
    text: "Check migrations before release.",
    title: "Release checklist",
    uri: "https://example.test/notes/release",
    truncated: false,
  });

  const withoutUrl = await call("plugins/attachment_resolve", person, {
    plugin: "fake-attachment-source",
    contribution: "notes",
    id: "note-inject",
  });
  assert.equal(withoutUrl.ok, true);
  assert.equal(
    (withoutUrl.value as { uri: string }).uri,
    "lophn-attachment:plugin.fake-attachment-source.notes/note-inject",
  );
  assert.equal((withoutUrl.value as { truncated: boolean }).truncated, false);

  const fakeChild = rig.children.find(
    (c) => c.plugin === "fake-attachment-source",
  );
  const asked = fakeChild?.received.filter(
    (m) => m.type === "attachment_search" || m.type === "attachment_resolve",
  );
  assert.equal(asked?.length, 3);
  for (const message of asked ?? []) {
    assert.equal("session" in message, false);
    assert.equal("workspace" in message, false);
    assert.equal("conversation" in message, false);
  }
});

test("16 KiB를 넘는 풀기 글은 UTF-8 글자 경계에서 잘리고 truncated가 서며, 기한 넘김·꼴 틀림·던짐은 unavailable과 attachment:<id> 실패 한 줄로 끝난다", async () => {
  const { rig, call } = await prepare();

  // 16382 ASCII + 4-byte emoji(surrogate pair) + "rest": emoji를 가르지 않고 16382 bytes에서 잘린다.
  const longRes = await call("plugins/attachment_resolve", person, {
    plugin: "fake-attachment-source",
    contribution: "notes",
    id: "note-long",
  });
  assert.equal(longRes.ok, true);
  const longVal = longRes.value as {
    text: string;
    title: string;
    uri: string;
    truncated: boolean;
  };
  assert.equal(longVal.truncated, true);
  assert.ok(
    Buffer.byteLength(longVal.text, "utf8") <= ATTACHMENT_TEXT_MAX_BYTES,
  );
  assert.equal(longVal.text, "a".repeat(16382));

  // 찾기 5초 기한 넘김
  const searchPending = call("plugins/attachment_search", person, {
    plugin: "fake-attachment-source",
    contribution: "notes",
    query: "hang",
    limit: 5,
  });
  assert.equal(rig.expire(ATTACHMENT_SEARCH_MS - 1), 0);
  assert.equal(rig.expire(ATTACHMENT_SEARCH_MS), 1);
  const searchTimedOut = await searchPending;
  assert.equal(searchTimedOut.ok, false);
  assert.equal(searchTimedOut.error.code, "unavailable");

  // 풀기 10초 기한 넘김
  const resolvePending = call("plugins/attachment_resolve", person, {
    plugin: "fake-attachment-source",
    contribution: "notes",
    id: "hang",
  });
  assert.equal(rig.expire(ATTACHMENT_RESOLVE_MS - 1), 0);
  assert.equal(rig.expire(ATTACHMENT_RESOLVE_MS), 1);
  const resolveTimedOut = await resolvePending;
  assert.equal(resolveTimedOut.ok, false);
  assert.equal(resolveTimedOut.error.code, "unavailable");

  // 꼴 틀린 찾기·풀기 답
  const badSearch = await call("plugins/attachment_search", person, {
    plugin: "fake-attachment-source",
    contribution: "notes",
    query: "bad",
    limit: 5,
  });
  assert.equal(badSearch.ok, false);
  assert.equal(badSearch.error.code, "unavailable");

  const badResolve = await call("plugins/attachment_resolve", person, {
    plugin: "fake-attachment-source",
    contribution: "notes",
    id: "note-bad",
  });
  assert.equal(badResolve.ok, false);
  assert.equal(badResolve.error.code, "unavailable");

  // handler가 던진 경우: backend의 fail이 한 번만 기록한다(자리도 attachment:notes).
  const threw = await call("plugins/attachment_resolve", person, {
    plugin: "fake-attachment-source",
    contribution: "notes",
    id: "throw",
  });
  assert.equal(threw.ok, false);
  assert.equal(threw.error.code, "unavailable");

  await flushAll();
  const recorded = await rig.failures.read({
    plugin: "fake-attachment-source",
  });
  assert.deepEqual(
    recorded.failures.map((f) => ({
      kind: f.kind,
      code: f.code,
      place: f.place,
      contribution: f.contribution,
    })),
    [
      {
        kind: "contract",
        code: "timeout",
        place: "attachment:notes",
        contribution: "notes",
      },
      {
        kind: "contract",
        code: "timeout",
        place: "attachment:notes",
        contribution: "notes",
      },
      {
        kind: "contract",
        code: "result_invalid",
        place: "attachment:notes",
        contribution: "notes",
      },
      {
        kind: "contract",
        code: "result_invalid",
        place: "attachment:notes",
        contribution: "notes",
      },
      {
        kind: "plugin",
        code: "handler_threw",
        place: "attachment:notes",
        contribution: "notes",
      },
    ],
  );
});
