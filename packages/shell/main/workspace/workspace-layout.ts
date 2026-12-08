// workspace(Home, project, app) layout 파일의 값. 파일 하나가 workspace 하나이고 desk 여럿을 가진다. 판 16이다(판 15의 desk `floats`는 core의 data step
// `shell.layout-global-floats`가 창의 float 파일로 옮기고 16으로 올린다. 판 10은 core의
// data step `shell.layout-machines`가 11로, 판 11은 `shell.layout-owners`가 12로, 판 12는 `shell.layout-groups`가 13으로 판만
// 올린다: 판 11은 탭 공통 칸 `machine`을, 판 12는 공통 칸 `owner`·`handed_tab`을, 판 13은 group의 선택 칸 `group_id`·`label`·
// `collapsed`와 leaf 하나짜리 bundle group을 더했을 뿐이라 옛 값은 그대로다). 다른 판은 읽지 않는다.
// Agent·터미널 탭은 저장하지 않는다(renderer의 창 메모리에만 산다). 여기 kind가 없고 옛 파일에 남아 있어도 읽을 때 건너뛴다.
// 파일이 없으면 기본 layout으로 시작한다.
// 상한과 불변 조건(tab key는 desk 안에서 한 번, selected·group의 leaf는 tabs 안, group은 leaf 2~4개이거나 leaf 1개에
// tab 둘 이상이 쌓인 bundle이고 tabs에서 leaf 순서로 붙어 있고 칸에 숨은 tab이 그 바로 뒤에 붙어 있음)은 renderer
// shell/desk-model.ts와 짝이다.
import { z } from "zod";
import { tabKindOf } from "./kinds/registry.ts";
import { tabKey } from "./kinds/values.ts";
import {
  DEFAULT_DESK,
  deskKey,
  type LayoutTab,
  layoutTabSchema,
  windowBounds,
} from "./schema.ts";

export const WORKSPACE_SCHEMA_VERSION = 17;
export const LEGACY_COMMAND_LAYOUT_VERSION = 13;

// 파일 이름이 되는 key라 폴더 밖으로 나갈 수 있는 글자(`.`, `/`, `\`)는 아예 받지 않는다.
export function isWorkspaceKey(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(value);
}

const TABS_MAX = 1200;

// group의 배치 tree. leaf는 칸(보이는 tab key와, 돌려 보는 tab이 둘 이상이면 온 순서의 stack), 나눔은 row(a가
// 왼쪽)나 column(a가 위)이고 ratio는 a의 몫이다. stack은 선택 필드라 없어도 맞다.
export type StoredNode =
  | { tab: string; stack?: string[] | undefined }
  | { dir: "row" | "column"; ratio: number; a: StoredNode; b: StoredNode };

const leafSchema = z
  .strictObject({
    tab: tabKey,
    stack: z.array(tabKey).min(2).max(TABS_MAX).optional(),
  })
  .refine(
    (leaf) =>
      leaf.stack === undefined ||
      (leaf.stack.includes(leaf.tab) &&
        new Set(leaf.stack).size === leaf.stack.length),
    { message: "a pane stack holds its tab once" },
  );

const nodeSchema: z.ZodType<StoredNode> = z.lazy(() =>
  z.union([
    leafSchema,
    z.strictObject({
      dir: z.enum(["row", "column"]),
      ratio: z.number().min(0.15).max(0.85),
      a: nodeSchema,
      b: nodeSchema,
    }),
  ]),
);

export function leavesOf(node: StoredNode): string[] {
  return "tab" in node
    ? [node.tab]
    : [...leavesOf(node.a), ...leavesOf(node.b)];
}

// 칸에 숨은 tab들(leaf 순서, 칸 안에서는 온 순서).
function hiddenOf(node: StoredNode): string[] {
  return "tab" in node
    ? (node.stack ?? []).filter((key) => key !== node.tab)
    : [...hiddenOf(node.a), ...hiddenOf(node.b)];
}

