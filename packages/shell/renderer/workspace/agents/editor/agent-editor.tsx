// agent 하나의 단일 시트 설정 화면. 두 종류(Lophn Agent · Coding Preset)로 또렷이 나뉘며,
// 5탭 미로와 빈 안내 줄 대신 실제로 동작하는 칸만 한 장에 보인다.
import type { MessageKey } from "@lophn/i18n";
import { t } from "@lophn/i18n";
import { ErrorState, Skeleton, useDelayedLoading } from "@lophn/ui/feedback";
import { SegmentedControl } from "@lophn/ui/input";
import { Toast } from "@lophn/ui/overlay";
import { Button } from "@lophn/ui/primitives";
import { type ReactElement, useEffect, useRef, useState } from "react";
import type { CleanUpMode } from "../../../../../protocol/base/follow-ups.ts";
import {
  harnessLaunchOf,
  isHarnessRuntime,
} from "../../../../../protocol/lophn-agent/agent-values.ts";
import {
  isLophn,
  workspaceOfLophn,
} from "../../../../../protocol/lophn-agent/workspaces.ts";
import { useCommands } from "../../../commands/react.tsx";
import { useFollowedRead } from "../../../desktop/connection/core-read.ts";
import { DEFAULT_CODING_PREFS } from "../../../desktop/settings/connections/prefs.ts";
import { actionIcons } from "../../../icons/mod.ts";
import { Avatar, type AvatarLook } from "../../../parts/avatar/avatar.tsx";
import { useHarnesses } from "../../../parts/harnesses/use-harnesses.tsx";
import { useSkillCatalog } from "../../../parts/skills/catalog.ts";
import { useOpenHandoffSession } from "../../../shell/cascade-delete-confirm.tsx";
import { codingFaceOf } from "../coding-vendor.ts";
import type { MemoryPort } from "../memory-entries.tsx";
import type { AgentDraft, AgentsSource, CodingChoices } from "../source.ts";
import type { Face } from "../tab-state.ts";
import { useAgentModels } from "../use-agent-models.ts";
import type { McpLogin, McpRow, McpSecret, McpStatus } from "../views.ts";
import styles from "./agent-editor.module.css";
import {
  CodingPresetSheet,
  orderedHarnessRuntimes,
} from "./coding-preset-sheet.tsx";
import { copyDefinition, copyHandle } from "./duplicate.ts";
import {
  type EditorKind,
  factsOf,
  isDirty,
  looseIssues,
  type Ready,
} from "./editor-model.ts";
import { Issues } from "./form-kit.tsx";
import { LophnSheet } from "./lophn-sheet.tsx";

/** editor가 source에서 쓰는 것. */
export type AgentEditorSource = Pick<
  AgentsSource,
  | "readAgent"
  | "newAgent"
  | "saveAgent"
  | "deleteAgent"
  | "uploadImage"
  | "imageSrc"
  | "models"
  | "refreshModels"
  | "setShown"
  | "userModels"
  | "saveModelInfo"
  | "removeModelInfo"
  | "signInMcp"
  | "cancelMcpSignIn"
  | "enterMcpSecret"
  | "readInstructions"
  | "writeInstructions"
  | "addMemory"
  | "updateMemory"
  | "removeMemory"
  | "harnessCatalog"
  | "refreshHarnessCatalog"
  | "codingChoices"
>;

interface AgentEditorProps {
  readonly source: AgentEditorSource;
  /** 화면을 연 자리의 열쇠("home", project나 앱 id). null이면 Settings다. */
  readonly workspace: string | null;
  /** 그 곳의 이름. */
  readonly workspaceName: string;
  /** 열 agent를 가리키는 값. 새 agent는 null이다. */
  readonly agent: string | null;
  /** 새 항목을 Coding Preset으로 바로 열지(agent가 null일 때). */
  readonly initialKind?: EditorKind;
  /** 새 agent를 이 agent의 복제로 연다(agent가 null일 때만). */
  readonly copyOf?: string | null;
  /** 복제 handle이 피할 handle(화면을 연 자리의 목록). 겹치면 저장이 그 칸에 거절을 단다. */
  readonly takenHandles?: readonly string[];
  /** 머리의 [Duplicate]. 저장된 agent에만 있다. */
  readonly onDuplicate?: () => void;
  /** [Cancel]로 editor를 떠난다. */
  readonly onDone: () => void;
  /** 지웠거나 열어 둔 agent가 이미 없어서 editor를 떠난다. 없으면 onDone이다. */
  readonly onGone?: () => void;
  /** 새 agent를 처음 저장했다. 이 editor는 그 agent로 이어진다. */
  readonly onSaved?: (assignment: string) => void;
  /** 탭을 떠났다 돌아온 editor가 이어 받을 저장하지 않은 편집. */
  readonly restore?: Ready | null;
  /** 편집 값이 바뀔 때마다 알린다. 부르는 쪽이 저장하지 않은 편집과 탭 줄의 얼굴을 쥔다. */
  readonly onState?: (state: {
    readonly ready: Ready;
    readonly dirty: boolean;
    readonly face: Face;
  }) => void;
}

