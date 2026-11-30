import assert from "node:assert/strict";
import { test } from "node:test";
import { ok } from "../../../base/mod.ts";
import type { ToolCallInput } from "../../../protocol/apps/calls/mod.ts";
import {
  type AppViewEventPayload,
  type AppViewsOpenInput,
  appViewsLogError,
  appViewsOpenInputSchema,
} from "../../../protocol/apps/views.ts";
import { createOwnedTables } from "../../../protocol/objects/owned.ts";
import { appViewErrorLogHandler } from "../runtime/view-errors.ts";
import { type AppViewsPorts, createAppViews, VIEWS_PER_OWNER } from "./mod.ts";

const APP = "app_00000000000000000000000001";
const OTHER_APP = "app_00000000000000000000000002";
const REL_1 = "rel_00000000000000000000000001";
const REL_2 = "rel_00000000000000000000000002";
const HASH_1 = "1".repeat(64);
const HASH_2 = "2".repeat(64);
const HASH_P = "3".repeat(64);

type Release = {
  app: string;
  bundle_hash: string;
  operations: string[];
  commands: string[];
  subscriptions: { source: string; event: string; machine?: string }[];
};

// 앱 하나(live release 둘, preview 하나)와 다른 앱 하나. 호출 경로는 받은 입력을 남기고 성공으로 답한다.
function fakeWorld() {
  const releases = new Map<string, Release>([
    [
      REL_1,
      {
        app: APP,
        bundle_hash: HASH_1,
        operations: ["save"],
        commands: ["export"],
        subscriptions: [{ source: "ops", event: "limit" }],
      },
    ],
    [
      REL_2,
      {
        app: APP,
        bundle_hash: HASH_2,
        operations: ["save"],
        commands: [],
        subscriptions: [{ source: "ops", event: "limit" }],
      },
    ],
    [
      "rel_00000000000000000000000009",
      {
        app: OTHER_APP,
        bundle_hash: "9".repeat(64),
        operations: ["wipe"],
        commands: [],
        subscriptions: [{ source: "ops", event: "limit", machine: "laptop" }],
      },
    ],
  ]);
  const state = {
    running: REL_1 as string | null,
    preview: {
      release: null as string | null,
      process_nonce: "preview-nonce",
      operations: ["draft"],
    } as {
      release: string | null;
      process_nonce: string;
      operations: string[];
    } | null,
  };
  const calls: ToolCallInput[] = [];
  const published: { app: string; payload: AppViewEventPayload }[] = [];
  const ports: AppViewsPorts = {
    deviceKind: (owner) => (owner.startsWith("device:") ? "phone" : null),
    appStatus: (app) =>
      ok(app === APP || app === OTHER_APP ? ("active" as const) : null),
    live: (app) =>
      Promise.resolve(
        ok(
          app === APP && state.running !== null
            ? { release: state.running, process_nonce: `live-${state.running}` }
            : app === OTHER_APP
              ? {
                  release: "rel_00000000000000000000000009",
                  process_nonce: "other",
                }
              : null,
        ),
      ),
    preview: (app) =>
      Promise.resolve(
        ok(
          app === APP && state.preview !== null
            ? {
                release: state.preview.release,
                bundle_hash: HASH_P,
                process_nonce: state.preview.process_nonce,
                declaration: {
                  bundle_hash: HASH_P,
                  screen: { path: "/screens/preview_main/index.html" },
                  phone_screens: [{ key: "mobile" }],
                  components: [],
                  subscriptions: [],
                },
              }
            : null,
        ),
      ),
    release(app, release) {
      const found = releases.get(release);
      if (found === undefined || found.app !== app) return ok(null);
      return ok({
        bundle_hash: found.bundle_hash,
        screen: {
          path: `/screens/${release === REL_2 ? "new_main" : "main"}/index.html`,
          params: {
            type: "object",
            properties: { status: { type: "string" } },
            required: ["status"],
            additionalProperties: false,
          },
        },
        phone_screens: [{ key: "mobile" }],
        components:
          release === REL_2
            ? []
            : [
                {
                  name: "run",
                  path: "/screens/component_main/index.html",
                  props: {
                    type: "object",
                    properties: { status: { type: "string" } },
                    required: ["status"],
                  },
                },
              ],
        subscriptions: found.subscriptions,
      });
    },
    // live는 선언 ∩ grant, preview는 선언 전부라는 계산은 core 쪽 한 함수가 한다. 여기서는 view가 어느 목록을 받는지만 본다.
    phoneCapabilities: (_app, target) =>
      Promise.resolve(
        ok(
          target.mode === "live"
            ? ["network.get"]
            : ["network.get", "code.scan"],
        ),
      ),
    lookup: {
      find(app, release, kind, name) {
        const found = release === null ? undefined : releases.get(release);
        if (found === undefined || found.app !== app) return ok(null);
        const names = kind === "operation" ? found.operations : found.commands;
        return ok(
          names.includes(name)
            ? { release: release as never, effect: "write", public: false }
            : null,
        );
      },
      findPreview(app, nonce, kind, name) {
        const preview = state.preview;
        return Promise.resolve(
          ok(
            app === APP &&
              preview?.process_nonce === nonce &&
              kind === "operation" &&
              preview.operations.includes(name)
              ? { effect: "write" as const }
              : null,
          ),
        );
      },
    },
    log() {},
    path: {
      call(input) {
        calls.push(input);
        return Promise.resolve(
          ok({
            invocation: null,
            outcome: { status: "succeeded" as const, result: { done: true } },
          }),
        );
      },
    },
    publish: (app, payload) => published.push({ app, payload }),
  };
  return { ports, state, calls, published };
}

