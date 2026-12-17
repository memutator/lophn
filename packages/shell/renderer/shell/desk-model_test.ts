import assert from "node:assert/strict";
import { test } from "node:test";
import type { CodingSession } from "../../../protocol/coding-agent/relay.ts";
import {
  cliSessionOf,
  computeTerminalSync,
  isRestoredTerminal,
  resolveRestoredTerminal,
  resumeSleepingTerminal,
  terminalFromStored,
  terminalToStored,
} from "../terminal/recovery.ts";
import { TerminalStore } from "../terminal/store.ts";
import {
  agentFromStored,
  agentToStored,
  draftTextOf,
  sessionOf,
} from "../workspace/agent/tab-fields.ts";
import {
  addDesk,
  addTabToGroup,
  applyTabDrop,
  canSplitRight,
  closeDetached,
  closeTab,
  closeTargets,
  cyclePane,
  type Desk,
  defaultWorkspaceLayout,
  deskEntries,
  detachTab,
  dockTabs,
  emptyDesk,
  entryKey,
  findTab,
  focusLeaf,
  type GroupNode,
  groupById,
  groupOf,
  groupTabs,
  leavesOf,
  MAIN_DESK,
  membersOf,
  mergeDeskIntoMain,
  moveTab,
  openTab,
  openTabInLayout,
  type PaneZone,
  paneStackOf,
  placeTabInDesk,
  removeDesk,
  removeWorkflowDesk,
  selectTab,
  setRatio,
  settle,
  splitTab,
  stackTab,
  stepTab,
  swapTabs,
  type TabDragItem,
  type TabDropHit,
  type TabItem,
  tabDropState,
  toggleGroupCollapsed,
  ungroup,
  ungroupTab,
  updateDesk,
  type WorkspaceLayout,
} from "./desk-model.ts";

const tab = (key: string): TabItem => ({ key, kind: "terminal", title: key });
const BOUNDS = { x: 1, y: 1, width: 500, height: 400 };

function keysOf(desk: Desk): string[] {
  return [
    ...desk.tabs.map((item) => item.key),
    ...desk.detached.map((item) => item.tab.key),
  ];
}

function deskOf(...keys: string[]): Desk {
  return keys.reduce(
    (desk, key) => openTab(desk, tab(key)),
    emptyDesk("d", "D"),
  );
}

test("side chat splits the selected parent to the right and keeps the parent when full", () => {
  const original = splitTab(
    deskOf("parent", "bottom"),
    "parent",
    "bottom",
    "bottom",
  );
  const branched = openTab(original, tab("side"), {
    after: "parent",
    splitRight: true,
  });
  assert.deepEqual(groupOf(branched, "parent")?.layout, {
    dir: "column",
    ratio: 0.5,
    a: { dir: "row", ratio: 0.5, a: { tab: "parent" }, b: { tab: "side" } },
    b: { tab: "bottom" },
  });
  assert.equal(branched.selected, "side");
  const full = openTab(branched, tab("another"), {
    after: "side",
    splitRight: true,
  });
  assert.equal(canSplitRight(full, "parent"), false);
  assert.equal(
    openTab(full, tab("blocked"), { after: "parent", splitRight: true }),
    full,
  );
});

// 모든 동작 뒤에 지켜야 하는 불변 조건.
function assertValid(desk: Desk, expected: readonly string[]) {
  const keys = keysOf(desk);
  assert.equal(new Set(keys).size, keys.length, "duplicate key");
  assert.deepEqual([...keys].sort(), [...expected].sort(), "lost or added");
  const tabKeys = desk.tabs.map((item) => item.key);
  assert.ok(
    desk.selected === null || tabKeys.includes(desk.selected),
    "selected is not in tabs",
  );
  if (desk.selected === null) assert.equal(desk.tabs.length, 0);
  const used = new Set<string>();
  for (const group of desk.groups) {
    const leaves = leavesOf(group.layout);
    const members = membersOf(group.layout);
    assert.ok(
      (leaves.length >= 2 &&
        leaves.length <= 4 &&
        members.length === leaves.length) ||
        (leaves.length === 1 && members.length >= 2),
      "group size",
    );
    const at = tabKeys.indexOf(members[0]!);
    assert.ok(at >= 0, "leaf is not in tabs");
    assert.deepEqual(
      tabKeys.slice(at, at + members.length),
      members,
      "contiguous",
    );
    for (const key of members) {
      assert.ok(!used.has(key), "tab in two groups");
      used.add(key);
    }
    assert.ok(
      desk.selected === null ||
        !members.includes(desk.selected) ||
        leaves.includes(desk.selected),
      "selected is hidden in a pane",
    );
    assert.ok(leaves.includes(group.focus), "focus is not a leaf");
    if (desk.selected !== null && leaves.includes(desk.selected)) {
      assert.equal(group.focus, desk.selected, "focus follows selected");
    }
  }
}

