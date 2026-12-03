// 탭 안에서 연 것(터미널·coding agent의 문서 경로와 URL, lophn agent의 파일 link와 실행 단추)이 열릴 자리.
// 여는 쪽은 자리를 스스로 정하지 않고 여기 묻는다. 이미 열린 탭을 보이는 일(다른 desk, floated, detached)은
// `openTab`이 한다. 여기는 새 탭의 자리만 정한다.
import type { TabRelation } from "../../../protocol/lophn-agent/host-queue.ts";
import {
  addTabToGroup,
  type Desk,
  groupById,
  groupOf,
  groupTabs,
  membersOf,
  type OpenOptions,
  type OpenRelation,
  openTab,
  type TabItem,
  whereInDesk,
} from "../shell/desk-model.ts";

/** show: 문서·browser 탭처럼 보는 것. run: 실행을 지켜보는 터미널(코드 블록의 실행 단추). */
export type OpenIntent = "show" | "run";

/** agent가 연 탭. relation은 agent가 말한 뜻이고 null이면 말하지 않은 것이다. target은 무엇을 여는가이다. */
export interface AgentOpen {
  readonly relation: TabRelation | null;
  readonly target:
    | "browser"
    | "session"
    | "tui"
    | "preview"
    | "artifact"
    | "terminal";
  readonly owner?: string;
}

/**
 * tab: `after`가 있으면 그 탭 바로 뒤, 없으면 desk 끝. `beside`면 `after`(터미널)의 옆 칸에 열어 터미널이
 * 계속 보이게 한다(`openTab`의 beside). `relation`은 agent가 연 탭이 `after`에게 무엇인가이고 칸 규칙은 `openTab`이 푼다.
 * float의 minimized는 접힌 chip으로 연다. pinned가 false면 바깥을 누를 때 접히는 일시 glance float이다.
 */
export type OpenAt =
  | {
      readonly kind: "float";
      readonly minimized?: boolean;
      readonly pinned?: boolean;
    }
  | {
      readonly kind: "tab";
      readonly after?: string;
      readonly beside?: boolean;
      readonly relation?: OpenRelation;
    };

const WORK_TAB_KINDS: ReadonlySet<string> = new Set([
  "terminal",
  "browser",
  "app_preview",
  "preview",
  "artifact",
]);

/**
 * 지금 desk에 이미 끌어 놓았거나 보고 있는 작업 탭(또는 split·group에 보이는 source 탭)을 찾는다.
 * 주인 session의 작업 탭이 이미 이 desk에 나와 있으면 새 작업 탭도 float으로 흩어지지 않고 그 옆에 붙는다.
 */
export function deskGravityAnchor(
  desk: Desk,
  source: string | undefined,
  owner?: string,
): string | undefined {
  const selectedGroup = groupOf(desk, desk.selected);
  const visible = new Set(
    selectedGroup !== null
      ? membersOf(selectedGroup.layout)
      : desk.selected === null
        ? []
        : [desk.selected],
  );
  if (owner !== undefined) {
    const ownedWork = desk.tabs.filter(
      (tab) => tab.owner === owner && WORK_TAB_KINDS.has(tab.kind),
    );
    if (ownedWork.length > 0) {
      const shown = ownedWork.findLast((tab) => visible.has(tab.key));
      if (shown !== undefined) return shown.key;
      const grouped = ownedWork.findLast(
        (tab) => groupOf(desk, tab.key) !== null,
      );
      if (grouped !== undefined) return grouped.key;
      return ownedWork.at(-1)!.key;
    }
  }
  if (source !== undefined && whereInDesk(desk, source) === "tab") {
    const sourceTab = desk.tabs.find((tab) => tab.key === source);
    if (
      sourceTab?.kind === "terminal" ||
      (groupOf(desk, source) !== null && visible.has(source))
    ) {
      return source;
    }
  }
  return undefined;
}

/**
 * 연 탭(source)이 있는 자리로 새 탭의 자리를 정한다. agent는 자리가 아니라 뜻(relation)만 말하고 자리는 여기서만 정한다.
 * - run은 고정된 float이다. 실행을 보고 닫는 터미널이라 tab 배치를 바꾸지 않는다.
 * - float이 상한(창의 float 20개)이면 `TabHost.openFloat`가 float 대신 desk 끝 tab으로 연다.
 * - agent가 연 탭(`agent`)은 relation이 먼저다. 말하지 않았으면 browser·terminal은 work, 나머지는 aside다.
 *   work라도 주인 session의 작업 탭이 이미 이 desk에 나와 있거나 source가 이 desk의 split·group에 보이면 그 옆(`aside`)에
 *   열고, 아닐 때만 접힌 float으로 보낸다. glance는 바깥을 누르면 접히는 펴진 float(`pinned: false`)이다.
 * - 사람 쪽(agent 없음): source가 이 desk의 tab 줄에 있는 터미널(shell, coding agent)이면 그 옆 칸이다. 다른 종류의 tab이면
 *   source 바로 뒤이고, floated·detached이거나 없으면 끝이다.
 */
