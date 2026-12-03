// "새 대화" 목록 하나. 왼쪽 sidebar workspace 줄의 + hover 목록과 탭 줄 + menu의 New conversation ▸ 단계가 이 값 하나로
// 그린다: 묶음(Lophn agents · Coding agents)과 줄 아이콘과 고르면 하는 일을 여기서만 정한다.
// harness마다 한 줄만 세워 계정 수만큼 줄이 불어나지 않게 한다.
import { t } from "@lophn/i18n";
import { MenuIcon, type MenuItem } from "@lophn/ui/overlay";
import { Kbd } from "@lophn/ui/primitives";
import type { ReactNode } from "react";

import { isHarnessRuntime } from "../../../protocol/lophn-agent/agent-values.ts";
import { codingBuiltinOf } from "../../../protocol/lophn-agent/workspaces.ts";
import type {
  DefaultAccountLabels,
  HarnessAccount,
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
 * 고를 수 있는 대화 대상: 정의된 agent(기본 lophn, Lophn agent, Coding preset, 감지된 내장 coding agent)와
 * 추가 터미널 coding agent CLI(harness당 한 줄). 계정 고르기는 프리셋 기본 계정이나 세션 칩이 맡아 메뉴 줄을 곱하지 않는다.
 */
export function agentChoices(
  agents: readonly SidebarAgent[],
  favorites: readonly string[],
  _accounts: readonly HarnessAccount[] = [],
  list: HarnessList = null,
  _defaultLabels: DefaultAccountLabels = {},
): AgentChoice[] {
  const seenBuiltins = new Set<string>();
  const defined: AgentChoice[] = agents.map((agent) => {
    const builtin = codingBuiltinOf(agent.assignment);
    if (builtin !== null) {
      seenBuiltins.add(builtin.harness);
      return {
        kind: "agent" as const,
        id: agent.assignment,
        name: agent.name,
        runtime: agent.runtime ?? builtin.runtime,
        face: codingFace(builtin.harness),
      };
    }
    return {
      kind: "agent" as const,
      id: agent.assignment,
      name: agent.name,
      ...(agent.runtime === undefined ? {} : { runtime: agent.runtime }),
      face: { kind: "lophn" as const, avatar: agent.avatar },
    };
  });

  const extraCoding: AgentChoice[] = favorites
    .filter(
      (id) =>
        !seenBuiltins.has(id) &&
        (list === null || list.some((one) => one.harness_id === id)),
    )
    .map((id) => ({
      kind: "coding" as const,
      id,
      name: harnessLabel(list, id),
      face: codingFace(id),
    }));

  return [...defined, ...extraCoding];
}

function isCodingChoice(choice: AgentChoice): boolean {
  return choice.kind === "coding" || isHarnessRuntime(choice.runtime);
}

/** 빈 묶음도 돌려 준다. 그리는 쪽이 건너뛴다. */
export function agentSections(
  choices: readonly AgentChoice[],
  newKeys: string | null,
  onChoose: (choice: AgentChoice) => void,
): HoverSection[] {
  const toItem = (choice: AgentChoice): HoverItem => ({
    id:
      choice.kind === "coding" && choice.account !== undefined
        ? `${choice.kind}:${choice.id}:${choice.account.ref}`
        : `${choice.kind}:${choice.id}`,
    label: choice.name,
    leading: <AgentFaceIcon face={choice.face} />,
    onSelect: () => onChoose(choice),
  });
  return [
    {
      id: "agents",
      heading: t("left-sidebar.heading.agents"),
      keys: newKeys,
      items: choices.filter((one) => !isCodingChoice(one)).map(toItem),
    },
    {
      id: "coding",
      heading: t("left-sidebar.heading.coding-agents"),
      items: choices.filter(isCodingChoice).map(toItem),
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