const groupSchema = z
  .strictObject({
    layout: nodeSchema,
    focus: tabKey,
    // 자동으로 묶는 쪽이 같은 묶음을 찾는 key, 탭 줄 머리글, 탭 줄에서 접힘. 판 13에서 더한 선택 필드다.
    group_id: z.string().min(1).max(200).optional(),
    label: z.string().min(1).max(200).optional(),
    collapsed: z.literal(true).optional(),
  })
  .refine(
    (group) => {
      const count = leavesOf(group.layout).length;
      const hidden = hiddenOf(group.layout).length;
      // 다중 칸 split(2~4칸)은 칸마다 tab 하나뿐이고, leaf 하나는 tab 둘 이상이 쌓인 bundle일 때만이다.
      return (
        (count >= 2 && count <= 4 && hidden === 0) ||
        (count === 1 && hidden > 0)
      );
    },
    { message: "a group has 2 to 4 single-tab leaves or one stacked leaf" },
  )
  .refine((group) => leavesOf(group.layout).includes(group.focus), {
    message: "group focus is not a leaf",
  });

const workspaceDeskSchema = z
  .strictObject({
    label: z.string().min(1).max(200),
    // workflow 정의의 desk면 그 정의 id다. 사람이 만든 desk에는 없다.
    workflow: z.string().min(1).max(200).optional(),
    tabs: z.array(layoutTabSchema).max(TABS_MAX),
    selected_tab: tabKey.nullable(),
    // 초기 개발 파일에는 없다. 없으면 group이 없다.
    groups: z.array(groupSchema).default([]),
    detached: z
      .array(z.strictObject({ tab: layoutTabSchema, bounds: windowBounds }))
      .max(20),
  })
  .refine(
    (desk) => {
      const keys = [
        ...desk.tabs.map((tab) => tab.key),
        ...desk.detached.map((item) => item.tab.key),
      ];
      return new Set(keys).size === keys.length;
    },
    { message: "a tab key appears twice in the desk" },
  )
  .refine(
    (desk) =>
      desk.selected_tab === null ||
      desk.tabs.some((tab) => tab.key === desk.selected_tab),
    { message: "selected_tab is not in tabs" },
  )
  .refine(
    (desk) => {
      const keys = desk.tabs.map((tab) => tab.key);
      const used = new Set<string>();
      for (const group of desk.groups) {
        const members = [...leavesOf(group.layout), ...hiddenOf(group.layout)];
        const at = keys.indexOf(members[0]!);
        // leaf가 모두 tabs에 leaf 순서대로 붙어 있고 칸에 숨은 tab이 그 뒤에 붙으며, 다른 group에 들지 않는다.
        if (at < 0 || members.some((key, i) => keys[at + i] !== key)) {
          return false;
        }
        if (members.some((key) => used.has(key))) return false;
        for (const key of members) used.add(key);
      }
      return true;
    },
    { message: "group leaves are not adjacent tabs in leaf order" },
  )
  .refine(
    (desk) =>
      !desk.groups.some((group) =>
        hiddenOf(group.layout).includes(desk.selected_tab ?? ""),
      ),
    { message: "selected_tab is hidden in a pane" },
  )
  .refine(
    (desk) => {
      const splitLeaves = new Set(
        desk.groups
          .filter((group) => leavesOf(group.layout).length >= 2)
          .flatMap((group) => leavesOf(group.layout)),
      );
      const eligibleTerminal = (tab: LayoutTab, inSplit: boolean): boolean =>
        tab.kind !== "terminal" ||
        "harness" in tab ||
        tab.title !== undefined ||
        inSplit;
      return (
        desk.tabs.every((tab) =>
          eligibleTerminal(tab, splitLeaves.has(tab.key)),
        ) && desk.detached.every((item) => eligibleTerminal(item.tab, false))
      );
    },
    { message: "unnamed unsplit shell terminals are not persisted" },
  );

export type WorkspaceDesk = z.infer<typeof workspaceDeskSchema>;