function liveOpen(view: string, more: Partial<AppViewsOpenInput> = {}) {
  return {
    view,
    mode: "live" as const,
    app: APP,
    release: null,
    place: "tab",
    ...more,
  };
}

const NOT_AVAILABLE = {
  outcome: {
    ok: false,
    error: { code: "forbidden", message: "operation is not available" },
  },
};

// 화면 page(AI가 만든 code)가 command·다른 앱의 operation을 부르거나 다른 release·process를 고르면 막기와 기록이 틀린다.
test("view의 operation 호출은 묶인 release가 선언한 operation만 binding의 대상과 caller로 부른다", async () => {
  const world = fakeWorld();
  const views = createAppViews(world.ports, createOwnedTables().table);
  assert.equal((await views.open("user", liveOpen("view-live"))).ok, true);

  for (const name of ["export", "wipe", "missing", "on.ops.limit"]) {
    assert.deepStrictEqual(
      await views.call("user", {
        view: "view-live",
        operation: name,
        input: null,
      }),
      ok(NOT_AVAILABLE),
    );
  }
  assert.deepStrictEqual(world.calls, []);

  assert.deepStrictEqual(
    await views.call("user", {
      view: "view-live",
      operation: "save",
      input: { a: 1 },
    }),
    ok({ outcome: { ok: true, value: { done: true } } }),
  );
  // 앱이 다른 release로 바뀌어도 다시 묶기 전까지는 묶인 release로 부른다.
  world.state.running = REL_2;
  await views.call("user", {
    view: "view-live",
    operation: "save",
    input: null,
  });

  // preview(release 없음)도 그 preview process의 선언으로 부른다.
  assert.equal(
    (
      await views.open("user", {
        view: "view-preview",
        mode: "preview",
        app: APP,
        release: null,
        place: "tab",
      })
    ).ok,
    true,
  );
  assert.deepStrictEqual(
    await views.call("user", {
      view: "view-preview",
      operation: "save",
      input: null,
    }),
    ok(NOT_AVAILABLE),
  );
  await views.call("user", {
    view: "view-preview",
    operation: "draft",
    input: null,
  });

  const person = { kind: "person", view_session: "view-live" };
  assert.deepStrictEqual(world.calls, [
    {
      target: { mode: "live", app: APP, release: REL_1 },
      kind: "operation",
      name: "save",
      input: { a: 1 },
      caller: person,
    },
    {
      target: { mode: "live", app: APP, release: REL_1 },
      kind: "operation",
      name: "save",
      input: null,
      caller: person,
    },
    {
      target: { mode: "preview", app: APP, process_nonce: "preview-nonce" },
      kind: "operation",
      name: "draft",
      input: null,
      caller: { kind: "person", view_session: "view-preview" },
    },
  ]);
});