test("여는 동작 순서를 섞어도 tab을 잃거나 둘로 만들지 않는다", () => {
  const all = ["a", "b", "c", "d", "e", "f"];
  let desk = deskOf(...all);
  desk = openTab(desk, tab("c")); // 이미 열린 tab
  assertValid(desk, all);
  assert.equal(desk.selected, "c");

  desk = splitTab(desk, "b", "e", "right");
  assertValid(desk, all);
  desk = moveTab(desk, "e", 5); // group 구성원을 옮기면 함께 간다
  assertValid(desk, all);
  desk = moveTab(
    desk,
    "a",
    desk.tabs.findIndex((t) => t.key === "e"),
  ); // group 사이로는 못 든다
  assertValid(desk, all);

  // 띄우면 desk에서 빠져 창의 float으로 간다. group 구성원을 빼면 group에서 빠지고 1개가 되어 풀린다.
  desk = closeTab(desk, "d");
  desk = closeTab(desk, "b");
  assert.deepEqual(desk.groups, []);
  assertValid(desk, ["a", "c", "e", "f"]);
  desk = detachTab(desk, "c", BOUNDS);
  assertValid(desk, ["a", "c", "e", "f"]);
  // float 패널이 내려오면 탭 줄 끝 한 칸(bundle)이고 보이던 탭을 고른다.
  desk = dockTabs(desk, [tab("b"), tab("d")], "d");
  assertValid(desk, all);
  assert.equal(desk.selected, "d");
  assert.deepEqual(membersOf(groupOf(desk, "d")!.layout).sort(), ["b", "d"]);
  assert.equal(dockTabs(desk, [tab("d")], "d"), desk, "already in the desk");

  desk = closeDetached(closeTab(desk, "a"), "c");
  assertValid(desk, ["b", "d", "e", "f"]);
});

test("splitTab·swapTabs·ungroupTab·float·close를 이어서 해도 tab을 잃거나 둘로 만들지 않고 group은 붙어 있다", () => {
  const all = ["a", "b", "c", "d", "e", "f", "g"];
  let desk = deskOf(...all);

  // 둘 → 셋 → 넷. 다섯째는 들어가지 못한다.
  desk = splitTab(desk, "c", "a", "left");
  assertValid(desk, all);
  assert.deepEqual(leavesOf(desk.groups[0]!.layout), ["a", "c"]);
  assert.deepEqual(desk.tabs.map((t) => t.key).slice(0, 3), ["b", "a", "c"]);
  desk = splitTab(desk, "c", "f", "bottom");
  desk = splitTab(desk, "a", "g", "top");
  assertValid(desk, all);
  assert.equal(leavesOf(desk.groups[0]!.layout).length, 4);
  assert.equal(splitTab(desk, "a", "b", "right"), desk, "max 4");
  // 같은 group 안에서의 옮김은 4개여도 된다.
  const moved = splitTab(desk, "a", "f", "right");
  assertValid(moved, all);
  assert.equal(leavesOf(moved.groups[0]!.layout).length, 4);

  // 다른 group의 leaf를 가져오면 그쪽 group이 줄고, 1개가 되면 풀린다.
  let two = splitTab(deskOf(...all), "a", "b", "right");
  two = splitTab(two, "d", "e", "right");
  assert.equal(two.groups.length, 2);
  two = splitTab(two, "d", "b", "bottom"); // a의 group은 a 하나가 되어 풀린다
  assertValid(two, all);
  assert.deepEqual(
    two.groups.map((g) => leavesOf(g.layout)),
    [["d", "b", "e"]],
  );

  // swap: group 안 / group 사이 / group과 plain tab
  desk = swapTabs(desk, "a", "c");
  assertValid(desk, all);
  let pair = splitTab(deskOf(...all), "a", "b", "right");
  pair = splitTab(pair, "d", "e", "right");
  pair = swapTabs(pair, "b", "e");
  assertValid(pair, all);
  assert.deepEqual(
    pair.groups.map((g) => leavesOf(g.layout)),
    [
      ["a", "e"],
      ["d", "b"],
    ],
  );
  pair = swapTabs(pair, "a", "g"); // plain tab과
  assertValid(pair, all);
  assert.ok(groupOf(pair, "g") !== null && groupOf(pair, "a") === null);

  // 꺼내기: toIndex가 있으면 거기, 없으면 group 바로 뒤. 둘이던 group은 풀린다.
  desk = ungroupTab(desk, "g");
  assertValid(desk, all);
  assert.equal(desk.selected, "g");
  assert.equal(leavesOf(desk.groups[0]!.layout).length, 3);
  desk = ungroupTab(desk, "f", 0);
  assertValid(desk, all);
  assert.equal(desk.tabs[0]!.key, "f");
  assert.equal(desk.groups.length, 1);
  const rest = leavesOf(desk.groups[0]!.layout);
  desk = ungroupTab(desk, rest[0]!);
  assertValid(desk, all);
  assert.deepEqual(desk.groups, []);

  // 구성원을 띄우거나 떼거나 닫으면 group에서 빠진다.
  desk = deskOf(...all);
  desk = splitTab(desk, "a", "b", "right");
  desk = splitTab(desk, "b", "c", "bottom");
  desk = closeTab(desk, "b");
  const rest6 = all.filter((key) => key !== "b");
  assertValid(desk, rest6);
  assert.deepEqual(
    desk.groups.map((g) => leavesOf(g.layout)),
    [["a", "c"]],
  );
  desk = detachTab(desk, "c", BOUNDS);
  assertValid(desk, rest6);
  assert.deepEqual(desk.groups, []);
  desk = dockTabs(desk, [tab("b")], "b"); // 탭 하나는 plain tab으로 끝에
  assert.equal(desk.tabs.at(-1)!.key, "b");
  assert.equal(groupOf(desk, "b"), null);
});

test("group 구성원을 닫으면 짝이 선택되고 1개가 되면 group이 풀린다", () => {
  let desk = deskOf("a", "b", "c", "d");
  desk = splitTab(desk, "a", "b", "right");
  desk = splitTab(desk, "b", "c", "right"); // [a, b, c]
  assert.equal(entryKey(desk), "a");
  desk = selectTab(desk, "b");
  assert.equal(desk.groups[0]!.focus, "b");
  desk = closeTab(desk, "b");
  assertValid(desk, ["a", "c", "d"]);
  assert.equal(desk.selected, "c"); // 이웃 leaf
  assert.equal(desk.groups.length, 1);
  desk = closeTab(desk, "c");
  assert.deepEqual(desk.groups, []);
  assert.equal(desk.selected, "a");
  assertValid(desk, ["a", "d"]);
});