// 판 13 layout의 옛 project 명령. shell main이 읽을 때 core(`project_commands/import`)로 옮기고 지금 판에서 지운다. 판 13 파일의 desk float은
// core의 data step `shell.layout-global-floats`가 먼저 창의 float 파일로 옮겨 이 schema와 같은 desk로 읽힌다.
const legacyCommandSchema = z.strictObject({
  id: z.string().min(1).max(64),
  label: z.string().min(1).max(60),
  command: z.string().min(1).max(1000),
});
export type LegacyProjectCommand = z.infer<typeof legacyCommandSchema>;

const layoutBaseFields = {
  active_desk: deskKey,
  desks: z.record(deskKey, workspaceDeskSchema),
};

function withLayoutInvariants<
  T extends z.ZodType<{
    active_desk: string;
    desks: Record<string, WorkspaceDesk>;
  }>,
>(schema: T) {
  return schema
    .refine(
      (layout) => {
        const count = Object.keys(layout.desks).length;
        return count >= 1 && count <= 200;
      },
      { message: "desks must have 1 to 200 entries" },
    )
    .refine((layout) => Object.hasOwn(layout.desks, DEFAULT_DESK), {
      message: "desks has no main desk",
    })
    .refine((layout) => Object.hasOwn(layout.desks, layout.active_desk), {
      message: "active_desk is not in desks",
    });
}

export const workspaceLayoutSchema = withLayoutInvariants(
  z.strictObject({
    schema_version: z.literal(WORKSPACE_SCHEMA_VERSION),
    ...layoutBaseFields,
  }),
);

const legacyV13LayoutSchema = withLayoutInvariants(
  z.strictObject({
    schema_version: z.literal(LEGACY_COMMAND_LAYOUT_VERSION),
    ...layoutBaseFields,
    commands: z.array(legacyCommandSchema).max(20).optional(),
  }),
);

export type WorkspaceLayoutValue = z.infer<typeof workspaceLayoutSchema>;

export type WorkspaceLayoutResult =
  | { ok: true; layout: WorkspaceLayoutValue }
  | { ok: false; reason: "unsupported_schema" | "corrupt" };

/** 판 13 layout을 검증하고 지금 판 layout과 옮길 옛 명령 목록으로 나눈다. 모양이 틀리면 null이다. */
export function parseLegacyV13Layout(value: unknown): {
  layout: WorkspaceLayoutValue;
  commands: LegacyProjectCommand[];
} | null {
  const parsed = legacyV13LayoutSchema.safeParse(skipUnregisteredTabs(value));
  if (!parsed.success) return null;
  const { commands, schema_version: _v13, ...rest } = parsed.data;
  return {
    layout: { ...rest, schema_version: WORKSPACE_SCHEMA_VERSION },
    commands: commands ?? [],
  };
}

/**
 * 파일에서 읽은 값을 검증한다. 다른 판은 이 판으로 읽지 않고 파일은 그대로 둔다. registry에 없는 kind의 tab과
 * workflow engine 때의 tab(instance 탭, workflow artifact 탭)은 건너뛰고 고른 tab이 그 tab이면 고친다.
 */
export function parseWorkspaceLayoutFile(
  value: unknown,
): WorkspaceLayoutResult {
  const version = (value as { schema_version?: unknown } | null)
    ?.schema_version;
  if (typeof version === "number" && version !== WORKSPACE_SCHEMA_VERSION) {
    return { ok: false, reason: "unsupported_schema" };
  }
  const parsed = workspaceLayoutSchema.safeParse(skipUnregisteredTabs(value));
  return parsed.success
    ? { ok: true, layout: parsed.data }
    : { ok: false, reason: "corrupt" };
}

/** 저장 전 검증. renderer가 보낸 값에 판을 붙여 검사한다. */
export function validateWorkspaceLayout(value: unknown): WorkspaceLayoutResult {
  const parsed = workspaceLayoutSchema.safeParse({
    ...(value as object),
    schema_version: WORKSPACE_SCHEMA_VERSION,
  });
  return parsed.success
    ? { ok: true, layout: parsed.data }
    : { ok: false, reason: "corrupt" };
}

