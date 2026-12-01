import { t } from "@lophn/i18n";
import { ErrorState, Skeleton } from "@lophn/ui/feedback";
import { Checkbox, Field, Input, Select, Textarea } from "@lophn/ui/input";
import { Dialog, Toast } from "@lophn/ui/overlay";
import { Button, CopyButton, IconButton } from "@lophn/ui/primitives";
import { systemClipboard } from "@lophn/ui/shared";
import { useState } from "react";
import {
  type AgentContact,
  type ContactChange,
  type ContactDirectory,
  type ContactWorkspace,
  contactSpawnCommand,
  contactsChange,
  contactsRead,
  contactWorkspaceKey,
} from "../../../../protocol/lophn-agent/contacts.ts";
import { readRoute, useCoreRead } from "../../desktop/connection/core-read.ts";
import { useEventClient } from "../../desktop/connection/events/hooks.tsx";
import { actionIcons } from "../../icons/mod.ts";
import styles from "./contacts-panel.module.css";

type Edit =
  | { mode: "add" | "import" }
  | { mode: "update" | "remove"; contact: AgentContact };

function selectorOption(workspace: ContactWorkspace) {
  const key = contactWorkspaceKey(workspace.workspace);
  return { value: key, label: workspace.name };
}

export function ContactsPanel({ workspace }: { workspace?: string }) {
  const { loaded, reload } = useCoreRead(contactsRead, {});
  const client = useEventClient();
  const [selectedScope, setSelectedScope] = useState("home");
  const [edit, setEdit] = useState<Edit | null>(null);
  const key = workspace ?? selectedScope;
  const directory = loaded.state === "ready" ? loaded.value : null;
  const scope = directory?.workspaces.find(
    (one) => contactWorkspaceKey(one.workspace) === key,
  );
  const contacts = directory?.book[key] ?? [];

  return (
    <section className={styles.section} data-agent-contacts="">
      <div className={styles.header}>
        <h2>{t("agents.heading.contacts")}</h2>
        {scope === undefined ? null : (
          <div className={styles.actions}>
            <Button
              icon={actionIcons.add}
              onClick={() => setEdit({ mode: "add" })}
            >
              {t("agents.button.contact-add")}
            </Button>
            <Button
              icon={actionIcons.download}
              onClick={() => setEdit({ mode: "import" })}
            >
              {t("agents.button.contact-import")}
            </Button>
          </div>
        )}
      </div>
      {loaded.state === "loading" ? <Skeleton lines={2} /> : null}
      {loaded.state === "failed" ? (
        <ErrorState target={t("agents.heading.contacts")} onRetry={reload} />
      ) : null}
      {directory === null ? null : (
        <>
          {workspace === undefined ? (
            <Field label={t("agents.label.contacts-workspace")}>
              <Select
                value={scope === undefined ? "" : key}
                options={directory.workspaces.map(selectorOption)}
                onValueChange={setSelectedScope}
              />
            </Field>
          ) : null}
          {scope === undefined ? (
            <p className={styles.meta}>
              {t("agents.notice.contacts-unavailable")}
            </p>
          ) : contacts.length === 0 ? (
            <p className={styles.meta}>{t("agents.empty.contacts")}</p>
          ) : (
            <ul className={styles.list}>
              {contacts.map((contact) => {
                const target = directory.targets.find(
                  (one) => one.agent === contact.agent,
                );
                const origin =
                  target === undefined
                    ? undefined
                    : directory.workspaces.find(
                        (one) =>
                          contactWorkspaceKey(one.workspace) ===
                          contactWorkspaceKey(target.workspace),
                      );
                const name = contact.label ?? target?.name ?? contact.agent;
                return (
                  <li key={contact.agent} className={styles.row}>
                    <div className={styles.text}>
                      <strong>{name}</strong>
                      <span className={styles.meta}>
                        {target === undefined || origin === undefined
                          ? t("agents.notice.contact-target-unavailable")
                          : t("agents.label.contact-target", {
                              handle: target.handle,
                              workspace: origin.name,
                            })}
                      </span>
                      {contact.note ? <p>{contact.note}</p> : null}
                    </div>
                    <div className={styles.actions}>
                      {target === undefined || origin === undefined ? null : (
                        <CopyButton
                          text={contactSpawnCommand(
                            target.handle,
                            origin.address,
                          )}
                          label={t("agents.button.copy-contact-call", { name })}
                          clipboard={systemClipboard}
                        />
                      )}
                      <IconButton
                        icon={actionIcons.edit}
                        label={t("agents.button.contact-edit", { name })}
                        onClick={() => setEdit({ mode: "update", contact })}
                      />
                      <IconButton
                        icon={actionIcons.delete}
                        label={t("agents.button.contact-delete", { name })}
                        onClick={() => setEdit({ mode: "remove", contact })}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          {scope === undefined || edit === null ? null : (
            <ContactDialog
              edit={edit}
              scope={scope}
              directory={directory}
              onClose={() => setEdit(null)}
              onSave={async (change) => {
                const result = await readRoute(client.core, contactsChange, {
                  workspace: scope.workspace,
                  change,
                }).catch(() => ({ ok: false as const }));
                if (result.ok) reload();
                return result.ok;
              }}
            />
          )}
        </>
      )}
    </section>
  );
}

function ContactDialog({
  edit,
  scope,
  directory,
  onClose,
  onSave,
}: {
  edit: Edit;
  scope: ContactWorkspace;
  directory: ContactDirectory;
  onClose(): void;
  onSave(change: ContactChange): Promise<boolean>;
}) {
  const key = contactWorkspaceKey(scope.workspace);
  const saved = new Set(
    (directory.book[key] ?? []).map((entry) => entry.agent),
  );
  const available = directory.targets.filter(
    (entry) =>
      contactWorkspaceKey(entry.workspace) !== key && !saved.has(entry.agent),
  );
  const sourceOptions = directory.workspaces
    .filter((source) =>
      available.some(
        (entry) =>
          contactWorkspaceKey(entry.workspace) ===
          contactWorkspaceKey(source.workspace),
      ),
    )
    .map(selectorOption);
  const [origin, setOrigin] = useState<string | undefined>(
    sourceOptions[0]?.value,
  );
  const [picks, setPicks] = useState<string[]>([]);
  const [label, setLabel] = useState(
    "contact" in edit ? (edit.contact.label ?? "") : "",
  );
  const [note, setNote] = useState(
    "contact" in edit ? (edit.contact.note ?? "") : "",
  );
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const candidates = available.filter(
    (entry) => contactWorkspaceKey(entry.workspace) === origin,
  );
  const chosen = picks.filter((agent) =>
    candidates.some((entry) => entry.agent === agent),
  );
  const adding = edit.mode === "add";
  const importing = edit.mode === "import";
  const removing = edit.mode === "remove";
  const editingEntry = "contact" in edit ? edit.contact : null;
  const targetName =
    editingEntry === null
      ? ""
      : (editingEntry.label ??
        directory.targets.find((entry) => entry.agent === editingEntry.agent)
          ?.name ??
        editingEntry.agent);
  const meta = {
    ...(label.trim() ? { label: label.trim() } : {}),
    ...(note.trim() ? { note: note.trim() } : {}),
  };
  const change: ContactChange | null =
    editingEntry !== null
      ? removing
        ? { kind: "remove", agent: editingEntry.agent }
        : { kind: "update", agent: editingEntry.agent, ...meta }
      : choosing();
  function choosing(): ContactChange | null {
    const first = chosen[0];
    if (first === undefined) return null;
    return importing
      ? { kind: "import", agents: chosen }
      : { kind: "add", agent: first, ...meta };
  }
  const commit = async () => {
    if (busy || change === null) return;
    setBusy(true);
    const saved = await onSave(change);
    if (saved) {
      onClose();
      return;
    }
    setBusy(false);
    setFailed(true);
  };
  return (
    <Dialog
      open
      title={
        removing
          ? t("agents.heading.contact-delete", { name: targetName })
          : importing
            ? t("agents.button.contact-import")
            : adding
              ? t("agents.button.contact-add")
              : t("agents.heading.contact-edit", { name: targetName })
      }
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
      actions={
        <>
          <Button disabled={busy} onClick={onClose}>
            {t("common.button.cancel")}
          </Button>
          <Button
            disabled={busy || change === null}
            variant={removing ? "danger" : "primary"}
            icon={
              removing
                ? actionIcons.delete
                : importing
                  ? actionIcons.download
                  : actionIcons.save
            }
            onClick={() => void commit()}
          >
            {removing
              ? t("settings.button.remove")
              : importing
                ? t("agents.button.contact-import-selected")
                : t("settings.button.save")}
          </Button>
        </>
      }
    >
      <div className={styles.form}>
        {failed ? (
          <Toast
            tone="error"
            title={t("agents.error.contact-save")}
            onClose={() => setFailed(false)}
          />
        ) : null}
        {removing ? <p>{t("agents.notice.contact-delete")}</p> : null}
        {adding || importing ? (
          sourceOptions.length === 0 ? (
            <p>{t("agents.empty.contact-candidates")}</p>
          ) : (
            <>
              <Field label={t("agents.label.contact-source")}>
                <Select
                  value={origin}
                  options={sourceOptions}
                  onValueChange={(next) => {
                    setOrigin(next);
                    setPicks([]);
                  }}
                />
              </Field>
              {importing ? (
                <div className={styles.choices}>
                  {candidates.map((one) => (
                    <Checkbox
                      key={one.agent}
                      checked={chosen.includes(one.agent)}
                      label={t("agents.label.contact-candidate", {
                        name: one.name,
                        handle: one.handle,
                      })}
                      onCheckedChange={(checked) =>
                        setPicks((current) =>
                          checked
                            ? [...current, one.agent]
                            : current.filter((id) => id !== one.agent),
                        )
                      }
                    />
                  ))}
                </div>
              ) : (
                <Field label={t("agents.label.contact-agent")}>
                  <Select
                    value={chosen[0] ?? ""}
                    placeholder={t("agents.label.contact-choose-agent")}
                    options={candidates.map((one) => ({
                      value: one.agent,
                      label: t("agents.label.contact-candidate", {
                        name: one.name,
                        handle: one.handle,
                      }),
                    }))}
                    onValueChange={(next) => setPicks([next])}
                  />
                </Field>
              )}
            </>
          )
        ) : null}
        {adding || edit.mode === "update" ? (
          <>
            <Field label={t("agents.label.contact-label")}>
              <Input
                value={label}
                maxLength={100}
                onChange={(event) => setLabel(event.currentTarget.value)}
              />
            </Field>
            <Field label={t("agents.label.contact-note")}>
              <Textarea
                value={note}
                maxLength={500}
                rows={3}
                onChange={(event) => setNote(event.currentTarget.value)}
              />
            </Field>
          </>
        ) : null}
      </div>
    </Dialog>
  );
}
