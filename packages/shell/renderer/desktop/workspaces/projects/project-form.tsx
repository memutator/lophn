import { type FormEvent, type ReactNode, useState } from "react";
import { Button, IconButton } from "@lophn/ui/primitives";
import { Field, Input, Textarea } from "@lophn/ui/input";
import { StatusMark } from "@lophn/ui/feedback";
import { Tooltip } from "@lophn/ui/overlay";
import { t } from "@lophn/i18n";
import { actionIcons, homeIcons } from "../../../icons/mod.ts";
import { NamedControl } from "../../settings/general/named-control.tsx";
import settings from "../../settings/settings.module.css";

import {
  addFolder,
  changeFolder,
  changeOf,
  type Draft,
  draftOf,
  removeFolder,
  usableName,
} from "./model.ts";
import type { ProjectItem, ProjectsSource } from "./source.ts";
import styles from "./project-form.module.css";

export interface ProjectFormProps {
  source: ProjectsSource;
  project: ProjectItem;
  /** 등록을 바꿨다. 목록의 카드를 새 값으로 바꾼다. */
  onChanged: (project: ProjectItem) => void;
  /** 대상이 바뀌어 목록을 다시 읽는다. */
  onLatest: () => void;
  /** 사라진 폴더의 새 위치를 고른다. 카드의 [Choose new location]과 같은 길이다. */
  onRelocate: (project: ProjectItem, folder: string) => Promise<boolean>;
  /** 저장했다는 안내를 보인다. */
  saved: boolean;
  /**
   * 이름 필드 위에 놓을 project 아이콘 필드 자리. 아이콘 업로드는 이 form이 모르고 쓰는 쪽이 넘긴다.
   * 런처 dialog와 project settings 탭이 같은 form을 쓰므로 자리는 여기 하나다.
   */
  iconField?: ReactNode;
  /** 폴더 목록 위 "Other computers" 줄 자리. 위 iconField처럼 쓰는 쪽이 넘긴다. */
  identityRow?: ReactNode;
}

type Problem = "name-missing" | "changed" | "failed" | "picker-failed";