test("끝낸 desk는 tab을 닫은 뒤 desk만 지우고 Main과 다른 desk는 건드리지 않는다", () => {
  let layout: WorkspaceLayout = defaultWorkspaceLayout();
  layout = updateDesk(layout, MAIN_DESK, (d) => openTab(d, tab("m1")));
  layout = addDesk(layout, "mine", "mine", undefined);
  layout = updateDesk(layout, "mine", (d) => {
    let next = d;
    for (const key of ["x", "z"]) next = openTab(next, tab(key));
    return detachTab(next, "z", BOUNDS);
  });
  layout = { ...layout, active: "mine" };
  // 호출자가 먼저 닫는다.
  layout = updateDesk(layout, "mine", (d) =>
    closeDetached(closeTab(d, "x"), "z"),
  );
  const removed = removeDesk(layout, "mine");
  assert.deepEqual(Object.keys(removed.desks), [MAIN_DESK]);
  assert.equal(removed.active, MAIN_DESK);
  assertValid(removed.desks[MAIN_DESK]!, ["m1"]);
  assert.equal(removeDesk(removed, MAIN_DESK), removed);
});

test("workflow desk가 사라지면 tab과 group이 Main으로 합쳐지고 겹치는 key는 옮기지 않는다", () => {
  let layout: WorkspaceLayout = defaultWorkspaceLayout();
  layout = updateDesk(layout, MAIN_DESK, (d) => {
    let next = openTab(openTab(d, tab("m1")), tab("m2"));
    next = openTab(next, tab("a"));
    return splitTab(next, "m1", "m2", "right");
  });
  layout = addDesk(layout, "wf", "wf", "wf");
  layout = updateDesk(layout, "wf", (d) => {
    let next = d;
    for (const key of ["x", "y", "z", "w", "u", "v", "m1"])
      next = openTab(next, tab(key));
    next = splitTab(next, "x", "w", "right");
    // m1은 Main에도 있어 옮기지 않는다. 그 leaf가 빠진 group은 1개가 되어 풀린다.
    next = splitTab(next, "u", "m1", "right");
    return detachTab(next, "z", BOUNDS);
  });
  layout = { ...layout, active: "wf" };
  const merged = mergeDeskIntoMain(layout, "wf");
  assert.deepEqual(Object.keys(merged.desks), [MAIN_DESK]);
  assert.equal(merged.active, MAIN_DESK);
  const main = merged.desks[MAIN_DESK]!;
  assertValid(main, ["m1", "m2", "a", "x", "y", "z", "w", "u", "v"]);
  assert.deepEqual(
    main.groups.map((group) => leavesOf(group.layout)),
    [
      ["m1", "m2"],
      ["x", "w"],
    ],
  );
  assert.equal(mergeDeskIntoMain(merged, MAIN_DESK), merged);
});

test("열려 있는 tab은 그 desk로 찾아간다", () => {
  let layout = addDesk(defaultWorkspaceLayout(), "wf", "wf", "wf");
  layout = updateDesk(layout, "wf", (d) => openTab(d, tab("s1")));
  assert.deepEqual(findTab(layout, "s1"), { desk: "wf", where: "tab" });
  const opened = openTabInLayout(layout, tab("s1"));
  assert.equal(opened.active, "wf");
  assert.equal(
    findTab(openTabInLayout(layout, tab("s2")), "s2")?.desk,
    MAIN_DESK,
  );
});

test("preview tab은 자리를 바꿔 쓰고 저장 안 된 것은 남기며 group을 깨지 않는다", () => {
  const preview = (key: string): TabItem => ({ ...tab(key), preview: true });
  let desk = deskOf("a", "b");
  desk = openTab(desk, preview("p1"));
  desk = splitTab(desk, "p1", "b", "right");
  desk = openTab(desk, preview("p2"));
  assertValid(desk, ["a", "p2", "b"]);
  assert.deepEqual(leavesOf(desk.groups[0]!.layout), ["p2", "b"]);

  desk = openTab(desk, preview("p3"), { unsaved: (key) => key === "p2" });
  assertValid(desk, ["a", "p2", "b", "p3"]);
  assert.equal(desk.tabs.find((item) => item.key === "p2")?.preview, false);

  // group의 첫 leaf 뒤에 넣어도 group 사이로 들어가지 않는다.
  desk = openTab(desk, tab("n"), { after: "p2", select: false });
  assertValid(desk, ["a", "p2", "b", "p3", "n"]);
  assert.deepEqual(
    desk.tabs.map((t) => t.key),
    ["a", "p2", "b", "n", "p3"],
  );
  assert.equal(desk.selected, "p3");
});

test("터미널 옆에 열기는 칸마다 tab 하나씩 최대 4칸까지 나누고, 넘치면 split 뒤 일반 tab으로 둔다", () => {
  let desk = deskOf("a", "t", "b");
  desk = openTab(desk, tab("n1"), { after: "t", beside: true });
  assertValid(desk, ["a", "t", "b", "n1"]);
  assert.deepEqual(leavesOf(groupOf(desk, "t")!.layout), ["t", "n1"]);
  assert.equal(desk.selected, "n1");

  desk = openTab(desk, tab("n2"), { after: "t", beside: true });
  desk = openTab(desk, tab("n3"), { after: "t", beside: true });
  assertValid(desk, ["a", "t", "b", "n1", "n2", "n3"]);
  assert.equal(leavesOf(groupOf(desk, "t")!.layout).length, 4);
  for (const key of leavesOf(groupOf(desk, "t")!.layout)) {
    assert.deepEqual(paneStackOf(desk, key), [key]);
  }

  // 4칸이 가득 차면 숨은 칸 stack을 만들지 않고 group 바로 뒤에 일반 tab으로 놓는다.
  desk = openTab(desk, tab("n4"), { after: "t", beside: true });
  assertValid(desk, ["a", "t", "b", "n1", "n2", "n3", "n4"]);
  assert.equal(leavesOf(groupOf(desk, "t")!.layout).length, 4);
  assert.equal(groupOf(desk, "n4"), null);
  assert.equal(desk.tabs.at(-2)!.key, "n4");
  assert.equal(desk.tabs.at(-1)!.key, "b");
});

