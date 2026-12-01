// Project settings › Worktrees. project별 worktree 준비 설정(정한 것 11)을 사람이 쓴다: 새 worktree로 복사할 git이 무시하는 파일의 규칙,
// 만든 뒤·지우기 전에 돌릴 Project Command, 만들 때 setup을 돌릴지. 저장소의 `.worktreeinclude`는 읽어서 보이기만 하고 사람이 골라 더한다.
import { t } from "@lophn/i18n";
import { Skeleton, useDelayedLoading } from "@lophn/ui/feedback";
import { Input, Select, Switch } from "@lophn/ui/input";
import { Button, IconButton } from "@lophn/ui/primitives";
import { useEffect, useMemo, useState } from "react";
import type {
  WorktreeIncludeCandidate,
  WorktreeSettings,
} from "../../../../protocol/projects/worktrees.ts";
import { useMachineData } from "../../desktop/machines/scope.tsx";
import { NamedControl } from "../../desktop/settings/general/named-control.tsx";
import rows from "../../desktop/settings/settings.module.css";
import {
  actionIcons,
  commonIcons,
  projectCommandActionIcons,
} from "../../icons/mod.ts";
import { useProjectCommandsState } from "../project-commands/use-project-commands.ts";
import { createWorktreesSource } from "../worktrees/source.ts";
import styles from "./worktree-settings.module.css";

// Radix Select는 빈 값을 받지 않아 "없음"을 따로 적는다. command id는 `-`로 시작할 수 없어 겹치지 않는다.
const NONE = "-";

