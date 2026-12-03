// project settings 탭 kind. project 창에 하나이고 값은 project 등록과 command·worktree 설정에 있어 탭은 열려 있다는 사실만 저장한다.
import { t } from "@lophn/i18n";
import { useMemo } from "react";

import { useOptionalEventClient } from "../../desktop/connection/events/hooks.tsx";
import { useScopeMachineItem } from "../../desktop/machines/context.tsx";
import { coreProjectsSource } from "../../desktop/workspaces/projects/core-source.ts";
import { commonIcons } from "../../icons/mod.ts";
import { ProjectIconField } from "../../parts/project-icon/project-icon.tsx";
import { PaddedTab } from "../padded-tab.tsx";
import { ProjectSettingsPage } from "../project-settings/project-settings-page.tsx";
import type { TabHost } from "./host.ts";
import type { TabKindDef } from "./kind.ts";

// 고정 key라 다시 열면 열려 있는 탭을 고른다(openTab은 같은 key면 고르기만 한다).
const PROJECT_SETTINGS_KEY = "project-settings";

/** Project settings 탭을 연다. 이미 열려 있으면 고르기만 한다. */
export function openProjectSettings(host: TabHost): void {
  if (host.projectId === null) return;
  host.openTab({
    key: PROJECT_SETTINGS_KEY,
    kind: "project_settings",
    title: t("project-workspace.label.kind-project-settings"),
  });
}

function ProjectSettingsTabContent({
  host,
  project,
}: {
  host: TabHost;
  project: string;
}) {
  const slice = host.projectSettings;
  const scopeMachine = useScopeMachineItem();
  const client = useOptionalEventClient();
  const remoteProjects = useMemo(
    () => (client ? coreProjectsSource(client.core, undefined) : undefined),
    [client],
  );
  if (slice === null) return null;
  const projects = slice.projects ?? remoteProjects;
  const remoteName = scopeMachine === null ? null : scopeMachine.name;
  return (
    <PaddedTab bare>
      <ProjectSettingsPage
        projectId={project}
        projects={projects}
        onProjectChanged={slice.projectChanged}
        // 보관한 project의 workspace에는 머물 까닭이 없다.
        onArchived={host.props.onHome}
        agents={slice.agents}
        remoteComputerName={remoteName}
        iconField={
          scopeMachine === null ? (
            <ProjectIconField
              project={project}
              name={host.projectTitle ?? project}
            />
          ) : undefined
        }
      />
    </PaddedTab>
  );
}

export const projectSettingsKind: TabKindDef = {
  kind: "project_settings",
  labelKey: "project-workspace.label.kind-project-settings",
  icon: commonIcons.settings,
  noDetach: true,
  fromStored: (_stored, { key }) => ({
    key,
    kind: "project_settings",
    title: t("project-workspace.label.kind-project-settings"),
  }),
  toStored: (tab) =>
    tab.key === PROJECT_SETTINGS_KEY
      ? { kind: "project_settings", key: tab.key }
      : null,
  render(_tab, _active, host) {
    const project = host.projectId;
    if (host.projectSettings === null || project === null) return null;
    return <ProjectSettingsTabContent host={host} project={project} />;
  },
};
