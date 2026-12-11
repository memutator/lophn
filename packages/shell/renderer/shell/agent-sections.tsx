// "새 대화" 목록 하나. 왼쪽 sidebar workspace 줄의 + hover 목록과 탭 줄 + menu의 New conversation ▸ 단계가 이 값 하나로
// 그린다: 묶음(Lophn agents · Coding agents)과 줄 아이콘과 고르면 하는 일을 여기서만 정한다.
// Claude Code·Codex에 추가 계정이 등록되어 있으면 계정마다 한 줄씩 펼쳐 열 때 계정을 바로 고른다.
import { t } from "@lophn/i18n";
import { MenuIcon, type MenuItem } from "@lophn/ui/overlay";
import { Kbd } from "@lophn/ui/primitives";
import type { ReactNode } from "react";

import { isHarnessRuntime } from "../../../protocol/lophn-agent/agent-values.ts";
import { codingBuiltinOf } from "../../../protocol/lophn-agent/workspaces.ts";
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

type AccountChoice = {
  readonly name: string;
  readonly account?: {
    readonly harness: "claude-code" | "codex";
    readonly ref: string;
  };
};

/**
 * coding agent 하나의 계정별 항목. 그 harness에 등록한 계정이 있으면(사람의 기본 로그인과 합쳐 둘 이상) 계정마다 한 줄이고
 * 이름 뒤에 계정이 붙는다: 새 탭을 여는 자리에서 계정을 고른다. 없으면 한 줄이고 계정을 말하지 않는다.
 */
function expandHarnessAccounts(
  harnessId: string,
  label: string,
  accounts: readonly HarnessAccount[],
  defaultLabels: DefaultAccountLabels,
): AccountChoice[] {
  const harness = ACCOUNT_HARNESS[harnessId];
  const mine = accounts.filter((account) => account.harness === harness);
  if (harness === undefined || mine.length === 0) {
    return [{ name: label }];
  }
  const named = (account: string) =>
    t("left-sidebar.label.coding-account", { harness: label, account });
  return [
    {
      name: named(defaultAccountLabel(harness, defaultLabels)),
      account: { harness, ref: SYSTEM_DEFAULT_ACCOUNT },
    },
    ...mine.map((account) => ({
      name: named(accountTitle(account)),
      account: { harness, ref: account.id },
    })),
  ];
}

/**
 * 고를 수 있는 대화 대상: 정의된 agent(기본 lophn, Lophn agent, Coding preset, 감지된 내장 coding agent)와
 * 추가 터미널 coding agent CLI. Claude Code·Codex에 등록한 계정이 있으면 계정마다 한 줄씩 펼친다.
 */
export function agentChoices(
  agents: readonly SidebarAgent[],
  favorites: readonly string[],
  accounts: readonly HarnessAccount[] = [],
  list: HarnessList = null,
  defaultLabels: DefaultAccountLabels = {},
): AgentChoice[] {
  const seenBuiltins = new Set<string>();
  const defined: AgentChoice[] = agents.flatMap((agent): AgentChoice[] => {
    const builtin = codingBuiltinOf(agent.assignment);
    if (builtin !== null) {
      seenBuiltins.add(builtin.harness);
      return expandHarnessAccounts(
        builtin.harness,
        agent.name,
        accounts,
        defaultLabels,
      ).map((entry) => ({
        kind: "agent" as const,
        id: agent.assignment,
        name: entry.name,
        runtime: agent.runtime ?? builtin.runtime,
        face: codingFace(builtin.harness),
        ...(entry.account === undefined ? {} : { account: entry.account }),
      }));
    }
    return [
      {
        kind: "agent" as const,
        id: agent.assignment,
        name: agent.name,
        ...(agent.runtime === undefined ? {} : { runtime: agent.runtime }),
        face: { kind: "lophn" as const, avatar: agent.avatar },
      },
    ];
  });

  const extraCoding: AgentChoice[] = favorites
    .filter(
      (id) =>
        !seenBuiltins.has(id) &&
        (list === null || list.some((one) => one.harness_id === id)),
    )
    .flatMap((id) =>
      expandHarnessAccounts(
        id,
        harnessLabel(list, id),
        accounts,
        defaultLabels,
      ).map((entry) => ({
        kind: "coding" as const,
        id,
        name: entry.name,
        face: codingFace(id),
        ...(entry.account === undefined ? {} : { account: entry.account }),
      })),
    );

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
      choice.account !== undefined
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