const registered = (tab: unknown): boolean => {
  const kind = (tab as { kind?: unknown } | null)?.kind;
  if (typeof kind !== "string") return true;
  if (tabKindOf(kind) === undefined) return false;
  // workflow·artifact는 engine 때의 꼴(instance 탭, workflow artifact 탭)이 옛 파일에 남아 있다. 지금 schema에 맞지 않으면 건너뛴다.
  if (
    kind === "terminal" ||
    kind === "agent" ||
    kind === "workflow" ||
    kind === "artifact"
  ) {
    return layoutTabSchema.safeParse(tab).success;
  }
  return true;
};

const isUnnamedPlainShell = (tab: unknown): boolean => {
  const rec = tab as Record<string, unknown> | null;
  return (
    rec?.kind === "terminal" &&
    typeof rec.harness !== "string" &&
    typeof rec.title !== "string"
  );
};

function skipUnregisteredTabs(value: unknown): unknown {
  const desks = (value as { desks?: unknown } | null)?.desks;
  if (typeof desks !== "object" || desks === null || Array.isArray(desks)) {
    return value;
  }
  const fixed = Object.fromEntries(
    Object.entries(desks).map(([key, desk]) => [key, skipInDesk(desk)]),
  );
  return { ...(value as object), desks: fixed };
}

function surfaceInNode(node: unknown, selected: unknown): unknown {
  const value = node as {
    tab?: unknown;
    stack?: unknown;
    a?: unknown;
    b?: unknown;
  } | null;
  if (typeof value !== "object" || value === null) return node;
  if ("tab" in value) {
    return value.tab !== selected &&
      Array.isArray(value.stack) &&
      value.stack.includes(selected)
      ? { ...value, tab: selected }
      : node;
  }
  const a = surfaceInNode(value.a, selected);
  const b = surfaceInNode(value.b, selected);
  return a === value.a && b === value.b ? node : { ...value, a, b };
}

function stripStacksInNode(node: unknown): {
  node: unknown;
  unstacked: unknown[];
} {
  const value = node as {
    tab?: unknown;
    stack?: unknown;
    a?: unknown;
    b?: unknown;
  } | null;
  if (typeof value !== "object" || value === null) {
    return { node, unstacked: [] };
  }
  if ("tab" in value) {
    if (!Array.isArray(value.stack)) return { node, unstacked: [] };
    const { stack, ...rest } = value;
    return {
      node: rest,
      unstacked: stack.filter((key) => key !== value.tab),
    };
  }
  const a = stripStacksInNode(value.a);
  const b = stripStacksInNode(value.b);
  return {
    node:
      a.node === value.a && b.node === value.b
        ? node
        : { ...value, a: a.node, b: b.node },
    unstacked: [...a.unstacked, ...b.unstacked],
  };
}

