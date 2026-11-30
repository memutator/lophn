import assert from "node:assert/strict";
import { test } from "node:test";

import {
  type CommandDeclaration,
  handlerNames,
  validateDeclaration,
} from "./mod.ts";
import {
  clockedTables,
  conflictStrategyOf,
  sendsTo,
  sentTables,
  syncPlanOf,
  syncsData,
} from "./sync-plan.ts";

const command = {
  name: "list_items",
  description: "Lists the items.",
  inputSchema: null,
  effect: "read",
  public: false,
};
const operation = { name: "items.page", title: "Items page", effect: "read" };
const objectSchema = {
  type: "object",
  properties: { id: { type: "string", description: "item id" } },
  required: ["id"],
};

test("CLI 이름이나 flag가 겹친 선언은 slug 없이도 거절하고 서로 다른 이름은 유지한다", () => {
  const field = (type = "string") => ({ type, description: "A value." });
  const rejected = [
    [
      { ...command, name: "add_event" },
      { ...command, name: "add-event" },
    ],
    [
      {
        ...command,
        inputSchema: {
          type: "object",
          properties: { start_time: field(), "start-time": field() },
        },
      },
    ],
    [
      {
        ...command,
        inputSchema: {
          type: "object",
          properties: { enabled: field("boolean"), no_enabled: field() },
        },
      },
    ],
  ];
  for (const commands of rejected) {
    for (const options of [undefined, { slug: "items" }]) {
      const result = validateDeclaration(declarationWith(commands), options);
      assert.ok(!result.ok);
      assert.equal(result.error.code, "invalid_input");
    }
  }
  const result = validateDeclaration(
    declarationWith([
      { ...command, name: "add_event", inputSchema: objectSchema },
      { ...command, name: "quota.list" },
    ]),
  );
  assert.ok(result.ok);
  assert.deepEqual(
    result.value.commands.map((item) => item.name),
    ["add_event", "quota.list"],
  );
  assert.deepEqual(result.value.commands[0].inputSchema, {
    ...objectSchema,
    additionalProperties: false,
  });
});

function declarationWith(commands: unknown[], operations: unknown[] = []) {
  return {
    name: "Items",
    description: "Keeps items.",
    screens: [],
    operations,
    commands,
    permissions: [],
    app_connections: [],
    sdk_dependencies: [],
  };
}

// 선언 검사는 handler 이름 공간(operation과 command가 하나)과 command의 이름 노출 규칙을 정한다.
test("선언은 이름 규칙, object root, 합친 이름의 중복, 알 수 없는 칸을 거절하고 올바른 선언만 정규형이 된다", () => {
  const rejected: [string, unknown[], unknown[]?][] = [
    ["space in name", [{ ...command, name: "list items" }]],
    ["comma in name", [{ ...command, name: "a,b" }]],
    ["name too long", [{ ...command, name: "a".repeat(65) }]],
    ["empty name", [{ ...command, name: "" }]],
    ["duplicate name", [command, { ...command }]],
    [
      "operation and command share a name",
      [command],
      [{ ...operation, name: command.name }],
    ],
    [
      "array input root",
      [
        {
          ...command,
          inputSchema: { type: "array", items: { type: "string" } },
        },
      ],
    ],
    ["output schema", [{ ...command, outputSchema: { type: "object" } }]],
    ["command title", [{ ...command, title: "List" }]],
    ["missing public", [{ ...command, public: undefined }]],
    ["domain field", [{ ...command, domain: "items" }]],
    [
      "same agent tool name",
      [
        { ...command, name: "event.list" },
        { ...command, name: "event_list" },
      ],
    ],
    ["agent tool name too long", [{ ...command, name: "a".repeat(60) }]],
    ["operation description", [], [{ ...operation, description: "x" }]],
    ["operation without effect", [], [{ ...operation, effect: undefined }]],
    ["operation without title", [], [{ ...operation, title: " " }]],
  ];
  for (const [label, commands, operations] of rejected) {
    const result = validateDeclaration(declarationWith(commands, operations), {
      slug: "items",
    });
    assert.ok(!result.ok, label);
    assert.deepStrictEqual(result.error.code, "invalid_input", label);
  }

  // operation끼리는 agent tool 이름이 겹쳐도 된다. agent에게 보이지 않는다.
  const accepted = validateDeclaration(
    declarationWith(
      [
        {
          ...command,
          name: "add.item-1_x",
          effect: "external",
          public: true,
          inputSchema: objectSchema,
        },
        command,
      ],
      [operation, { ...operation, name: "items_page" }],
    ),
  );
  assert.ok(accepted.ok);
  const commands: CommandDeclaration[] = accepted.value.commands;
  assert.deepStrictEqual(
    commands.map((item) => item.name),
    ["add.item-1_x", "list_items"],
  );
  assert.deepStrictEqual(
    accepted.value.operations.map((item) => item.name),
    ["items.page", "items_page"],
  );
});

