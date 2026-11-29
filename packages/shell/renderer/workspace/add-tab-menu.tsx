// 탭 줄의 새 탭 menu. Terminal·Browser·App panel은 그 줄을 바로 누르면 기본 탭을 열고, 하위 항목이 있을 때만 hover로
// 옆 목록(project commands, 추가 browser profile·bookmark, 앱 panel)을 연다. Agent는 고를 agent 목록을 옆에 연다.

import { t } from "@lophn/i18n";
import { Menu, MenuIcon, type MenuItem } from "@lophn/ui/overlay";
import { FileIcon, IconButton, type IconProps } from "@lophn/ui/primitives";
import { type ReactNode, useRef, useState } from "react";
import { ProfileMark } from "../browser/browser-chrome.tsx";
import { useBrowserProfiles } from "../browser/profiles.tsx";
import { useKeyLabel } from "../commands/react.tsx";
import { useMachinesView } from "../desktop/machines/context.tsx";
import {
  browserIcons,
  commonIcons,
  paletteIcons,
  workspaceIcons,
} from "../icons/mod.ts";
import type { AgentChoice } from "../parts/agent-session/agent-session.tsx";
import { agentSections, sectionMenuItems } from "../shell/agent-sections.tsx";
import type { QuickHoverItem } from "../shell/quick-launch.tsx";
import {
  type ProjectCommandActions,
  projectCommandsMenuItems,
} from "./project-commands/commands-menu.tsx";
import type { ProjectCommandGroup } from "./project-commands/use-project-commands.ts";
import {
  CHECKOUT_NEW,
  type CheckoutPickerModel,
  checkoutMenuItems,
  checkoutOfItem,
} from "./worktrees/checkout-picker.tsx";

interface NewTabMenuProps {
  onDocument?: () => void;
  onTerminal?: () => void;
  /** project의 명령 목록. 주어지면 Terminal 항목이 옆으로 펼쳐지는 하위 메뉴가 된다. */
  terminalSubmenu?: {
    readonly groups: readonly ProjectCommandGroup[];
    readonly actions: ProjectCommandActions;
  };
  /** 새 browser 탭. profile이 없으면 기본 profile이다. */
  onBrowser?: (profile?: string) => void;
  browserItems?: readonly QuickHoverItem[];
  choices?: readonly AgentChoice[];
  onChoice?: (choice: AgentChoice) => void;
  onAgents?: () => void;
  onSearch?: () => void;
  onAppPanel?: () => void;
  appItems?: readonly QuickHoverItem[];
  onAppScreen?: () => void;
  /** 연결된 다른 기계마다 "Pages on <기계>" 항목이 선다. 그 기계의 browser page 목록 탭을 연다. */
  onPages?: (machine: string) => void;
  /** plugin이 더한 탭 kind. 있으면 "Plugins" 묶음이 menu 끝에 선다. */
  pluginTabs?: readonly {
    readonly label: string;
    readonly icon: IconProps["icon"];
    readonly onSelect: () => void;
  }[];
  /** project에 worktree가 있으면 Agent·Terminal을 어느 체크아웃에서 열지 고르는 머리 묶음. 없으면 지금과 같다. */
  checkouts?: CheckoutPickerModel;
}

const PROFILE_ITEM = "browser-profile:";

const lead = (icon: Parameters<typeof MenuIcon>[0]["icon"]): ReactNode => (
  <MenuIcon icon={icon} />
);