// 프로젝트 하나: 이름·목적·폴더·폴더 설명을 고치고 저장한다. Settings와 같은 묶음·줄 모양이다.
// 고침은 [Save changes]를 누를 때까지 초안에만 있고, 단추는 고친 것이 있을 때만 선다.
export function ProjectForm({
  source,
  project,
  onChanged,
  onLatest,
  onRelocate,
  saved,
  iconField,
  identityRow,
}: ProjectFormProps) {
  const [draft, setDraft] = useState<Draft>(() => draftOf(project));
  const [problem, setProblem] = useState<Problem | null>(null);
  const [busy, setBusy] = useState(false);

  const change = changeOf(project, draft);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!usableName(draft.title)) {
      setProblem("name-missing");
      return;
    }
    if (change === null) return;
    setBusy(true);
    setProblem(null);
    const result = await source.save(project, change);
    setBusy(false);
    if (!result.ok) {
      setProblem(result.code === "conflict" ? "changed" : "failed");
      return;
    }
    onChanged(result.value);
  };

  const pickFolder = async () => {
    setProblem(null);
    const chosen = await source.pickFolder();
    if (!chosen.ok) {
      setProblem("picker-failed");
      return;
    }
    if (chosen.path !== null) setDraft(addFolder(draft, chosen.path));
  };

  const relocate = async (folder: string) => {
    setProblem(null);
    if (!(await onRelocate(project, folder))) setProblem("failed");
  };

  return (
    <section
      className={styles.detail}
      aria-label={project.title}
      data-project-detail={project.id}
    >
      <form
        className={styles.form}
        onSubmit={(event) => void save(event)}
        data-project-form=""
      >
        <ul className={settings.lines}>
          <li className={styles.slotLine}>{iconField}</li>
          <NamedControl
            name={t("projects.label.name")}
            invalid={problem === "name-missing"}
            labelClass={settings.lineName}
          >
            {({ label, provide }) => (
              <li className={`${settings.line} ${styles.wide}`}>
                <div className={settings.lineMain}>
                  {label}
                  {problem === "name-missing" ? (
                    <span className={styles.error} role="alert">
                      {t("projects.error.name-missing")}
                    </span>
                  ) : null}
                </div>
                {provide(
                  <Input
                    data-project-title=""
                    value={draft.title}
                    onChange={(event) =>
                      setDraft({ ...draft, title: event.currentTarget.value })
                    }
                  />,
                )}
              </li>
            )}
          </NamedControl>
          <NamedControl
            name={t("projects.label.purpose")}
            labelClass={settings.lineName}
          >
            {({ label, provide }) => (
              <li className={`${settings.line} ${styles.wide}`}>
                <div className={settings.lineMain}>
                  {label}
                  <span className={settings.lineHelp}>
                    {t("home.field.purpose-help")}
                  </span>
                </div>
                {provide(
                  <Textarea
                    data-project-purpose=""
                    rows={2}
                    value={draft.purpose}
                    onChange={(event) =>
                      setDraft({
                        ...draft,
                        purpose: event.currentTarget.value,
                      })
                    }
                  />,
                )}
              </li>
            )}
          </NamedControl>
          {identityRow}
        </ul>
        <div>
          <div className={styles.sectionHead}>
            <h2 className={settings.groupTitle}>
              {t("projects.heading.folders")}
            </h2>
            <Button
              size="sm"
              variant="ghost"
              icon={actionIcons.add}
              data-add-folder=""
              onClick={() => void pickFolder()}
            >
              {t("projects.button.add-folder")}
            </Button>
          </div>
          <ul className={settings.lines}>
            {draft.folders.map((folder) => (
              <li
                key={folder.path}
                className={`${settings.line} ${styles.wide}`}
                data-folder={folder.path}
              >
                <div className={settings.lineMain}>
                  <span
                    className={`${styles.path} ${
                      folder.found ? "" : styles.pathMissing
                    }`}
                  >
                    {folder.path}
                  </span>
                  {folder.found ? null : (
                    <span className={styles.missing}>
                      <StatusMark
                        tone="warning"
                        label={t("projects.label.not-found")}
                      />
                      <Button
                        size="sm"
                        variant="ghost"
                        icon={homeIcons.chooseFolder}
                        data-relocate=""
                        onClick={() => void relocate(folder.path)}
                      >
                        {t("home.button.choose-location")}
                      </Button>
                    </span>
                  )}
                </div>
                <div className={styles.folderControl}>
                  <Field label={t("projects.label.folder-description")}>
                    <Input
                      size="sm"
                      value={folder.description}
                      placeholder={t("projects.label.folder-description")}
                      data-folder-description=""
                      onChange={(event) => {
                        const description = event.currentTarget.value;
                        setDraft(
                          changeFolder(draft, folder.path, (item) => ({
                            ...item,
                            description,
                          })),
                        );
                      }}
                    />
                  </Field>
                  <Tooltip content={t("projects.button.remove")}>
                    <IconButton
                      size="sm"
                      icon={actionIcons.remove}
                      label={t("projects.button.remove")}
                      data-remove-folder=""
                      onClick={() => setDraft(removeFolder(draft, folder.path))}
                    />
                  </Tooltip>
                </div>
              </li>
            ))}
          </ul>
        </div>
        {/* 고친 것이 있을 때만 저장 단추가 선다. */}
        <div className={styles.actions}>
          {problem === "changed" ? (
            <span className={styles.changed} data-changed="">
              <span>{t("projects.error.changed")}</span>
              <Tooltip content={t("projects.button.show-latest")}>
                <IconButton
                  icon={actionIcons.refresh}
                  label={t("projects.button.show-latest")}
                  size="sm"
                  data-show-latest=""
                  onClick={onLatest}
                />
              </Tooltip>
            </span>
          ) : null}
          {problem === "failed" ? (
            <span className={styles.error} role="alert" data-project-failed="">
              {t("projects.error.project-change-failed")}
            </span>
          ) : null}
          {problem === "picker-failed" ? (
            <span className={styles.error} role="alert">
              {t("home.error.picker-failed")}
            </span>
          ) : null}
          {saved && change === null ? (
            <span className={styles.muted} data-project-saved="">
              {t("projects.notice.saved")}
            </span>
          ) : null}
          {change === null ? null : (
            <Button
              type="submit"
              variant="primary"
              icon={actionIcons.save}
              data-project-save=""
              disabled={busy}
            >
              {t("projects.button.save")}
            </Button>
          )}
        </div>
      </form>
    </section>
  );
}