test("고르지 않고 열어도 옆 칸과 group 칸 자리를 지키고 보던 tab을 바꾸지 않는다", () => {
  let desk = deskOf("a", "t", "b");
  desk = openTab(desk, tab("n1"), { after: "t", beside: true, select: false });
  assertValid(desk, ["a", "t", "b", "n1"]);
  assert.deepEqual(leavesOf(groupOf(desk, "t")!.layout), ["t", "n1"]);
  assert.equal(desk.selected, "b");

  desk = openTab(desk, tab("n2"), { after: "t", beside: true, select: false });
  assertValid(desk, ["a", "t", "b", "n1", "n2"]);
  assert.equal(leavesOf(groupOf(desk, "t")!.layout).length, 3);
  assert.equal(desk.selected, "b");
});

// agent가 연 탭의 뜻(relation)이 칸으로 풀리는 규칙. 어느 쪽도 보던 tab을 바꾸지 않는다.
const area = (node: GroupNode, key: string, share = 1): number | null => {
  if ("tab" in node) return node.tab === key ? share : null;
  return (
    area(node.a, key, share * node.ratio) ??
    area(node.b, key, share * (1 - node.ratio))
  );
};

test("peer를 계속 열어도 칸은 한 group에 모이고 띠가 생기지 않으며 가득 차면 group 뒤 일반 tab으로 간다", () => {
  let desk = deskOf("a", "src", "b");
  desk = selectTab(desk, "b");
  const all = ["a", "src", "b"];
  for (const key of ["c1", "c2", "c3"]) {
    desk = openTab(desk, tab(key), {
      after: "src",
      relation: "peer",
      select: false,
    });
    all.push(key);
    assertValid(desk, all);
    assert.equal(desk.selected, "b");
  }
  const group = groupOf(desk, "src")!;
  assert.deepEqual(
    new Set(leavesOf(group.layout)),
    new Set(["src", "c1", "c2", "c3"]),
  );
  for (const key of leavesOf(group.layout)) {
    assert.ok(Math.abs(area(group.layout, key)! - 0.25) < 1e-9, key);
  }

  const before = leavesOf(group.layout);
  desk = openTab(desk, tab("c4"), {
    after: "src",
    relation: "peer",
    select: false,
  });
  assertValid(desk, [...all, "c4"]);
  assert.deepEqual(leavesOf(groupOf(desk, "src")!.layout), before);
  assert.equal(groupOf(desk, "c4"), null);
  assert.equal(desk.selected, "b");
});

test("aside는 source의 칸을 최대 4칸까지 나누고 가득 차면 group 뒤에 두며, stage는 group 바깥 뒤에 선다", () => {
  let desk = deskOf("a", "src", "b");
  desk = openTab(desk, tab("n1"), {
    after: "src",
    relation: "aside",
    select: false,
  });
  desk = openTab(desk, tab("n2"), {
    after: "src",
    relation: "aside",
    select: false,
  });
  desk = openTab(desk, tab("n3"), {
    after: "src",
    relation: "aside",
    select: false,
  });
  assertValid(desk, ["a", "src", "b", "n1", "n2", "n3"]);
  assert.equal(leavesOf(groupOf(desk, "src")!.layout).length, 4);
  assert.ok(area(groupOf(desk, "src")!.layout, "src")! >= 0.25 - 1e-9);
  assert.equal(desk.selected, "b");

  desk = openTab(desk, tab("n4"), {
    after: "src",
    relation: "aside",
    select: false,
  });
  assertValid(desk, ["a", "src", "b", "n1", "n2", "n3", "n4"]);
  assert.equal(leavesOf(groupOf(desk, "src")!.layout).length, 4);
  assert.equal(groupOf(desk, "n4"), null);
  assert.equal(desk.selected, "b");

  // stage는 group 안이 아니라 group 바로 뒤다.
  desk = openTab(desk, tab("s"), {
    after: "src",
    relation: "stage",
    select: false,
  });
  assert.equal(groupOf(desk, "s"), null);
  const keys = desk.tabs.map((item) => item.key);
  assert.ok(keys.indexOf("s") < keys.indexOf("b"));
});

test("tab 메뉴의 여러 개 닫기는 의도한 tab만 닫고 group을 유효하게 둔다", () => {
  let desk = deskOf("a", "b", "c", "d", "e");
  desk = splitTab(desk, "b", "c", "right");
  desk = detachTab(desk, "e", BOUNDS);
  const unsaved = (key: string) => key === "d";
  const all = ["a", "b", "c", "d", "e"];

  const run = (scope: Parameters<typeof closeTargets>[1], key: string) => {
    const targets = closeTargets(desk, scope, key, unsaved);
    let next = desk;
    for (const target of targets) next = closeTab(next, target);
    assertValid(
      next,
      all.filter((item) => !targets.includes(item)),
    );
    return { targets, next };
  };

  assert.deepEqual(run("others", "c").targets, ["a", "d"]);
  assert.deepEqual(run("right", "b").targets, ["d"]);
  assert.deepEqual(run("right", "c").targets, ["d"]);
  assert.deepEqual(run("saved", "a").targets, ["a", "b", "c"]);
  assert.deepEqual(run("all", "a").targets, ["a", "b", "c", "d"]);
  assert.equal(run("others", "b").next.groups.length, 1);
});

