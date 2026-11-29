// 왼쪽 sidebar의 보기 고르기. 화면은 renderer의 LeftSidebar 그대로이고 gallery는 가짜 registry만 준다:
// 내장 보기와 가짜 plugin 보기 "By state"(session을 Waiting·Working·Done으로 묶고 workspace 줄은 뺀다).
// 고른 보기는 `localStorage`에 남아 page 사이로 새므로 그리기 전에 page마다 정한다.
import { useState } from "react";
import { createEventClient } from "../../../../../packages/shell/renderer/desktop/connection/events/client.ts";
import { createFakeSource } from "../../../../../packages/shell/renderer/desktop/connection/events/fake-source.ts";
import { EventsProvider } from "../../../../../packages/shell/renderer/desktop/connection/events/hooks.tsx";
import { shellIcons } from "../../../../../packages/shell/renderer/icons/mod.ts";
import { createSlotRegistry } from "../../../../../packages/shell/renderer/plugins/registry.ts";
import { SlotRegistryProvider } from "../../../../../packages/shell/renderer/plugins/slot.tsx";
import { LeftSidebar } from "../../../../../packages/shell/renderer/shell/left-sidebar.tsx";
import { sessionKey } from "../../../../../packages/shell/renderer/shell/left-sidebar-model.ts";
import { PanelTabs } from "../../../../../packages/shell/renderer/shell/panel-tabs.tsx";
import { ShellFrame } from "../../../../../packages/shell/renderer/shell/shell-frame.tsx";
import {
  BUILTIN_SIDEBAR_VIEW,
  viewIdOf,
} from "../../../../../packages/shell/renderer/shell/sidebar-views.ts";
import type {
  SidebarViewInput,
  SidebarViewResult,
  SlotRegistration,
} from "../../../../../packages/protocol/plugins/mod.ts";
import { press, runSteps, type Step, useDrive } from "../../../mock/drive.ts";
import {
  COORDINATOR,
  TEAM_PROJECT,
  teamSidebar,
} from "../../../mock/team-tree.ts";
import { pageQuick } from "../project-window.tsx";

const noop = () => {};

const SHA = "a".repeat(64);

// 가짜 plugin의 보기 함수. 순수하고 동기이고, 입력에 있는 key만 돌려준다.
function byState(input: SidebarViewInput): SidebarViewResult {
  const sessions = input.workspaces.flatMap((workspace) => workspace.sessions);
  const pick = (states: readonly string[]) =>
    sessions
      .filter((one) => !one.recent && states.includes(one.state))
      .map((one) => ({ session: one.key }));
  return {
    sections: [
      { title: "Waiting", items: pick(["waiting"]) },
      { title: "Working", items: pick(["working"]) },
      { title: "Done", items: pick(["finished", "ended", "idle"]) },
    ].filter((section) => section.items.length > 0),
  };
}

const BY_STATE: SlotRegistration = {
  slot: "shell.sidebar_view",
  owner: { kind: "plugin", plugin: "triage", sha256: SHA },
  contribution: "by-state",
  title: "By state",
  priority: 100,
  render: {
    plugin: "triage",
    name: "Triage",
    sha256: SHA,
    contribution: {
      kind: "sidebar_view",
      id: "by-state",
      title: "By state",
      view: "byState",
    },
    value: byState,
  },
};

const VIEW_KEY = "lophn.shell.sidebar-view";

export const sidebarViewSteps = {
  // 보기 단추를 눌러 dropdown을 연 모양.
  menu: [() => press("[aria-label='Choose view']")] as readonly Step[],
};

export function SidebarViewScene({
  chosen,
  steps = [],
}: {
  chosen: "builtin" | "plugin";
  steps?: readonly Step[];
}) {
  useDrive(() => runSteps(steps));
  const [client] = useState(() => createEventClient(createFakeSource()));
  const [registry] = useState(() => {
    const made = createSlotRegistry({
      report: noop,
      builtins: () => [BUILTIN_SIDEBAR_VIEW, BY_STATE],
    });
    // 이 page의 고른 보기. 다른 page가 남긴 값이 새지 않게 먼저 정한다.
    if (chosen === "plugin") {
      globalThis.localStorage?.setItem(VIEW_KEY, viewIdOf(BY_STATE));
    } else globalThis.localStorage?.removeItem(VIEW_KEY);
    return made;
  });
  const [workspaces] = useState(teamSidebar);
  return (
    <SlotRegistryProvider registry={registry}>
      <EventsProvider client={client}>
        <ShellFrame
          left
          onToggleLeft={noop}
          right={false}
          onToggleRight={noop}
          tabs={null}
          panelTabs={
            <PanelTabs
              tabs={[
                {
                  key: "workspaces",
                  label: "Workspaces",
                  icon: shellIcons.app,
                },
              ]}
              selected="workspaces"
              onSelect={noop}
            />
          }
          leftSidebar={
            <LeftSidebar
              workspaces={workspaces}
              current={TEAM_PROJECT}
              selected={sessionKey({ kind: "session", ref: COORDINATOR })}
              quick={pageQuick("project", noop)}
              choices={() => []}
              onNewSession={noop}
              onNewSessionWith={noop}
              onOpenSession={noop}
              onInbox={noop}
              onJobs={noop}
              onAgents={noop}
              onWorkspace={noop}
              onSession={noop}
              onSessionTab={noop}
              onRegisterProject={noop}
              onCreateApp={noop}
              onRenameSession={noop}
              onStopSession={noop}
              onSettings={noop}
            />
          }
          rightSidebar={null}
        >
          <div
            style={{
              flex: 1,
              borderRadius: "var(--radius-lg)",
              background: "var(--color-surface-base)",
            }}
          />
        </ShellFrame>
      </EventsProvider>
    </SlotRegistryProvider>
  );
}