export function NewTabMenu(props: NewTabMenuProps) {
  const keyLabel = useKeyLabel();
  const machines = useMachinesView()?.machines ?? [];
  const profiles = useBrowserProfiles();
  const keyed = (id: string): { shortcut?: string } => {
    const key = keyLabel(id);
    return key === null ? {} : { shortcut: key };
  };
  const actions = new Map<string, () => void>();
  const rows = (prefix: string, items: readonly QuickHoverItem[]): MenuItem[] =>
    items.map((item, index) => {
      const id = `${prefix}:${index}`;
      actions.set(id, item.onSelect);
      return {
        id,
        label: item.label,
        leading: <MenuIcon>{item.leading}</MenuIcon>,
      };
    });
  const root: MenuItem[] = [];
  // 대상 줄을 고르면 Menu가 닫히지 않게 한다(고른 뒤 Agent·Terminal을 이어서 누른다).
  const [open, setOpen] = useState(false);
  const keepOpen = useRef(false);
  const checkouts = props.checkouts;
  if (checkouts !== undefined) root.push(...checkoutMenuItems(checkouts));
  if (props.onDocument)
    root.push({
      id: "document",
      label: t("project-workspace.label.menu-document"),
      leading: (
        <MenuIcon>
          <FileIcon name="notes.md" size={16} />
        </MenuIcon>
      ),
      ...keyed("new.document"),
      ...(checkouts === undefined ? {} : { separatorBefore: true }),
    });
  if (props.onTerminal) {
    const cmdItems =
      props.terminalSubmenu === undefined
        ? []
        : projectCommandsMenuItems(
            props.terminalSubmenu.groups,
            props.terminalSubmenu.actions,
            (id, fn) => actions.set(id, fn),
          );
    root.push({
      id: "terminal",
      label: t("project-workspace.label.menu-terminal"),
      leading: lead(workspaceIcons.terminal),
      ...keyed("new.terminal"),
      ...(cmdItems.length > 0 ? { selectable: true, items: cmdItems } : {}),
    });
  }
  if (props.onBrowser) {
    const profileItems: MenuItem[] = profiles.map((profile) => ({
      id: `${PROFILE_ITEM}${profile.id}`,
      label: profile.name,
      leading: (
        <MenuIcon>
          <ProfileMark profile={profile} />
        </MenuIcon>
      ),
    }));
    const bookmarkItems = rows("bookmark", props.browserItems ?? []).map(
      (item, index) =>
        index === 0 && profileItems.length > 0
          ? { ...item, separatorBefore: true }
          : item,
    );
    const browserSubItems = [...profileItems, ...bookmarkItems];
    root.push({
      id: "browser",
      label: t("browser.label.menu-browser"),
      leading: lead(browserIcons.globe),
      ...keyed("new.browser"),
      ...(browserSubItems.length > 0
        ? { selectable: true, items: browserSubItems }
        : {}),
    });
  }
  if (props.choices !== undefined && props.onChoice) {
    const sections = agentSections(
      props.choices,
      keyLabel("new.agent"),
      props.onChoice,
    );
    for (const section of sections)
      for (const item of section.items) actions.set(item.id, item.onSelect);
    root.push({
      id: "agent",
      label: t("project-workspace.label.menu-agent"),
      leading: lead(commonIcons.agents),
      items: sectionMenuItems(sections),
    });
  }
  if (props.onAgents)
    root.push({
      id: "agents",
      label: t("project-workspace.label.kind-agents"),
      leading: lead(commonIcons.agents),
    });
  if (props.onSearch)
    root.push({
      id: "search",
      label: t("project-workspace.label.menu-search"),
      leading: lead(paletteIcons.search),
      ...keyed("search.open"),
    });
  if (props.onAppScreen)
    root.push({
      id: "app-screen",
      label: t("app-space.label.menu-app-screen"),
      leading: lead(workspaceIcons.appPanel),
    });
  if (props.onPages)
    for (const machine of machines)
      if (machine.status === "connected")
        root.push({
          id: `pages:${machine.id}`,
          label: t("machines.page.menu", { name: machine.name }),
          leading: lead(browserIcons.globe),
        });
  if (props.onAppPanel) {
    const panelItems = rows("panel", props.appItems ?? []);
    root.push({
      id: "app-panel",
      label: t("project-workspace.label.menu-app-panel"),
      leading: lead(workspaceIcons.appPanel),
      ...(panelItems.length > 0 ? { selectable: true, items: panelItems } : {}),
    });
  }
  (props.pluginTabs ?? []).forEach((tab, index) => {
    const id = `plugin-tab:${index}`;
    actions.set(id, tab.onSelect);
    root.push({
      id,
      label: tab.label,
      leading: lead(tab.icon),
      ...(index === 0
        ? {
            separatorBefore: true,
            heading: t("project-workspace.label.menu-plugins"),
          }
        : {}),
    });
  });
  // 문서 항목이 없으면 대상 묶음 다음 첫 항목 위에 구분선을 긋는다.
  if (checkouts !== undefined && props.onDocument === undefined) {
    const first = root.findIndex(
      (item) =>
        checkoutOfItem(item.id) === undefined && item.id !== CHECKOUT_NEW,
    );
    if (first >= 0) root[first] = { ...root[first]!, separatorBefore: true };
  }
  return (
    <Menu
      open={open}
      onOpenChange={(next) => {
        if (!next && keepOpen.current) {
          keepOpen.current = false;
          return;
        }
        setOpen(next);
      }}
      trigger={
        <IconButton
          icon={commonIcons.add}
          label={t("project-workspace.button.new-tab")}
          size="sm"
          data-new-tab=""
        />
      }
      items={root}
      onSelect={(id) => {
        const picked = checkoutOfItem(id);
        if (picked !== undefined) {
          keepOpen.current = true;
          checkouts?.select(picked);
          return;
        }
        if (id === CHECKOUT_NEW) checkouts?.onNew?.();
        else if (id === "document") props.onDocument?.();
        else if (id === "terminal") props.onTerminal?.();
        else if (id === "browser") props.onBrowser?.();
        else if (id === "agents") props.onAgents?.();
        else if (id === "search") props.onSearch?.();
        else if (id === "app-screen") props.onAppScreen?.();
        else if (id === "app-panel") props.onAppPanel?.();
        else if (id.startsWith(PROFILE_ITEM))
          props.onBrowser?.(id.slice(PROFILE_ITEM.length));
        else if (id.startsWith("pages:"))
          props.onPages?.(id.slice("pages:".length));
        else actions.get(id)?.();
      }}
    />
  );
}
