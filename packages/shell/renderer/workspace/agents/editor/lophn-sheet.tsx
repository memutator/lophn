// Lophn Agent 단일 시트 편집기. Identity · Model · Instructions · Skills & MCP · Access 다섯 절을 한 장에 두고,
// `runtime: "custom"`(고립 문맥)은 맨 아래 Advanced 토글 하나로 접어 둔다.
import { t } from "@lophn/i18n";
import {
  Checkbox,
  Field,
  Input,
  SegmentedControl,
  Select,
} from "@lophn/ui/input";
import { Button } from "@lophn/ui/primitives";
import { useState } from "react";

import type { CleanUpMode } from "../../../../../protocol/base/follow-ups.ts";
import type { AgentWorkspace } from "../../../../../protocol/lophn-agent/agent-values.ts";
import type {
  McpServer,
  McpTrust,
} from "../../../../../protocol/lophn-agent/mcp-settings.ts";
import {
  PERMISSION_MODES,
  type PermissionMode,
} from "../../../../../protocol/lophn-agent/turn-values.ts";
import { workspaceOfLophn } from "../../../../../protocol/lophn-agent/workspaces.ts";
import { useBrowserProfiles } from "../../../browser/profiles.tsx";
import { actionIcons } from "../../../icons/mod.ts";
import { Avatar, type AvatarLook } from "../../../parts/avatar/avatar.tsx";
import type { SkillCatalog } from "../../../parts/skills/catalog.ts";
import { scopeLabel } from "../agent-card.tsx";
import { MEMORY_TOOL } from "../agent-glance.tsx";
import { DeleteAgentDialog } from "../delete-agent-dialog.tsx";
import { secretsOf } from "../mcp-secrets.ts";
import { MemoryEntries, type MemoryPort } from "../memory-entries.tsx";
import type { AgentDetail, AgentDraft, ModelsView } from "../source.ts";
import type { McpLogin, McpRow, McpSecret } from "../views.ts";
import styles from "./agent-editor.module.css";
import { DeployedSkills } from "./deployed-skills.tsx";
import {
  type AgentFacts,
  type FormProps,
  issuesOf,
  type Ready,
  withField,
} from "./editor-model.ts";
import { Group, Issues } from "./form-kit.tsx";
import type { InstructionsPort } from "./instructions-editor.tsx";
import { ModalityToggles } from "./modality-toggles.tsx";
import { ModelField, type ModelFieldSource } from "./model-field.tsx";
import {
  AvatarField,
  InstructionsBlock,
  McpList,
  SkillList,
} from "./parts.tsx";
import { ServerForm } from "./server-form.tsx";
import { ToolPicks } from "./tool-picks.tsx";

const DEFAULT_PROFILE_VALUE = "default";
const DEFAULT_MODE_VALUE = "default";

/** 정의 층 MCP server를 목록 줄로 바꾼다. 로그인 상태는 저장된 정의의 server에만 있다. */
export function ownServers(
  definition: AgentDraft,
  logins: Readonly<Record<string, McpLogin>>,
): McpRow[] {
  return (definition.mcp_servers ?? []).map((server) => {
    const login = logins[server.name];
    const secrets = secretsOf(server);
    return {
      name: server.name,
      detail:
        server.transport === "stdio"
          ? server.stdio.executable
          : server.http.url,
      layer: "agent",
      on: server.enabled,
      trust: server.trust ?? "untrusted",
      status:
        login === undefined
          ? null
          : login.state === "signed_in"
            ? "connected"
            : "needs-sign-in",
      ...(login === undefined ? {} : { login }),
      ...(secrets.length === 0 ? {} : { secrets }),
    };
  });
}

function instructionsHead(detail: AgentDetail, workspaceName: string): string {
  const file = detail.instructions?.file ?? "LOPHN.md";
  return t("agents.label.instructions-head-placed", {
    file,
    workspace: detail.instructions?.workspace ?? workspaceName,
  });
}

export interface LophnSheetProps extends FormProps {
  readonly facts: AgentFacts;
  readonly models: ModelsView | null;
  readonly source: ModelFieldSource;
  readonly workspace: string | null;
  readonly catalog: SkillCatalog;
  readonly copyOf: Ready["copyOf"];
  readonly shownAvatar: AvatarLook;
  readonly imageSrc: (image: string) => string;
  readonly onUpload: (file: File) => void;
  readonly onDelete: (cleanUp: CleanUpMode) => void;
  readonly workspaceInstructions: InstructionsPort;
  readonly memoryPort: MemoryPort | null;
  readonly onSignIn: (row: McpRow) => void;
  readonly onCancelSignIn: (row: McpRow) => void;
  readonly signingIn: readonly string[];
  readonly onSetSecret: (row: McpRow, secret: McpSecret) => void;
}

