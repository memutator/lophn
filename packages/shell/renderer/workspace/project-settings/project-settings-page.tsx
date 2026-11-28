// project settings 탭 본문. 주제 탭 넷이다: General(이름·목적·다른 컴퓨터·폴더, Workspaces panel 상세 dialog와 같은 form, 그 아래 보관),
// Quick launch(왼쪽 sidebar 아래 단추의 순서와 단추로 고정할 앱 panel), Commands, Worktrees(새 worktree 준비).
// 빠른 실행은 전역 값(Settings › Quick launch)을 따르거나 이 project만의 값을 둔다.

import { t } from "@lophn/i18n";
import { ErrorState, Skeleton, useDelayedLoading } from "@lophn/ui/feedback";
import { Switch } from "@lophn/ui/input";
import { Tab, TabList, Tabs } from "@lophn/ui/navigation";
import { Button } from "@lophn/ui/primitives";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { projectApi } from "../../../../protocol/projects/project-api.ts";
import { useCoreRead } from "../../desktop/connection/core-read.ts";
import { useQuickPrefs } from "../../desktop/settings/quick-launch/store.tsx";
import settings from "../../desktop/settings/settings.module.css";
import { projectItemOf } from "../../desktop/workspaces/projects/core-source.ts";
import { IdentityRow } from "../../desktop/workspaces/projects/identity-row.tsx";
import { ProjectForm } from "../../desktop/workspaces/projects/project-form.tsx";
import type { ProjectsSource } from "../../desktop/workspaces/projects/source.ts";
import { commonIcons } from "../../icons/mod.ts";
import type { WorkspaceQuick } from "../../shell/desk-model.ts";
import { ProjectCommandsSettings } from "../project-commands/commands-settings.tsx";
import type { SidebarAgent } from "../sidebar/sidebar-agent.ts";
import styles from "./project-settings-page.module.css";
import {
  AppPanelList,
  QuickOrderList,
  useAppPanelApps,
} from "./quick-launch-editor.tsx";
import { WorktreeSettingsSection } from "./worktree-settings.tsx";

export interface ProjectSettingsPageProps {
  readonly projectId: string;
  /** 이 project만의 빠른 실행. 없으면 전역 값을 따른다. */
  readonly quick: WorkspaceQuick | undefined;
  /** undefined면 이 project의 값을 지우고 전역 값으로 돌아간다. */
  readonly onQuick: (next: WorkspaceQuick | undefined) => void;
  /** 이 project의 agent 목록(Commands 설정의 agent 선택에 쓴다). */
  readonly agents?: readonly SidebarAgent[];
  /** 없으면 General은 안내 글만 둔다. */
  readonly projects: ProjectsSource | undefined;
  /** 이름·폴더를 저장했다. */
  readonly onProjectChanged: () => void;
  /** project를 보관했다. 들어와 있는 project workspace를 떠난다. */
  readonly onArchived: () => void;
  /** General 맨 위의 project 아이콘 필드 자리. */
  readonly iconField?: ReactNode;
}

function GeneralSection({
  projectId,
  projects,
  onProjectChanged,
  onArchived,
  iconField,
}: {
  projectId: string;
  projects: ProjectsSource;
  onProjectChanged: () => void;
  onArchived: () => void;
  iconField?: ReactNode;
}) {
  // 저장한 값은 core의 변경 알림으로 다시 읽는다. 다른 창이나 CLI가 고친 것도 같은 길로 온다.
  const { loaded, reload } = useCoreRead(projectApi.get, {
    project: projectId,
  });
  const [saved, setSaved] = useState(false);
  const [archiveFailed, setArchiveFailed] = useState(false);
  const showLoading = useDelayedLoading(loaded.state === "loading");

  if (loaded.state === "loading") {
    return showLoading ? <Skeleton lines={4} /> : null;
  }
  if (loaded.state === "failed") {
    return (
      <ErrorState
        target={t("project-settings.label.project-target")}
        onRetry={reload}
      />
    );
  }
  const project = projectItemOf(loaded.value.project);
  // 보관은 Home의 Workspaces panel에서 되살리므로 확인 없이 한다.
  const archive = async () => {
    const reply = await projects.setArchived(project, true);
    setArchiveFailed(!reply.ok);
    if (reply.ok) onArchived();
  };
  return (
    <>
      <ProjectForm
        // 저장하거나 다른 창이 고치면 revision이 바뀌어 초안이 새 값에서 다시 시작한다.
        key={`${project.id}:${project.revision}`}
        source={projects}
        project={project}
        saved={saved}
        iconField={iconField}
        identityRow={<IdentityRow source={projects} project={project} />}
        onChanged={() => {
          setSaved(true);
          onProjectChanged();
        }}
        onLatest={reload}
        onRelocate={async (target, folder) =>
          (await projects.relocate(target, folder)).ok
        }
      />
      <ul className={settings.lines}>
        <li className={settings.line} data-fit="" data-project-archive="">
          <div className={settings.lineMain}>
            <span className={settings.lineName}>
              {t("project-settings.heading.archive")}
            </span>
            <span
              className={archiveFailed ? styles.error : settings.lineHelp}
              role={archiveFailed ? "alert" : undefined}
            >
              {t(
                archiveFailed
                  ? "project-settings.error.archive-failed"
                  : "project-settings.notice.archive",
              )}
            </span>
          </div>
          <Button
            size="sm"
            icon={commonIcons.archive}
            onClick={() => void archive()}
          >
            {t("project-settings.button.archive")}
          </Button>
        </li>
      </ul>
    </>
  );
}

