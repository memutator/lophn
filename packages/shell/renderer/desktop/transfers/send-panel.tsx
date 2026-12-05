// Send 탭: 받을 컴퓨터 → 보낼 것(파일 또는 Agent·Skill·Workflow) → 메모 → 보내기를 위에서 아래로 한 번 지나가게 둔다.
// 놓을 자리 힌트(project·subfolder)는 대부분 안 쓰므로 접어 둔다.
import { t } from "@lophn/i18n";
import {
  Checkbox,
  Field,
  Input,
  type MachineOption,
  MachineSelector,
  SegmentedControl,
  Select,
} from "@lophn/ui/input";
import { Button, FileIcon, Icon, IconButton } from "@lophn/ui/primitives";
import { type DragEvent, useEffect, useRef, useState } from "react";
import type { z } from "zod";

import type {
  settingsExportSend,
  SettingsExportKind,
} from "../../../../protocol/folder/settings-export.ts";
import type { transfersSend } from "../../../../protocol/folder/transfers.ts";
import type { FilesApi } from "../../../ipc/files.ts";
import { windowPathOf } from "../../conversation/window-paths.ts";
import { actionIcons, commonIcons, homeIcons } from "../../icons/mod.ts";
import type { CoreSource } from "../connection/connection.ts";
import { windowFolderPicker } from "../workspaces/projects/core-source.ts";
import type { ProjectItem } from "../workspaces/projects/source.ts";
import { useAutoDependencies, useExportableCatalog } from "./export-catalog.ts";
import styles from "./transfers.module.css";

export interface TargetMachine {
  readonly id: string;
  readonly name: string;
  readonly connected: boolean;
}

export interface Notice {
  readonly error: boolean;
  readonly text: string;
}

type SendMode = "files" | "setup";

function joinFsPath(folder: string, name: string): string {
  const sep = folder.includes("\\") ? "\\" : "/";
  return folder.endsWith(sep) ? `${folder}${name}` : `${folder}${sep}${name}`;
}

function baseName(path: string): string {
  return path.split(/[\\/]/).at(-1) ?? path;
}

function failText(error: { message?: string; code?: string } | undefined) {
  return t("transfers.error.send-failed", {
    message: error?.message ?? error?.code ?? "failed",
  });
}

export function SendPanel({
  core,
  projects,
  targets,
  onNotice,
  onSentFiles,
  onBusyChange,
}: {
  core: CoreSource;
  projects: readonly ProjectItem[];
  targets: readonly TargetMachine[];
  onNotice: (notice: Notice | null) => void;
  onSentFiles: () => void;
  onBusyChange: (busy: boolean) => void;
}) {
  const [mode, setMode] = useState<SendMode>("files");
  const [targetId, setTargetId] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusyState] = useState(false);
  const setBusy = (next: boolean) => {
    setBusyState(next);
    onBusyChange(next);
  };

  const target = targets.find((m) => m.id === targetId) ?? targets[0] ?? null;

  if (target === null) {
    return (
      <p className={styles.note}>
        {t("settings-sync.note.no-other-computers")}
      </p>
    );
  }

  const machineOptions: MachineOption[] = targets.map((m) => ({
    id: m.id,
    name: m.name,
    status: m.connected ? "online" : "offline",
  }));

  return (
    <div className={styles.panel} data-transfers-panel="send">
      <Field label={t("transfers.field.to-computer")}>
        <MachineSelector
          machines={machineOptions}
          value={target.id}
          variant={targets.length <= 4 ? "pills" : "select"}
          disabled={busy}
          onValueChange={(id) => {
            if (id !== null) setTargetId(id);
          }}
        />
      </Field>
      <Field label={t("transfers.field.what")}>
        <SegmentedControl
          label={t("transfers.field.what")}
          value={mode}
          options={[
            { value: "files", label: t("transfers.mode.files") },
            { value: "setup", label: t("transfers.mode.setup") },
          ]}
          onValueChange={(next) => {
            setMode(next as SendMode);
            onNotice(null);
          }}
        />
      </Field>
      {mode === "files" ? (
        <FilesForm
          core={core}
          projects={projects}
          target={target}
          note={note}
          setNote={setNote}
          busy={busy}
          setBusy={setBusy}
          onNotice={onNotice}
          onSent={onSentFiles}
        />
      ) : (
        <SetupForm
          core={core}
          projects={projects}
          target={target}
          note={note}
          setNote={setNote}
          busy={busy}
          setBusy={setBusy}
          onNotice={onNotice}
        />
      )}
    </div>
  );
}

