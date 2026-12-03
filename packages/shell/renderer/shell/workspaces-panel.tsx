// Home의 오른쪽 sidebar Workspaces panel. 옛 launcher가 하던 일을 맡는다: project와 앱 목록, 보관한 것 되살리기, project 등록, 새 앱.
// project·앱 목록은 core 읽기로 따라가고(다른 창·CLI가 바꿔도 다시 읽는다), 쓰기는 `ProjectsSource`·`AppsSource`로 한다. 누른 줄은 callback으로 알린다.
// 다른 기계의 범위에서는 project 등록·고치기·보관이 그 기계에서 되고(폴더는 그 기계의 목록에서 고른다) 앱은 목록뿐이다: 새 앱, 앱 보관·지우기는
// 기기가 부를 수 없다.
// 이 컴퓨터의 창은 다른 기계의 것도 보인다: 다른 기계에도 있는 project는 그 기계 이름을 아래 줄에 달고, 이 컴퓨터에 없는 project·앱은
// 기계 꼬리표를 단 줄로 구역 끝에 선다(누르면 그 기계의 workspace를 연다. 꺼진 기계의 줄은 흐리고 열리지 않는다).

import { t } from "@lophn/i18n";
import { ErrorState, Loading, Skeleton } from "@lophn/ui/feedback";
import { Dialog, Menu, MenuIcon, Tooltip } from "@lophn/ui/overlay";
import { IconButton } from "@lophn/ui/primitives";
import type { LucideIcon } from "lucide-react";
import { type ReactNode, useState } from "react";
import type { CleanUpMode } from "../../../protocol/base/follow-ups.ts";
import { AppWorkspaceMark } from "../app-frame/app-icon.tsx";
import { useAppList } from "../apps/app-list.ts";
import type { AppRow, AppsSource, PublishedPackage } from "../apps/source.ts";
import { useScopeMachineItem } from "../desktop/machines/context.tsx";
import { CreateAppDialog } from "../desktop/workspaces/create-app-dialog.tsx";
import { missingFolder } from "../desktop/workspaces/model.ts";
import type { MachineWorkspace } from "../desktop/workspaces/projects/machine-workspaces.ts";
import { ProjectDetailDialog } from "../desktop/workspaces/projects/project-detail.tsx";
import type {
  ProjectItem,
  ProjectsSource,
} from "../desktop/workspaces/projects/source.ts";
import { RegisterDialog } from "../desktop/workspaces/register-dialog.tsx";
import { actionIcons, commonIcons, homeIcons } from "../icons/mod.ts";
import { ProjectWorkspaceMark } from "../parts/project-icon/project-icon.tsx";
import { WorkspaceMark } from "../parts/workspace-mark/workspace-mark.tsx";
import {
  CascadeDeleteActions,
  CascadeImpactDetails,
  useImpact,
  useOpenHandoffSession,
} from "./cascade-delete-confirm.tsx";
import { DeleteAppDialog } from "./delete-app-dialog.tsx";
import type { WorkspaceRef } from "./desk-model.ts";
import { MachineTag } from "./left-sidebar.tsx";
import {
  PanelEmpty,
  PanelRow,
  PanelRows,
  PanelSection,
} from "./panel-rows.tsx";
import { RightSidebar } from "./right-sidebar.tsx";
import { useProjectList } from "./use-left-sidebar.ts";

export interface WorkspacesPanelProps {
  /** project 목록·등록·보관·폴더 다시 잡기·detail 통로. 없으면 Projects 구역을 두지 않는다. */
  projects?: ProjectsSource;
  /** 앱 목록·새 앱·보관 통로. 없으면 Apps 구역을 두지 않는다. */
  apps?: AppsSource;
  /** project 줄을 눌렀다. */
  onProject: (project: string) => void;
  /** 앱 줄을 눌렀다. */
  onApp: (app: string) => void;
  /** New app으로 만든 앱. 그 앱 workspace의 lophn 새 session으로 시작한다. */
  onNewApp: (app: string) => void;
  /** 다른 기계의 줄. 없으면(기계 하나) 이 컴퓨터의 것만 보인다. */
  elsewhere?: PanelElsewhere;
}