// icon은 선택 칸이다. 없는 선언의 정규형은 그대로이고, 이미지 경로가 아니면 거절한다.
test("icon 선언은 bundle 안 svg·png·webp 경로나 lucide:<kebab-case 이름>만 받고 없으면 칸을 두지 않는다", () => {
  for (const icon of [
    "icon.svg",
    "/a/../icon.svg",
    "//host/icon.svg",
    "https://example.test/icon.svg",
    "/icon.gif",
    "/icon",
    "lucide:",
    "lucide:FolderKanban",
    "lucide:folder_kanban",
    "lucide:folder kanban",
    "lucide:-folder",
    5,
  ]) {
    const result = validateDeclaration({ ...declarationWith([]), icon });
    assert.ok(!result.ok, String(icon));
  }
  const withIcon = validateDeclaration({
    ...declarationWith([]),
    icon: "/assets/icon.webp",
  });
  assert.ok(withIcon.ok && withIcon.value.icon === "/assets/icon.webp");
  const withLucide = validateDeclaration({
    ...declarationWith([]),
    icon: "lucide:folder-kanban",
  });
  assert.ok(withLucide.ok && withLucide.value.icon === "lucide:folder-kanban");
  const without = validateDeclaration(declarationWith([]));
  assert.ok(without.ok && !("icon" in without.value));
});

// event와 구독은 선택 칸이다. 비면 정규형에 칸이 없어 옛 선언의 hash가 그대로이고(event의 across_machines false도 같다),
// 구독 handler 이름(`on.<source>.<event>`)은 operation·command와 한 이름 공간이다.
test("events와 subscriptions는 비면 칸을 두지 않고 payload는 object schema여야 하며 구독 handler 이름은 다른 handler와 겹치지 못하고 across_machines는 sync가 표를 보내야 한다", () => {
  const event = {
    name: "usage.limit",
    description: "A limit was reached.",
    payloadSchema: objectSchema,
  };
  const subscription = { source: "masup", event: "usage.limit" };
  const plain = validateDeclaration(declarationWith([]));
  const empty = validateDeclaration({
    ...declarationWith([]),
    events: [],
    subscriptions: [],
  });
  assert.ok(plain.ok && empty.ok);
  assert.deepStrictEqual(empty.value, plain.value);

  const rejected: [string, Record<string, unknown>][] = [
    [
      "payload not an object",
      { events: [{ ...event, payloadSchema: { type: "string" } }] },
    ],
    ["duplicate event", { events: [event, { ...event }] }],
    ["event without description", { events: [{ ...event, description: " " }] }],
    [
      "across_machines without sync",
      { events: [{ ...event, across_machines: true }] },
    ],
    [
      "across_machines with an empty sync",
      { events: [{ ...event, across_machines: true }], sync: {} },
    ],
    ["bad source", { subscriptions: [{ ...subscription, source: "Mas up" }] }],
    [
      "duplicate subscription",
      { subscriptions: [subscription, { ...subscription }] },
    ],
    ["unknown field", { subscriptions: [{ ...subscription, handler: "x" }] }],
    [
      "handler name taken by a command",
      {
        subscriptions: [subscription],
        commands: [{ ...command, name: "on.masup.usage.limit" }],
      },
    ],
    [
      "handler name too long",
      { subscriptions: [{ source: "masup", event: "e".repeat(60) }] },
    ],
    ["empty machine", { subscriptions: [{ ...subscription, machine: "" }] }],
    [
      "machine with surrounding spaces",
      { subscriptions: [{ ...subscription, machine: " laptop" }] },
    ],
    [
      "machine for a lophn event",
      { subscriptions: [{ source: "lophn", event: "x", machine: "laptop" }] },
    ],
    [
      "one source and event on two computers",
      {
        subscriptions: [
          { ...subscription, machine: "laptop" },
          { ...subscription, machine: "desk" },
        ],
      },
    ],
  ];
  for (const [label, extra] of rejected) {
    const result = validateDeclaration({ ...declarationWith([]), ...extra });
    assert.ok(!result.ok, label);
  }

  const accepted = validateDeclaration({
    ...declarationWith([]),
    events: [event],
    subscriptions: [subscription, { source: "lophn", event: "session.idle" }],
  });
  assert.ok(accepted.ok);
  assert.deepStrictEqual(handlerNames(accepted.value), [
    "on.lophn.session.idle",
    "on.masup.usage.limit",
  ]);
  // 다른 컴퓨터의 앱 event를 받는 구독은 그 컴퓨터의 이름을 싣는다. 이름이 없는 구독의 정규형은 그대로다.
  const remote = validateDeclaration({
    ...declarationWith([]),
    subscriptions: [{ ...subscription, machine: "my laptop" }],
  });
  assert.ok(remote.ok);
  assert.deepStrictEqual(remote.value.subscriptions, [
    { ...subscription, machine: "my laptop" },
  ]);
  const local = validateDeclaration({
    ...declarationWith([]),
    events: [{ ...event, across_machines: false }],
  });
  const plainEvent = validateDeclaration({
    ...declarationWith([]),
    events: [event],
  });
  assert.ok(local.ok && plainEvent.ok);
  assert.deepStrictEqual(local.value, plainEvent.value);
});

