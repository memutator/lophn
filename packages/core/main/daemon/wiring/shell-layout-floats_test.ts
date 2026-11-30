import assert from "node:assert/strict";
import { test } from "node:test";

import { movedLayoutFloats } from "./shell-layout-floats.ts";

const RECT = { x: 0, y: 0, width: 400, height: 300 };
const tab = (key: string) => ({ kind: "document_editor", key, path: key });
const float = (key: string) => ({ tab: tab(key), rect: RECT, minimized: true });
const layout = (version: number, floats: unknown[], extra = {}) =>
  JSON.stringify({
    schema_version: version,
    active_desk: "_default",
    desks: {
      _default: {
        key: "_default",
        label: "Main",
        tabs: [tab("/a.md")],
        selected_tab: "/a.md",
        groups: [],
        floats,
        detached: [],
      },
    },
    ...extra,
  });
const desksOf = (text: string) =>
  (JSON.parse(text) as { desks: Record<string, Record<string, unknown>> })
    .desks;

test("desk floats move to the window's float file with their workspace and no tab is lost", () => {
  const existing = JSON.stringify({
    schema_version: 5,
    floats: [
      {
        workspace: { kind: "home" },
        tab: tab("/g.md"),
        rect: RECT,
        minimized: false,
      },
    ],
  });
  const moved = movedLayoutFloats(
    [
      { name: "prj_01abc", text: layout(15, [float("/f.md")]) },
      { name: "home-mch_01xyz", text: layout(15, []) },
      // 판 13은 옛 명령이 남아 shell main이 옮기므로 판을 그대로 둔다.
      {
        name: "app_01def",
        text: layout(13, [float("/h.md")], { commands: [] }),
      },
      // 다른 판은 건드리지 않는다.
      { name: "prj_01old", text: layout(9, [float("/x.md")]) },
    ],
    existing,
  );
  const global = JSON.parse(moved.global!) as {
    floats: { workspace: unknown; tab: { key: string } }[];
  };
  assert.deepEqual(
    global.floats.map((item) => [item.tab.key, item.workspace]),
    [
      ["/g.md", { kind: "home" }],
      ["/f.md", { kind: "project", id: "prj_01abc" }],
      ["/h.md", { kind: "app", id: "app_01def" }],
    ],
  );
  assert.deepEqual([...moved.layouts.keys()].sort(), [
    "app_01def",
    "home-mch_01xyz",
    "prj_01abc",
  ]);
  const project = moved.layouts.get("prj_01abc")!;
  assert.equal(JSON.parse(project).schema_version, 16);
  assert.equal("floats" in desksOf(project)._default!, false);
  assert.equal(JSON.parse(moved.layouts.get("app_01def")!).schema_version, 13);
});

test("floats beyond the cap or without a readable float file become desk tabs", () => {
  const many = Array.from({ length: 22 }, (_, index) => float(`/f${index}.md`));
  const capped = movedLayoutFloats(
    [{ name: "home", text: layout(15, many) }],
    null,
  );
  assert.equal(JSON.parse(capped.global!).floats.length, 20);
  const tabs = desksOf(capped.layouts.get("home")!)._default!["tabs"] as {
    key: string;
  }[];
  assert.deepEqual(
    tabs.map((item) => item.key),
    ["/a.md", "/f20.md", "/f21.md"],
  );

  const broken = movedLayoutFloats(
    [{ name: "home", text: layout(15, [float("/f.md")]) }],
    "{ not json",
  );
  assert.equal(broken.global, null);
  const kept = desksOf(broken.layouts.get("home")!)._default!["tabs"] as {
    key: string;
  }[];
  assert.deepEqual(
    kept.map((item) => item.key),
    ["/a.md", "/f.md"],
  );
});
