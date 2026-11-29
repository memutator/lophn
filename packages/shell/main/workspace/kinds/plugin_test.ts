import assert from "node:assert/strict";
import { test } from "node:test";

import { layoutTabSchema } from "../schema.ts";
import { parseWorkspaceLayoutFile } from "../workspace-layout.ts";

// plugin이 꺼졌거나 없어도 main은 plugin 탭을 layout에서 지우지 않는다(탭을 지우는 곳은 이 읽기뿐이다).
test("plugin 탭은 plugin을 몰라도 layout file을 읽을 때 빠지지 않고, 이름 꼴이 아닌 kind는 빠진다", () => {
  const plugin = {
    kind: "plugin.notes.board",
    key: "plugin.notes.board",
    args: { page: 2 },
  };
  assert.deepEqual(layoutTabSchema.parse(plugin), plugin);
  assert.equal(
    layoutTabSchema.safeParse({ ...plugin, args: null }).success,
    true,
  );
  assert.equal(
    layoutTabSchema.safeParse({ ...plugin, args: [1] }).success,
    false,
  );

  const file = (tabs: unknown[]) => ({
    schema_version: 14,
    active_desk: "_default",
    desks: {
      _default: {
        label: "Main",
        tabs,
        selected_tab: plugin.key,
        groups: [],
        floats: [],
        detached: [],
      },
    },
  });
  const read = parseWorkspaceLayoutFile(
    file([plugin, { kind: "plugin..x", key: "x", args: null }]),
  );
  assert.equal(read.ok, true);
  if (read.ok) {
    assert.deepEqual(
      read.layout.desks._default?.tabs.map((tab) => tab.key),
      [plugin.key],
    );
  }
});