// widgets와 phone.use는 grant가 될 수 있는 것을 선언 검사가 정하는 경계다. widgets 칸이 없는 옛 선언의 hash는 그대로다.
test("phone.use의 scope가 {capability} 하나가 아니거나 모르는 capability면, widgets의 key가 겹치거나 screen이 phone 화면이 아니면 거절한다", () => {
  const phoneScreen = {
    key: "home",
    label: "Home",
    path: "/phone",
    places: ["phone"],
  };
  const tabScreen = { ...phoneScreen, key: "main", places: ["tab"] };
  const widget = { key: "weather", label: "Weather", screen: "home" };
  const phoneUse = {
    kind: "phone.use",
    scope: { capability: "location.get" },
    reason: "Find places nearby.",
  };
  const base = { ...declarationWith([]), screens: [phoneScreen, tabScreen] };

  const rejected: [string, Record<string, unknown>][] = [
    ["empty scope", { permissions: [{ ...phoneUse, scope: {} }] }],
    [
      "unknown capability",
      {
        permissions: [{ ...phoneUse, scope: { capability: "camera.shoot" } }],
      },
    ],
    [
      "extra scope field",
      {
        permissions: [
          {
            ...phoneUse,
            scope: { capability: "location.get", host: "localhost" },
          },
        ],
      },
    ],
    ["same capability twice", { permissions: [phoneUse, { ...phoneUse }] }],
    ["duplicate widget key", { widgets: [widget, { ...widget }] }],
    ["screen is a tab screen", { widgets: [{ ...widget, screen: "main" }] }],
    ["screen does not exist", { widgets: [{ ...widget, screen: "gone" }] }],
    ["bad key", { widgets: [{ ...widget, key: "Weather" }] }],
    ["label too long", { widgets: [{ ...widget, label: "x".repeat(41) }] }],
    [
      "five widgets",
      {
        widgets: ["a", "b", "c", "d", "e"].map((key) => ({ ...widget, key })),
      },
    ],
  ];
  for (const [label, extra] of rejected) {
    const result = validateDeclaration({ ...base, ...extra });
    assert.ok(!result.ok, label);
    assert.equal(result.error.code, "invalid_input", label);
  }

  const accepted = validateDeclaration({
    ...base,
    permissions: [phoneUse],
    widgets: [widget, { key: "plain", label: "Plain" }],
  });
  assert.ok(accepted.ok);
  assert.deepStrictEqual(accepted.value.permissions[0]?.scope, {
    capability: "location.get",
  });
  const plain = validateDeclaration(base);
  const empty = validateDeclaration({ ...base, widgets: [] });
  assert.ok(plain.ok && empty.ok && !("widgets" in plain.value));
  assert.deepStrictEqual(empty.value, plain.value);
});