export interface PanelElsewhere {
  /** 기계마다의 줄(`machineWorkspaces`). */
  readonly rows: readonly MachineWorkspace[];
  /** 기계 id → 명단의 이름. */
  readonly names: ReadonlyMap<string, string>;
  /** 이 컴퓨터에 없는 줄을 눌렀다. 그 기계의 workspace를 연다. */
  readonly onOpen: (workspace: WorkspaceRef) => void;
}

type RowMenu = readonly { id: string; label: string; icon: LucideIcon }[];

function RowMenuButton({
  name,
  items,
  onSelect,
}: {
  name: string;
  items: RowMenu;
  onSelect: (id: string) => void;
}) {
  return (
    <Menu
      trigger={
        <IconButton
          icon={homeIcons.more}
          label={t("home.button.more", { name })}
          size="sm"
          data-card-menu=""
        />
      }
      items={items.map((item) => ({
        id: item.id,
        label: item.label,
        data: { "data-menu-item": item.id },
        leading: <MenuIcon icon={item.icon} />,
      }))}
      onSelect={onSelect}
    />
  );
}

// 읽는 중에는 지연 뼈대, 실패하면 다시 읽기, 활성 항목이 없으면 안내를 보이고 그 밖에는 줄을 보인다.
function Body({
  state,
  items,
  target,
  empty,
  onRetry,
  children,
}: {
  state: { readonly state: "loading" | "failed" | "ready" };
  items: readonly unknown[];
  target: string;
  empty: string;
  onRetry: () => void;
  children: ReactNode;
}) {
  if (state.state === "failed") {
    return <ErrorState target={target} onRetry={onRetry} />;
  }
  return (
    <Loading
      loading={state.state === "loading"}
      placeholder={<Skeleton lines={2} />}
    >
      {items.length === 0 ? <PanelEmpty>{empty}</PanelEmpty> : children}
    </Loading>
  );
}

const ARCHIVE = () => ({
  id: "archive",
  label: t("home.button.archive"),
  icon: commonIcons.archive,
});