// 폰과 desktop이 같은 view id를 쓰더라도 남의 화면으로 부르거나 닫으면 안 된다.
test("다른 owner가 연 view는 call과 close에서 없는 view와 같다", async () => {
  const world = fakeWorld();
  const views = createAppViews(world.ports, createOwnedTables().table);
  await views.open("user", liveOpen("view-live"));
  const call = { view: "view-live", operation: "save", input: null };
  const missing = await views.call("device:phone", call);
  assert.equal(!missing.ok && missing.error.code, "not_found");
  assert.deepStrictEqual(
    views.close("device:phone", "view-live"),
    ok({ closed: false }),
  );
  assert.deepStrictEqual(world.calls, []);
  assert.deepStrictEqual(
    views.close("user", "view-live"),
    ok({ closed: true }),
  );
});

test("앱 event는 구독을 선언했고 audience에 든 live view에만 가고, 상한을 넘으면 가장 오래 안 쓴 view가 나간다", async () => {
  const world = fakeWorld();
  const views = createAppViews(world.ports, createOwnedTables().table);
  await views.open("user", liveOpen("view-tab"));
  await views.open(
    "user",
    liveOpen("view-component", {
      place: "component",
      component: "run",
      params: { status: "ready" },
    }),
  );
  await views.open("user", {
    view: "view-preview",
    mode: "preview",
    app: APP,
    release: null,
    place: "tab",
  });
  await views.open("user", liveOpen("view-other", { app: OTHER_APP }));

  views.published({
    source: "ops",
    event: "limit",
    payload: { n: 1 },
    audience: [APP],
  });
  views.published({
    source: "ops",
    event: "other",
    payload: null,
    audience: null,
  });
  assert.deepStrictEqual(
    world.published.map(({ payload }) => [payload.view, payload.kind]),
    [
      ["view-tab", "event"],
      ["view-component", "event"],
    ],
  );

  // 다른 컴퓨터를 적은 구독(view-other의 release)은 이 컴퓨터의 같은 source·event를 받지 않는다.
  world.published.length = 0;
  views.published({
    source: "ops",
    event: "limit",
    payload: { n: 2 },
    audience: [OTHER_APP],
  });
  assert.equal(world.published.length, 0);

  // 새 release가 돌 때 그 release에서 빠진 부품만 묶음을 잃는다.
  world.published.length = 0;
  world.state.running = REL_2;
  await views.changed(APP);
  const byView = new Map(
    world.published.map(({ payload }) => [payload.view, payload]),
  );
  assert.deepStrictEqual(byView.get("view-tab"), {
    owner: "user",
    view: "view-tab",
    kind: "rebound",
    release: REL_2,
    bundle_hash: HASH_2,
    process_nonce: `live-${REL_2}`,
  });
  assert.deepStrictEqual(byView.get("view-component"), {
    owner: "user",
    view: "view-component",
    kind: "lost",
    reason: "conflict",
  });
  assert.equal(byView.has("view-other"), false);

  // owner마다 상한. view-tab을 마지막에 다시 썼으니 가장 오래 안 쓴 것은 view-component다.
  await views.call("user", {
    view: "view-tab",
    operation: "save",
    input: null,
  });
  await views.call("user", {
    view: "view-other",
    operation: "wipe",
    input: null,
  });
  await views.call("user", {
    view: "view-preview",
    operation: "draft",
    input: null,
  });
  await views.open("user", liveOpen("view-other-2", { app: OTHER_APP }));
  world.published.length = 0;
  const filled = VIEWS_PER_OWNER - 5;
  for (let index = 0; index < filled; index++) {
    await views.open(
      "user",
      liveOpen(`fill-${String(index).padStart(4, "0")}`),
    );
  }
  assert.deepStrictEqual(world.published, []);
  // 다른 owner의 view는 이 owner의 상한에 세지 않는다.
  await views.open("device:phone", liveOpen("view-phone"));
  await views.open("user", liveOpen("view-last"));
  assert.deepStrictEqual(world.published, [
    {
      app: APP,
      payload: {
        owner: "user",
        view: "view-component",
        kind: "lost",
        reason: "evicted",
      },
    },
  ]);
  const gone = await views.call("user", {
    view: "view-component",
    operation: "save",
    input: null,
  });
  assert.equal(!gone.ok && gone.error.code, "not_found");
});

