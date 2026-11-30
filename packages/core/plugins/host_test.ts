import assert from "node:assert/strict";
import { test } from "node:test";
import { upgradeDeclaration } from "../../protocol/apps/declaration/upgrade.ts";
import { appEntryOf } from "./host.ts";

test("app entries keep only distinct screen, command and value contributions that pass validation", () => {
  const source = {
    app: "app_01h455vb4pex5v6nkc6gd5fd01",
    release: "rel_01h455vb4pex5v6nkc6gd5fd01",
    name: "Orders",
    description: "Orders for this workspace",
  };
  const at = "2026-11-29T09:00:00.000Z";
  const good = { kind: "tray", id: "orders", title: "Orders", app_screen: {} };
  const cases = [
    {
      contributes: [
        {
          kind: "tab_kind",
          id: "tab",
          title: "Tab",
          body: { component: "Tab" },
        },
      ],
      kept: [],
    },
    {
      contributes: [{ kind: "hook", id: "hook", point: "tool.before" }],
      kept: [],
    },
    {
      contributes: [
        {
          kind: "sidebar_panel",
          id: "panel",
          title: "Panel",
          workspaces: ["project"],
          body: { component: "Panel" },
        },
      ],
      kept: [],
    },
    { contributes: [good, { ...good, title: "Duplicate" }], kept: [good] },
    { contributes: [good, { ...good, id: "INVALID ID" }], kept: [good] },
  ];
  for (const { contributes, kept } of cases) {
    const entry = appEntryOf({ ...source, contributes }, at);
    assert.deepEqual(entry.contributes, kept);
    assert.equal(entry.state, kept.length === 0 ? "invalid" : "on");
    assert.equal(entry.problem?.kind, "contract");
    assert.equal(entry.problem?.code, "declaration_invalid");
  }
  assert.equal(
    appEntryOf({ ...source, contributes: [good] }, at).problem,
    null,
  );
  const { plugin } = upgradeDeclaration({
    screens: [
      {
        key: good.id,
        label: good.title,
        path: "/screens/orders/index.html",
        places: ["sidebar", "tray"],
      },
    ],
  });
  assert.ok(plugin);
  const sharedId = appEntryOf(
    { ...source, contributes: plugin.contributes },
    at,
  );
  assert.deepEqual(sharedId.contributes, [
    {
      kind: "sidebar_panel",
      id: good.id,
      title: good.title,
      workspaces: ["project", "home", "app"],
      body: { app_screen: {} },
    },
    good,
  ]);
  assert.equal(sharedId.problem, null);
});
