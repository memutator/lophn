// 오른쪽 sidebar의 내장 panel 일곱(slot `shell.sidebar_panel`의 내장 등록). 등록의 `render`는 이 정의다.
// 이름은 message key로 두고 panel 목록을 만들 때(`sidebarPanelsFor`) 푼다. 읽는 쪽은 sidebar-panels.tsx다:
// 이 file은 panel 화면들을 import하므로 slot registry와 한 file에 두면 import가 서로 돌아 물린다.
import type { MessageKey } from "@lophn/i18n";
import { t } from "@lophn/i18n";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import type { SlotRegistration } from "../../../../protocol/plugins/mod.ts";
import { shellIcons, sourceControlIcons } from "../../icons/mod.ts";
import { PanelEmpty } from "../../shell/panel-rows.tsx";
import { RightSidebar } from "../../shell/right-sidebar.tsx";
import { WorkspacesPanel } from "../../shell/workspaces-panel.tsx";
import { SourceControlPanel } from "../source-control/panel.tsx";
import { ArtifactPanel } from "./artifact-panel.tsx";
import { JobPanel } from "./job-panel.tsx";
import { ExplorerPanel } from "./project-sidebar.tsx";
import { RunList } from "./run-list.tsx";
import type { SidebarCtx, SidebarKind } from "./sidebar-panels.tsx";
import { WorkflowPanel } from "./workflow-panel.tsx";

export interface BuiltinPanelDef {
  readonly key: string;
  readonly labelKey: MessageKey;
  readonly icon: LucideIcon;
  readonly kinds: readonly SidebarKind[];
  /** 조건이 있는 panel(Jobs). 없으면 kinds에 들면 늘 있다. */
  readonly available?: (ctx: SidebarCtx) => boolean;
  readonly render: (ctx: SidebarCtx) => ReactNode;
}

const panelDefs = (): readonly BuiltinPanelDef[] => [
  {
    key: "explorer",
    labelKey: "project-workspace.label.sidebar-tab-explorer",
    icon: shellIcons.folder,
    kinds: ["project"],
    render: ({ here, project }) =>
      project === null ? null : (
        <ExplorerPanel
          project={project.view}
          source={project.source}
          here={here !== false}
          {...project.explorer}
        />
      ),
  },
  {
    key: "source-control",
    labelKey: "source-control.label.sidebar-tab",
    icon: sourceControlIcons.branch,
    kinds: ["project"],
    available: (ctx) =>
      ctx.project?.view != null && ctx.project.sourceControl !== undefined,
    render: ({ project }) =>
      project?.view == null || project.sourceControl === undefined ? null : (
        <SourceControlPanel
          key={project.view.id}
          project={project.view.id}
          folders={project.view.folders.map((folder) => folder.path)}
          deps={project.sourceControl}
        />
      ),
  },
  {
    key: "artifact",
    labelKey: "project-workspace.label.sidebar-tab-artifact",
    icon: shellIcons.artifact,
    kinds: ["project", "app"],
    available: (ctx) =>
      ctx.kind === "project"
        ? ctx.project?.view != null
        : ctx.app?.id !== undefined && ctx.app?.onOpenArtifact !== undefined,
    render: ({ kind, project, app }) => {
      if (kind === "app") {
        if (app?.id === undefined || app.onOpenArtifact === undefined) {
          return null;
        }
        return (
          <RightSidebar
            title={t("project-workspace.label.sidebar-tab-artifact")}
            panel="artifact"
          >
            <ArtifactPanel
              workspace={{ kind: "app", id: app.id }}
              onOpen={app.onOpenArtifact}
            />
          </RightSidebar>
        );
      }
      return project?.view == null ? null : (
        <RightSidebar
          title={t("project-workspace.label.sidebar-tab-artifact")}
          panel="artifact"
        >
          <ArtifactPanel
            workspace={{ kind: "project", id: project.view.id }}
            onOpen={project.onOpenArtifact}
          />
        </RightSidebar>
      );
    },
  },
  {
    key: "workflow",
    labelKey: "workflow.label.sidebar-tab",
    icon: shellIcons.workflow,
    kinds: ["project"],
    render: ({ project }) =>
      project?.view == null ? null : (
        <RightSidebar title={t("workflow.label.sidebar-tab")} panel="workflow">
          <WorkflowPanel
            key={project.view.id}
            project={project.view.id}
            source={project.source}
            active={project.activeWorkflow}
            onOpen={project.onOpenWorkflow}
            onOpenInstance={project.onOpenWorkflowInstance}
            onNew={project.onNewWorkflow}
          />
        </RightSidebar>
      ),
  },
  {
    key: "workspaces",
    labelKey: "shell.heading.workspaces",
    icon: shellIcons.app,
    kinds: ["home"],
    render: ({ home }) =>
      home === null ? null : <WorkspacesPanel {...home} />,
  },
  {
    key: "jobs",
    labelKey: "jobs.label.sidebar-tab",
    icon: shellIcons.jobs,
    kinds: ["project", "home"],
    available: (ctx) => ctx.jobs !== undefined,
    render: ({ kind, project, jobs, onOpenJobs }) => {
      // project는 그 project에 걸린 job만, Home은 모든 job이다.
      const id = kind === "project" ? (project?.view?.id ?? null) : null;
      if (jobs === undefined || (kind === "project" && id === null)) {
        return null;
      }
      return (
        <RightSidebar title={t("jobs.label.sidebar-tab")} panel="jobs">
          <JobPanel
            key={id ?? "all"}
            project={id}
            source={jobs}
            onOpenJobs={onOpenJobs}
          />
        </RightSidebar>
      );
    },
  },
  {
    // Logs는 이 앱의 run 기록(tool run과 이 앱 workspace에서 돈 agent run)이다. 앱 상세는 App details 탭이다.
    key: "logs",
    labelKey: "app-space.heading.panel-logs",
    icon: shellIcons.logs,
    kinds: ["app"],
    render: ({ app }) =>
      app === null ? null : (
        <RightSidebar title={t("app-space.heading.panel-logs")} panel="logs">
          {app.runs.length === 0 ? (
            <div data-runs-empty="">
              <PanelEmpty>{t("run-list.empty.none")}</PanelEmpty>
            </div>
          ) : (
            <RunList runs={app.runs} onSession={app.onRunSession} />
          )}
        </RightSidebar>
      ),
  },
];

/** registry가 처음 쓰일 때 한 번 부른다. 목록의 순서가 오른쪽 sidebar의 panel 순서다. */
export function builtinPanelRegistrations(): readonly SlotRegistration[] {
  return panelDefs().map(
    (def): SlotRegistration => ({
      slot: "shell.sidebar_panel",
      owner: { kind: "builtin" },
      contribution: `builtin:${def.key}`,
      priority: 0,
      render: def,
    }),
  );
}
