import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { DECLARATION_ONE_SCREEN_STEP, releasesSchemaSteps } from "./schema.ts";

// 옛 release 행의 선언은 `tools`뿐이고 command마다 `domain`이, 화면마다 `sizes`가 있다. 새 판이 그 행을 읽고(다음 release
// 준비의 비교) 고정한 hash가 그대로이고 불변 잠금이 살아 있어야 한다.
test("declaration step들은 옛 선언의 tools를 commands로, sizes를 places로 옮기며 hash는 그대로다", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(releasesSchemaSteps[0].sql);
  const old = {
    name: "Items",
    description: "Keeps items.",
    screens: [
      {
        key: "main",
        label: "Main",
        path: "/main",
        sizes: ["full", "panel", "card"],
      },
    ],
    tools: [
      {
        name: "list_items",
        title: "List items",
        description: "Lists the items.",
        inputSchema: null,
        outputSchema: { type: "object" },
        effect: "read",
        domain: "items",
        public: true,
      },
    ],
    permissions: [],
    app_connections: [
      { app: "app_01hzzzzzzzzzzzzzzzzzzzzzzb", tools: ["add"], reason: "r" },
    ],
    sdk_dependencies: [],
  };
  db.prepare(
    `INSERT INTO releases (id, app, number, code_commit, bundle_hash, declaration_hash, data_schema,
       data_changes, created_by, created_at, status, activated_at, declaration, facts)
     VALUES ('rel_1', 'app_1', 1, ?, ?, ?, 0, '[]', 'person', 'at', 'active', 'at', ?, '{}')`,
  ).run("0".repeat(40), "0".repeat(64), "0".repeat(64), JSON.stringify(old));
  db.exec(releasesSchemaSteps[1].sql);
  db.exec(releasesSchemaSteps[2].sql);
  db.exec(releasesSchemaSteps[3].sql);

  const row = db
    .prepare("SELECT declaration, declaration_hash FROM releases")
    .get() as { declaration: string; declaration_hash: string };
  assert.deepStrictEqual(row.declaration_hash, "0".repeat(64));
  const migrated = JSON.parse(row.declaration);
  assert.ok(!("tools" in migrated));
  assert.deepEqual(migrated.commands, [
    {
      name: "list_items",
      description: "Lists the items.",
      inputSchema: null,
      effect: "read",
      public: true,
    },
  ]);
  assert.deepEqual(migrated.screens[0].places, ["tab", "panel", "card"]);
  assert.deepEqual(migrated.app_connections[0].commands, ["add"]);
  assert.throws(
    () => db.exec("UPDATE releases SET declaration = '{}'"),
    /prepared release content is immutable/,
  );
});