test("params가 그 화면 선언의 schema에 맞지 않거나 자리가 선언에 없으면 열기가 거절된다", async () => {
  const views = createAppViews(fakeWorld().ports, createOwnedTables().table);
  assert.equal(
    appViewsOpenInputSchema.safeParse(liveOpen("view-0000", { screen: "main" }))
      .success,
    false,
  );
  const detail = (view: string, params?: Record<string, unknown>) =>
    liveOpen(view, {
      place: "panel",
      ...(params === undefined ? {} : { params: params as never }),
    });
  for (const input of [
    detail("view-0001", {}),
    detail("view-0002", { status: 1 }),
    detail("view-0003", { status: "x", extra: 1 }),
    liveOpen("view-0004", { params: { a: 1 } }),
    liveOpen("view-0005", { place: "phone" }),
    liveOpen("view-0006", { screen: "none" }),
    liveOpen("view-badcomp", { component: "run" }),
    liveOpen("view-badprops", {
      place: "component",
      component: "run",
      params: { status: 1 },
    }),
  ]) {
    const opened = await views.open("user", input);
    assert.equal(!opened.ok && opened.error.code, "invalid_input");
  }
  const missing = await views.open(
    "user",
    liveOpen("view-missing", { place: "component", component: "missing" }),
  );
  assert.equal(!missing.ok && missing.error.code, "not_found");
  const component = await views.open(
    "user",
    liveOpen("view-run", {
      place: "component",
      component: "run",
      params: { status: "open" },
    }),
  );
  assert.ok(component.ok);
  assert.equal(component.value.screen, "component_main");
  assert.deepStrictEqual(
    await views.open("user", detail("view-0007", { status: "open" })),
    ok({
      view: "view-0007",
      release: REL_1,
      bundle_hash: HASH_1,
      process_nonce: `live-${REL_1}`,
      screen: "main",
      params: { status: "open" },
      phone_capabilities: [],
    }),
  );
});

// host는 다시 열 때 release를 비워 보낸다. 이것이 conflict면 release가 바뀐 뒤 화면이 모두 쓸 수 없게 된다.
test("live view의 다시 열기는 다른 release나 null이어도 지금 binding을 돌려준다", async () => {
  const world = fakeWorld();
  const views = createAppViews(world.ports, createOwnedTables().table);
  assert.equal(
    (await views.open("user", liveOpen("view-tab", { release: REL_1 }))).ok,
    true,
  );
  world.state.running = REL_2;
  const current = ok({
    view: "view-tab",
    release: REL_2,
    bundle_hash: HASH_2,
    process_nonce: `live-${REL_2}`,
    screen: "new_main",
    params: null,
    phone_capabilities: [],
  });
  for (const release of [REL_1, null]) {
    assert.deepStrictEqual(
      await views.open("user", liveOpen("view-tab", { release })),
      current,
    );
  }
  // 신원(화면)이 다르면 여전히 conflict다.
  const other = await views.open(
    "user",
    liveOpen("view-tab", { place: "panel" }),
  );
  assert.equal(!other.ok && other.error.code, "conflict");
});

// 기기가 앱 session·call route를 부를 때 앱은 이 답으로 정한다. 남의 view나 묶음을 잃은 view로 앱을 정하면 기기가 남의 앱을 대신한다.
test("viewApp은 그 owner가 연 view의 앱만 주고 묶음을 잃은 view는 쓸 수 없다", async () => {
  const world = fakeWorld();
  const views = createAppViews(world.ports, createOwnedTables().table);
  const device = "device:dev_00000000000000000000000001";
  assert.equal((await views.open(device, liveOpen("v1"))).ok, true);
  assert.deepEqual(views.viewApp(device, "v1"), { app: APP, usable: true });
  assert.equal(views.viewApp("user", "v1"), null);
  assert.equal(views.hasLiveView(device, APP), true);
  assert.equal(views.hasLiveView(device, OTHER_APP), false);
  assert.equal(views.hasLiveView("user", APP), false);
  // 앱이 멈춰 다시 묶지 못하면 lost다.
  world.state.running = null;
  await views.changed(APP);
  assert.deepEqual(views.viewApp(device, "v1"), { app: APP, usable: false });
  assert.equal(views.hasLiveView(device, APP), false);
});