export function WorkspacesPanel({
  projects,
  apps,
  onProject,
  onApp,
  onNewApp,
  elsewhere,
}: WorkspacesPanelProps) {
  // 다른 기계의 줄은 LeftSidebar와 같게 컴퓨터마다 구역 하나로 묶는다(같은 pri_ project도 이 컴퓨터 줄에 합치지 않는다).
  const nameOf = (machine: string | null) =>
    machine === null ? "" : (elsewhere?.names.get(machine) ?? machine);
  const remoteMachineGroups: {
    machine: string;
    name: string;
    offline: boolean;
    rows: MachineWorkspace[];
  }[] = [];
  for (const row of elsewhere?.rows ?? []) {
    if (row.ref.kind === "home" || row.ref.machine === undefined) continue;
    const machine = row.ref.machine;
    const existing = remoteMachineGroups.find((g) => g.machine === machine);
    if (existing === undefined) {
      remoteMachineGroups.push({
        machine,
        name: nameOf(machine),
        offline: row.offline,
        rows: [row],
      });
    } else {
      if (!row.offline) existing.offline = false;
      existing.rows.push(row);
    }
  }
  const [foldedMachines, setFoldedMachines] = useState<ReadonlySet<string>>(
    new Set(),
  );
  const toggleMachineFold = (machine: string) =>
    setFoldedMachines((prev) => {
      const next = new Set(prev);
      if (next.has(machine)) next.delete(machine);
      else next.add(machine);
      return next;
    });
  const awayRow = (row: MachineWorkspace) => {
    const { ref } = row;
    if (ref.kind === "home" || ref.machine === undefined) return null;
    return (
      <PanelRow
        key={`${ref.kind}:${ref.id}:${ref.machine}`}
        data-away={ref.kind}
        data-away-id={ref.id}
        data-offline={row.offline ? "" : undefined}
        leading={
          ref.kind === "app" ? (
            <AppWorkspaceMark
              id={ref.id}
              name={row.name}
              machine={ref.machine}
            />
          ) : (
            <WorkspaceMark kind={ref.kind} id={ref.id} name={row.name} />
          )
        }
        title={row.name}
        trailing={<MachineTag name={nameOf(ref.machine)} />}
        meta={t(
          row.offline
            ? "machines.panel.off"
            : ref.kind === "project"
              ? "workspaces-panel.label.kind-project"
              : "workspaces-panel.label.kind-app",
          { name: nameOf(ref.machine) },
        )}
        onClick={row.offline ? undefined : () => elsewhere?.onOpen(ref)}
      />
    );
  };
  // 보관한 것까지 모두 읽고 화면에서 가른다.
  const cards = useProjectList();
  const rows = useAppList();
  const appWrites = useScopeMachineItem() === null;
  const [registering, setRegistering] = useState(false);
  const [creatingApp, setCreatingApp] = useState(false);
  const [detail, setDetail] = useState<string | null>(null);
  const [archivedFolded, setArchivedFolded] = useState(true);
  const [deletingProject, setDeletingProject] = useState<{
    row: ProjectItem;
    busy: boolean;
    failed?: boolean;
  } | null>(null);
  const projectImpact = useImpact(
    deletingProject === null
      ? null
      : { kind: "project", project: deletingProject.row.id },
  );
  const projectBlocked = projectImpact.report?.blocked ?? [];
  const deleteProject = async () => {
    if (!projects || deletingProject === null || deletingProject.busy) return;
    setDeletingProject({ ...deletingProject, busy: true });
    const result = await projects.deleteProject(deletingProject.row);
    if (result.ok) {
      setDeletingProject(null);
      cards.reload();
      return;
    }
    setDeletingProject({ ...deletingProject, busy: false, failed: true });
  };
  // 지우기 확인 dialog가 가리키는 보관한 앱과 지우는 중, 지우지 못한 이유.
  const [deleting, setDeleting] = useState<{
    row: AppRow;
    busy: boolean;
    failure?: string;
  } | null>(null);
  // 지우려는 앱이 주인인 공개 package. 지워도 남는 것을 dialog가 미리 보인다. 못 읽으면 비운다.
  const [published, setPublished] = useState<{
    app: string;
    packages: readonly PublishedPackage[];
  } | null>(null);
  const askDelete = (row: AppRow) => {
    setDeleting({ row, busy: false });
    setPublished(null);
    void apps?.publishedPackages(row).then((read) => {
      if (read.ok) setPublished({ app: row.id, packages: read.value });
    });
  };

  const openHandoff = useOpenHandoffSession();
  const appImpact = useImpact(
    deleting === null ? null : { kind: "app", app: deleting.row.id },
  );

  // 쓴 결과는 core의 변경 알림으로 목록에 돌아온다. 실패는 대개 다른 창이 먼저 고친 것이라 그 알림이 이미 최신을 읽었다.
  const setProjectArchived = (project: ProjectItem, archived: boolean) =>
    void projects?.setArchived(project, archived);

  const setAppArchived = (app: AppRow, archived: boolean) =>
    void apps?.setArchived(app, archived);

  const deleteApp = async (cleanUp: CleanUpMode) => {
    if (!apps || deleting === null) return;
    const { row } = deleting;
    setDeleting({ row, busy: true });
    const result = await apps.deleteApp(row, cleanUp);
    if (result.ok) {
      setDeleting(null);
      openHandoff(result.value?.handoff_session);
      return;
    }
    // 앱 process가 아직 멈추는 중이면 잠시 뒤 다시 하면 된다.
    setDeleting({
      row,
      busy: false,
      failure: t(
        result.code === "unavailable"
          ? "home.error.app-delete-stopping"
          : "home.error.app-delete-failed",
        { name: row.name },
      ),
    });
  };

  const relocate = async (
    project: ProjectItem,
    folder: string,
  ): Promise<boolean> => {
    if (!projects) return false;
    const result = await projects.relocate(project, folder);
    return result.ok;
  };

  const projectItems = cards.loaded.state === "ready" ? cards.loaded.value : [];
  const appItems = rows.loaded.state === "ready" ? rows.loaded.value : [];
  const activeProjects = projectItems.filter((item) => !item.archived);
  const activeApps = appItems.filter((item) => !item.archived);
  const archivedProjects = projectItems.filter((item) => item.archived);
  const archivedApps = appItems.filter((item) => item.archived);
  const archivedCount = archivedProjects.length + archivedApps.length;
  const detailed = projectItems.find((item) => item.id === detail);

  const register = t("home.button.register-project");
  const newApp = t("home.button.new-app");

  const projectRow = (card: ProjectItem) => {
    const missing = missingFolder(card);
    const first = card.folders[0];
    const menu: RowMenu = [
      {
        id: "details",
        label: t("home.button.details"),
        icon: homeIcons.details,
      },
      ...(missing === undefined
        ? []
        : [
            {
              id: "relocate",
              label: t("home.button.choose-location"),
              icon: homeIcons.chooseFolder,
            },
          ]),
      ARCHIVE(),
    ];
    return (
      <PanelRow
        key={card.id}
        data-project={card.id}
        leading={<ProjectWorkspaceMark id={card.id} name={card.title} />}
        title={card.title}
        meta={
          missing !== undefined
            ? t("home.label.folder-missing")
            : (first?.path ?? t("home.label.folder-count", { count: 0 }))
        }
        metaTone={missing === undefined ? undefined : "warning"}
        hoverTrailing
        trailing={
          <RowMenuButton
            name={card.title}
            items={menu}
            onSelect={(id) => {
              if (id === "details") setDetail(card.id);
              else if (id === "relocate" && missing !== undefined)
                void relocate(card, missing.path);
              else setProjectArchived(card, true);
            }}
          />
        }
        onClick={() => onProject(card.id)}
      />
    );
  };

  const appRowOf = (row: AppRow) => (
    <PanelRow
      key={row.id}
      data-app={row.id}
      leading={<AppWorkspaceMark id={row.id} name={row.name} />}
      title={row.name}
      meta={
        row.release === null
          ? t("shell.label.app-no-release")
          : row.releaseNumber === null
            ? t("shell.label.app-released")
            : t("shell.label.app-release", { number: row.releaseNumber })
      }
      hoverTrailing
      trailing={
        appWrites ? (
          <RowMenuButton
            name={row.name}
            items={[ARCHIVE()]}
            onSelect={() => setAppArchived(row, true)}
          />
        ) : undefined
      }
      onClick={() => onApp(row.id)}
    />
  );

  const unarchive = t("home.button.unarchive");
  const deleteLabel = t("home.button.delete");
  const archivedRow = (
    kind: "project" | "app",
    id: string,
    name: string,
    restore?: () => void,
    remove?: () => void,
  ) => (
    <PanelRow
      key={`${kind}:${id}`}
      data-archived={kind}
      data-archived-id={id}
      leading={<WorkspaceMark kind={kind} id={id} name={name} />}
      title={name}
      trailing={
        <>
          {remove === undefined ? null : (
            <Tooltip content={deleteLabel}>
              <IconButton
                icon={actionIcons.delete}
                label={deleteLabel}
                size="sm"
                data-action="delete"
                onClick={remove}
              />
            </Tooltip>
          )}
          {restore === undefined ? null : (
            <Tooltip content={unarchive}>
              <IconButton
                icon={commonIcons.unarchive}
                label={unarchive}
                size="sm"
                data-action="unarchive"
                onClick={restore}
              />
            </Tooltip>
          )}
        </>
      }
    />
  );

  return (
    <RightSidebar title={t("shell.heading.workspaces")} panel="workspaces">
      {projects ? (
        <PanelSection
          data-section="projects"
          title={t("home.heading.projects")}
          count={activeProjects.length}
          actions={
            <Tooltip content={register}>
              <IconButton
                icon={homeIcons.register}
                label={register}
                size="sm"
                data-register-project=""
                onClick={() => setRegistering(true)}
              />
            </Tooltip>
          }
        >
          <Body
            state={cards.loaded}
            items={activeProjects}
            target={t("home.label.projects")}
            empty={t("home.empty.no-projects")}
            onRetry={cards.reload}
          >
            <PanelRows label={t("home.heading.projects")}>
              {activeProjects.map(projectRow)}
            </PanelRows>
          </Body>
        </PanelSection>
      ) : null}
      {apps ? (
        <PanelSection
          data-section="apps"
          title={t("home.heading.apps")}
          count={activeApps.length}
          actions={
            appWrites ? (
              <Tooltip content={newApp}>
                <IconButton
                  icon={homeIcons.register}
                  label={newApp}
                  size="sm"
                  data-new-app=""
                  onClick={() => setCreatingApp(true)}
                />
              </Tooltip>
            ) : undefined
          }
        >
          <Body
            state={rows.loaded}
            items={activeApps}
            target={t("home.label.apps")}
            empty={t("home.empty.no-apps")}
            onRetry={rows.reload}
          >
            <PanelRows label={t("home.heading.apps")}>
              {activeApps.map(appRowOf)}
            </PanelRows>
          </Body>
        </PanelSection>
      ) : null}
      {remoteMachineGroups.map((group) => {
        const folded = foldedMachines.has(group.machine);
        const sectionTitle = group.offline
          ? t("workspaces-panel.heading.computer-offline", { name: group.name })
          : group.name;
        return (
          <PanelSection
            key={group.machine}
            data-section={`machine:${group.machine}`}
            title={sectionTitle}
            count={group.rows.length}
            folded={folded}
            onToggle={() => toggleMachineFold(group.machine)}
          >
            <PanelRows label={sectionTitle}>
              {group.rows.map(awayRow)}
            </PanelRows>
          </PanelSection>
        );
      })}
      {archivedCount === 0 ? null : (
        <PanelSection
          data-section="archived"
          title={t("home.heading.archived")}
          count={archivedCount}
          folded={archivedFolded}
          onToggle={() => setArchivedFolded(!archivedFolded)}
        >
          <PanelRows label={t("home.heading.archived")}>
            {archivedProjects.map((item) =>
              projects === undefined
                ? archivedRow("project", item.id, item.title)
                : archivedRow(
                    "project",
                    item.id,
                    item.title,
                    () => setProjectArchived(item, false),
                    () => setDeletingProject({ row: item, busy: false }),
                  ),
            )}
            {archivedApps.map((item) =>
              appWrites
                ? archivedRow(
                    "app",
                    item.id,
                    item.name,
                    () => setAppArchived(item, false),
                    () => askDelete(item),
                  )
                : archivedRow("app", item.id, item.name),
            )}
          </PanelRows>
        </PanelSection>
      )}
      {projects ? (
        <RegisterDialog
          open={registering}
          source={projects}
          onClose={() => setRegistering(false)}
          onRegistered={() => setRegistering(false)}
        />
      ) : null}
      {projects && detailed ? (
        <ProjectDetailDialog
          source={projects}
          project={detailed}
          onChanged={() => {}}
          onLatest={cards.reload}
          onRelocate={relocate}
          onClose={() => setDetail(null)}
        />
      ) : null}
      {projects && deletingProject !== null ? (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !deletingProject.busy) setDeletingProject(null);
          }}
          title={t("home.dialog.delete-project-title", {
            name: deletingProject.row.title,
          })}
          actions={
            <CascadeDeleteActions
              report={projectImpact.report}
              loading={projectImpact.loading}
              busy={deletingProject.busy}
              disabled={
                projectImpact.report === null || projectBlocked.length > 0
              }
              confirmLabel={t("home.button.delete")}
              confirmAction="confirm-delete-project"
              onCancel={() => setDeletingProject(null)}
              onConfirm={() => void deleteProject()}
            />
          }
        >
          <p>{t("home.dialog.delete-project-intro")}</p>
          <CascadeImpactDetails
            report={projectImpact.report}
            loading={projectImpact.loading}
          />
          {projectBlocked.length === 0 ? null : (
            <>
              <p>{t("home.dialog.delete-project-blocked")}</p>
              <ul>
                {projectBlocked.map((label, index) => (
                  <li key={`${index}:${label}`}>{label}</li>
                ))}
              </ul>
            </>
          )}
          {projectImpact.report === null && !projectImpact.loading ? (
            <p role="alert">{t("home.error.project-delete-preview")}</p>
          ) : null}
          {deletingProject.failed ? (
            <p role="alert">{t("home.error.project-delete-failed")}</p>
          ) : null}
        </Dialog>
      ) : null}
      {apps && deleting !== null ? (
        <DeleteAppDialog
          name={deleting.row.name}
          packages={
            published?.app === deleting.row.id ? published.packages : []
          }
          impact={appImpact.report}
          impactLoading={appImpact.loading}
          busy={deleting.busy}
          failure={deleting.failure}
          onCancel={() => setDeleting(null)}
          onConfirm={(cleanUp) => void deleteApp(cleanUp)}
        />
      ) : null}
      {apps ? (
        <CreateAppDialog
          open={creatingApp}
          source={apps}
          onClose={() => setCreatingApp(false)}
          onCreated={(created) => {
            setCreatingApp(false);
            onNewApp(created.id);
          }}
        />
      ) : null}
    </RightSidebar>
  );
}