// runs_on은 앱 backend가 어디서 도는지를 정하는 유일한 칸이다. 칸이 없는 옛 선언의 hash는 그대로다. 옛 release의 봉인한
// 선언에 남은 sync_to는 다시 읽을 때(sealed)만 받는다: 거절하면 켜 둔 옛 release가 뜨지 않는다.
test("runs_on이 정규 꼴이 아니거나 폰 화면 없이 phone이거나 ['phone']에 돌릴 곳 없는 것이 있고, sync가 표 → destination 이름 꼴이 아니거나 destination이 둘 이상이거나 ['phone']과 같이 있으면 거절하고, sync_to는 봉인한 선언에서만 받는다", () => {
  const phoneScreen = {
    key: "home",
    label: "Home",
    path: "/phone",
    places: ["phone"],
  };
  const tabScreen = { ...phoneScreen, key: "main", places: ["tab"] };
  const base = { ...declarationWith([]), screens: [phoneScreen] };
  const phoneOnly = ["phone"];

  const rejected: [string, Record<string, unknown>][] = [
    ["empty", { runs_on: [] }],
    ["duplicate", { runs_on: ["phone", "phone"] }],
    ["other order", { runs_on: ["phone", "computer"] }],
    ["unknown", { runs_on: ["cloud"] }],
    ["not an array", { runs_on: "phone" }],
    ["sync not an object", { sync: "personal" }],
    ["sync value not a name", { sync: { notes: "Personal" } }],
    ["sync value with a path", { sync: { notes: "/home/me/sync" } }],
    ["sync value too long", { sync: { notes: `a${"b".repeat(32)}` } }],
    ["sync value not a string", { sync: { notes: 1 } }],
    ["sync of a lophn table", { sync: { lophn_sync_row: "personal" } }],
    [
      "a phone app that syncs to two destinations",
      {
        sync: { notes: "computers", archive: "personal" },
        runs_on: ["computer", "phone"],
      },
    ],
    [
      "sync on a phone-only app",
      { sync: { notes: "personal" }, runs_on: phoneOnly },
    ],
    ["sync_to in a new declaration", { sync_to: "personal" }],
    [
      "phone without a phone screen",
      { runs_on: phoneOnly, screens: [tabScreen] },
    ],
    [
      "sync without a phone screen",
      { runs_on: ["computer", "phone"], screens: [tabScreen] },
    ],
    ["phone with a command", { runs_on: phoneOnly, commands: [command] }],
    [
      "phone with a subscription",
      { runs_on: phoneOnly, subscriptions: [{ source: "lophn", event: "x" }] },
    ],
    [
      "phone with an external operation",
      {
        runs_on: phoneOnly,
        operations: [{ ...operation, effect: "external" }],
      },
    ],
    [
      "phone with a widget",
      {
        runs_on: phoneOnly,
        widgets: [{ key: "w", label: "W", screen: "home" }],
      },
    ],
    [
      "phone with a tab screen",
      { runs_on: phoneOnly, screens: [phoneScreen, tabScreen] },
    ],
  ];
  for (const [label, extra] of rejected) {
    const result = validateDeclaration({ ...base, ...extra });
    assert.ok(!result.ok, label);
    assert.equal(result.error.code, "invalid_input", label);
  }

  for (const runsOn of [["computer"], ["computer", "phone"], phoneOnly]) {
    const result = validateDeclaration({
      ...base,
      runs_on: runsOn,
      commands: runsOn.length === 1 && runsOn[0] === "phone" ? [] : [command],
    });
    assert.ok(result.ok, JSON.stringify(runsOn));
    assert.deepStrictEqual(result.value.runs_on, runsOn);
  }
  const plain = validateDeclaration(base);
  assert.ok(plain.ok && !("runs_on" in plain.value));
  assert.ok(plain.ok && !("sync" in plain.value));
  const empty = validateDeclaration({ ...base, sync: {} });
  assert.ok(empty.ok);
  assert.deepStrictEqual(empty.value, plain.value);
  for (const runsOn of [undefined, ["computer"], ["computer", "phone"]]) {
    const synced = validateDeclaration({
      ...base,
      ...(runsOn === undefined ? {} : { runs_on: runsOn }),
      sync: { notes: "personal", tags: "personal" },
    });
    assert.ok(synced.ok, JSON.stringify(runsOn));
    assert.deepStrictEqual(synced.value.sync, {
      notes: "personal",
      tags: "personal",
    });
  }
  const sealed = validateDeclaration(
    { ...base, sync_to: "personal" },
    { sealed: true },
  );
  assert.ok(sealed.ok);
  assert.equal(sealed.value.sync_to, "personal");
  assert.ok(
    !validateDeclaration(
      { ...base, sync_to: "personal", sync: { notes: "personal" } },
      { sealed: true },
    ).ok,
  );
});