type Loaded =
  | { readonly kind: "loading" }
  | { readonly kind: "failed" }
  | Ready;

interface Notice {
  readonly title: MessageKey;
  readonly body: MessageKey;
}

const DEFAULT_CHOICES: CodingChoices = {
  favorites: DEFAULT_CODING_PREFS.favorites,
  detected: [],
};

function memoryPortOf(source: AgentEditorSource, agent: string): MemoryPort {
  const target = { kind: "agent", agent } as const;
  return {
    add: (text) => source.addMemory(target, text),
    update: (entry, text) => source.updateMemory(target, entry, text),
    remove: (entry) => source.removeMemory(target, entry),
  };
}

function EditorLoading(): ReactElement {
  const shown = useDelayedLoading(true);
  return (
    <div className={styles.fill} data-agent-editor="loading">
      {shown ? <Skeleton shape="line" lines={6} /> : null}
    </div>
  );
}

export function AgentEditor(props: AgentEditorProps): ReactElement {
  const { source, workspace, agent } = props;
  const [state, setState] = useState<Loaded>(
    props.restore ?? { kind: "loading" },
  );
  const models = useAgentModels(source);
  const harnesses = useHarnesses();
  const choicesRead = useFollowedRead(
    () => source.codingChoices(),
    ["settings"],
    "",
  ).loaded;
  const codingChoices =
    choicesRead.state === "ready" ? choicesRead.value : DEFAULT_CHOICES;
  const openHandoff = useOpenHandoffSession();
  const [notice, setNotice] = useState<Notice | null>(null);
  const skillCatalog = useSkillCatalog();
  const [attempt, setAttempt] = useState(0);
  const [signingIn, setSigningIn] = useState<readonly string[]>([]);
  const restored = useRef(props.restore ?? null);

  useEffect(() => {
    if (restored.current !== null) {
      restored.current = null;
      return;
    }
    let live = true;
    setState({ kind: "loading" });
    const copyOf = agent === null ? (props.copyOf ?? null) : null;
    if (copyOf !== null) {
      void openCopy(copyOf).then((ready) => {
        if (!live) return;
        if (ready === null) setState({ kind: "failed" });
        else setState(ready);
      });
      return () => {
        live = false;
      };
    }
    const opened =
      agent === null
        ? source.newAgent(workspace)
        : source.readAgent(workspace, agent);
    void opened.then(async (result) => {
      if (!live) return;
      if (!result.ok) {
        if (agent !== null && result.message === "not_found") {
          (props.onGone ?? props.onDone)();
        } else setState({ kind: "failed" });
        return;
      }
      let initialDef = result.value.definition;
      if (agent === null && props.initialKind === "coding") {
        const pickedChoices = await source.codingChoices();
        const firstRuntime =
          orderedHarnessRuntimes(
            pickedChoices.ok ? pickedChoices.value : DEFAULT_CHOICES,
            "",
            harnesses,
          )[0] ?? "claude-code";
        initialDef = { ...initialDef, runtime: firstRuntime };
      }
      if (!live) return;
      setState({
        kind: "ready",
        detail: result.value,
        base: initialDef,
        definition: initialDef,
        issues: result.value.issues,
      });
    });
    return () => {
      live = false;
    };
  }, [source, workspace, agent, attempt]);

  async function openCopy(from: string): Promise<Ready | null> {
    const [fresh, original] = await Promise.all([
      source.newAgent(workspace),
      source.readAgent(workspace, from),
    ]);
    if (!fresh.ok || !original.ok) return null;
    const read = original.value;
    const name = read.definition.name ?? read.effective.name.value;
    const handle =
      read.card?.handle ??
      read.definition.handle ??
      (isLophn(from) ? "lophn" : name);
    const copied = copyDefinition(
      {
        definition: read.definition,
        id: from,
        scope: isLophn(from)
          ? workspaceOfLophn(from)
          : (read.definition.workspace ?? null),
        runtime: read.card?.runtime ?? read.definition.runtime,
      },
      {
        name: t("agents.label.copy-name", { name }),
        handle: copyHandle(handle, props.takenHandles ?? []),
        id: fresh.value.draftId ?? "",
      },
    );
    return {
      kind: "ready",
      detail: fresh.value,
      base: copied.definition,
      definition: copied.definition,
      issues: [],
      copyOf: { from, name, imageDropped: copied.imageDropped },
    };
  }

  const ready = state.kind === "ready" ? state : null;
  const dirty = ready !== null && isDirty(ready);
  const lastReport = useRef(props.onState);
  lastReport.current = props.onState;

  const shownName =
    ready === null
      ? ""
      : (ready.definition.name ?? ready.detail.effective.name.value);

  const resolveImageSrc = (image: string): string => {
    if (ready === null) return "";
    if (ready.detail.assignment !== null) {
      return source.imageSrc(workspace, ready.detail.assignment, image);
    }
    if (ready.copyOf?.from !== undefined) {
      return source.imageSrc(workspace, ready.copyOf.from, image);
    }
    return "";
  };

  const shownAvatar: AvatarLook | null = (() => {
    if (ready === null) return null;
    const avatar =
      ready.definition.avatar ?? ready.detail.effective.avatar.value;
    const runtime =
      harnessLaunchOf(ready.definition)?.harness ??
      ready.definition.runtime ??
      ready.detail.definition?.runtime;
    const hasExplicitAvatar = ready.definition.avatar !== undefined;
    const coding =
      ready.detail.assignment !== null
        ? avatar.kind === "character" && !hasExplicitAvatar
          ? codingFaceOf(ready.detail.assignment, runtime)
          : codingFaceOf(ready.detail.assignment)
        : !hasExplicitAvatar && isHarnessRuntime(runtime)
          ? codingFaceOf("", runtime)
          : undefined;
    if (coding !== undefined) return coding;
    return avatar.kind === "character"
      ? avatar
      : { kind: "image", src: resolveImageSrc(avatar.image) };
  })();

  useEffect(() => {
    if (ready === null || shownAvatar === null) return;
    const isPreset = isHarnessRuntime(ready.definition.runtime);
    const defaultHeading = isPreset
      ? t("agents.heading.new-coding-preset")
      : t("project-workspace.heading.agents-new-agent");
    lastReport.current?.({
      ready,
      dirty,
      face: {
        name:
          ready.detail.assignment === null && shownName.trim() === ""
            ? defaultHeading
            : shownName,
        avatar: shownAvatar,
      },
    });
  }, [ready, dirty, shownName, JSON.stringify(shownAvatar)]);

  const save = () => {
    if (ready === null) return;
    const { detail, definition } = ready;
    void source
      .saveAgent(workspace, {
        assignment: detail.assignment,
        draftId: detail.draftId,
        definition,
        hash: detail.hash,
        ...(detail.assignment === null &&
        ready.copyOf?.from !== undefined &&
        definition.avatar?.kind === "image"
          ? { copyAvatarFrom: ready.copyOf.from }
          : {}),
      })
      .then((result) => {
        if (result.ok) {
          setNotice(null);
          if (detail.assignment === null)
            props.onSaved?.(result.value.assignment);
          else setAttempt((count) => count + 1);
          return;
        }
        setState((current) =>
          current.kind === "ready"
            ? { ...current, issues: result.issues }
            : current,
        );
        setNotice(
          result.issues.length > 0
            ? null
            : result.message === "conflict"
              ? {
                  title: "agents.title.save-conflict",
                  body: "project-workspace.notice.agents-save-conflict",
                }
              : {
                  title: "agents.title.save-failed",
                  body: "project-workspace.notice.agents-save-failed",
                },
        );
      });
  };

  useCommands({ "agents.save": save }, { when: () => dirty });

  if (state.kind === "loading") return <EditorLoading />;
  if (state.kind === "failed") {
    return (
      <div className={styles.fill} data-agent-editor="failed">
        <ErrorState
          target={t("project-workspace.label.agents-target")}
          onRetry={() => setAttempt((count) => count + 1)}
        />
      </div>
    );
  }

  const { detail, definition } = state;
  const facts = factsOf(detail, definition);
  const { fresh, lophn, coding, harness } = facts;
  const editorKind: EditorKind = harness ? "coding" : "lophn";

  const edit = (next: AgentDraft) =>
    setState((current) =>
      current.kind === "ready" ? { ...current, definition: next } : current,
    );

  // Lophn Agent와 Coding Preset 사이를 전환할 때 상대 종류 전용 칸을 정리한다.
  const switchKind = (picked: string) => {
    const nextKind = picked as EditorKind;
    if (nextKind === editorKind) return;
    if (nextKind === "coding") {
      const firstRuntime =
        orderedHarnessRuntimes(codingChoices, "", harnesses)[0] ??
        "claude-code";
      const next: Record<string, unknown> = {
        ...definition,
        runtime: firstRuntime,
        body: "",
      };
      delete next.model;
      delete next.tools;
      delete next.skills;
      delete next.skills_off;
      delete next.mcp_off;
      delete next.mcp_servers;
      delete next.deployed_skills;
      delete next.permission_mode;
      delete next.browser_profile;
      delete next.modality;
      delete next.harness_choices;
      delete next.default_harness_choice;
      edit(next as unknown as AgentDraft);
    } else {
      const next: Record<string, unknown> = { ...definition };
      delete next.runtime;
      delete next.harness_config;
      delete next.harness_account;
      delete next.open;
      delete next.harness_choices;
      delete next.default_harness_choice;
      edit(next as unknown as AgentDraft);
    }
  };

  const remove = (cleanUp: CleanUpMode) => {
    if (detail.assignment === null || detail.hash === null) return;
    void source
      .deleteAgent(workspace ?? "", detail.assignment, detail.hash, cleanUp)
      .then((result) => {
        if (!result.ok) {
          setNotice({
            title: "agents.title.delete-failed",
            body: "project-workspace.notice.agents-delete-failed",
          });
          return;
        }
        (props.onGone ?? props.onDone)();
        openHandoff(result.value?.handoff_session);
      });
  };

  const patchLogin = (
    serverName: string,
    login: Pick<McpLogin, "state">,
    status: McpStatus,
  ) =>
    setState((current) => {
      if (current.kind !== "ready") return current;
      const own = current.detail.agentMcpLogins[serverName];
      return {
        ...current,
        detail: {
          ...current.detail,
          mcpServers: current.detail.mcpServers.map((row) =>
            row.name === serverName && row.login !== undefined
              ? {
                  ...row,
                  status,
                  login: { ...row.login, state: login.state, reason: null },
                }
              : row,
          ),
          agentMcpLogins:
            own === undefined
              ? current.detail.agentMcpLogins
              : {
                  ...current.detail.agentMcpLogins,
                  [serverName]: { ...own, state: login.state, reason: null },
                },
        },
      };
    });

  const signIn = (row: McpRow) => {
    const login = row.login;
    if (login === undefined || signingIn.includes(row.name)) return;
    setSigningIn((was) => [...was, row.name]);
    void source.signInMcp(row.name, login).then((result) => {
      setSigningIn((was) => was.filter((one) => one !== row.name));
      if (!result.ok) {
        setNotice({
          title: "agents.title.sign-in-failed",
          body: "agents.error.mcp-sign-in-failed",
        });
      }
      patchLogin(
        row.name,
        { state: result.ok ? "signed_in" : "none" },
        result.ok ? "connected" : "needs-sign-in",
      );
    });
  };

  const cancelSignIn = (row: McpRow) => {
    void source
      .cancelMcpSignIn(row.name, {
        workspace: row.login?.workspace ?? null,
        agent: row.login?.agent ?? null,
      })
      .then(() => {
        setSigningIn((was) => was.filter((one) => one !== row.name));
        patchLogin(row.name, { state: "none" }, "needs-sign-in");
      });
  };

  const setSecret = (row: McpRow, secret: McpSecret) => {
    void source.enterMcpSecret(secret.name, row.name);
  };

  const upload = (file: File) => {
    if (detail.assignment === null) return;
    void source
      .uploadImage(workspace, detail.assignment, file)
      .then((result) => {
        if (!result.ok) {
          setNotice({
            title: "agents.title.upload-failed",
            body: "project-workspace.notice.agents-upload-failed",
          });
          return;
        }
        setNotice(null);
        edit({
          ...definition,
          avatar: { kind: "image", image: result.value.image },
        });
      });
  };

  const titleFallback = harness
    ? t("agents.heading.new-coding-preset")
    : t("project-workspace.heading.agents-new-agent");
  const saveLabel = fresh
    ? harness
      ? t("agents.button.create-coding-preset")
      : t("agents.button.create-agent")
    : t("project-workspace.button.agent-editor-save");

  return (
    <div className={styles.frame} data-agent-editor="ready">
      <div className={styles.head}>
        <div className={styles.headRow}>
          <h1 className={styles.title}>
            {shownAvatar === null ? null : (
              <Avatar look={shownAvatar} size="md" />
            )}
            <span className={styles.titleText}>
              {fresh && shownName.trim() === "" ? titleFallback : shownName}
            </span>
            {lophn || coding ? (
              <span className={styles.chip}>{t("agents.label.built-in")}</span>
            ) : null}
          </h1>
          <div className={styles.formActions}>
            {fresh || props.onDuplicate === undefined ? null : (
              <Button
                icon={actionIcons.duplicate}
                onClick={props.onDuplicate}
                data-action="duplicate"
              >
                {t("agents.button.duplicate")}
              </Button>
            )}
            <Button onClick={props.onDone}>{t("common.button.cancel")}</Button>
            <Button
              variant="primary"
              icon={fresh ? actionIcons.create : actionIcons.save}
              onClick={save}
            >
              {saveLabel}
            </Button>
          </div>
        </div>
        {!lophn && !coding ? (
          <div className={styles.kindBar} data-editor-kind={editorKind}>
            <SegmentedControl
              size="sm"
              label={t("agents.label.kind")}
              value={editorKind}
              options={[
                { value: "lophn", label: t("agents.label.kind-lophn") },
                {
                  value: "coding",
                  label: t("agents.label.kind-coding-preset"),
                },
              ]}
              onValueChange={switchKind}
            />
          </div>
        ) : null}
        <Issues issues={looseIssues(state.issues)} />
      </div>

      <div className={styles.scroll}>
        <div className={styles.page}>
          {notice === null ? null : (
            <div className={styles.toastSlot}>
              <Toast
                tone="error"
                title={t(notice.title)}
                body={t(notice.body)}
                onClose={() => setNotice(null)}
              />
            </div>
          )}

          {editorKind === "coding" ? (
            <CodingPresetSheet
              detail={detail}
              definition={definition}
              issues={state.issues}
              workspaceName={props.workspaceName}
              onChange={edit}
              facts={facts}
              workspace={workspace}
              source={source}
              copyOf={state.copyOf}
              shownAvatar={
                shownAvatar ?? {
                  kind: "character",
                  shape: "square",
                  color: "sage",
                }
              }
              imageSrc={resolveImageSrc}
              onUpload={upload}
              onDelete={remove}
            />
          ) : (
            <LophnSheet
              detail={detail}
              definition={definition}
              issues={state.issues}
              workspaceName={props.workspaceName}
              onChange={edit}
              facts={facts}
              models={models}
              source={source}
              workspace={workspace}
              catalog={skillCatalog}
              copyOf={state.copyOf}
              shownAvatar={
                shownAvatar ?? {
                  kind: "character",
                  shape: "arch",
                  color: "sage",
                }
              }
              imageSrc={resolveImageSrc}
              onUpload={upload}
              onDelete={remove}
              workspaceInstructions={{
                read: () => source.readInstructions(workspace ?? ""),
                write: (text, hash) =>
                  source.writeInstructions(workspace ?? "", text, hash),
              }}
              memoryPort={
                detail.assignment === null
                  ? null
                  : memoryPortOf(source, detail.assignment)
              }
              onSignIn={signIn}
              onCancelSignIn={cancelSignIn}
              signingIn={signingIn}
              onSetSecret={setSecret}
            />
          )}
        </div>
      </div>
    </div>
  );
}
