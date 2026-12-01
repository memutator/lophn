// "새 agent session" 목록 하나. 왼쪽 sidebar workspace 줄의 + hover 목록과 탭 줄 + menu의 Agent ▸ 단계가 이 값 하나로
// 그린다: 묶음(lophn agent + 새 agent 키, Coding agents = Settings의 즐겨찾기)과 줄 아이콘과 고르면 하는 일을 여기서만 정한다.
// 두 곳은 같은 묶음을 popover 줄(HoverSection)이나 menu 항목(sectionMenuItems)으로 옮겨 그리기만 한다.
import { t } from "@lophn/i18n";
import { MenuIcon, type MenuItem } from "@lophn/ui/overlay";
import { Kbd } from "@lophn/ui/primitives";
import type { ReactNode } from "react";

import { isCodingBuiltin } from "../../../protocol/lophn-agent/workspaces.ts";
import {
  ACCOUNT_HARNESS,
  accountTitle,
  type DefaultAccountLabels,
  defaultAccountLabel,
  type HarnessAccount,
  SYSTEM_DEFAULT_ACCOUNT,
} from "../desktop/settings/connections/harness-accounts.ts";
import {
  type AgentChoice,
  AgentFaceIcon,
} from "../parts/agent-session/agent-session.tsx";
import { codingFace } from "../parts/agent-session/coding.ts";
import {
  type HarnessList,
  harnessLabel,
} from "../parts/harnesses/harnesses.ts";
import type { SidebarAgent } from "../workspace/sidebar/sidebar-agent.ts";
export interface HoverItem {
  id: string;
  label: string;
  /** 줄 앞 아이콘(앱 icon, favicon, vendor 아이콘). */
  leading: ReactNode;
  onSelect: () => void;
}

/** hover 목록·menu의 한 묶음. 묶음 사이에는 divider가 들어간다. */
export interface HoverSection {
  id: string;
  heading: string;
  /** 머리 글 뒤에 붙일 키. */
  keys?: string | null;
  items: readonly HoverItem[];
}

/** 이름 뒤에 키를 붙인 tooltip·목록 머리 글. */
export function Keyed({ label, keys }: { label: string; keys: string }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
      {label}
      <Kbd keys={[keys]} />
    </span>
  );
}

/**
 * coding agent 하나의 줄. 그 harness에 등록한 계정이 있으면(사람의 기본 로그인과 합쳐 둘 이상) 계정마다 한 줄이고
 * 이름 뒤에 계정이 붙는다: 새 탭을 여는 자리에서 계정을 고른다. 없으면 한 줄이고 계정을 말하지 않는다.
 */
function codingChoices(
  id: string,
  list: HarnessList,
  accounts: readonly HarnessAccount[],
  defaultLabels: DefaultAccountLabels,
): AgentChoice[] {
  const base = {
    kind: "coding" as const,
    id,
    face: codingFace(id),
  };
  const label = harnessLabel(list, id);
  const harness = ACCOUNT_HARNESS[id];
  const mine = accounts.filter((account) => account.harness === harness);
  if (harness === undefined || mine.length === 0) {
    return [{ ...base, name: label }];
  }
  const named = (account: string) =>
    t("left-sidebar.label.coding-account", { harness: label, account });
  return [
    {
      ...base,
      name: named(defaultAccountLabel(harness, defaultLabels)),
      account: { harness, ref: SYSTEM_DEFAULT_ACCOUNT },
    },
    ...mine.map((account) => ({
      ...base,
      name: named(accountTitle(account)),
      account: { harness, ref: account.id },
    })),
  ];
}

/**
 * 고를 수 있는 agent: 정의된 agent(기본 lophn + custom agent 프로필, runtime 무관) 먼저, 그 뒤에 즐겨찾기 coding agent CLI.
 * 내장 coding agent(`coding_<harness>`)는 lophn이 부르는 coding agent 주소라 뺀다. 사람은 아래 Coding agents 줄로 같은 CLI를 연다.
 * `accounts`는 그 기계에 등록한 Claude Code·Codex 계정이다. `list`는 그 기계의 harness 목록이다: 읽었으면 목록에 없는 즐겨찾기는
 * 지우지 않고 보이지 않게만 둔다(plugin을 잠깐 끈 동안 고른 것을 잃지 않는다). 아직 못 읽었으면 모두 id 이름으로 보인다.
 */
export function agentChoices(
  agents: readonly SidebarAgent[],
  favorites: readonly string[],
  accounts: readonly HarnessAccount[] = [],
  list: HarnessList = null,
  defaultLabels: DefaultAccountLabels = {},
): AgentChoice[] {
  return [
    ...agents
      .filter((agent) => !isCodingBuiltin(agent.assignment))
      .map((agent) => ({
        kind: "agent" as const,
        id: agent.assignment,
        name: agent.name,
        ...(agent.runtime === undefined ? {} : { runtime: agent.runtime }),
        face: { kind: "lophn" as const, avatar: agent.avatar },
      })),
    ...favorites
      .filter(
        (id) => list === null || list.some((one) => one.harness_id === id),
      )
      .flatMap((id) => codingChoices(id, list, accounts, defaultLabels)),
  ];
}

/** 빈 묶음도 돌려 준다. 그리는 쪽이 건너뛴다. */
export function agentSections(
  choices: readonly AgentChoice[],
  newKeys: string | null,
  onChoose: (choice: AgentChoice) => void,
): HoverSection[] {
  const items = (kind: AgentChoice["kind"]): HoverItem[] =>
    choices
      .filter((choice) => choice.kind === kind)
      .map((choice) => ({
        id:
          choice.kind === "coding" && choice.account !== undefined
            ? `${choice.kind}:${choice.id}:${choice.account.ref}`
            : `${choice.kind}:${choice.id}`,
        label: choice.name,
        leading: <AgentFaceIcon face={choice.face} />,
        onSelect: () => onChoose(choice),
      }));
  return [
    {
      id: "agents",
      heading: t("left-sidebar.heading.agents"),
      keys: newKeys,
      items: items("agent"),
    },
    {
      id: "coding",
      heading: t("left-sidebar.heading.coding-agents"),
      items: items("coding"),
    },
  ];
}

/** 묶음을 Menu 항목으로. 머리 글은 묶음 첫 줄 위에, 둘째 묶음부터 그 위에 구분선이 선다. */
export function sectionMenuItems(
  sections: readonly HoverSection[],
): MenuItem[] {
  return sections
    .filter((section) => section.items.length > 0)
    .flatMap((section, index) =>
      section.items.map(
        (item, row): MenuItem => ({
          id: item.id,
          label: item.label,
          textValue: item.label,
          leading: <MenuIcon>{item.leading}</MenuIcon>,
          ...(row === 0
            ? {
                heading: sectionHeading(section),
                ...(index === 0 ? {} : { separatorBefore: true }),
              }
            : {}),
        }),
      ),
    );
}

/** 묶음 머리 글(키가 있으면 키를 붙인다). */
export function sectionHeading(section: HoverSection): ReactNode {
  return section.keys == null ? (
    section.heading
  ) : (
    <Keyed label={section.heading} keys={section.keys} />
  );
}