// fs 경로는 절대 경로이거나 home 기준 `~`·`~/…`다. `~`는 펴지 않고 적힌 대로 저장한다(grant와 동의 글이 그 글자열로 키가 된다).
test("fs 권한 경로는 ~와 ~/…를 적힌 그대로 받고 ~user, ~\\, .. 은 거절한다", () => {
  const withPath = (path: string) =>
    validateDeclaration({
      ...declarationWith([]),
      permissions: [
        {
          kind: "fs.read",
          scope: { path, recursive: true },
          reason: "Read notes.",
        },
      ],
    });
  for (const path of ["~", "~/a/b", "~/.claude/projects", "/home/alice"]) {
    const accepted = withPath(path);
    assert.ok(accepted.ok, path);
    assert.deepStrictEqual(accepted.value.permissions[0]?.scope, {
      path,
      recursive: true,
    });
  }
  for (const path of ["~user/a", "~\\a", "~/a/../b", "~/./a", "a/b", ""]) {
    assert.ok(!withPath(path).ok, path);
  }
});

// 6.0.0 기본 sync 정책("computers"), "local" opt-out, conflict: "keep_both"와 봉인 번들 version-gate 규칙.
test("sync는 앱/표 local opt-out과 keep_both 충돌 전략을 검증하고, syncPlanOf는 6.0.0 기본 computers·5.x phone+computer 기본 computers·<=5.2 computer-only local과 override를 지킨다", () => {
  const phoneScreen = {
    key: "home",
    label: "Home",
    path: "/phone",
    places: ["phone"],
  };
  const v6Deps = [{ name: "@lophn/declaration", version: "6.0.0" }];
  const v52Deps = [{ name: "@lophn/declaration", version: "5.2.0" }];
  const event = {
    name: "note.saved",
    description: "A note was saved.",
    payloadSchema: objectSchema,
    across_machines: true,
  };

  for (const [label, extra] of [
    ["empty table policy object", { sync: { notes: {} } }],
    ["unknown table policy field", { sync: { notes: { mode: "lww" } } }],
    ["invalid conflict strategy", { sync: { notes: { conflict: "merge" } } }],
    [
      "conflict on local table",
      { sync: { cache: { destination: "local", conflict: "keep_both" } } },
    ],
    [
      "sync local with across_machines event",
      { sync: "local", events: [event], sdk_dependencies: v6Deps },
    ],
    [
      "phone-only with sync local",
      { screens: [phoneScreen], runs_on: ["phone"], sync: "local" },
    ],
  ] as [string, Record<string, unknown>][]) {
    const res = validateDeclaration({ ...declarationWith([]), ...extra });
    assert.ok(!res.ok, label);
    assert.equal(res.error.code, "invalid_input", label);
  }

  // 6.0.0에서는 sync 생략 시 기본 "computers"이므로 across_machines event가 통과한다.
  const v6Default = validateDeclaration({
    ...declarationWith([]),
    events: [event],
    sdk_dependencies: v6Deps,
  });
  assert.ok(v6Default.ok);
  const v6Plan = syncPlanOf(v6Default.value);
  assert.equal(syncsData(v6Plan), true);
  assert.deepStrictEqual(sendsTo(v6Plan), ["computers"]);
  assert.equal(sentTables(v6Plan, "computers"), null);
  assert.equal(clockedTables(v6Plan), null);

  // 앱 전체 local opt-out
  const v6Local = validateDeclaration({
    ...declarationWith([]),
    sync: "local",
    sdk_dependencies: v6Deps,
  });
  assert.ok(v6Local.ok && v6Local.value.sync === "local");
  const v6LocalPlan = syncPlanOf(v6Local.value);
  assert.equal(syncsData(v6LocalPlan), false);
  assert.deepStrictEqual(sendsTo(v6LocalPlan), []);

  // 표별 local opt-out + keep_both + custom destination + lww 정규화
  const v6Mixed = validateDeclaration({
    ...declarationWith([]),
    sync: {
      cache: "local",
      tmp: { destination: "local" },
      notes: { conflict: "keep_both" },
      journal: { destination: "personal", conflict: "keep_both" },
      plain: { destination: "computers", conflict: "lww" },
    },
    sdk_dependencies: v6Deps,
  });
  assert.ok(v6Mixed.ok);
  assert.deepStrictEqual(v6Mixed.value.sync, {
    cache: "local",
    journal: { conflict: "keep_both", destination: "personal" },
    notes: { conflict: "keep_both" },
    plain: "computers",
    tmp: "local",
  });
  const mixedPlan = syncPlanOf(v6Mixed.value);
  assert.deepStrictEqual(sendsTo(mixedPlan), ["computers", "personal"]);
  const toComputers = sentTables(mixedPlan, "computers")!;
  const toPersonal = sentTables(mixedPlan, "personal")!;
  assert.equal(toComputers("notes"), true);
  assert.equal(toComputers("other_table"), true);
  assert.equal(toComputers("cache"), false);
  assert.equal(toComputers("tmp"), false);
  assert.equal(toComputers("journal"), false);
  assert.equal(toPersonal("journal"), true);
  assert.equal(toPersonal("notes"), false);
  assert.equal(clockedTables(mixedPlan)!("cache"), false);
  assert.equal(clockedTables(mixedPlan)!("notes"), true);
  assert.equal(conflictStrategyOf(mixedPlan, "notes"), "keep_both");
  assert.equal(conflictStrategyOf(mixedPlan, "journal"), "keep_both");
  assert.equal(conflictStrategyOf(mixedPlan, "plain"), "lww");
  assert.equal(conflictStrategyOf(mixedPlan, "other_table"), "lww");

  // 봉인 번들 <= 5.2.0 computer-only(sync 생략): 기본 local 유지
  const legacyComputerOnly = syncPlanOf({ sdk_dependencies: v52Deps });
  assert.equal(syncsData(legacyComputerOnly), false);
  assert.deepStrictEqual(sendsTo(legacyComputerOnly), []);

  // 봉인 번들 5.0.0–5.2.0 phone+computer(sync 생략): 기본 "computers"
  const legacyPhoneComputer = syncPlanOf({
    runs_on: ["computer", "phone"],
    sdk_dependencies: v52Deps,
  });
  assert.equal(syncsData(legacyPhoneComputer), true);
  assert.equal(legacyPhoneComputer.phone, true);
  assert.deepStrictEqual(sendsTo(legacyPhoneComputer), ["computers"]);
  assert.equal(sentTables(legacyPhoneComputer, "computers"), null);

  // user override ("computers" / "local")
  const overrideOn = syncPlanOf({ sdk_dependencies: v52Deps }, "computers");
  assert.equal(syncsData(overrideOn), true);
  assert.deepStrictEqual(sendsTo(overrideOn), ["computers"]);
  const overrideOff = syncPlanOf(
    { runs_on: ["computer", "phone"], sdk_dependencies: v6Deps },
    "local",
  );
  assert.equal(overrideOff.phone, true);
  assert.deepStrictEqual(sendsTo(overrideOff), []);
});

