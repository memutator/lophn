import { t } from "@lophn/i18n";
import { Button } from "@lophn/ui/primitives";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { appSkills } from "../../../../protocol/apps/declaration/read.ts";
import {
  type HarnessSkillSource,
  SKILL_DOCUMENT_MAX_BYTES,
  type SkillSource,
  skillDocumentRead,
  skillDocumentSave,
} from "../../../../protocol/lophn-agent/skill-settings.ts";
import { commandCall } from "../../command-call.ts";
import { readRoute } from "../../desktop/connection/core-read.ts";
import { useOptionalEventClient } from "../../desktop/connection/events/hooks.tsx";
import { useMachinesView } from "../../desktop/machines/context.tsx";
import { useMachineHub } from "../../desktop/machines/scope.tsx";
import { actionIcons } from "../../icons/mod.ts";
import styles from "./skills.module.css";

const MANIFEST = "SKILL.md";

export function SkillNameButton({
  children,
  expanded,
  disabled,
  onClick,
}: {
  readonly children: ReactNode;
  readonly expanded: boolean;
  readonly disabled?: boolean;
  readonly onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={styles.nameButton}
      aria-expanded={expanded}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

type Document = {
  files: readonly string[];
  text: string;
  revision: string | null;
};

type DocumentReply = { ok: true; value: Document } | { ok: false };
type ReadDocument = (file: string) => Promise<DocumentReply>;
type SaveDocument = (
  file: string,
  text: string,
  revision: string,
) => Promise<
  | { ok: true; revision: string }
  | { ok: false; code?: string; message?: string }
>;

function DocumentPanel({
  name,
  read,
  save,
  onEditingChange,
}: {
  readonly name: string;
  readonly read: ReadDocument;
  readonly save?: SaveDocument;
  readonly onEditingChange?: (editing: boolean) => void;
}) {
  const [file, setFile] = useState(MANIFEST);
  const [files, setFiles] = useState<readonly string[]>([MANIFEST]);
  const [loaded, setLoaded] = useState<DocumentReply | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [failure, setFailure] = useState<{
    code?: string;
    message?: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const editing = draft !== null;
  const input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (editing) input.current?.focus();
    onEditingChange?.(editing);
    return () => onEditingChange?.(false);
  }, [editing, onEditingChange]);

  useEffect(() => {
    let live = true;
    void read(file)
      .then((reply) => {
        if (!live) return;
        setLoaded(reply);
        if (reply.ok) setFiles(reply.value.files);
      })
      .catch(() => {
        if (live) setLoaded({ ok: false });
      });
    return () => {
      live = false;
    };
  }, [read, file, attempt]);

  const document = loaded?.ok ? loaded.value : null;
  const reload = () => {
    setLoaded(null);
    setDraft(null);
    setFailure(null);
    setAttempt((value) => value + 1);
  };
  const write = async () => {
    if (save === undefined || document?.revision == null || draft === null)
      return;
    setBusy(true);
    setFailure(null);
    try {
      const reply = await save(file, draft, document.revision);
      if (!reply.ok) {
        setFailure(reply);
        return;
      }
      setLoaded({
        ok: true,
        value: { ...document, text: draft, revision: reply.revision },
      });
      setDraft(null);
    } catch {
      setFailure({});
    } finally {
      setBusy(false);
    }
  };
  const overLimit =
    draft !== null &&
    new TextEncoder().encode(draft).length > SKILL_DOCUMENT_MAX_BYTES;
  return (
    <section className={styles.document} aria-label={name}>
      <header className={styles.documentHeader}>
        <label className={styles.filePicker}>
          <span>{t("agents.label.skill-file")}</span>
          <select
            value={file}
            disabled={draft !== null}
            onChange={(event) => {
              setLoaded(null);
              setFile(event.currentTarget.value);
            }}
          >
            {files.map((one) => (
              <option key={one}>{one}</option>
            ))}
          </select>
        </label>
        {document !== null &&
        draft === null &&
        save !== undefined &&
        document.revision !== null ? (
          <Button
            size="sm"
            icon={actionIcons.edit}
            onClick={() => setDraft(document.text)}
          >
            {t("agents.button.edit-skill")}
          </Button>
        ) : document?.revision === null ? (
          <span className={styles.status}>
            {t("agents.label.skill-read-only")}
          </span>
        ) : null}
      </header>
      {loaded === null ? (
        <p className={styles.status} role="status">
          {t("agents.note.skill-loading")}
        </p>
      ) : document === null ? (
        <div className={styles.documentActions}>
          <span role="status">{t("agents.error.skill-read")}</span>
          <Button size="sm" onClick={reload}>
            {t("common.button.reload")}
          </Button>
        </div>
      ) : draft === null ? (
        <pre className={styles.documentText}>{document.text}</pre>
      ) : (
        <>
          <textarea
            ref={input}
            className={styles.documentInput}
            aria-label={file}
            value={draft}
            readOnly={busy}
            spellCheck={false}
            onChange={(event) => setDraft(event.currentTarget.value)}
          />
          {overLimit || failure !== null ? (
            <p className={styles.status} role="alert">
              {overLimit
                ? t("agents.error.skill-size")
                : failure?.code === "conflict" || failure?.code === "not_found"
                  ? t("agents.error.skill-conflict")
                  : failure?.code === "invalid_input" && failure.message
                    ? failure.message
                    : t("agents.error.skill-save")}
            </p>
          ) : null}
          <div className={styles.documentActions}>
            {failure?.code === "conflict" || failure?.code === "not_found" ? (
              <Button size="sm" disabled={busy} onClick={reload}>
                {t("common.button.reload")}
              </Button>
            ) : null}
            <Button
              size="sm"
              disabled={busy}
              onClick={() => {
                setDraft(null);
                setFailure(null);
              }}
            >
              {t("common.button.cancel")}
            </Button>
            <Button
              size="sm"
              variant="primary"
              icon={actionIcons.save}
              disabled={busy || overLimit || draft === document.text}
              onClick={() => void write()}
            >
              {t("settings.button.save")}
            </Button>
          </div>
        </>
      )}
    </section>
  );
}

export function LocalSkillDocument({
  name,
  source,
  workspace,
  onEditingChange,
}: {
  readonly name: string;
  readonly source: SkillSource;
  readonly workspace?: string;
  readonly onEditingChange?: (editing: boolean) => void;
}) {
  const client = useOptionalEventClient();
  const read: ReadDocument = useCallback(
    async (file) => {
      const input = skillDocumentRead.input.safeParse({
        name,
        source,
        workspace,
        file,
      });
      return client === null || !input.success
        ? { ok: false }
        : readRoute(client.core, skillDocumentRead, input.data);
    },
    [client, name, source, workspace],
  );
  const save: SaveDocument = async (file, text, revision) => {
    const input = skillDocumentSave.input.safeParse({
      name,
      source,
      workspace,
      file,
      text,
    });
    if (client === null || !input.success) return { ok: false };
    const reply = await client.core.call(
      commandCall(skillDocumentSave, {
        input: input.data,
        compare: { revision },
        key: crypto.randomUUID(),
      }),
    );
    if (!reply.ok)
      return {
        ok: false,
        code: reply.error?.code,
        message: reply.error?.message,
      };
    const saved = skillDocumentSave.output.safeParse(reply.value);
    return saved.success
      ? { ok: true, revision: saved.data.revision }
      : { ok: false };
  };
  return (
    <DocumentPanel
      key={`${workspace ?? ""}/${source}/${name}`}
      name={name}
      read={read}
      save={save}
      onEditingChange={onEditingChange}
    />
  );
}

export function DeploymentSkillDocument({
  source,
}: {
  readonly source: HarnessSkillSource;
}) {
  return source.kind === "lophn" ? (
    <LocalSkillDocument name={source.skill} source="builtin" />
  ) : (
    <AppSkillDocument
      key={`${source.machine ?? ""}/${source.app}/${source.skill}`}
      app={source.app}
      machine={source.machine}
      name={source.skill}
    />
  );
}

function AppSkillDocument({
  app,
  machine,
  name,
}: {
  readonly app: Extract<HarnessSkillSource, { kind: "app" }>["app"];
  readonly machine?: Extract<HarnessSkillSource, { kind: "app" }>["machine"];
  readonly name: string;
}) {
  const client = useOptionalEventClient();
  const hub = useMachineHub();
  const machines = useMachinesView();
  const connected =
    machines?.machines.some(
      (item) => item.id === machine && item.status === "connected",
    ) === true;
  // The release is read once per opening, so both the manifest and companions show the same release.
  const bundle = useRef<ReadonlyMap<string, string> | null>(null);
  const read: ReadDocument = useCallback(
    async (file) => {
      if (client === null) return { ok: false };
      const load = async () => {
        const find = async (
          core: typeof client.core,
          input: {
            apps: (typeof app)[];
            remote?: {
              machine: NonNullable<typeof machine>;
              app: typeof app;
            }[];
          },
        ) => {
          const reply = await readRoute(core, appSkills, input);
          return reply.ok
            ? reply.value.skills.find((skill) => skill.name === name)
            : undefined;
        };
        const current =
          machine === undefined
            ? await find(client.core, { apps: [app] })
            : await (async () => {
                const peer =
                  hub === null || !connected
                    ? undefined
                    : await Promise.resolve()
                        .then(() =>
                          find(hub.get(machine).core, { apps: [app] }),
                        )
                        .catch(() => undefined);
                return (
                  peer ??
                  find(client.core, { apps: [], remote: [{ machine, app }] })
                );
              })();
        return current === undefined
          ? null
          : new Map([
              [MANIFEST, current.skill_md],
              ...current.files.map((one) => [one.name, one.text] as const),
            ]);
      };
      const files = bundle.current ?? (await load());
      if (files === null) return { ok: false };
      bundle.current = files;
      const text = files.get(file);
      return text === undefined
        ? { ok: false }
        : {
            ok: true,
            value: { text, files: [...files.keys()], revision: null },
          };
    },
    [client, hub, app, machine, name, connected],
  );
  return (
    <DocumentPanel
      key={`${machine ?? ""}/${app}/${name}`}
      name={name}
      read={read}
    />
  );
}
