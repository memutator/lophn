import { t } from "@lophn/i18n";
import { ErrorState, Skeleton, useDelayedLoading } from "@lophn/ui/feedback";
import { Tab, TabList, Tabs } from "@lophn/ui/navigation";
import { Button } from "@lophn/ui/primitives";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { projectApi } from "../../../../protocol/projects/project-api.ts";
import { useCoreRead } from "../../desktop/connection/core-read.ts";
import settings from "../../desktop/settings/settings.module.css";
import { projectItemOf } from "../../desktop/workspaces/projects/core-source.ts";
import { IdentityRow } from "../../desktop/workspaces/projects/identity-row.tsx";
import { ProjectForm } from "../../desktop/workspaces/projects/project-form.tsx";
import type { ProjectsSource } from "../../desktop/workspaces/projects/source.ts";
import { commonIcons } from "../../icons/mod.ts";
import { ProjectCommandsSettings } from "../project-commands/commands-settings.tsx";
import type { SidebarAgent } from "../sidebar/sidebar-agent.ts";
import styles from "./project-settings-page.module.css";
import { WorktreeSettingsSection } from "./worktree-settings.tsx";

export interface ProjectSettingsPageProps {
  readonly projectId: string;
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
  /** 원격 컴퓨터의 project일 때 그 컴퓨터 이름(로컬이면 null/undefined). */
  readonly remoteComputerName?: string | null;
}

function GeneralSection({
  projectId,
  projects,
  onProjectChanged,
  onArchived,
  iconField,
  remoteComputerName,
}: {
  projectId: string;
  projects: ProjectsSource;
  onProjectChanged: () => void;
  onArchived: () => void;
  iconField?: ReactNode;
  remoteComputerName?: string | null;
}) {
  // 저장한 값은 core의 변경 알림으로 다시 읽는다. 다른 창이나 CLI가 고친 것도 같은 길로 온다.
  const { loaded, reload } = useCoreRead(projectApi.get, {
    project: projectId,
  });
  const [saved, setSaved] = useState(false);
  const [archiveFailed, setArchiveFailed] = useState(false);
  const [forbiddenWrite, setForbiddenWrite] = useState(false);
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
  const wrappedSource: ProjectsSource = {
    ...projects,
    async save(target, change) {
      const res = await projects.save(target, change);
      if (!res.ok && res.code === "forbidden") setForbiddenWrite(true);
      else if (res.ok) setForbiddenWrite(false);
      return res;
    },
    async setArchived(target, archived) {
      const res = await projects.setArchived(target, archived);
      if (!res.ok && res.code === "forbidden") setForbiddenWrite(true);
      else if (res.ok) setForbiddenWrite(false);
      return res;
    },
  };
  // 보관은 Home의 Workspaces panel에서 되살리므로 확인 없이 한다.
  const archive = async () => {
    const reply = await wrappedSource.setArchived(project, true);
    setArchiveFailed(!reply.ok);
    if (reply.ok) onArchived();
  };
  return (
    <>
      {remoteComputerName ? (
        <p className={styles.note} data-remote-project-note="">
          {t("project-settings.notice.remote-computer", {
            computer: remoteComputerName,
          })}
        </p>
      ) : null}
      {forbiddenWrite ? (
        <p className={styles.error} role="alert">
          {t("project-settings.notice.remote-forbidden")}
        </p>
      ) : null}
      <ProjectForm
        // 저장하거나 다른 창이 고치면 revision이 바뀌어 초안이 새 값에서 다시 시작한다.
        key={`${project.id}:${project.revision}`}
        source={wrappedSource}
        project={project}
        saved={saved}
        iconField={iconField}
        identityRow={<IdentityRow source={wrappedSource} project={project} />}
        onChanged={() => {
          setSaved(true);
          onProjectChanged();
        }}
        onLatest={reload}
        onRelocate={async (target, folder) =>
          (await wrappedSource.relocate(target, folder)).ok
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

const TOPICS = ["general", "commands", "worktrees"] as const;
export type ProjectSettingsTopic = (typeof TOPICS)[number];

const TOPIC_EVENT = "lophn-project-settings-topic";

/** 열려 있는 Project settings 탭을 그 주제로 넘긴다(sidebar의 [Manage commands]). 탭이 그려진 뒤에 부른다. */
export function showProjectSettingsTopic(topic: ProjectSettingsTopic): void {
  document
    .querySelector("[data-project-settings]")
    ?.dispatchEvent(new CustomEvent(TOPIC_EVENT, { detail: topic }));
}

export function ProjectSettingsPage(props: ProjectSettingsPageProps) {
  const { projects } = props;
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
            remoteComputerName={props.remoteComputerName}
          />
        ),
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
