import assert from "node:assert/strict";
import { test } from "node:test";
import type { TabItem } from "./desk-model.ts";
import {
  closeFloat,
  type FloatSet,
  joinFloat,
  mergeSavedFloats,
  minimizeFloat,
  minimizeLooseFloats,
  openFloatTab,
  restoreFloat,
  setFloatRect,
  toggleFloat,
} from "./float-model.ts";

const tab = (key: string, owner?: string): TabItem => ({
  key,
  kind: "terminal",
  title: key,
  ...(owner === undefined ? {} : { owner }),
});
const RECT = { x: 0, y: 0, width: 400, height: 300 };
const OTHER = { x: 10, y: 10, width: 500, height: 400 };
const EMPTY: FloatSet = { floats: [] };

// 모든 동작 뒤에 지켜야 하는 불변 조건: key는 한 번만, 기대한 탭만, stack은 붙어 있고 보이는 구성원이 하나이며 패널 값이 같다.
function assertValid(set: FloatSet, expected: readonly string[]) {
  const keys = set.floats.map((item) => item.tab.key);
  assert.equal(new Set(keys).size, keys.length, "duplicate key");
  assert.deepEqual([...keys].sort(), [...expected].sort(), "lost or added");
  const ids = [...new Set(set.floats.flatMap((item) => item.stack ?? []))];
  for (const id of ids) {
    const at = set.floats.flatMap((item, index) =>
      item.stack === id ? [index] : [],
    );
    assert.ok(at.length >= 2, "stack of one");
    assert.equal(at.at(-1)! - at[0]! + 1, at.length, "stack is contiguous");
    const members = at.map((index) => set.floats[index]!);
    assert.equal(
      members.filter((item) => item.behind !== true).length,
      1,
      "one shown member",
    );
    for (const item of members) {
      assert.equal(item.rect, members[0]!.rect);
      assert.equal(item.minimized, members[0]!.minimized);
      assert.equal(item.pinned, members[0]!.pinned);
    }
  }
}

const shown = (set: FloatSet, stack: string) =>
  set.floats.find((item) => item.stack === stack && item.behind !== true)?.tab
    .key;

test("an agent's float tabs gather in one panel, a person's floats stay apart, and none is lost", () => {
  let set = openFloatTab(EMPTY, tab("t1", "ses_1"), RECT, true, "ses_1");
  set = openFloatTab(set, tab("p"), RECT, false);
  set = openFloatTab(set, tab("b1", "ses_1"), OTHER, true, "ses_1");
  set = openFloatTab(set, tab("x1", "ses_2"), RECT, true, "ses_2");
  assertValid(set, ["t1", "p", "b1", "x1"]);
  assert.deepEqual(
    set.floats
      .filter((item) => item.stack === "ses_1")
      .map((item) => item.tab.key),
    ["t1", "b1"],
  );
  // 접힌 패널에 온 새 탭이 보이는 탭이고 패널의 rect는 처음 것이다.
  assert.equal(shown(set, "ses_1"), "b1");
  assert.equal(set.floats.find((item) => item.tab.key === "b1")!.rect, RECT);
  assert.equal(
    set.floats.find((item) => item.tab.key === "x1")!.stack,
    undefined,
  );
});

test("reloading a saved browser float keeps its window-only terminal", () => {
  const owner = "ses_login";
  const terminal = tab("terminal", owner);
  const browser: TabItem = { key: "browser", kind: "browser", title: "OAuth" };
  const current = openFloatTab(
    openFloatTab(EMPTY, terminal, RECT, false, owner),
    browser,
    RECT,
    true,
    owner,
  );
  const saved = current.floats.filter((item) => item.tab.kind === "browser");
  const windowOnly = (tab: TabItem) => tab.kind === "terminal";

  const reloaded = {
    floats: mergeSavedFloats(saved, current.floats, windowOnly),
  };
  assertValid(reloaded, ["terminal", "browser"]);
  assert.deepEqual(reloaded, current);
  assert.equal(shown(reloaded, owner), "terminal");

  const afterBrowserCloses = mergeSavedFloats([], reloaded.floats, windowOnly);
  assert.equal(afterBrowserCloses[0]?.tab, terminal);
  assertValid({ floats: afterBrowserCloses }, ["terminal"]);
  assertValid({ floats: mergeSavedFloats(saved, [], windowOnly) }, ["browser"]);
});