test("one-screen migration preserves release data and the immutable trigger", () => {
  const db = new DatabaseSync(":memory:");
  for (const step of releasesSchemaSteps) db.exec(step.sql);
  const params = {
    type: "object",
    properties: { empty: { type: "null", default: null } },
  } as const;
  const phoneApp = {
    name: "Mobile items",
    description: "Keeps items on the phone.",
    operations: [],
    commands: [],
    permissions: [],
    app_connections: [],
    widgets: [{ key: "widget", label: "Widget", screen: "mobile" }],
    runs_on: ["computer", "phone"],
    sdk_dependencies: [{ name: "@lophn/declaration", version: "6.3.0" }],
  };
  const phoneScreen = {
    key: "mobile",
    label: "Mobile",
    path: "/screens/mobile/index.html",
  };
  const old = [
    {
      screens: [
        { key: "panel", label: "Panel", path: "/panel", places: ["panel"] },
        {
          key: "tab",
          label: "Tab",
          path: "/tab",
          places: ["tab", "card", "phone"],
          params,
        },
        {
          key: "tray",
          label: "Tray",
          path: "/tray",
          places: ["sidebar", "tray"],
          tray: { width: 320, height: 240 },
        },
        { key: "tray2", label: "Other tray", path: "/tray2", places: ["tray"] },
      ],
      keys: [
        { id: "open", title: "Open", key: { other: "Ctrl+O" }, context: "app" },
        { id: "close", title: "Close", key: { other: "Ctrl+W" } },
      ],
      screen: { path: "/discard" },
      widgets: [{ key: "widget" }],
    },
    {
      screens: [
        {
          key: "sidebar",
          label: "Sidebar",
          path: "/sidebar",
          places: ["sidebar"],
        },
      ],
    },
    { screens: [], keys: [], plugin: { contributes: [] } },
    {
      screens: [],
      screen: { path: "/keep", params },
      phone_screens: [],
      components: [],
      plugin: { contributes: [] },
    },
    {
      ...phoneApp,
      screens: [{ ...phoneScreen, places: ["phone"] }],
    },
    { screens: { malformed: true }, keys: [] },
    { screens: ["unconvertible"] },
    {
      screens: [
        { key: "missing-path", label: "Missing path", places: ["tab"] },
      ],
    },
    { screens: [], keys: ["unconvertible"] },
    { screens: [], keys: [{ id: "missing-key", title: "Missing key" }] },
  ] as const;
  const expected = [
    {
      widgets: [{ key: "widget" }],
      screen: { path: "/tab", params },
      phone_screens: [{ key: "tab", label: "Tab", path: "/tab", params }],
      components: [
        { name: "tab", description: "Tab", path: "/tab", props: params },
      ],
      plugin: {
        contributes: [
          {
            kind: "sidebar_panel",
            id: "tray",
            title: "Tray",
            workspaces: ["project", "home", "app"],
            body: { app_screen: {} },
          },
          {
            kind: "tray",
            id: "tray",
            title: "Tray",
            app_screen: { size: { width: 320, height: 240 } },
          },
          { kind: "tray", id: "tray2", title: "Other tray", app_screen: {} },
          {
            kind: "command",
            id: "open",
            title: "Open",
            key: { other: "Ctrl+O" },
            context: "app",
            run: { app_page: true },
          },
          {
            kind: "command",
            id: "close",
            title: "Close",
            key: { other: "Ctrl+W" },
            run: { app_page: true },
          },
        ],
      },
    },
    {
      screen: { path: "/sidebar" },
      plugin: {
        contributes: [
          {
            kind: "sidebar_panel",
            id: "sidebar",
            title: "Sidebar",
            workspaces: ["project", "home", "app"],
            body: { app_screen: {} },
          },
        ],
      },
    },
    {},
    {
      screen: { path: "/keep", params },
      phone_screens: [],
      components: [],
      plugin: { contributes: [] },
    },
    {
      ...phoneApp,
      phone_screens: [phoneScreen],
    },
    ...old.slice(5),
  ];
  const hash = "a".repeat(64);
  const facts = '{"facts":"kept"}';
  const insert = db.prepare(
    `INSERT INTO releases (id, app, number, code_commit, bundle_hash, declaration_hash, data_schema,
       data_changes, created_by, created_at, status, declaration, facts)
     VALUES (?, 'app_1', ?, ?, ?, ?, 0, '[]', 'person', 'at', 'prepared', ?, ?)`,
  );
  for (const [index, declaration] of old.entries()) {
    insert.run(
      `rel_${index}`,
      index + 1,
      "0".repeat(40),
      "0".repeat(64),
      hash,
      JSON.stringify(declaration),
      facts,
    );
  }
  const select = db.prepare(
    "SELECT declaration, declaration_hash, facts FROM releases ORDER BY number",
  );
  db.exec(DECLARATION_ONE_SCREEN_STEP.sql);
  const migrated = select.all();
  assert.deepEqual(
    migrated.map((row) => JSON.parse(String(row.declaration))),
    expected,
  );
  for (const row of migrated) {
    assert.equal(row.declaration_hash, hash);
    assert.equal(row.facts, facts);
  }
  for (const [index, declaration] of old.entries()) {
    if (index >= 5)
      assert.equal(migrated[index].declaration, JSON.stringify(declaration));
  }
  db.exec(DECLARATION_ONE_SCREEN_STEP.sql);
  assert.deepEqual(select.all(), migrated);
  assert.throws(
    () => db.exec("UPDATE releases SET declaration = '{}'"),
    /prepared release content is immutable/,
  );
  db.close();
});