interface FormProps {
  core: CoreSource;
  projects: readonly ProjectItem[];
  target: TargetMachine;
  note: string;
  setNote: (note: string) => void;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  onNotice: (notice: Notice | null) => void;
}

function NoteAndSubmit({
  note,
  setNote,
  busy,
  submitLabel,
  canSubmit,
  onSubmit,
}: {
  note: string;
  setNote: (note: string) => void;
  busy: boolean;
  submitLabel: string;
  canSubmit: boolean;
  onSubmit: () => void;
}) {
  return (
    <>
      <Field label={t("transfers.field.note")}>
        <Input
          value={note}
          disabled={busy}
          placeholder={t("transfers.placeholder.note")}
          onChange={(e) => setNote(e.currentTarget.value)}
        />
      </Field>
      <div className={styles.submitRow}>
        <Button
          variant="primary"
          icon={actionIcons.send}
          disabled={busy || !canSubmit}
          onClick={onSubmit}
        >
          {submitLabel}
        </Button>
      </div>
    </>
  );
}

function FilesForm({
  core,
  projects,
  target,
  note,
  setNote,
  busy,
  setBusy,
  onNotice,
  onSent,
}: FormProps & { onSent: () => void }) {
  const [paths, setPaths] = useState<readonly string[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [showWhere, setShowWhere] = useState(false);
  const [targetProject, setTargetProject] = useState("");
  const [suggestedPath, setSuggestedPath] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  const addPaths = (incoming: readonly string[]) => {
    const cleaned = incoming.map((p) => p.trim()).filter((p) => p !== "");
    if (cleaned.length === 0) return;
    setPaths((prev) => [...new Set([...prev, ...cleaned])]);
    onNotice(null);
  };

  const addFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const pathOf = windowPathOf();
    const found: string[] = [];
    for (const file of Array.from(files)) {
      const path = pathOf?.(file);
      if (path) found.push(path);
    }
    if (found.length === 0) {
      onNotice({
        error: true,
        text: t("transfers.error.file-path-unavailable"),
      });
      return;
    }
    addPaths(found);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragOver(false);
    addFiles(event.dataTransfer.files);
  };

  // 폴더를 고르면 그 바로 아래 file을 모두 목록에 넣는다. 뺄 것은 목록에서 지운다.
  const pickFolder = async () => {
    const picked = await windowFolderPicker()?.pick();
    if (!picked?.ok || picked.path === null) return;
    const folder = picked.path;
    const bridge = (globalThis as { lophnFiles?: FilesApi }).lophnFiles;
    const listed = await bridge?.list({ path: folder });
    if (!listed?.ok) return;
    addPaths(
      listed.value.entries
        .filter((entry) => entry.kind === "file")
        .map((entry) => joinFsPath(folder, entry.name)),
    );
  };

  const send = async () => {
    if (paths.length === 0) return;
    setBusy(true);
    onNotice(null);
    const project = projects.find((p) => p.id === targetProject);
    const projectHint = project ? project.identity || project.title : undefined;
    const reply = await core.call({
      kind: "memory",
      resource: "transfers",
      method: "send",
      body: {
        to: target.id,
        paths: [...paths],
        allow_outside_workspace: true,
        ...(note.trim() === "" ? {} : { note: note.trim() }),
        ...(showWhere && projectHint !== undefined
          ? { target_project: projectHint }
          : {}),
        ...(showWhere && suggestedPath.trim() !== ""
          ? { suggested_path: suggestedPath.trim() }
          : {}),
      },
    });
    setBusy(false);
    if (!reply.ok) {
      onNotice({ error: true, text: failText(reply.error) });
      return;
    }
    const out = reply.value as z.output<typeof transfersSend.output>;
    setPaths([]);
    setNote("");
    onNotice({
      error: false,
      text: t("transfers.status.sent-files", {
        count: out.files.length,
        computer: out.to_name,
      }),
    });
    onSent();
  };

  return (
    <>
      <div
        className={styles.dropZone}
        data-drag-over={dragOver ? "" : undefined}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={handleDrop}
      >
        <span className={styles.dropHint}>
          <Icon icon={actionIcons.upload} pixels={16} />
          {t("transfers.files.drop-hint")}
        </span>
        <div className={styles.dropActions}>
          <Button
            size="sm"
            icon={actionIcons.add}
            disabled={busy}
            onClick={() => fileInputRef.current?.click()}
          >
            {t("transfers.files.pick-files")}
          </Button>
          {windowFolderPicker() === undefined ? null : (
            <Button
              size="sm"
              icon={homeIcons.chooseFolder}
              disabled={busy}
              onClick={() => void pickFolder()}
            >
              {t("transfers.files.pick-folder")}
            </Button>
          )}
        </div>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          className={styles.hiddenInput}
          onChange={(e) => {
            addFiles(e.currentTarget.files);
            e.currentTarget.value = "";
          }}
        />
        {paths.length === 0 ? null : (
          <ul className={styles.fileList}>
            {paths.map((path) => (
              <li key={path} className={styles.fileItem}>
                <FileIcon name={baseName(path)} size={16} />
                <span className={styles.fileName}>{baseName(path)}</span>
                <span className={styles.filePath}>{path}</span>
                <IconButton
                  size="sm"
                  variant="ghost"
                  icon={actionIcons.remove}
                  label={t("transfers.files.remove", { name: baseName(path) })}
                  disabled={busy}
                  onClick={() =>
                    setPaths((prev) => prev.filter((p) => p !== path))
                  }
                />
              </li>
            ))}
          </ul>
        )}
      </div>

      {showWhere ? (
        <div className={styles.twoFields}>
          <Field label={t("transfers.field.target-project")}>
            <Select
              value={targetProject}
              disabled={busy}
              options={[
                { value: "", label: t("transfers.field.target-project-none") },
                ...projects.map((p) => ({ value: p.id, label: p.title })),
              ]}
              onValueChange={setTargetProject}
            />
          </Field>
          <Field label={t("transfers.field.suggested-path")}>
            <Input
              value={suggestedPath}
              disabled={busy}
              placeholder={t("transfers.placeholder.suggested-path")}
              onChange={(e) => setSuggestedPath(e.currentTarget.value)}
            />
          </Field>
        </div>
      ) : (
        <div>
          <Button
            size="sm"
            variant="ghost"
            icon={commonIcons.projects}
            disabled={busy}
            onClick={() => setShowWhere(true)}
          >
            {t("transfers.files.where-show")}
          </Button>
        </div>
      )}

      <NoteAndSubmit
        note={note}
        setNote={setNote}
        busy={busy}
        submitLabel={t("transfers.button.send-files", { count: paths.length })}
        canSubmit={paths.length > 0}
        onSubmit={() => void send()}
      />
    </>
  );
}