const TOPICS = ["general", "quick-launch", "commands", "worktrees"] as const;
export type ProjectSettingsTopic = (typeof TOPICS)[number];

const TOPIC_EVENT = "lophn-project-settings-topic";

/** 열려 있는 Project settings 탭을 그 주제로 넘긴다(sidebar의 [Manage commands]). 탭이 그려진 뒤에 부른다. */
export function showProjectSettingsTopic(topic: ProjectSettingsTopic): void {
  document
    .querySelector("[data-project-settings]")
    ?.dispatchEvent(new CustomEvent(TOPIC_EVENT, { detail: topic }));
}

export function ProjectSettingsPage(props: ProjectSettingsPageProps) {
  const { projects, quick, onQuick } = props;
  const { apps, loading, failed } = useAppPanelApps();
  const global = useQuickPrefs().prefs.quick;
  // 전역 값을 따르는 동안은 고칠 수 없고 보이기만 한다. 끄면 지금 전역 값에서 시작한다.
  const own = quick !== undefined;
  const shown = quick ?? global;
  const change = own ? onQuick : undefined;
  const [topic, setTopic] = useState<ProjectSettingsTopic>("general");
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const page = root.current;
    if (page === null) return;
    const show = (event: Event) => {
      const next = (event as CustomEvent<ProjectSettingsTopic>).detail;
      if (TOPICS.includes(next)) setTopic(next);
    };
    page.addEventListener(TOPIC_EVENT, show);
    return () => page.removeEventListener(TOPIC_EVENT, show);
  }, []);

  // 주제를 오가도 General의 저장 안 한 초안이 남게 본문은 모두 그려 두고 고른 것만 보인다.
  const panel = (value: ProjectSettingsTopic, body: ReactNode) => (
    <section
      className={styles.section}
      role="tabpanel"
      hidden={topic !== value}
      data-section={value}
    >
      {body}
    </section>
  );

  return (
    <div className={styles.page} ref={root} data-project-settings="">
      <Tabs
        value={topic}
        onValueChange={(next) => setTopic(next as ProjectSettingsTopic)}
      >
        <TabList>
          <Tab value="general">{t("project-settings.heading.general")}</Tab>
          <Tab value="quick-launch">
            {t("project-settings.heading.quick-launch")}
          </Tab>
          <Tab value="commands">{t("project-settings.heading.commands")}</Tab>
          <Tab value="worktrees">{t("worktree-open.heading.worktrees")}</Tab>
        </TabList>
      </Tabs>
      {panel(
        "general",
        projects === undefined ? (
          <p className={styles.note}>
            {t("project-settings.notice.general-unavailable")}
          </p>
        ) : (
          <GeneralSection
            projectId={props.projectId}
            projects={projects}
            onProjectChanged={props.onProjectChanged}
            onArchived={props.onArchived}
            iconField={props.iconField}
          />
        ),
      )}
      {panel(
        "quick-launch",
        <>
          <ul className={settings.lines}>
            <li className={settings.line} data-fit="">
              <div className={settings.lineMain}>
                <span className={settings.lineName}>
                  {t("project-settings.label.use-global-quick")}
                </span>
                <span className={settings.lineHelp}>
                  {t(
                    own
                      ? "project-settings.notice.quick-own"
                      : "project-settings.notice.quick-global",
                  )}
                </span>
              </div>
              <span className={settings.switchOnly}>
                <Switch
                  label={t("project-settings.label.use-global-quick")}
                  checked={!own}
                  onCheckedChange={(checked) =>
                    onQuick(checked ? undefined : { ...global })
                  }
                />
              </span>
            </li>
          </ul>
          {change === undefined ? null : (
            <>
              <div>
                <h2 className={settings.groupTitle}>
                  {t("settings.heading.quick-buttons")}
                </h2>
                <QuickOrderList quick={shown} onQuick={change} apps={apps} />
              </div>
              <div data-section="app-panels">
                <h2 className={settings.groupTitle}>
                  {t("project-settings.heading.app-panels")}
                </h2>
                <p className={`${styles.note} ${styles.lead}`}>
                  {t("project-settings.notice.app-panels-lead")}
                </p>
                <AppPanelList
                  apps={apps}
                  loading={loading}
                  failed={failed}
                  quick={shown}
                  onQuick={change}
                />
              </div>
            </>
          )}
        </>,
      )}
      {panel(
        "commands",
        <>
          <p className={`${styles.note} ${styles.intro}`}>
            {t("project-settings.notice.commands-lead")}
          </p>
          <ProjectCommandsSettings
            projectId={props.projectId}
            agents={props.agents}
          />
        </>,
      )}
      {panel(
        "worktrees",
        <>
          <p className={`${styles.note} ${styles.intro}`}>
            {t("worktree-open.notice.worktrees-lead")}
          </p>
          <WorktreeSettingsSection projectId={props.projectId} />
        </>,
      )}
    </div>
  );
}
