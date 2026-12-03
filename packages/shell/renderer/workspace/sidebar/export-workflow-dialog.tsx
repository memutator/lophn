// workflow와 추가 설정 항목(agent, skill, project_command, permission_rules)을 다른 컴퓨터로 보내는 dialog.
// `settings_export/send`를 써서 대상 컴퓨터가 온라인이든 오프라인(hub 보관 `held_at_hub`)이든 보낼 수 있다.
// 받는 쪽은 Settings › My computers에서 검토 후 적용한다.

import { type MessageKey, t } from "@lophn/i18n";
import { Checkbox, Field, Input, Select } from "@lophn/ui/input";
import { Dialog } from "@lophn/ui/overlay";
import { Button } from "@lophn/ui/primitives";
import { useMemo, useState } from "react";

import type {
  ExportEnvironment,
  SettingsExportDependency,
  SettingsExportKind,
} from "../../../../protocol/folder/settings-export.ts";
import { useOptionalEventClient } from "../../desktop/connection/events/hooks.tsx";
import {
  useMachinesView,
  useScopeMachine,
} from "../../desktop/machines/context.tsx";
import type { MachineRef } from "../../desktop/machines/scope.tsx";
import {
  useAutoDependencies,
  useExportableCatalog,
} from "../../desktop/transfers/export-catalog.ts";
import type { WorkspaceSource } from "../source.ts";
import styles from "./workflow-panel.module.css";

const HERE_KEY = "__here__";
const MARKS_SHOWN = 5;