function skipInDesk(value: unknown): unknown {
  const stored = value as Record<string, unknown> | null;
  if (typeof stored !== "object" || stored === null) return value;
  // workflow engine 때 instance마다 하나씩 생긴 desk(`workflow_instance`, `workflow_id`)는 run이 없어졌다. `workflow`에 instance id를
  // 두어 목록에 없는 workflow의 desk로 읽히게 한다: renderer가 그런 desk를 Main에 합쳐 탭을 잃지 않는다.
  const { workflow_instance, workflow_id: _definition, ...kept } = stored;
  const desk =
    typeof workflow_instance === "string"
      ? { ...kept, workflow: workflow_instance }
      : kept;
  const { tabs, detached } = desk;
  if (!Array.isArray(tabs) || !Array.isArray(detached)) {
    return value;
  }
  let keptTabs = tabs.filter(registered);
  const selected = desk.selected_tab;
  let keys = new Set(keptTabs.map((tab: { key?: unknown }) => tab?.key));
  let rawGroups = groupsWithin(
    Array.isArray(desk.groups) ? desk.groups : [],
    keys,
  );
  // 옛 파일의 다중 칸 split 안에 숨은 stack이 있으면 group 바로 뒤의 일반 tab으로 풀어 tab 손실을 막는다.
  const unstackedAfter = new Map<unknown, unknown[]>();
  let hadSplitStacks = false;
  rawGroups = rawGroups.map((group) => {
    const rec = group as { layout?: unknown; focus?: unknown } | null;
    if (typeof rec !== "object" || rec === null) return group;
    const leaves = leavesIn(rec.layout);
    if (leaves.length < 2 || hiddenIn(rec.layout).length === 0) return group;
    hadSplitStacks = true;
    const surfaced =
      selected === null ? rec.layout : surfaceInNode(rec.layout, selected);
    const stripped = stripStacksInNode(surfaced);
    const nextLeaves = leavesIn(stripped.node);
    const nextGroup = {
      ...rec,
      layout: stripped.node,
      focus:
        selected !== null && nextLeaves.includes(selected)
          ? selected
          : nextLeaves.includes(rec.focus)
            ? rec.focus
            : nextLeaves[0],
    };
    if (stripped.unstacked.length > 0) {
      unstackedAfter.set(nextGroup, stripped.unstacked);
    }
    return nextGroup;
  });
  // split 상대가 빠져 단독이 된 이름 없는 일반 shell 터미널은 읽을 때 함께 걷어낸다.
  const splitLeaves = new Set(
    rawGroups
      .filter(
        (group) =>
          leavesIn((group as { layout?: unknown } | null)?.layout).length >= 2,
      )
      .flatMap((group) =>
        leavesIn((group as { layout?: unknown } | null)?.layout),
      ),
  );
  const filteredTabs = keptTabs.filter(
    (tab) =>
      !isUnnamedPlainShell(tab) ||
      splitLeaves.has((tab as { key?: unknown } | null)?.key),
  );
  if (filteredTabs.length !== keptTabs.length) {
    keptTabs = filteredTabs;
    keys = new Set(keptTabs.map((tab: { key?: unknown }) => tab?.key));
    rawGroups = groupsWithin(rawGroups, keys);
  }
  const groups = rawGroups;
  const finalTabs =
    keptTabs.length === tabs.length && !hadSplitStacks
      ? tabs
      : glued(keptTabs, groups, unstackedAfter);
  const hidden = new Set(
    groups.flatMap((group) =>
      hiddenIn((group as { layout?: unknown } | null)?.layout),
    ),
  );
  const visibleSelected =
    selected === null || (keys.has(selected) && !hidden.has(selected))
      ? selected
      : ((
          finalTabs.find(
            (tab) => !hidden.has((tab as { key?: unknown } | null)?.key),
          ) as { key?: unknown } | undefined
        )?.key ?? null);
  return {
    ...desk,
    tabs: finalTabs,
    selected_tab: visibleSelected,
    groups,
    detached: detached.filter(
      (item: { tab?: unknown } | null) =>
        registered(item?.tab) && !isUnnamedPlainShell(item?.tab),
    ),
  };
}