test("a watched panel keeps the shown tab, moves and folds as one, and hands over when the shown tab closes", () => {
  let set = openFloatTab(EMPTY, tab("t1", "ses_1"), RECT, false, "ses_1");
  set = openFloatTab(set, tab("b1", "ses_1"), RECT, true, "ses_1");
  assert.equal(shown(set, "ses_1"), "t1");
  set = restoreFloat(set, "b1");
  assert.equal(shown(set, "ses_1"), "b1");
  set = setFloatRect(set, "b1", OTHER);
  set = minimizeFloat(set, "t1");
  assertValid(set, ["t1", "b1"]);
  assert.ok(set.floats.every((item) => item.minimized && item.rect === OTHER));
  // chip 누름은 stack 뒤의 탭이면 그 탭을 보이며 편다.
  set = toggleFloat(set, "t1");
  assert.equal(shown(set, "ses_1"), "t1");
  assert.ok(set.floats.every((item) => !item.minimized));
  set = closeFloat(set, "t1");
  assertValid(set, ["b1"]);
  assert.equal(set.floats[0]!.stack, undefined);
  assert.equal(set.floats[0]!.behind, undefined);
});

test("joining a tab or another float to a panel stacks it there without losing a tab", () => {
  let set = openFloatTab(EMPTY, tab("p"), RECT, true);
  set = openFloatTab(set, tab("t1", "ses_1"), OTHER, true, "ses_1");
  // 사람의 접힌 float에 탭을 넣으면 그 패널이 stack이 되고 펴지며 넣은 탭이 보인다.
  set = joinFloat(set, tab("b"), "p");
  assertValid(set, ["p", "b", "t1"]);
  assert.deepEqual(
    set.floats
      .filter((item) => item.stack === "p")
      .map((item) => [item.tab.key, item.behind === true, item.minimized]),
    [
      ["p", true, false],
      ["b", false, false],
    ],
  );
  // 다른 패널의 float을 넣으면 그 패널에서 빠져 이 패널로 온다.
  set = joinFloat(set, tab("t1", "ses_1"), "b");
  assertValid(set, ["p", "b", "t1"]);
  assert.deepEqual(
    set.floats.map((item) => item.tab.key),
    ["p", "b", "t1"],
  );
  // 이미 그 패널에 있으면 그대로다.
  assert.equal(joinFloat(set, tab("p"), "t1"), set);
});

test("human floats default to pinned while transient glance floats minimize on outside click, and expanded agent float brings watched terminal links to front", () => {
  let set = openFloatTab(EMPTY, tab("human"), RECT, false);
  assert.equal(set.floats[0]!.pinned, true);
  // 바깥을 눌러도 사람이 띄운 고정 float은 접히지 않는다.
  assert.equal(minimizeLooseFloats(set), set);

  // 일시 glance float만 pinned: false라 바깥을 누르면 접힌다.
  set = openFloatTab(set, tab("glance", "ses_g"), OTHER, false, "ses_g", false);
  assert.equal(
    set.floats.find((item) => item.tab.key === "glance")!.pinned,
    false,
  );
  const afterOutside = minimizeLooseFloats(set);
  assert.equal(
    afterOutside.floats.find((item) => item.tab.key === "glance")!.minimized,
    true,
  );
  assert.equal(
    afterOutside.floats.find((item) => item.tab.key === "human")!.minimized,
    false,
  );

  // 이미 펴진 agent float 패널에서 보고 있던 터미널이나 glance가 새 탭(minimized: false)을 열면 숨기지 않고 앞 탭으로 보인다.
  let expanded = openFloatTab(EMPTY, tab("agy", "ses_1"), RECT, false, "ses_1");
  expanded = openFloatTab(
    expanded,
    { key: "oauth", kind: "browser", title: "Login", owner: "ses_1" },
    RECT,
    false,
    "ses_1",
  );
  assertValid(expanded, ["agy", "oauth"]);
  assert.equal(shown(expanded, "ses_1"), "oauth");
  assert.ok(expanded.floats.every((item) => !item.minimized));
});