function SetupForm({
  core,
  projects,
  target,
  note,
  setNote,
  busy,
  setBusy,
  onNotice,
}: FormProps) {
  const [project, setProject] = useState("");
  const [workflows, setWorkflows] = useState<ReadonlySet<string>>(new Set());
  const [agents, setAgents] = useState<ReadonlySet<string>>(new Set());
  const [skills, setSkills] = useState<ReadonlySet<string>>(new Set());
  const [commands, setCommands] = useState<ReadonlySet<string>>(new Set());
  const [permissions, setPermissions] = useState(false);

  useEffect(() => {
    if (project === "" && projects[0]) setProject(projects[0].id);
  }, [project, projects]);

  const catalog = useExportableCatalog(core, project || null);
  const auto = useAutoDependencies(catalog, workflows, agents);

  const toggle =
    (
      setter: (fn: (prev: ReadonlySet<string>) => ReadonlySet<string>) => void,
    ) =>
    (id: string, checked: boolean) => {
      setter((prev) => {
        const next = new Set(prev);
        if (checked) next.add(id);
        else next.delete(id);
        return next;
      });
      onNotice(null);
    };

  const items: { kind: SettingsExportKind; id: string }[] = [
    ...[...workflows].map((id) => ({ kind: "workflow" as const, id })),
    ...[...agents].map((id) => ({ kind: "agent" as const, id })),
    ...[...skills].map((id) => ({ kind: "skill" as const, id })),
    ...[...commands].map((id) => ({ kind: "project_command" as const, id })),
    ...(permissions
      ? [{ kind: "permission_rules" as const, id: "permission_rules" }]
      : []),
  ];

  const send = async () => {
    if (items.length === 0) return;
    setBusy(true);
    onNotice(null);
    const reply = await core.call({
      kind: "memory",
      resource: "settings_export",
      method: "send",
      body: {
        to: target.id,
        items,
        ...(project ? { project } : {}),
        ...(note.trim() === "" ? {} : { note: note.trim() }),
      },
    });
    setBusy(false);
    if (!reply.ok) {
      onNotice({ error: true, text: failText(reply.error) });
      return;
    }
    const out = reply.value as z.output<typeof settingsExportSend.output>;
    setWorkflows(new Set());
    setAgents(new Set());
    setSkills(new Set());
    setCommands(new Set());
    setPermissions(false);
    setNote("");
    onNotice({
      error: false,
      text: t("transfers.status.sent-setup", {
        count: out.item_count,
        computer: target.name,
      }),
    });
  };

  const groups: {
    key: string;
    heading: string;
    rows: { id: string; label: string; checked: boolean; auto: boolean }[];
    onToggle: (id: string, checked: boolean) => void;
  }[] = [
    {
      key: "workflow",
      heading: t("settings-sync.label.staged-kind-workflow"),
      rows: project
        ? catalog.workflows.map((wf) => ({
            id: wf.id,
            label: wf.id,
            checked: workflows.has(wf.id),
            auto: false,
          }))
        : [],
      onToggle: toggle(setWorkflows),
    },
    {
      key: "agent",
      heading: t("settings-sync.label.staged-kind-agent"),
      rows: catalog.agents.map((a) => ({
        id: a.id,
        label: `${a.name} (@${a.handle})`,
        checked: agents.has(a.id),
        auto: auto.autoAgentIds.has(a.id),
      })),
      onToggle: toggle(setAgents),
    },
    {
      key: "skill",
      heading: t("settings-sync.label.staged-kind-skill"),
      rows: catalog.skills.map((s) => ({
        id: s.id,
        label: s.id,
        checked: skills.has(s.id),
        auto: auto.autoSkillIds.has(s.id),
      })),
      onToggle: toggle(setSkills),
    },
    {
      key: "project_command",
      heading: t("settings-sync.label.staged-kind-project_command"),
      rows: project
        ? catalog.commands.map((c) => ({
            id: c.id,
            label: `${c.name} (${c.command})`,
            checked: commands.has(c.id),
            auto: false,
          }))
        : [],
      onToggle: toggle(setCommands),
    },
  ];
  const visible = groups.filter((g) => g.rows.length > 0);

  return (
    <>
      {projects.length === 0 ? null : (
        <Field label={t("transfers.setup.project-scope")}>
          <Select
            value={project}
            disabled={busy}
            options={[
              { value: "", label: t("transfers.setup.project-none") },
              ...projects.map((p) => ({ value: p.id, label: p.title })),
            ]}
            onValueChange={(next) => {
              setProject(next);
              setWorkflows(new Set());
              setCommands(new Set());
            }}
          />
        </Field>
      )}

      <div className={styles.checklist}>
        {visible.length === 0 && !catalog.loading ? (
          <p className={styles.note}>{t("transfers.setup.nothing")}</p>
        ) : null}
        {visible.map((group) => (
          <section key={group.key} className={styles.checkGroup}>
            <h4 className={styles.groupHeading}>{group.heading}</h4>
            {group.rows.map((row) => (
              <div key={row.id} className={styles.checkRow}>
                <Checkbox
                  label={row.label}
                  checked={row.checked || row.auto}
                  disabled={busy || row.auto}
                  onCheckedChange={(c) => group.onToggle(row.id, c)}
                />
                {row.auto ? (
                  <span className={styles.badge}>
                    {t("transfers.setup.auto-included")}
                  </span>
                ) : null}
              </div>
            ))}
          </section>
        ))}
        <section className={styles.checkGroup}>
          <Checkbox
            label={t("workflow.dialog.export-include-permissions")}
            checked={permissions}
            disabled={busy}
            onCheckedChange={(c) => {
              setPermissions(c);
              onNotice(null);
            }}
          />
        </section>
      </div>

      <NoteAndSubmit
        note={note}
        setNote={setNote}
        busy={busy}
        submitLabel={t("transfers.button.send-setup", { count: items.length })}
        canSubmit={items.length > 0}
        onSubmit={() => void send()}
      />
    </>
  );
}