// 보낸 뒤 같이 실은 것, 다른 길로 가는 것, 못 찾은 것, 환경에 기대는 줄을 보인다. 빈 것은 그리지 않는다.
function ExportNotes({
  dependencies,
  environment,
}: {
  dependencies: readonly SettingsExportDependency[];
  environment: ExportEnvironment | null;
}) {
  const names = (state: SettingsExportDependency["state"]) =>
    [
      ...new Set(
        dependencies
          .filter((dep) => dep.state === state)
          .map((dep) => `${dep.to.kind}:${dep.to.label ?? dep.to.id}`),
      ),
    ].join(", ");
  const rows: [string, MessageKey][] = [
    [names("added"), "workflow.label.export-added"],
    [names("other_path"), "workflow.label.export-other-path"],
    [names("not_found"), "workflow.label.export-not-found"],
  ];
  const marks = environment?.marks ?? [];
  return (
    <>
      {rows.map(([text, key]) =>
        text === "" ? null : (
          <p key={key} className={styles.dialogNote}>
            {t(key, { names: text })}
          </p>
        ),
      )}
      {marks.length === 0 ? null : (
        <>
          <p className={styles.dialogNote}>
            {t("workflow.label.export-environment", { count: marks.length })}
          </p>
          <ul className={styles.dialogNote}>
            {marks.slice(0, MARKS_SHOWN).map((mark) => (
              <li
                key={`${mark.item.kind}:${mark.item.id}:${mark.rel_path}:${mark.line}`}
              >
                {`${mark.item.kind}:${mark.item.id} ${mark.rel_path}:${mark.line}`}
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

export interface ExportTargetMachine {
  readonly key: string;
  readonly ref: MachineRef;
  readonly machineId: string;
  readonly label: string;
  readonly connected: boolean;
}

export function useExportTargetMachines(): readonly ExportTargetMachine[] {
  const scopeMachine = useScopeMachine();
  const view = useMachinesView();
  return useMemo(() => {
    if (view === null) return [];
    const list: ExportTargetMachine[] = [];
    if (scopeMachine !== null && view.thisComputer !== null) {
      list.push({
        key: HERE_KEY,
        ref: null,
        machineId: view.thisComputer.id,
        label: t("workflow.label.this-computer", {
          name: view.thisComputer.name,
        }),
        connected: true,
      });
    }
    for (const machine of view.machines) {
      if (machine.id === scopeMachine) continue;
      list.push({
        key: machine.id,
        ref: machine.id,
        machineId: machine.id,
        label: machine.name,
        connected: machine.status === "connected",
      });
    }
    return list;
  }, [scopeMachine, view]);
}

export function ExportWorkflowDialog({
  project,
  workflow,
  source,
  targets,
  onClose,
}: {
  project: string;
  workflow: string;
  source: WorkspaceSource;
  targets: readonly ExportTargetMachine[];
  onClose: () => void;
}) {
  const client = useOptionalEventClient();
  const catalog = useExportableCatalog(client?.core ?? null, project);
  const [targetKey, setTargetKey] = useState(() => targets[0]?.key ?? "");
  const [includePermissions, setIncludePermissions] = useState(false);
  const [checkedAgents, setCheckedAgents] = useState<ReadonlySet<string>>(
    new Set(),
  );
  const [checkedSkills, setCheckedSkills] = useState<ReadonlySet<string>>(
    new Set(),
  );
  const [checkedCommands, setCheckedCommands] = useState<ReadonlySet<string>>(
    new Set(),
  );
  const workflowSet = useMemo(() => new Set([workflow]), [workflow]);
  const autoDeps = useAutoDependencies(catalog, workflowSet, checkedAgents);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{
    readonly machine: string;
    readonly deliveryState: "queued" | "held_at_hub" | "delivered";
    readonly count: number;
    readonly dependencies: readonly SettingsExportDependency[];
    readonly environment: ExportEnvironment | null;
  } | null>(null);

  const selectedMachine = useMemo(
    () => targets.find((item) => item.key === targetKey) ?? targets[0] ?? null,
    [targets, targetKey],
  );

  const toggleChecked = (
    setter: (fn: (prev: ReadonlySet<string>) => ReadonlySet<string>) => void,
    id: string,
    checked: boolean,
  ) => {
    setter((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
    setError(null);
  };

  const confirmExport = async () => {
    if (selectedMachine === null || source.sendSettingsExport === undefined) {
      return;
    }
    const items: { kind: SettingsExportKind; id: string }[] = [
      { kind: "workflow", id: workflow },
      ...[...checkedAgents].map((id) => ({ kind: "agent" as const, id })),
      ...[...checkedSkills].map((id) => ({ kind: "skill" as const, id })),
      ...[...checkedCommands].map((id) => ({
        kind: "project_command" as const,
        id,
      })),
      ...(includePermissions
        ? [{ kind: "permission_rules" as const, id: "permission_rules" }]
        : []),
    ];
    setBusy(true);
    setError(null);
    const sent = await source.sendSettingsExport({
      to: selectedMachine.machineId,
      items,
      project,
      ...(note.trim() === "" ? {} : { note: note.trim() }),
    });
    setBusy(false);
    if (!sent.ok) {
      const reason = sent.details?.["reason"];
      if (reason === "body_too_large" || reason === "too_large") {
        setError(t("workflow.error.export-too-large", { name: workflow }));
      } else if (sent.message === "forbidden") {
        setError(
          t("workflow.dialog.export-denied", {
            machine: selectedMachine.label,
          }),
        );
      } else {
        setError(t("workflow.error.export-failed", { name: workflow }));
      }
      return;
    }
    setDone({
      machine: selectedMachine.label,
      deliveryState: sent.value.delivery_state,
      count: sent.value.item_count,
      dependencies: sent.value.dependencies,
      environment: sent.value.environment,
    });
  };

  const canSubmit = !busy && done === null && selectedMachine !== null;

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
      title={t("workflow.dialog.export-title", { name: workflow })}
      actions={
        done !== null ? (
          <Button variant="primary" onClick={onClose}>
            {t("common.button.close")}
          </Button>
        ) : (
          <>
            <Button disabled={busy} onClick={onClose}>
              {t("common.button.cancel")}
            </Button>
            <Button
              variant="primary"
              disabled={!canSubmit}
              data-action="confirm-export-workflow"
              onClick={() => void confirmExport()}
            >
              {t("workflow.button.export")}
            </Button>
          </>
        )
      }
    >
      <div className={styles.dialogBody}>
        {done !== null ? (
          <>
            <p
              className={styles.dialogSuccess}
              role="status"
              data-export-delivery={done.deliveryState}
            >
              {t(
                done.deliveryState === "held_at_hub"
                  ? "workflow.dialog.export-done-held"
                  : "workflow.dialog.export-done-staged",
                {
                  machine: done.machine,
                  count: done.count,
                },
              )}
            </p>
            <ExportNotes
              dependencies={done.dependencies}
              environment={done.environment}
            />
          </>
        ) : targets.length === 0 ? (
          <p className={styles.dialogNote}>
            {t("workflow.dialog.export-empty-machines")}
          </p>
        ) : (
          <>
            <Field label={t("workflow.dialog.export-machine-label")}>
              <Select
                value={selectedMachine?.key ?? ""}
                disabled={busy}
                options={targets.map((item) => ({
                  value: item.key,
                  label: t(
                    item.connected
                      ? "workflow.dialog.export-machine-online"
                      : "workflow.dialog.export-machine-offline",
                    { name: item.label },
                  ),
                }))}
                onValueChange={(next) => {
                  setTargetKey(next);
                  setError(null);
                }}
              />
            </Field>
            <Checkbox
              label={t("workflow.dialog.export-include-permissions")}
              checked={includePermissions}
              disabled={busy}
              onCheckedChange={(checked) => {
                setIncludePermissions(checked);
                setError(null);
              }}
            />
            <Field label={t("workflow.dialog.export-checklist-agents")}>
              <div className={styles.dialogBody} data-export-checklist="agents">
                {catalog.agents.length === 0 ? (
                  <span className={styles.dialogNote}>
                    {t("workflow.dialog.export-checklist-empty")}
                  </span>
                ) : (
                  catalog.agents.map((agent) => {
                    const auto = autoDeps.autoAgentIds.has(agent.id);
                    return (
                      <Checkbox
                        key={agent.id}
                        label={
                          auto
                            ? `${agent.name} (@${agent.handle}) — ${t("workflow.dialog.export-auto-included")}`
                            : `${agent.name} (@${agent.handle})`
                        }
                        checked={checkedAgents.has(agent.id) || auto}
                        disabled={busy || auto}
                        onCheckedChange={(checked) =>
                          toggleChecked(setCheckedAgents, agent.id, checked)
                        }
                      />
                    );
                  })
                )}
              </div>
            </Field>
            <Field label={t("workflow.dialog.export-checklist-skills")}>
              <div className={styles.dialogBody} data-export-checklist="skills">
                {catalog.skills.length === 0 ? (
                  <span className={styles.dialogNote}>
                    {t("workflow.dialog.export-checklist-empty")}
                  </span>
                ) : (
                  catalog.skills.map((skill) => {
                    const auto = autoDeps.autoSkillIds.has(skill.id);
                    return (
                      <Checkbox
                        key={skill.id}
                        label={
                          auto
                            ? `${skill.id} — ${t("workflow.dialog.export-auto-included")}`
                            : skill.id
                        }
                        checked={checkedSkills.has(skill.id) || auto}
                        disabled={busy || auto}
                        onCheckedChange={(checked) =>
                          toggleChecked(setCheckedSkills, skill.id, checked)
                        }
                      />
                    );
                  })
                )}
              </div>
            </Field>
            <Field label={t("workflow.dialog.export-checklist-commands")}>
              <div
                className={styles.dialogBody}
                data-export-checklist="commands"
              >
                {catalog.commands.length === 0 ? (
                  <span className={styles.dialogNote}>
                    {t("workflow.dialog.export-checklist-empty")}
                  </span>
                ) : (
                  catalog.commands.map((cmd) => (
                    <Checkbox
                      key={cmd.id}
                      label={`${cmd.name} (${cmd.command})`}
                      checked={checkedCommands.has(cmd.id)}
                      disabled={busy}
                      onCheckedChange={(checked) =>
                        toggleChecked(setCheckedCommands, cmd.id, checked)
                      }
                    />
                  ))
                )}
              </div>
            </Field>
            {autoDeps.summaryNames.length === 0 ? null : (
              <p className={styles.dialogNote}>
                {t("transfers.setup.auto-summary", {
                  names: autoDeps.summaryNames.join(", "),
                })}
              </p>
            )}
            <Field label={t("workflow.dialog.export-note-label")}>
              <Input
                value={note}
                disabled={busy}
                placeholder={t("workflow.dialog.export-note-placeholder")}
                onChange={(event) => setNote(event.currentTarget.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && canSubmit) {
                    void confirmExport();
                  }
                }}
              />
            </Field>
            <p className={styles.dialogNote}>
              {t("workflow.dialog.export-staged-note")}
            </p>
            {error === null ? null : (
              <p className={styles.dialogError} role="alert">
                {error}
              </p>
            )}
          </>
        )}
      </div>
    </Dialog>
  );
}
