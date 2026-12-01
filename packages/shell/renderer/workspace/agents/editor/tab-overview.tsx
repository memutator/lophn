// Overview 탭: editor의 첫 화면. 정의를 네 묶음(Who, Runs on, Sees, Works how)의 절로 한 장에 보이고, 절마다 오른쪽 끝
// [Edit]이 그 묶음의 탭을 연다. 값은 편집 중인 정의 그대로라 다른 탭에서 바꾼 것이 저장 전에도 여기 보인다.
// runtime이 자기 것을 쓰는 칸은 "Uses its own"으로 남긴다.

import { t } from "@lophn/i18n";
import { Button } from "@lophn/ui/primitives";
import type { ReactNode } from "react";

import type { Modality } from "../../../../../protocol/lophn-agent/agent-values.ts";
import { workspaceOfLophn } from "../../../../../protocol/lophn-agent/workspaces.ts";
import { ProfileMark } from "../../../browser/browser-chrome.tsx";
import { useBrowserProfiles } from "../../../browser/profiles.tsx";
import { actionIcons } from "../../../icons/mod.ts";
import { shortId } from "../../../desktop/connection/waiting/model.ts";
import { useMachinesView } from "../../../desktop/machines/context.tsx";
import { useHarnesses } from "../../../parts/harnesses/use-harnesses.tsx";
import { Avatar, type AvatarLook } from "../../../parts/avatar/avatar.tsx";
import { modalityLabel, scopeLabel } from "../agent-card.tsx";
import glance from "../agent-glance.module.css";
import {
  GlanceRow,
  MEMORY_TOOL,
  ModelName,
  RuntimeName,
  runtimeLabel,
} from "../agent-glance.tsx";
import { formatHarnessModel } from "../model-picker-data.ts";
import type { ModelsView } from "../source.ts";
import type { DeployableList } from "../views.ts";
import styles from "./agent-editor.module.css";
import type { AgentFacts, FormProps, Group, Ready } from "./editor-model.ts";
import { ownServers } from "./tab-sees.tsx";

const ALL_MODALITIES: readonly Modality[] = ["text", "image", "file"];

const GROUP_LABEL = {
  who: "agents.label.tab-who",
  runs: "agents.label.tab-runs",
  sees: "agents.label.tab-sees",
  works: "agents.label.tab-works",
} as const;

interface OverviewTabProps extends FormProps {
  readonly facts: AgentFacts;
  readonly face: AvatarLook | null;
  readonly name: string;
  readonly models: ModelsView | null;
  readonly deployable: DeployableList | null;
  readonly copyOf: Ready["copyOf"];
  readonly onEdit: (group: Group) => void;
}