test("1-leaf bundle의 돌려 보기와 닫기, 그리고 옛 다중 칸 split의 숨은 stack 정규화", () => {
  let desk = deskOf("a", "n1", "n2", "n3", "b");
  desk = groupTabs(desk, ["n1", "n2", "n3"], { label: "Workers" });
  desk = cyclePane(desk, "n1", 1);
  assert.equal(desk.selected, "n2");
  assertValid(desk, ["a", "n1", "n2", "n3", "b"]);

  assert.deepEqual(
    closeTargets(desk, "pane-others", "n2", () => false).toSorted(),
    ["n1", "n3"],
  );
  assert.deepEqual(closeTargets(desk, "group", "n2", () => false).toSorted(), [
    "n1",
    "n2",
    "n3",
  ]);

  // 옛 저장 파일처럼 2칸 split 안에 숨은 stack이 들어 있어도 settle이 잃지 않고 group 바로 뒤 일반 tab으로 꺼낸다.
  const legacy: Desk = {
    ...emptyDesk("d", "D"),
    tabs: ["a", "t", "n3", "n1", "n2", "b"].map(tab),
    selected: "n2",
    groups: [
      {
        layout: {
          dir: "row",
          ratio: 0.5,
          a: { tab: "t" },
          b: { tab: "n3", stack: ["n1", "n2", "n3"] },
        },
        focus: "n3",
      },
    ],
  };
  const normalized = settle(legacy);
  assertValid(normalized, ["a", "t", "n1", "n2", "n3", "b"]);
  assert.deepEqual(leavesOf(groupOf(normalized, "t")!.layout), ["t", "n2"]);
  assert.equal(groupOf(normalized, "n1"), null);
  assert.equal(groupOf(normalized, "n3"), null);
  assert.deepEqual(
    normalized.tabs.map((item) => item.key),
    ["a", "t", "n2", "n1", "n3", "b"],
  );
});

test("group의 몫은 범위를 지키고 한 칸으로 다니며 풀면 tab이 그대로 남는다", () => {
  let desk = deskOf("a", "b", "c", "d");
  desk = splitTab(desk, "a", "c", "bottom");
  desk = splitTab(desk, "c", "d", "right"); // column(a, row(c, d))
  assert.deepEqual(
    desk.tabs.map((t) => t.key),
    ["a", "c", "d", "b"],
  );
  desk = setRatio(desk, "d", [], 0.99);
  assert.equal((desk.groups[0]!.layout as { ratio: number }).ratio, 0.85);
  desk = setRatio(desk, "a", ["b"], -3);
  const inner = (desk.groups[0]!.layout as { b: { ratio: number } }).b;
  assert.equal(inner.ratio, 0.15);
  assert.equal(setRatio(desk, "b", [], 0.3), desk); // group이 아닌 tab
  assert.equal(setRatio(desk, "a", ["a"], 0.3), desk); // 나눔이 아닌 node

  // 한 칸: 칸 수와 stepTab·focusLeaf·moveTab
  assert.deepEqual(
    deskEntries(desk).map((e) => [e.key, e.tabs.length]),
    [
      ["a", 3],
      ["b", 1],
    ],
  );
  desk = selectTab(desk, "d");
  assert.equal(entryKey(desk), "a");
  assert.equal(stepTab(desk, 1).selected, "b");
  assert.equal(stepTab(selectTab(desk, "b"), 1).selected, "d"); // group의 focus로 돌아온다
  assert.equal(focusLeaf(desk, 0).selected, "a");
  assert.equal(focusLeaf(desk, 7), desk);
  const moved = moveTab(desk, "d", 3); // group 전체가 b 뒤로
  assertValid(moved, ["a", "b", "c", "d"]);
  assert.deepEqual(
    moved.tabs.map((t) => t.key),
    ["b", "a", "c", "d"],
  );

  desk = ungroup(desk, "c");
  assert.deepEqual(desk.groups, []);
  assertValid(desk, ["a", "b", "c", "d"]);
});