export function WorktreeSettingsSection({ projectId }: { projectId: string }) {
  const data = useMachineData();
  const source = useMemo(() => createWorktreesSource(data.core), [data.core]);
  const commands = useProjectCommandsState(data, projectId);
  const [settings, setSettings] = useState<WorktreeSettings | null>(null);
  const [draft, setDraft] = useState<WorktreeSettings | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [pattern, setPattern] = useState("");
  const [detected, setDetected] = useState<
    readonly WorktreeIncludeCandidate[] | null
  >(null);
  const showLoading = useDelayedLoading(settings === null && failed === null);

  useEffect(() => {
    let live = true;
    void source.settings(projectId).then((read) => {
      if (!live) return;
      if (!read.ok) {
        setFailed(read.error.message);
        return;
      }
      setSettings(read.value.settings);
      setDraft(read.value.settings);
    });
    return () => {
      live = false;
    };
  }, [source, projectId]);

  if (draft === null || settings === null) {
    if (failed !== null) {
      return (
        <p className={styles.error} role="alert">
          {t("worktree-open.error.settings-load", { message: failed })}
        </p>
      );
    }
    return showLoading ? <Skeleton lines={3} /> : null;
  }

  const dirty = JSON.stringify(draft) !== JSON.stringify(settings);
  const change = (next: Partial<WorktreeSettings>) => {
    setSaved(false);
    setDraft({ ...draft, ...next });
  };
  const addPattern = (value: string) => {
    const clean = value.trim();
    if (clean === "" || draft.copy_patterns.includes(clean)) return;
    change({ copy_patterns: [...draft.copy_patterns, clean] });
  };
  const save = async () => {
    setSaving(true);
    const reply = await source.setSettings({
      project: projectId,
      settings: {
        ...draft,
        worktrees_folder: draft.worktrees_folder.trim(),
      },
    });
    setSaving(false);
    if (!reply.ok) {
      setFailed(reply.error.message);
      return;
    }
    setFailed(null);
    setSettings(reply.value.settings);
    setDraft(reply.value.settings);
    setSaved(true);
  };
  const detect = async () => {
    const reply = await source.detectInclude(projectId);
    setDetected(reply.ok ? reply.value.patterns : []);
    if (!reply.ok) setFailed(reply.error.message);
  };
  // 지워진 명령을 가리키는 값도 그대로 보인다(저장하면 core가 거른다).
  const commandOptions = [
    { value: NONE, label: t("worktree-open.label.no-command") },
    ...commands.commands.map((cmd) => ({ value: cmd.id, label: cmd.name })),
  ];
  const commandValue = (id: string | null) => (id === null ? NONE : id);

  const patternEntry = (
    <ul
      className={rows.tokenBox}
      aria-label={t("worktree-open.label.copy-patterns")}
    >
      {draft.copy_patterns.map((one) => (
        <li key={one} className={rows.token} data-copy-pattern={one}>
          {one}
          <IconButton
            size="sm"
            icon={actionIcons.remove}
            label={t("worktree-open.button.remove-pattern", {
              pattern: one,
            })}
            onClick={() =>
              change({
                copy_patterns: draft.copy_patterns.filter(
                  (item) => item !== one,
                ),
              })
            }
          />
        </li>
      ))}
      <li className={rows.tokenEntry}>
        <input
          className={rows.tokenInput}
          value={pattern}
          placeholder=".env*"
          spellCheck={false}
          aria-label={t("worktree-open.label.new-pattern")}
          onChange={(event) => setPattern(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              addPattern(pattern);
              setPattern("");
            }
          }}
        />
        {pattern.trim() === "" ? null : (
          <IconButton
            size="sm"
            icon={commonIcons.add}
            label={t("worktree-open.button.add-pattern")}
            onClick={() => {
              addPattern(pattern);
              setPattern("");
            }}
          />
        )}
      </li>
    </ul>
  );

  return (
    <div className={styles.root} data-worktree-settings="">
      <ul className={rows.lines}>
        <NamedControl
          name={t("worktree-open.label.worktrees-folder")}
          labelClass={rows.lineName}
        >
          {({ label, provide }) => (
            <li className={`${rows.line} ${styles.wide}`}>
              <div className={rows.lineMain}>
                {label}
                <span className={rows.lineHelp}>
                  {t("worktree-open.note.worktrees-folder")}
                </span>
              </div>
              {provide(
                <Input
                  size="sm"
                  value={draft.worktrees_folder}
                  placeholder={t("worktree-open.placeholder.worktrees-folder")}
                  spellCheck={false}
                  onChange={(event) =>
                    change({ worktrees_folder: event.target.value })
                  }
                />,
              )}
            </li>
          )}
        </NamedControl>
        <li className={`${rows.line} ${styles.wide}`}>
          <div className={rows.lineMain}>
            <span className={rows.lineName}>
              {t("worktree-open.label.copy-patterns")}
            </span>
            <span className={rows.lineHelp}>
              {t("worktree-open.note.copy-patterns")}
            </span>
            {draft.copy_patterns.length === 0 ? (
              <span className={rows.caption}>
                {t("worktree-open.empty.copy-patterns")}
              </span>
            ) : null}
          </div>
          <div className={styles.control}>
            {patternEntry}
            <div className={rows.endSlot}>
              <Button
                size="sm"
                variant="ghost"
                icon={projectCommandActionIcons.detect}
                onClick={() => void detect()}
              >
                {t("worktree-open.button.detect-include")}
              </Button>
            </div>
            {detected === null ? null : detected.length === 0 ? (
              <p className={styles.note}>
                {t("worktree-open.empty.detect-include")}
              </p>
            ) : (
              <ul className={styles.list} data-worktree-include="">
                {detected.map((one) => (
                  <li
                    key={`${one.folder}:${one.pattern}`}
                    className={styles.item}
                  >
                    <code className={styles.code}>{one.pattern}</code>
                    <span className={styles.note}>{one.source}</span>
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={commonIcons.add}
                      disabled={draft.copy_patterns.includes(one.pattern)}
                      onClick={() => addPattern(one.pattern)}
                    >
                      {draft.copy_patterns.includes(one.pattern)
                        ? t("worktree-open.button.pattern-added")
                        : t("worktree-open.button.import-pattern")}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </li>
        <NamedControl
          name={t("worktree-open.label.setup-command")}
          labelClass={rows.lineName}
        >
          {({ label, provide }) => (
            <li className={`${rows.line} ${styles.wide}`}>
              <div className={rows.lineMain}>
                {label}
                <span className={rows.lineHelp}>
                  {t("worktree-open.note.setup-teardown")}
                </span>
              </div>
              {provide(
                <Select
                  size="sm"
                  value={commandValue(draft.setup_command)}
                  options={commandOptions}
                  onValueChange={(value) =>
                    change({ setup_command: value === NONE ? null : value })
                  }
                />,
              )}
            </li>
          )}
        </NamedControl>
        <NamedControl
          name={t("worktree-open.label.teardown-command")}
          labelClass={rows.lineName}
        >
          {({ label, provide }) => (
            <li className={`${rows.line} ${styles.wide}`}>
              <div className={rows.lineMain}>{label}</div>
              {provide(
                <Select
                  size="sm"
                  value={commandValue(draft.teardown_command)}
                  options={commandOptions}
                  onValueChange={(value) =>
                    change({ teardown_command: value === NONE ? null : value })
                  }
                />,
              )}
            </li>
          )}
        </NamedControl>
        <li className={rows.line} data-fit="">
          <span className={rows.lineName}>
            {t("worktree-open.label.run-setup")}
          </span>
          <span className={rows.switchOnly}>
            <Switch
              label={t("worktree-open.label.run-setup")}
              checked={draft.run_setup}
              onCheckedChange={(checked) => change({ run_setup: checked })}
            />
          </span>
        </li>
      </ul>
      {/* 고친 것이 있을 때만 저장 단추가 선다. */}
      {dirty || saved || failed !== null ? (
        <div className={styles.actions}>
          {failed === null ? null : (
            <span className={styles.error} role="alert">
              {failed}
            </span>
          )}
          {saved && !dirty ? (
            <span className={styles.note} role="status">
              {t("worktree-open.notice.saved")}
            </span>
          ) : null}
          {dirty ? (
            <Button
              size="sm"
              variant="primary"
              icon={actionIcons.save}
              disabled={saving}
              onClick={() => void save()}
            >
              {saving
                ? t("worktree-open.button.saving")
                : t("worktree-open.button.save")}
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