test("legacy declarations add the new fields and round-trip as sealed declarations", () => {
  const path = (key: string) => `/screens/${key}/index.html`;
  const screen = (key: string, ...places: string[]) => ({
    key,
    label: key,
    path: path(key),
    places,
  });
  const sidebar = (id: string) => ({
    kind: "sidebar_panel",
    id,
    title: id,
    workspaces: ["project", "home", "app"],
    body: { app_screen: {} },
  });
  const tray = { width: { min: 240, max: 360 } };
  const params = { ...objectSchema, additionalProperties: false };
  const keys = [
    { id: "z", title: "Show list", key: { other: "F4" } },
    {
      id: "a",
      title: "Find item",
      context: "Items",
      key: { other: "Ctrl+KeyF", mac: "Cmd+KeyF" },
    },
  ];
  const cases: [Record<string, unknown>, Record<string, unknown>][] = [
    [
      { screens: [screen("main", "tab", "panel", "card")] },
      {
        screen: { path: path("main") },
        components: [{ name: "main", description: "main", path: path("main") }],
      },
    ],
    [
      { screens: [screen("side", "sidebar")] },
      {
        screen: { path: path("side") },
        plugin: { contributes: [sidebar("side")] },
      },
    ],
    [
      { screens: [screen("side_panel", "sidebar", "tray")], keys },
      {
        screen: { path: path("side_panel") },
        plugin: {
          contributes: [
            sidebar("side_panel"),
            {
              kind: "tray",
              id: "side_panel",
              title: "side_panel",
              app_screen: {},
            },
            ...[keys[1], keys[0]].map((key) => ({
              ...key,
              kind: "command",
              run: { app_page: true },
            })),
          ],
        },
      },
    ],
    [
      {
        screens: [
          { ...screen("z-tab", "tab"), params: objectSchema },
          {
            ...screen("a-panel", "panel", "tray", "card"),
            params: objectSchema,
            tray,
          },
          screen("zz-tab", "tab"),
        ],
      },
      {
        screen: { path: path("z-tab"), params },
        components: [
          {
            name: "a-panel",
            description: "a-panel",
            path: path("a-panel"),
            props: params,
          },
        ],
        plugin: {
          contributes: [
            {
              kind: "tray",
              id: "a-panel",
              title: "a-panel",
              app_screen: { size: tray },
            },
          ],
        },
      },
    ],
    [
      {
        screens: [
          screen("z-phone", "phone"),
          { ...screen("a-phone", "phone"), params: objectSchema },
        ],
        widgets: [{ key: "widget", label: "Items", screen: "a-phone" }],
        runs_on: ["computer", "phone"],
      },
      {
        phone_screens: [
          { key: "a-phone", label: "a-phone", path: path("a-phone"), params },
          { key: "z-phone", label: "z-phone", path: path("z-phone") },
        ],
      },
    ],
    [{}, {}],
  ];

  for (const [input, expected] of cases) {
    const checked = validateDeclaration({ ...declarationWith([]), ...input });
    assert.ok(checked.ok, JSON.stringify(checked));
    const { screen, phone_screens, components, plugin } = checked.value;
    assert.deepEqual(
      Object.fromEntries(
        Object.entries({ screen, phone_screens, components, plugin }).filter(
          ([, value]) => value !== undefined,
        ),
      ),
      expected,
    );
    const sealed = JSON.parse(JSON.stringify(checked.value));
    assert.deepEqual(validateDeclaration(sealed, { sealed: true }), checked);
  }
});