test("끌어 놓기는 어떤 조합에서도 tab을 잃거나 둘로 만들지 않고 다중 칸 split에는 쌓지 않으며 1-leaf bundle에만 쌓는다", () => {
  const all = ["a", "b", "c", "d", "e", "f", "g", "h"];
  let desk = deskOf(...all);
  desk = splitTab(desk, "a", "b", "right"); // [a | b] 2칸 split
  desk = splitTab(desk, "d", "e", "right");
  desk = splitTab(desk, "e", "f", "bottom");
  desk = splitTab(desk, "d", "g", "top"); // [g d e f] 4칸 split
  desk = stackTab(desk, "c", "h"); // [c, h] 1-leaf bundle
  assertValid(desk, all);
  assert.deepEqual(paneStackOf(desk, "h"), ["c", "h"]);
  // 다중 칸 split에는 stackTab이 적용되지 않는다.
  assert.equal(stackTab(desk, "b", "c"), desk);

  const zones: PaneZone[] = ["left", "right", "top", "bottom", "center"];
  const hits: TabDropHit[] = [
    ...deskEntries(desk).map(
      (entry) => ({ kind: "strip", before: entry.key }) as const,
    ),
    { kind: "strip", before: null },
    ...all.flatMap((target) =>
      zones.map((zone) => ({ kind: "pane", target, zone }) as const),
    ),
    ...desk.groups.flatMap((group) =>
      leavesOf(group.layout).flatMap((target) =>
        [...paneStackOf(desk, target), ""].map(
          (_, index) => ({ kind: "stack", target, index }) as const,
        ),
      ),
    ),
  ];
  for (const key of all) {
    const own = groupOf(desk, key);
    const items: TabDragItem[] = [
      { key, whole: false },
      ...(own === null ? [] : [{ key, whole: true }]),
    ];
    for (const item of items) {
      for (const hit of hits) {
        const state = tabDropState(desk, item, hit);
        const next = applyTabDrop(desk, item, hit);
        assertValid(next, all);
        if (state !== "ok")
          assert.equal(next, desk, `${state} must not change`);
        if (hit.kind === "strip" && !item.whole && own !== null) {
          assert.equal(groupOf(next, key), null, "leaf leaves the group");
        }
        if (hit.kind === "stack" && state === "ok") {
          assert.equal(next.selected, key, "dropped tab is shown");
        }
      }
    }
  }
  assert.equal(
    tabDropState(
      desk,
      { key: "b", whole: false },
      { kind: "pane", target: "d", zone: "right" },
    ),
    "full",
  );
  // 다중 칸 split의 가운데 놓기는 쌓기가 아니라 swap이다.
  const swappedInSplit = applyTabDrop(
    desk,
    { key: "b", whole: false },
    { kind: "pane", target: "d", zone: "center" },
  );
  assertValid(swappedInSplit, all);
  assert.ok(leavesOf(groupOf(swappedInSplit, "b")!.layout).includes("b"));
  assert.deepEqual(leavesOf(groupOf(swappedInSplit, "a")!.layout), ["a", "d"]);

  // 1-leaf bundle의 가운데 놓기는 그 묶음에 쌓는다.
  const stacked = applyTabDrop(
    desk,
    { key: "a", whole: false },
    { kind: "pane", target: "h", zone: "center" },
  );
  assert.deepEqual(paneStackOf(stacked, "a"), ["c", "h", "a"]);
  assert.equal(stacked.selected, "a");

  const swapped = applyTabDrop(
    deskOf("x", "y"),
    { key: "x", whole: false },
    { kind: "pane", target: "y", zone: "center" },
  );
  assert.equal(swapped.selected, "x");
});

test("leaf 하나의 bundle group: 묶기·접기·쌓기·빼기, 하나만 남으면 풀린다", () => {
  let desk = deskOf("a", "b", "c", "d");
  desk = groupTabs(desk, ["b", "c"], { groupId: "wf:1/s1", label: "Step 1" });
  assertValid(desk, ["a", "b", "c", "d"]);
  const bundle = groupById(desk, "wf:1/s1")!;
  assert.equal(bundle.label, "Step 1");
  assert.deepEqual(leavesOf(bundle.layout), ["b"]);
  assert.deepEqual(paneStackOf(desk, "c"), ["b", "c"]);
  assert.deepEqual(
    deskEntries(desk).map((entry) => entry.tabs.map((item) => item.key)),
    [["a"], ["b"], ["d"]],
  );

  // 숨은 tab을 고르면 칸이 그 tab을 보인다. 접힘은 구성원을 바꾸지 않고 저장된 group에 남는다.
  desk = selectTab(desk, "c");
  assert.deepEqual(leavesOf(groupOf(desk, "b")!.layout), ["c"]);
  const collapsed = toggleGroupCollapsed(desk, "b");
  assert.equal(groupOf(collapsed, "c")!.collapsed, true);
  assert.equal(groupOf(collapsed, "c")!.label, "Step 1");
  assert.equal(toggleGroupCollapsed(collapsed, "b", true), collapsed);
  assert.equal(
    groupOf(toggleGroupCollapsed(collapsed, "c"), "b")!.collapsed,
    undefined,
  );

  // 새 tab을 쌓는다. 보던 tab은 그대로이고 새 tab은 숨는다. 다른 group의 tab은 거기서 빠져 온다.
  let more = addTabToGroup(desk, "wf:1/s1", tab("e"));
  assert.deepEqual(paneStackOf(more, "b"), ["b", "c", "e"]);
  assert.equal(more.selected, "c");
  assertValid(more, ["a", "b", "c", "d", "e"]);
  more = splitTab(more, "a", "d", "right");
  more = addTabToGroup(more, "wf:1/s1", tab("d"));
  assert.deepEqual(paneStackOf(more, "d"), ["b", "c", "e", "d"]);
  assert.equal(groupOf(more, "a"), null);
  assertValid(more, ["a", "b", "c", "d", "e"]);

  // group 앞의 plain tab을 넣어도 group이 앞으로 튀지 않고 제자리에 남는다.
  const stayed = addTabToGroup(desk, "wf:1/s1", tab("a"));
  assert.deepEqual(
    stayed.tabs.map((item) => item.key),
    ["c", "b", "a", "d"],
  );
  assertValid(stayed, ["a", "b", "c", "d"]);

  // 쌓은 tab이 2개 밑으로 줄면 group이 풀리고 tab은 tabs에 남는다.
  let rest = more;
  for (const key of ["e", "d"]) rest = ungroupTab(rest, key);
  assert.deepEqual(paneStackOf(rest, "b"), ["b", "c"]);
  rest = closeTab(rest, "c");
  assert.deepEqual(rest.groups, []);
  assertValid(rest, ["a", "b", "d", "e"]);

  // bundle의 칸을 옆으로 나누면 2칸 split이 되고 숨어 있던 tab은 잃지 않고 split 바로 뒤 일반 tab으로 나온다.
  const split = splitTab(desk, "c", "a", "left");
  const splitGroup = groupOf(split, "a")!;
  assert.deepEqual(leavesOf(splitGroup.layout), ["a", "c"]);
  assert.deepEqual(paneStackOf(split, "c"), ["c"]);
  assert.equal(groupOf(split, "b"), null);
  assert.equal(splitGroup.label, "Step 1");
  assert.equal(splitGroup.groupId, "wf:1/s1");
  assertValid(split, ["a", "b", "c", "d"]);

  // plain tab끼리 stackTab으로 바로 bundle을 만들 수 있다.
  const plainStacked = stackTab(deskOf("x", "y", "z"), "x", "z");
  assert.deepEqual(leavesOf(groupOf(plainStacked, "x")!.layout), ["z"]);
  assert.deepEqual(paneStackOf(plainStacked, "x"), ["x", "z"]);
  assertValid(plainStacked, ["x", "y", "z"]);
});