/** 글의 첫 문장 줄. 빈 줄과 markdown 제목 줄은 건너뛰고, 제목뿐이면 첫 제목의 글이다. 없으면 null이다. */
const firstLine = (text: string): string | null => {
  const lines = text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
  return (
    lines.find((line) => !line.startsWith("#")) ??
    lines[0]?.replace(/^#+\s*/, "") ??
    null
  );
};

const list = (names: readonly string[]): string =>
  names.length === 0 ? t("agents.label.value-none") : names.join(", ");

function Section({
  group,
  onEdit,
  children,
}: {
  group: Group;
  onEdit: (group: Group) => void;
  children: ReactNode;
}) {
  const label = t(GROUP_LABEL[group]);
  return (
    <section className={styles.overviewSection} data-overview={group}>
      <div className={styles.overviewHead}>
        <h2 className={styles.overviewTitle}>{label}</h2>
        <Button
          size="sm"
          icon={actionIcons.edit}
          aria-label={t("agents.label.edit-group-named", { group: label })}
          onClick={() => onEdit(group)}
        >
          {t("agents.button.edit-group")}
        </Button>
      </div>
      {children}
    </section>
  );
}

/** 값 하나. 비었거나 runtime이 쓰지 않는 값은 흐린 글이다. */
const Muted = ({ children }: { children: ReactNode }) => (
  <span className={styles.muted}>{children}</span>
);

export function OverviewTab(props: OverviewTabProps) {
  const harnesses = useHarnesses();
  const machinesView = useMachinesView();
  const { detail, definition, facts, models, onEdit } = props;
  const { lophn, custom, harness } = facts;
  const own = (
    <Muted>
      {t("agents.label.value-own", {
        runtime: runtimeLabel(facts.runtime, harnesses),
      })}
    </Muted>
  );
  const none = <Muted>{t("agents.label.value-none")}</Muted>;
  const profiles = useBrowserProfiles();
  const browser = profiles.find((one) => one.id === definition.browser_profile);
  const scope =
    detail.assignment !== null && lophn
      ? workspaceOfLophn(detail.assignment)
      : (definition.workspace ?? null);

  // 지금 model: 이 agent가 고른 것이 아니면 위 층이 준 것이다.
  const model = definition.model ?? detail.inheritedModel?.value ?? null;
  const harnessModel = harness
    ? formatHarnessModel(definition.harness_config)
    : null;
  const layer =
    definition.model !== undefined
      ? "agent"
      : (detail.inheritedModel?.source ?? "global");
  const price = detail.card?.model?.price ?? null;

  const mcpOff = (definition.mcp_off ?? []).map((entry) => entry.server_name);
  // 이름이 같은 server는 아래 층(agent)이 덮으므로 이름 하나로 보인다.
  const mcpOn = [
    ...new Set([
      ...detail.mcpServers
        .filter((row) => row.on && !mcpOff.includes(row.name))
        .map((row) => row.name),
      ...ownServers(definition, {})
        .filter((row) => row.on)
        .map((row) => row.name),
    ]),
  ];
  const skillsOff = definition.skills_off ?? [];
  const skillsOn = custom
    ? (definition.skills ?? [])
    : detail.skills
        .filter(
          (row) => row.on && (row.builtIn || !skillsOff.includes(row.name)),
        )
        .map((row) => row.name);
  const instructions = firstLine(definition.body);
  const memoryLine =
    detail.memory === null
      ? null
      : firstLine(detail.memory.entries[0]?.text ?? "");
  // 앱은 이름으로 보인다. 앱이 없어졌으면 id로 보인다. 다른 컴퓨터의 앱이면 컴퓨터 이름을 붙인다.
  const deployed = (definition.deployed_skills ?? []).map((one) => {
    const matched = props.deployable?.find(
      (row) =>
        row.app === one.app && (row.machine ?? "") === (one.machine ?? ""),
    );
    const name =
      matched?.appName ??
      (one.machine === undefined
        ? props.deployable?.appNames?.get(one.app)
        : props.deployable?.appNames?.get(`${one.machine}/${one.app}`)) ??
      one.app;
    if (one.machine === undefined) return `${name}/${one.skill}`;
    const machineName =
      matched?.machineName ??
      machinesView?.machines.find((m) => m.id === one.machine)?.name ??
      shortId(one.machine);
    return `${name}/${one.skill} (${machineName})`;
  });

  return (
    <div className={styles.overview} data-agent-overview="">
      {props.copyOf === undefined ? null : (
        <p className={`${styles.note} ${styles.copyNote}`} data-copy-of="">
          {t("agents.notice.copy-draft", { name: props.copyOf.name })}
        </p>
      )}

      <Section group="who" onEdit={onEdit}>
        <div className={styles.overviewWho}>
          {props.face === null ? null : <Avatar look={props.face} size="lg" />}
          <div className={styles.overviewWhoText}>
            <span className={styles.overviewName}>
              {props.name === ""
                ? t("project-workspace.heading.agents-new-agent")
                : props.name}
              {lophn ? null : (
                <span className={styles.handle}>
                  {definition.handle === undefined
                    ? ""
                    : `@${definition.handle}`}
                </span>
              )}
            </span>
            {lophn ? (
              <span>
                {t("agents.label.lophn-role", {
                  workspace: scopeLabel(scope, props.workspaceName, true),
                })}
              </span>
            ) : definition.description === undefined ? (
              <Muted>{t("agents.label.no-role")}</Muted>
            ) : (
              <span>{definition.description}</span>
            )}
          </div>
        </div>
      </Section>

      <Section group="runs" onEdit={onEdit}>
        <dl className={`${glance.glance} ${styles.overviewRows}`}>
          <GlanceRow name="runtime" label={t("agents.label.field-runtime")}>
            <RuntimeName runtime={facts.runtime} />
          </GlanceRow>
          {harness ? (
            <GlanceRow name="open" label={t("agents.label.field-session-open")}>
              {(definition.open ?? (facts.coding ? "tab" : "background")) ===
              "tab"
                ? t("agents.label.session-open-tab")
                : t("agents.label.session-open-background")}
            </GlanceRow>
          ) : null}
          <GlanceRow name="model" label={t("agents.label.field-model")}>
            {harness ? (
              (harnessModel ?? own)
            ) : model === null ? (
              <Muted>{t("agents.label.no-model-chosen")}</Muted>
            ) : (
              <span className={styles.stack}>
                <span className={glance.withIcon}>
                  <ModelName choice={model} models={models} />
                  {layer === "agent" ? null : (
                    <Muted>{t("agents.label.model-layer", { layer })}</Muted>
                  )}
                </span>
                {price === null ||
                price.input === null ||
                price.output === null ? null : (
                  <Muted>
                    {t("agents.label.model-price", {
                      input: price.input,
                      output: price.output,
                    })}
                  </Muted>
                )}
              </span>
            )}
          </GlanceRow>
          <GlanceRow name="modality" label={t("agents.label.field-modality")}>
            {t("agents.label.card-modality", {
              input: (definition.modality?.input ?? ALL_MODALITIES)
                .map(modalityLabel)
                .join(", "),
              output: (definition.modality?.output ?? ALL_MODALITIES)
                .map(modalityLabel)
                .join(", "),
            })}
          </GlanceRow>
        </dl>
      </Section>

      <Section group="sees" onEdit={onEdit}>
        <dl className={`${glance.glance} ${styles.overviewRows}`}>
          <GlanceRow name="workspace" label={t("agents.label.field-workspace")}>
            {scopeLabel(scope, props.workspaceName, lophn)}
          </GlanceRow>
          <GlanceRow
            name="browser_profile"
            label={t("agents.label.field-browser-profile")}
          >
            {browser === undefined ? (
              <Muted>{t("agents.label.value-default-profile")}</Muted>
            ) : (
              <span className={glance.withIcon}>
                <ProfileMark profile={browser} />
                {browser.name}
              </span>
            )}
          </GlanceRow>
          <GlanceRow name="apps" label={t("agents.label.field-apps")}>
            {deployed.length === 0 ? none : deployed.join(", ")}
          </GlanceRow>
          <GlanceRow name="mcp" label={t("agents.label.field-mcp")}>
            {harness ? own : mcpOn.length === 0 ? none : list(mcpOn)}
          </GlanceRow>
          {custom || harness ? (
            <GlanceRow name="tools" label={t("agents.label.field-tools")}>
              {harness
                ? own
                : (definition.tools ?? []).length === 0
                  ? none
                  : list(definition.tools ?? [])}
            </GlanceRow>
          ) : null}
          <GlanceRow
            name="permission_mode"
            label={t("agents.label.field-permission-mode")}
          >
            {definition.permission_mode !== undefined ? (
              t(`agents.label.permission-mode-${definition.permission_mode}`)
            ) : (
              <Muted>{t("agents.label.permission-mode-default")}</Muted>
            )}
          </GlanceRow>
        </dl>
      </Section>

      <Section group="works" onEdit={onEdit}>
        <dl className={`${glance.glance} ${styles.overviewRows}`}>
          <GlanceRow
            name="instructions"
            label={t("agents.label.field-instructions")}
          >
            {instructions === null ? (
              none
            ) : (
              <span className={styles.clip}>{instructions}</span>
            )}
          </GlanceRow>
          <GlanceRow name="skills" label={t("agents.label.field-skills")}>
            {harness ? (
              own
            ) : skillsOn.length === 0 ? (
              none
            ) : (
              <span className={styles.clip}>
                {t("agents.label.skills-on", {
                  count: skillsOn.length,
                  names: skillsOn.join(", "),
                })}
              </span>
            )}
          </GlanceRow>
          <GlanceRow name="memory" label={t("agents.label.field-memory")}>
            {harness ? (
              own
            ) : lophn ? (
              t("agents.label.value-workspace-memory", {
                workspace:
                  detail.instructions?.workspace ?? props.workspaceName,
              })
            ) : custom && !(definition.tools ?? []).includes(MEMORY_TOOL) ? (
              <Muted>{t("agents.label.value-off")}</Muted>
            ) : detail.memory === null ? (
              <Muted>{t("agents.label.value-after-create")}</Muted>
            ) : memoryLine === null ? (
              <Muted>{t("agents.label.value-empty-memory")}</Muted>
            ) : (
              <span className={styles.clip}>{memoryLine}</span>
            )}
          </GlanceRow>
        </dl>
      </Section>
    </div>
  );
}