// 폰 화면 오류는 입력에 app을 받지 않고 (owner, view) binding으로만 대상 앱을 정한다. 남의 view로는 어느 앱의 log에도 쓰지 못한다.
test("app_views/log_error는 caller가 연 live view의 앱 log에만 쓰고, 다른 owner·없는 view는 not_found, preview는 쓰지 않는다", async () => {
  const world = fakeWorld();
  const views = createAppViews(world.ports, createOwnedTables().table);
  const phone = "device:dev_00000000000000000000000001";
  const other = "device:dev_00000000000000000000000002";
  const written: { op: string; payload: unknown }[] = [];
  const handler = appViewErrorLogHandler({
    viewBinding: (owner, view) => views.viewBinding(owner, view),
    async request(op, payload) {
      written.push({ op, payload });
      return ok({ written: true });
    },
  });

  assert.equal((await views.open(phone, liveOpen("view-live-1"))).ok, true);
  assert.equal(
    (
      await views.open(phone, {
        ...liveOpen("view-prev-1"),
        mode: "preview",
        release: null,
      })
    ).ok,
    true,
  );

  // schema는 { view, message }와 선택 observation/name을 받고 빈 message·알 수 없는 칸은 거절한다.
  assert.equal(
    appViewsLogError.input.safeParse({
      view: "view-live-1",
      message: "ReferenceError: x is not defined",
    }).success,
    true,
  );
  assert.equal(
    appViewsLogError.input.safeParse({
      view: "view-live-1",
      observation: "fatal",
      name: "GuestCrashed",
      message: "bundle failed to load",
    }).success,
    true,
  );
  assert.equal(
    appViewsLogError.input.safeParse({ view: "view-live-1", message: "" })
      .success,
    false,
  );
  assert.equal(
    appViewsLogError.input.safeParse({
      view: "view-live-1",
      app: OTHER_APP,
      message: "spoof",
    }).success,
    false,
  );

  // 다른 owner와 닫힌/없는 view는 not_found이고 supervisor에 닿지 않는다.
  const wrongOwner = await handler({ principal: other } as never, {
    view: "view-live-1",
    message: "stolen",
  });
  assert.equal(!wrongOwner.ok && wrongOwner.error.code, "not_found");
  const missing = await handler({ principal: phone } as never, {
    view: "view-missing",
    message: "gone",
  });
  assert.equal(!missing.ok && missing.error.code, "not_found");
  assert.equal(written.length, 0);

  // preview view는 apps/log_view_error와 같이 log에 쓰지 않고 written: false로 답한다.
  const preview = await handler({ principal: phone } as never, {
    view: "view-prev-1",
    message: "preview crash",
  });
  assert.deepEqual(preview, ok({ written: false }));
  assert.equal(written.length, 0);

  // live view는 binding의 앱 log에 쓴다.
  const liveBasic = await handler({ principal: phone } as never, {
    view: "view-live-1",
    message: "boom",
  });
  assert.deepEqual(liveBasic, ok({ written: true }));
  const liveFatal = await handler({ principal: phone } as never, {
    view: "view-live-1",
    observation: "fatal",
    name: "GuestCrashed",
    message: "did not start",
  });
  assert.deepEqual(liveFatal, ok({ written: true }));
  assert.deepEqual(written, [
    {
      op: "apps.append_log",
      payload: {
        app: APP,
        invocation: null,
        text: "view_error error ViewError: boom",
      },
    },
    {
      op: "apps.append_log",
      payload: {
        app: APP,
        invocation: null,
        text: "view_error fatal GuestCrashed: did not start",
      },
    },
  ]);
});

// desktop의 폰 화면 preview가 stand-in으로 답할 기능은 열기의 답이 정한다. 선언하지 않은 기능이 preview에서 통과하면 앱이 live에서야 forbidden이 된다.
test("phone 자리의 view만 폰 기능 목록을 받고 live와 preview가 각자의 목록을 받는다", async () => {
  const views = createAppViews(fakeWorld().ports, createOwnedTables().table);
  const listed = async (input: AppViewsOpenInput) => {
    const opened = await views.open("user", input);
    assert.ok(opened.ok);
    return opened.value.phone_capabilities;
  };
  assert.deepStrictEqual(
    await listed(
      liveOpen("view-phone-live", { screen: "mobile", place: "phone" }),
    ),
    ["network.get"],
  );
  assert.deepStrictEqual(
    await listed({
      view: "view-phone-prev",
      mode: "preview",
      app: APP,
      release: null,
      screen: "mobile",
      place: "phone",
    }),
    ["network.get", "code.scan"],
  );
  assert.deepStrictEqual(await listed(liveOpen("view-tab-live")), []);
});