test("workflow를 지우면 removeWorkflowDesk가 정의 id의 desk와 열린 workflow 탭을 깨끗이 지운다", () => {
  const wfTab: TabItem = {
    key: "workflow:drop-wf",
    kind: "workflow",
    title: "drop-wf",
    fields: { workflow: "drop-wf" },
  };
  let layout = addDesk(
    defaultWorkspaceLayout(),
    "drop-wf",
    "drop-wf",
    "drop-wf",
  );
  layout = { ...layout, active: "drop-wf" };
  layout = updateDesk(layout, "drop-wf", (desk) => openTab(desk, wfTab));
  layout = updateDesk(layout, MAIN_DESK, (desk) =>
    openTab(openTab(desk, tab("keep")), wfTab),
  );

  const removed = removeWorkflowDesk(layout, "drop-wf");
  assert.equal(removed.active, MAIN_DESK);
  assert.equal(removed.desks["drop-wf"], undefined);
  assert.deepEqual(
    removed.desks[MAIN_DESK]!.tabs.map((item) => item.key),
    ["keep"],
  );
  assertValid(removed.desks[MAIN_DESK]!, ["keep"]);
});

test("placing a tab on another desk moves it there without switching the shown desk", () => {
  let layout = addDesk(defaultWorkspaceLayout(), "review", "Review");
  layout = updateDesk(layout, MAIN_DESK, (desk) =>
    openTab(openTab(desk, tab("a")), tab("b")),
  );
  layout = { ...layout, active: MAIN_DESK };
  layout = placeTabInDesk(layout, tab("b"), "review");
  assert.equal(layout.active, MAIN_DESK);
  assertValid(layout.desks[MAIN_DESK]!, ["a"]);
  assertValid(layout.desks.review!, ["b"]);
  assert.equal(layout.desks.review!.selected, "b");
  // 처음 보는 탭은 그 desk에 새로 열린다.
  layout = placeTabInDesk(layout, tab("c"), "review");
  assertValid(layout.desks.review!, ["b", "c"]);
});

test("terminal layout keeps the coding session binding until its new conversation arrives", () => {
  const previous = "ses_01hzzzzzzzzzzzzzzzzzzzzzza";
  const next = "ses_01hzzzzzzzzzzzzzzzzzzzzzzb";
  let coding: CodingSession = {
    session: previous,
    terminal: "trm_live1",
    harness: "codex",
    label: "Codex",
    project: "home",
    cwd: "/repo",
    title: "Previous conversation",
    state: "idle",
    view: "gui",
    handoff: "shared",
    harness_session: "cli-old",
    last_active_at: null,
    switch: null,
  };
  const store = {
    agentOf: () => ({
      harness: "codex",
      hooked: false,
      source: "gui" as const,
      state: "idle" as const,
      session: "cli-new",
      record: next,
      unseen: null,
    }),
    codingOf: () => coding,
    runtimeOf: () => undefined,
    refOf: () => coding.terminal,
  };
  const sync = (item: TabItem) =>
    computeTerminalSync(item, { store, labelOfHarness: () => "Codex" });
  const original: TabItem = {
    key: "term:1",
    kind: "terminal",
    title: "Previous conversation",
    fields: {
      harness: "codex",
      terminal: "trm_live1",
      cwd: "/repo",
      codingView: "gui",
      codingRecord: previous,
      cliSessionId: "cli-old",
      agentTitle: "Previous conversation",
    },
  };

  assert.equal(sync(original).patch, null);

  coding = {
    ...coding,
    session: next,
    harness_session: "cli-new",
    title: null,
  };
  const { patch } = sync(original);
  assert.ok(patch);
  const updated = { ...original, ...patch(original) };
  assert.equal(updated.title, "Codex");
  assert.equal(updated.fields?.agentTitle, undefined);
  const saved = terminalToStored(updated);
  assert.equal(saved?.cli_session_id, "cli-new");
  assert.equal(saved?.session_id, next);
  assert.equal(sync(updated).patch, null);
});