// 칸의 보이던 tab이 빠져 stack의 이웃이 보이면 group의 tab이 떨어질 수 있다. 첫 구성원 자리에 다시 붙이고,
// split에서 풀려 나온 tab은 그 group 바로 뒤에 이어 붙인다.
function glued(
  tabs: unknown[],
  groups: unknown[],
  unstackedAfter: ReadonlyMap<unknown, unknown[]> = new Map(),
): unknown[] {
  const keyOf = (tab: unknown) => (tab as { key?: unknown } | null)?.key;
  const owner = new Map<unknown, unknown>();
  const membersMap = new Map<unknown, unknown[]>();
  const unstackedSet = new Set<unknown>();
  for (const group of groups) {
    const layout = (group as { layout?: unknown } | null)?.layout;
    const members = [...leavesIn(layout), ...hiddenIn(layout)];
    membersMap.set(group, members);
    for (const key of members) owner.set(key, group);
    for (const key of unstackedAfter.get(group) ?? []) unstackedSet.add(key);
  }
  const byKey = new Map(tabs.map((tab) => [keyOf(tab), tab]));
  const done = new Set<unknown>();
  return tabs.flatMap((tab) => {
    const tabKeyValue = keyOf(tab);
    if (unstackedSet.has(tabKeyValue)) return [];
    const group = owner.get(tabKeyValue);
    if (group === undefined) return [tab];
    if (done.has(group)) return [];
    done.add(group);
    const members = membersMap.get(group) ?? [];
    const extra = unstackedAfter.get(group) ?? [];
    return [...members, ...extra].flatMap((key) =>
      byKey.has(key) ? [byKey.get(key)] : [],
    );
  });
}

// 칸의 stack에서 빠진 tab을 걷어낸다. 보이던 tab이 빠지면 stack의 이웃이 보이고, 칸이 비면 null이다.
function pruneLeaf(
  value: { tab?: unknown; stack?: unknown },
  keys: ReadonlySet<unknown>,
): unknown {
  if (!Array.isArray(value.stack)) return keys.has(value.tab) ? value : null;
  const all: unknown[] = value.stack;
  const stack = all.filter((key) => keys.has(key));
  if (stack.length === all.length) return value;
  if (stack.length === 0) return null;
  const at = all.indexOf(value.tab);
  const tab = keys.has(value.tab)
    ? value.tab
    : (all.slice(at + 1).find((key) => keys.has(key)) ??
      all.slice(0, at).findLast((key) => keys.has(key)));
  const { stack: _old, ...rest } = value;
  return stack.length < 2 ? { ...rest, tab } : { ...rest, tab, stack };
}

const leavesIn = (node: unknown): unknown[] => {
  const value = node as { tab?: unknown; a?: unknown; b?: unknown } | null;
  if (typeof value !== "object" || value === null) return [];
  return "tab" in value
    ? [value.tab]
    : [...leavesIn(value.a), ...leavesIn(value.b)];
};

const hiddenIn = (node: unknown): unknown[] => {
  const value = node as {
    tab?: unknown;
    stack?: unknown;
    a?: unknown;
    b?: unknown;
  } | null;
  if (typeof value !== "object" || value === null) return [];
  if (!("tab" in value)) return [...hiddenIn(value.a), ...hiddenIn(value.b)];
  return Array.isArray(value.stack)
    ? value.stack.filter((key) => key !== value.tab)
    : [];
};

// 등록된 tab만 남은 tabs 안에서 leaf를 걷어내고, leaf 1개에 tab 하나만 남은 group은 버린다. 모양이 틀린 group은 그대로 둬서 schema가 거절한다.
function groupsWithin(
  groups: unknown[],
  keys: ReadonlySet<unknown>,
): unknown[] {
  const prune = (node: unknown): unknown => {
    const value = node as { tab?: unknown; a?: unknown; b?: unknown } | null;
    if (typeof value !== "object" || value === null) return node;
    if ("tab" in value) return pruneLeaf(value, keys);
    const a = prune(value.a);
    const b = prune(value.b);
    if (a === null) return b;
    if (b === null) return a;
    return a === value.a && b === value.b ? node : { ...value, a, b };
  };
  return groups.flatMap((group) => {
    const value = group as { layout?: unknown; focus?: unknown } | null;
    if (typeof value !== "object" || value === null) return [group];
    const layout = prune(value.layout);
    if (layout === null) return [];
    const leaves = leavesIn(layout);
    if (leaves.length === 0) return [group];
    if (leaves.length < 2 && hiddenIn(layout).length === 0) return [];
    return [
      {
        ...value,
        layout,
        focus: leaves.includes(value.focus as string) ? value.focus : leaves[0],
      },
    ];
  });
}