test("declarations reject conflicting folders, plugin targets and mismatched legacy fields", () => {
  const screen = { path: "/screens/desktop/index.html" };
  const phone = {
    key: "mobile",
    label: "Mobile",
    path: "/screens/mobile/index.html",
  };
  const tray = {
    kind: "tray",
    id: "summary",
    title: "Summary",
    app_screen: {},
  };
  const cases = [
    [
      "shared screen folder",
      {
        screen,
        components: [{ name: "Card", description: "Card", path: screen.path }],
      },
    ],
    ["no desktop screen", { plugin: { contributes: [tray] } }],
    [
      "invalid args",
      {
        screen: { ...screen, params: objectSchema },
        plugin: {
          contributes: [{ ...tray, app_screen: { args: { id: 42 } } }],
        },
      },
    ],
    [
      "unregistered command",
      {
        plugin: {
          contributes: [
            {
              kind: "command",
              id: "run",
              title: "Run",
              run: { app_command: "missing" },
            },
          ],
        },
      },
    ],
    [
      "duplicate contribution",
      { screen, plugin: { contributes: [tray, tray] } },
    ],
    [
      "phone-only with desktop screen",
      { runs_on: ["phone"], phone_screens: [phone], screen },
    ],
    [
      "legacy fields disagree",
      {
        screens: [
          {
            key: "old",
            label: "Old",
            path: "/screens/old/index.html",
            places: ["tab"],
          },
        ],
        screen,
      },
    ],
  ] as const;
  const { screens: _screens, ...base } = declarationWith([]);

  for (const [label, extra] of cases) {
    const checked = validateDeclaration({ ...base, ...extra });
    assert.ok(!checked.ok, label);
    assert.equal(checked.error.code, "invalid_input", label);
  }
});