test("cold sleeping restore spawns zero processes on boot, tracks latest cliSessionId across resume, preserves draft, and keeps binding on failure", async () => {
  const ses = "ses_01hzzzzzzzzzzzzzzzzzzzzzza";
  // 빈 새 session 탭은 저장하지 않고, 열린 session 탭과 작성 중 초안은 보존한다.
  assert.equal(
    agentToStored({
      key: "agent:lophn:1",
      kind: "agent",
      title: "Lophn",
      fields: { agent: "lophn_home", workspace: "home" },
    }),
    null,
  );
  const storedAgent = agentToStored({
    key: "agent:lophn:2",
    kind: "agent",
    title: "Auth refactor",
    fields: {
      agent: "lophn_home",
      workspace: "home",
      session: ses,
      draftKey: ses,
      draftText: "continue from step two",
    },
  });
  assert.ok(storedAgent !== null);
  const restoredAgent = agentFromStored(storedAgent, "agent:lophn:2");
  assert.ok(restoredAgent !== null);
  assert.equal(sessionOf(restoredAgent), ses);
  assert.equal(draftTextOf(restoredAgent), "continue from step two");

  // 터미널 탭: 초기 cliSessionId가 /resume 뒤에 바뀌면 최신 cliSessionId로 덮어써 저장한다.
  const store = new TerminalStore(null);
  store.adopt("term:1", {
    terminalRef: "trm_live1",
    generation: 1,
    folderRef: "prj_1_0",
  });
  let codingTab: TabItem = {
    key: "term:1",
    kind: "terminal",
    title: "Initial task",
    folder: "prj_1_0",
    fields: {
      cwd: "/repo",
      harness: "claude-code",
      cliSessionId: "cli-old",
      agentSession: "cli-old",
      agentTitle: "Initial task",
      codingView: "tui",
      terminal: "trm_live1",
    },
  };
  store.noteRuntime({
    terminal_ref: "trm_live1",
    project: "prj_1",
    folder_ref: "prj_1_0",
    cwd_at_start: "/repo",
    program_path: "/bin/zsh",
    state: "running",
    generation: 1,
    columns: 80,
    rows: 24,
    exit_code: null,
    failure_reason: null,
    output_seq: 1,
    dropped_output: false,
    agent: {
      harness: "claude-code",
      hooked: true,
      foreground: true,
      state: "idle",
      session: "cli-latest-after-resume",
      title: "Resumed task",
      record: ses,
    },
  });
  const synced = computeTerminalSync(codingTab, {
    store,
    labelOfHarness: () => "Claude Code",
  });
  assert.ok(synced.patch !== null);
  codingTab = { ...codingTab, ...synced.patch(codingTab) };
  assert.equal(cliSessionOf(codingTab), "cli-latest-after-resume");

  const storedCoding = terminalToStored(codingTab, { inSplit: false });
  assert.ok(storedCoding !== null);
  assert.equal(storedCoding.cli_session_id, "cli-latest-after-resume");

  // 단독 이름 없는 일반 shell과 host: 터미널은 저장하지 않고, split 안의 shell과 이름 붙인 shell만 저장한다.
  const plainShell: TabItem = {
    key: "term:plain",
    kind: "terminal",
    title: "repo",
    fields: { cwd: "/repo", auto: "repo" },
  };
  assert.equal(terminalToStored(plainShell, { inSplit: false }), null);
  assert.ok(terminalToStored(plainShell, { inSplit: true }) !== null);
  assert.equal(
    terminalToStored({ ...plainShell, key: "host:tab_1" }, { inSplit: true }),
    null,
  );

  // Cold restart(Tier 2): Core가 재시작되어 trm_live1이 없을 때 부팅 복원은 PTY/CLI를 한 개도 띄우지 않고 sleeping으로 남는다.
  const coldTab = terminalFromStored(storedCoding, "term:1", "Terminal");
  assert.ok(coldTab !== null);
  assert.equal(isRestoredTerminal(coldTab), true);
  assert.equal(cliSessionOf(coldTab), "cli-latest-after-resume");

  let openCalls = 0;
  let openCodingCalls = 0;
  let resumeShouldSucceed = false;
  const coldStore = new TerminalStore(null);
  const fakeCore = {
    list: async () => [],
    open: async () => {
      openCalls += 1;
      if (!resumeShouldSucceed) {
        return {
          ok: false as const,
          code: "unavailable",
          reason: "spawn_failed" as const,
        };
      }
      return {
        ok: true as const,
        value: {
          terminal: "trm_reborn",
          runtime: {
            terminal_ref: "trm_reborn",
            project: "prj_1",
            folder_ref: "prj_1_0",
            cwd_at_start: "/repo",
            program_path: "/bin/zsh",
            state: "running" as const,
            generation: 1,
            columns: 80,
            rows: 24,
            exit_code: null,
            failure_reason: null,
            output_seq: 0,
            dropped_output: false,
          },
        },
      };
    },
    openCoding: async () => {
      openCodingCalls += 1;
      return { ok: false as const, code: "unavailable", reason: null };
    },
    savedSessions: async () => [],
  };

  const coldState = await resolveRestoredTerminal(coldTab, {
    core: fakeCore as never,
    store: coldStore,
  });
  assert.deepEqual(coldState, { kind: "sleeping" });
  assert.equal(openCalls, 0);
  assert.equal(openCodingCalls, 0);

  // Resume이 실패해도 sleeping 상태와 cliSessionId 바인딩은 절대 지워지지 않는다.
  let currentCold = coldTab;
  const failedResume = await resumeSleepingTerminal({
    tab: currentCold,
    project: "prj_1",
    deps: { core: fakeCore as never, store: coldStore },
    patchTab: (_key, patch) => {
      currentCold = {
        ...currentCold,
        ...(typeof patch === "function" ? patch(currentCold) : patch),
      };
    },
  });
  assert.equal(failedResume.ok, false);
  assert.equal(openCalls, 1);
  assert.equal(isRestoredTerminal(currentCold), true);
  assert.equal(cliSessionOf(currentCold), "cli-latest-after-resume");

  // 재시도가 성공하면 새 PTY에 붙고 sleeping 표식이 풀린다.
  resumeShouldSucceed = true;
  const retried = await resumeSleepingTerminal({
    tab: currentCold,
    project: "prj_1",
    deps: { core: fakeCore as never, store: coldStore },
    patchTab: (_key, patch) => {
      currentCold = {
        ...currentCold,
        ...(typeof patch === "function" ? patch(currentCold) : patch),
      };
    },
  });
  assert.equal(retried.ok, true);
  assert.equal(isRestoredTerminal(currentCold), false);
  assert.equal(coldStore.refOf("term:1"), "trm_reborn");
});