export function LophnSheet(props: LophnSheetProps) {
  const { detail, definition, facts, models, onChange } = props;
  const { fresh, lophn, custom } = facts;
  const [addServer, setAddServer] = useState(false);
  const [askingDelete, setAskingDelete] = useState(false);
  const hasAdvancedState =
    custom ||
    definition.modality !== undefined ||
    issuesOf(props.issues, "tools").length > 0 ||
    issuesOf(props.issues, "modality").length > 0 ||
    (custom && issuesOf(props.issues, "skills").length > 0);
  const [advancedOpen, setAdvancedOpen] = useState(hasAdvancedState);

  const issues = (name: Parameters<typeof issuesOf>[1]) =>
    issuesOf(props.issues, name);
  const set = (key: Parameters<typeof withField>[1], value: unknown) =>
    onChange(withField(definition, key, value));

  const avatar = definition.avatar ?? detail.effective.avatar.value;
  const name = definition.name ?? detail.effective.name.value;
  const scope =
    detail.assignment !== null && lophn
      ? workspaceOfLophn(detail.assignment)
      : definition.workspace;
  const here =
    detail.workspace.kind === "none" || detail.workspace.kind === "home"
      ? null
      : ({
          kind: detail.workspace.kind,
          id: detail.workspace.id,
        } as AgentWorkspace);

  const inherited = detail.inheritedModel;
  const layer = inherited?.source === "project" ? "project" : "global";
  const inheritLabel =
    inherited === null
      ? t("project-workspace.label.agent-editor-model-unset")
      : t("agents.label.model-inherit", {
          layer,
          model: inherited.value.model_name,
        });

  const skillsOff = definition.skills_off ?? [];
  const toggleSkillOff = (skillName: string, on: boolean) =>
    set(
      "skills_off",
      on
        ? skillsOff.filter((one) => one !== skillName)
        : [...new Set([...skillsOff, skillName])],
    );

  const skillPicks = definition.skills ?? [];
  const toggleSkillPick = (skillName: string, on: boolean) =>
    set(
      "skills",
      on
        ? [...new Set([...skillPicks, skillName])]
        : skillPicks.filter((one) => one !== skillName),
    );

  const agentId = detail.assignment ?? detail.draftId;
  const mcpOff = (definition.mcp_off ?? [])
    .filter((entry) => entry.original_tool === undefined)
    .map((entry) => entry.server_name);
  const own = ownServers(definition, detail.agentMcpLogins);

  const profiles = useBrowserProfiles();
  const pickedProfile = profiles.find(
    (one) => one.id === definition.browser_profile,
  );
  const deletedProfile =
    definition.browser_profile !== undefined && pickedProfile === undefined;

  const setIsolatedContext = (isolated: boolean) => {
    const next: Record<string, unknown> = { ...definition };
    if (isolated) {
      next.runtime = "custom";
      delete next.skills_off;
      setAdvancedOpen(true);
    } else {
      delete next.runtime;
      delete next.tools;
      delete next.skills;
    }
    onChange(next as unknown as AgentDraft);
  };

  return (
    <div className={styles.sheet} data-agent-sheet="lophn">
      {props.copyOf === undefined ? null : (
        <p className={styles.note} data-copy-of="">
          {t("agents.notice.copy-draft", { name: props.copyOf.name })}
        </p>
      )}

      {/* 1. Identity */}
      <section className={styles.sheetSection} data-section="identity">
        <h2 className={styles.sheetHeading}>{t("agents.heading.identity")}</h2>
        <div className={styles.form}>
          {lophn ? (
            <Group
              name="avatar"
              heading={t("project-workspace.heading.agent-editor-avatar")}
            >
              <Avatar look={props.shownAvatar} size="lg" />
            </Group>
          ) : (
            <>
              <AvatarField
                value={avatar}
                preview={props.shownAvatar}
                defaultExpanded={fresh}
                imageSrc={props.imageSrc}
                canUpload={!fresh}
                onChange={(next) => set("avatar", next)}
                onUpload={props.onUpload}
              />
              {props.copyOf?.imageDropped ? (
                <p className={styles.note} data-copy-image="">
                  {t("agents.notice.copy-image")}
                </p>
              ) : null}
              <Issues issues={issues("avatar")} />
            </>
          )}

          <div data-field="name">
            <Field label={t("project-workspace.label.agent-editor-name")}>
              <Input
                value={name}
                aria-invalid={issues("name").length > 0 || undefined}
                onChange={(event) => set("name", event.currentTarget.value)}
              />
            </Field>
            <Issues issues={issues("name")} />
          </div>

          {lophn ? (
            <p className={styles.note} data-fixed-handle="">
              {t("agents.notice.handle-fixed-lophn")}
            </p>
          ) : (
            <div data-field="handle">
              <Field
                label={t("agents.label.handle")}
                help={t("agents.notice.handle-help")}
              >
                <Input
                  value={definition.handle ?? ""}
                  readOnly={!fresh}
                  aria-invalid={issues("handle").length > 0 || undefined}
                  onChange={(event) =>
                    set(
                      "handle",
                      event.currentTarget.value === ""
                        ? undefined
                        : event.currentTarget.value,
                    )
                  }
                />
              </Field>
              <Issues issues={issues("handle")} />
            </div>
          )}

          <div data-field="workspace">
            <Field
              label={t("agents.label.workspace")}
              help={t("agents.notice.workspace-help")}
            >
              {fresh && here !== null ? (
                <SegmentedControl
                  size="sm"
                  label={t("agents.label.workspace")}
                  value={definition.workspace === undefined ? "global" : "here"}
                  options={[
                    {
                      value: "here",
                      label: scopeLabel(here, props.workspaceName),
                    },
                    { value: "global", label: scopeLabel(null, "") },
                  ]}
                  onValueChange={(choice) =>
                    set("workspace", choice === "here" ? here : undefined)
                  }
                />
              ) : (
                <Input
                  value={scopeLabel(scope, props.workspaceName, lophn)}
                  readOnly
                />
              )}
            </Field>
            <Issues issues={issues("workspace")} />
          </div>

          {lophn ? null : (
            <div data-field="description">
              <Field
                label={t("agents.label.description")}
                help={t("agents.notice.description-help")}
              >
                <Input
                  value={definition.description ?? ""}
                  aria-invalid={issues("description").length > 0 || undefined}
                  onChange={(event) =>
                    set(
                      "description",
                      event.currentTarget.value === ""
                        ? undefined
                        : event.currentTarget.value,
                    )
                  }
                />
              </Field>
              <Issues issues={issues("description")} />
            </div>
          )}
        </div>
      </section>

      {/* 2. Model */}
      <section className={styles.sheetSection} data-section="model">
        <h2 className={styles.sheetHeading}>
          {t("project-workspace.heading.agent-editor-model")}
        </h2>
        <div className={styles.group} data-field="model">
          <ModelField
            models={models}
            source={props.source}
            label={t("project-workspace.heading.agent-editor-model")}
            inheritLabel={inheritLabel}
            inherited={inherited?.value ?? null}
            value={definition.model ?? null}
            layer={
              definition.model === undefined
                ? (inherited?.source ?? null)
                : "agent"
            }
            overrideNote={t("agents.label.model-overrides", { layer })}
            onChange={(choice) =>
              onChange(withField(definition, "model", choice ?? undefined))
            }
          />
          <Issues issues={issues("model")} />
          <p className={styles.note}>
            {t("project-workspace.notice.agent-editor-model-help")}
          </p>
        </div>
      </section>

      {/* 3. Instructions */}
      <section className={styles.sheetSection} data-section="instructions">
        <h2 className={styles.sheetHeading}>
          {t("project-workspace.label.agent-editor-instructions")}
        </h2>
        <InstructionsBlock
          workspace={custom ? null : detail.instructions}
          head={instructionsHead(detail, props.workspaceName)}
          port={props.workspaceInstructions}
          note={
            custom
              ? t("agents.notice.custom-instructions")
              : detail.instructions?.editable === false
                ? t("agents.notice.instructions-app-none")
                : undefined
          }
          value={definition.body}
          help={
            custom
              ? t("agents.notice.instructions-help-custom")
              : detail.instructions === null
                ? t("agents.notice.instructions-help-lophn")
                : t("agents.notice.instructions-help")
          }
          issues={<Issues issues={issues("instructions")} />}
          onChange={(body) => onChange({ ...definition, body })}
        />
      </section>

      {/* 4. Skills & MCP */}
      <section className={styles.sheetSection} data-section="skills-mcp">
        <h2 className={styles.sheetHeading}>
          {t("agents.heading.skills-and-mcp")}
        </h2>
        <div className={styles.form}>
          {custom ? null : (
            <Group
              name="skills"
              heading={t("project-workspace.heading.agent-editor-skills")}
            >
              <SkillList
                workspace={props.workspace ?? undefined}
                items={detail.skills}
                offNames={skillsOff}
                lockOff
                onToggle={toggleSkillOff}
              />
              <p className={styles.note}>
                {t("agents.notice.skills-agent-only")}
              </p>
              <Issues issues={issues("skills")} />
            </Group>
          )}

          <Group
            name="deployed_skills"
            heading={t("agents.heading.deployed-skills")}
          >
            <DeployedSkills
              entries={definition.deployed_skills ?? []}
              catalog={props.catalog}
              onChange={(next) => set("deployed_skills", next)}
            />
            <p className={styles.note}>
              {t("agents.notice.deployed-skills-agent")}
            </p>
            <Issues issues={issues("deployed_skills")} />
          </Group>

          <Group
            name="mcp"
            heading={t("project-workspace.heading.agent-editor-mcp")}
          >
            <McpList
              items={[...detail.mcpServers, ...own]}
              offNames={mcpOff}
              lockOff
              onSignIn={props.onSignIn}
              onCancelSignIn={props.onCancelSignIn}
              signingIn={props.signingIn}
              onSetSecret={props.onSetSecret}
              canSetTrust={(row) => row.layer === "agent"}
              onSetTrust={(row, trust: McpTrust) => {
                if (row.layer !== "agent") return;
                set(
                  "mcp_servers",
                  (definition.mcp_servers ?? []).map((server) =>
                    server.name === row.name ? { ...server, trust } : server,
                  ),
                );
              }}
              onToggle={(serverName, on) => {
                if (own.some((row) => row.name === serverName)) {
                  set(
                    "mcp_servers",
                    (definition.mcp_servers ?? []).map((server) =>
                      server.name === serverName
                        ? { ...server, enabled: on }
                        : server,
                    ),
                  );
                  return;
                }
                const rest = (definition.mcp_off ?? []).filter(
                  (entry) =>
                    !(
                      entry.server_name === serverName &&
                      entry.original_tool === undefined
                    ),
                );
                set(
                  "mcp_off",
                  on ? rest : [...rest, { server_name: serverName }],
                );
              }}
            />
            {agentId === null ? null : addServer ? (
              <ServerForm
                scope={agentId}
                oauth
                taken={[...detail.mcpServers, ...own].map((row) => row.name)}
                onCancel={() => setAddServer(false)}
                onAdd={(server: McpServer) => {
                  set("mcp_servers", [
                    ...(definition.mcp_servers ?? []),
                    server,
                  ]);
                  setAddServer(false);
                }}
              />
            ) : (
              <div className={styles.rightEnd}>
                <Button
                  size="sm"
                  icon={actionIcons.add}
                  onClick={() => setAddServer(true)}
                >
                  {t("settings.button.add-server")}
                </Button>
              </div>
            )}
            <Issues issues={issues("mcp")} />
          </Group>

          {lophn ? null : (
            <Group name="memory" heading={t("agents.heading.memory")}>
              {detail.assignment === null ? (
                <p className={styles.note}>
                  {t("agents.notice.memory-agent-after-create")}
                </p>
              ) : detail.memory === null || props.memoryPort === null ? (
                <p className={styles.note} data-memory-unavailable="">
                  {t("agents.notice.memory-unavailable")}
                </p>
              ) : (
                <>
                  <MemoryEntries
                    head={t("agents.label.memory-head-agent")}
                    list={detail.memory}
                    empty={t("agents.empty.memory")}
                    port={props.memoryPort}
                  />
                  <p className={styles.note}>
                    {t("agents.notice.memory-agent")}
                  </p>
                </>
              )}
              {custom ? (
                <p className={styles.note} data-own="memory">
                  {t("agents.notice.custom-memory", {
                    picked: String(
                      (definition.tools ?? []).includes(MEMORY_TOOL),
                    ),
                  })}
                </p>
              ) : null}
            </Group>
          )}
        </div>
      </section>

      {/* 5. Access */}
      <section className={styles.sheetSection} data-section="access">
        <h2 className={styles.sheetHeading}>{t("agents.heading.access")}</h2>
        <div className={styles.form}>
          <Group
            name="permission_mode"
            heading={t("agents.heading.permission-mode")}
          >
            <Field
              label={t("agents.label.field-permission-mode")}
              help={t("agents.notice.permission-mode-help")}
            >
              <Select
                options={[
                  {
                    value: DEFAULT_MODE_VALUE,
                    label: t("agents.label.permission-mode-default"),
                  },
                  ...PERMISSION_MODES.map((mode) => ({
                    value: mode,
                    label: t(`agents.label.permission-mode-${mode}`),
                  })),
                ]}
                value={definition.permission_mode ?? DEFAULT_MODE_VALUE}
                onValueChange={(value) =>
                  set(
                    "permission_mode",
                    value === DEFAULT_MODE_VALUE
                      ? undefined
                      : (value as PermissionMode),
                  )
                }
              />
            </Field>
            <Issues issues={issues("permission_mode")} />
          </Group>

          <div data-field="browser_profile">
            <Field
              label={t("agents.label.browser-profile")}
              help={t("agents.notice.browser-profile-help")}
            >
              <Select
                options={[
                  {
                    value: DEFAULT_PROFILE_VALUE,
                    label: t("agents.label.browser-profile-default"),
                  },
                  ...profiles.map((one) => ({
                    value: one.id,
                    label: one.name,
                  })),
                ]}
                value={pickedProfile?.id ?? DEFAULT_PROFILE_VALUE}
                onValueChange={(value) =>
                  set(
                    "browser_profile",
                    value === DEFAULT_PROFILE_VALUE ? undefined : value,
                  )
                }
              />
            </Field>
            {deletedProfile ? (
              <p className={styles.note} data-profile-deleted="">
                {t("agents.notice.browser-profile-deleted")}
              </p>
            ) : null}
            <Issues issues={issues("browser_profile")} />
          </div>
        </div>
      </section>

      {/* 6. Advanced: Isolated context (`runtime: "custom"`) */}
      {lophn ? null : (
        <details
          className={styles.advanced}
          data-section="advanced"
          open={advancedOpen || custom}
          onToggle={(event) => setAdvancedOpen(event.currentTarget.open)}
        >
          <summary className={styles.advancedSummary}>
            {t("agents.heading.advanced")}
          </summary>
          <div className={styles.advancedBody}>
            <div data-field="runtime">
              <Checkbox
                size="sm"
                label={t("agents.label.isolated-context")}
                checked={custom}
                onCheckedChange={setIsolatedContext}
              />
              <Issues issues={issues("runtime")} />
            </div>

            {custom ? (
              <>
                <Group name="tools" heading={t("agents.heading.tools")}>
                  <ToolPicks
                    value={definition.tools ?? []}
                    onChange={(tools) => set("tools", tools)}
                  />
                  <p className={styles.note}>{t("agents.notice.tools-help")}</p>
                  <Issues issues={issues("tools")} entries={definition.tools} />
                </Group>

                <Group
                  name="skills"
                  heading={t("agents.heading.allowed-skills")}
                >
                  <SkillList
                    workspace={props.workspace ?? undefined}
                    items={detail.skills.map((row) => ({
                      ...row,
                      builtIn: false,
                    }))}
                    offNames={detail.skills
                      .map((row) => row.name)
                      .filter((skillName) => !skillPicks.includes(skillName))}
                    lockOff
                    onToggle={toggleSkillPick}
                  />
                  <p className={styles.note}>
                    {t("agents.notice.skills-custom-pick")}
                  </p>
                  <Issues issues={issues("skills")} />
                </Group>
              </>
            ) : null}

            {definition.modality !== undefined ||
            issues("modality").length > 0 ? (
              <Group name="modality" heading={t("agents.heading.modality")}>
                <ModalityToggles
                  definition={definition}
                  onChange={(modality) => set("modality", modality)}
                />
                <p className={styles.note}>
                  {t("agents.notice.modality-help")}
                </p>
                <Issues issues={issues("modality")} />
              </Group>
            ) : null}
          </div>
        </details>
      )}

      <p className={styles.note}>{t("agents.notice.stored-in-lophn")}</p>

      {!fresh && !lophn && detail.assignment !== null ? (
        <div className={styles.danger}>
          <Button
            icon={actionIcons.delete}
            onClick={() => setAskingDelete(true)}
          >
            {t("project-workspace.button.agent-editor-delete")}
          </Button>
          {askingDelete ? (
            <DeleteAgentDialog
              agentId={detail.assignment}
              name={name}
              onCancel={() => setAskingDelete(false)}
              onConfirm={(cleanUp) => {
                setAskingDelete(false);
                props.onDelete(cleanUp);
              }}
            />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
