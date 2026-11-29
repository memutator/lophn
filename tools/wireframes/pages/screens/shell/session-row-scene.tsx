// 왼쪽 sidebar의 session 줄에 plugin이 다는 것. 화면은 renderer의 LeftSidebar와 ValuePlace 그대로이고 gallery는 가짜 값과 가짜 menu 항목만 준다:
// 두 plugin(github, cost)이 session 줄 배지를 내고(한 줄에 둘, 한 줄에 하나, 값 없는 줄), plugin command 둘이 줄의 오른쪽 클릭 menu에 선다.
// 값 등록은 실제 `valueConverter`로 만든다.
import { MenuIcon } from "@lophn/ui/overlay";
import { useState } from "react";
import { KIT_CATALOG_ID } from "../../../../../packages/protocol/a2ui/mod.ts";
import type { PluginValue } from "../../../../../packages/protocol/plugins/mod.ts";
import { createEventClient } from "../../../../../packages/shell/renderer/desktop/connection/events/client.ts";
import { createFakeSource } from "../../../../../packages/shell/renderer/desktop/connection/events/fake-source.ts";
import { EventsProvider } from "../../../../../packages/shell/renderer/desktop/connection/events/hooks.tsx";
import {
  pluginIcon,
  shellIcons,
} from "../../../../../packages/shell/renderer/icons/mod.ts";
import { createSlotRegistry } from "../../../../../packages/shell/renderer/plugins/registry.ts";
import { SlotRegistryProvider } from "../../../../../packages/shell/renderer/plugins/slot.tsx";
import {
  ValuePlace,
  valueConverter,
} from "../../../../../packages/shell/renderer/plugins/value-place.tsx";
import { LeftSidebar } from "../../../../../packages/shell/renderer/shell/left-sidebar.tsx";
import {
  type SidebarSession,
  type SidebarWorkspace,
  sessionKey,
} from "../../../../../packages/shell/renderer/shell/left-sidebar-model.ts";
import { PanelTabs } from "../../../../../packages/shell/renderer/shell/panel-tabs.tsx";
import { ShellFrame } from "../../../../../packages/shell/renderer/shell/shell-frame.tsx";
import {
  click,
  contextMenu,
  runSteps,
  type Step,
  useDrive,
} from "../../../mock/drive.ts";
import {
  COORDINATOR,
  TEAM_PROJECT,
  teamSidebar,
} from "../../../mock/team-tree.ts";
import { pageQuick } from "../project-window.tsx";

const noop = () => {};

const SHA = "a".repeat(64);
const AT = "2026-11-30T09:00:00.000Z";

const text = (value: string) => ({
  version: "1.0",
  createSurface: {
    surfaceId: "badge",
    catalogId: KIT_CATALOG_ID,
    components: [{ id: "root", component: "Text", text: value }],
  },
});
const status = (tone: string, label: string) => ({
  version: "1.0",
  createSurface: {
    surfaceId: "badge",
    catalogId: KIT_CATALOG_ID,
    components: [{ id: "root", component: "StatusMark", tone, label }],
  },
});

const value = (
  plugin: string,
  contribution: string,
  session: string,
  message: unknown,
): PluginValue => ({
  owner: { kind: "plugin", plugin },
  contribution,
  place: "session_badge",
  target: { session },
  surface: [message],
  at: AT,
});

function registrations(plugin: string, name: string, ids: readonly string[]) {
  return ids.flatMap((id) =>
    valueConverter(
      { kind: "value", id, place: "session_badge", title: id },
      { plugin, name, sha256: SHA, exportOf: () => undefined },
    ),
  );
}

const MENU = [
  {
    id: "plugin.docs.export",
    label: "Export as Markdown",
    leading: <MenuIcon icon={pluginIcon} />,
    shortcut: "⌘⇧E",
  },
  {
    id: "plugin.linear.open",
    label: "Open in Linear",
    leading: <MenuIcon icon={pluginIcon} />,
  },
];

// phroner의 열린 줄 가운데 coordinator와 팀 밖의 줄 하나를 고르고, 그 팀 밖의 줄을 Recent로 한 줄 더한다.
function scene() {
  const all = teamSidebar();
  const project = all.find((one) => one.name === "phroner") ?? all[0]!;
  const top = project.current
    .flatMap((group) => group.items)
    .flatMap((item) => (item.kind === "group" ? item.items : [item]))
    .filter((item) => item.kind === "session");
  const solo = top.find((item) => item.ref !== COORDINATOR) ?? top[0]!;
  const recent: SidebarSession = { ...solo, dot: null, actions: false, at: 1 };
  const workspaces: SidebarWorkspace[] = all.map((one) =>
    one === project ? { ...one, recent: [recent] } : one,
  );
  return { workspaces, solo: solo.ref };
}

export const sessionRowSteps = {
  // Recent를 펴고 그 줄을 오른쪽 클릭해 menu를 연 모양.
  menu: [
    () => click("[data-recent-toggle]"),
    () => contextMenu("[data-recent]"),
  ] as readonly Step[],
};

export function SessionRowScene({ steps = [] }: { steps?: readonly Step[] }) {
  useDrive(() => runSteps(steps));
  const [client] = useState(() => createEventClient(createFakeSource()));
  const [{ workspaces, solo }] = useState(scene);
  const [registry] = useState(() => {
    const made = createSlotRegistry({ report: noop });
    made.replacePlugin(
      "github",
      registrations("github", "GitHub", ["pr", "ci"]),
    );
    made.replacePlugin("cost", registrations("cost", "Cost", ["spent"]));
    return made;
  });
  const [values] = useState<readonly PluginValue[]>(() => [
    value("github", "pr", COORDINATOR, text("PR #12")),
    value("github", "ci", COORDINATOR, status("good", "CI")),
    value("cost", "spent", solo, text("$0.42")),
  ]);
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
              onRemoveRecent={noop}
              onRegisterProject={noop}
              onCreateApp={noop}
              onRenameSession={noop}
              onStopSession={noop}
              onSettings={noop}
              badgeOf={(_workspace, item) =>
                item.kind === "session" || item.kind === "terminal" ? (
                  <ValuePlace
                    place="session_badge"
                    target={{ session: item.ref }}
                    values={values}
                  />
                ) : undefined
              }
              sessionMenu={() => MENU}
              onSessionMenu={noop}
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