export function openAt(
  desk: Desk,
  source: string | undefined,
  intent: OpenIntent,
  agent?: AgentOpen,
): OpenAt {
  if (intent === "run") return { kind: "float" };
  const relation =
    agent === undefined
      ? undefined
      : (agent.relation ??
        (agent.target === "browser" || agent.target === "terminal"
          ? "work"
          : "aside"));
  if (relation === "work") {
    const anchor = deskGravityAnchor(desk, source, agent?.owner);
    return anchor !== undefined
      ? { kind: "tab", after: anchor, relation: "aside" }
      : { kind: "float", minimized: true };
  }
  if (relation === "glance") {
    return { kind: "float", pinned: false };
  }
  if (source === undefined) return { kind: "tab" };
  // source가 떠 있는 패널(desk 밖)이거나 detached면 desk 끝이다.
  const where = whereInDesk(desk, source);
  if (where === "detached") return { kind: "tab" };
  if (relation !== undefined) return { kind: "tab", after: source, relation };
  const terminal =
    where === "tab" &&
    desk.tabs.some((tab) => tab.key === source && tab.kind === "terminal");
  return terminal
    ? { kind: "tab", after: source, beside: true }
    : { kind: "tab", after: source };
}

/** show 자리의 `openTab` option. */
export function showAfter(
  desk: Desk,
  source: string | undefined,
): { readonly after?: string; readonly beside?: boolean } {
  const at = openAt(desk, source, "show");
  if (at.kind !== "tab" || at.after === undefined) return {};
  return at.beside === true
    ? { after: at.after, beside: true }
    : { after: at.after };
}

/**
 * `tab_open.group` 힌트(`"<instance>:<step>"`)에서 탭 줄 group 머리글로 쓸 step 이름을 뽑는다.
 * 콜론이 없거나 뒤가 비면 공백을 걷은 원래 값을 쓴다.
 */
export function groupLabelFromHint(groupId: string): string {
  const trimmed = groupId.trim();
  const cut = trimmed.indexOf(":");
  const step = cut >= 0 ? trimmed.slice(cut + 1).trim() : trimmed;
  return step.length > 0 ? step : trimmed;
}

export interface AutoGroupOpenOptions extends OpenOptions {
  /** 같은 부모·step에서 병렬로 열린 탭의 묶음 key(예: `"<instance>:<step>"`). */
  readonly group?: string;
}

/**
 * `openTab`에 `group` 힌트가 있으면 병렬 탭을 분할 없이 1-leaf 접힘 bundle로 자동 묶기한다.
 * - `group` 힌트가 없거나 공백뿐이면 일반 `openTab`을 따른다.
 * - 이미 `groupId === group`인 group이 있으면 분할하지 않고 `addTabToGroup`으로 그 묶음에 쌓는다(기존 `label` 유지).
 * - 아직 그 group이 없으면 같은 desk에 같은 `group` 힌트로 열려 있는 ungrouped 탭을 찾는다.
 *   - 있으면 새 탭을 분할 없이 열고 둘을 `groupTabs`로 1-leaf bundle(`groupId` + step `label`)로 묶는다.
 *   - 없으면 단독 일반 탭으로 연다(둘째 병렬 탭이 올 때까지 묶지 않는다).
 * - 어느 경우든 열린 탭의 힌트를 `hints`(tab key → groupId)에 기록하고, `select: false`이면 보고 있는 탭과 기존 group focus를 바꾸지 않는다.
 */
export function openTabWithGroup(
  desk: Desk,
  tab: TabItem,
  options: AutoGroupOpenOptions = {},
  hints?: Map<string, string>,
): Desk {
  const groupId = options.group?.trim();
  if (!groupId) return openTab(desk, tab, options);
  const select = options.select !== false;
  if (whereInDesk(desk, tab.key) !== null) {
    hints?.set(tab.key, groupId);
    return openTab(desk, tab, options);
  }
  if (groupById(desk, groupId) !== null) {
    hints?.set(tab.key, groupId);
    return addTabToGroup(desk, groupId, tab, { select });
  }
  const mate =
    hints === undefined
      ? undefined
      : desk.tabs.find(
          (item) =>
            item.key !== tab.key &&
            hints.get(item.key) === groupId &&
            groupOf(desk, item.key) === null,
        );
  // group 힌트가 있는 탭은 split하지 않는다(1번째 탭은 단독 일반 탭, 2번째 탭부터 1-leaf bundle).
  const plainOptions: OpenOptions = {
    select,
    ...(mate !== undefined
      ? { after: mate.key }
      : options.after === undefined
        ? {}
        : { after: options.after }),
    ...(options.unsaved === undefined ? {} : { unsaved: options.unsaved }),
  };
  const opened = openTab(desk, tab, plainOptions);
  hints?.set(tab.key, groupId);
  if (mate === undefined) return opened;
  return groupTabs(opened, [mate.key, tab.key], {
    groupId,
    label: groupLabelFromHint(groupId),
  });
}
