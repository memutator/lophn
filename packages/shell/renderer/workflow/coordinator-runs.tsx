// coordinator workflow의 시작 폼과 run 목록이다. run은 coordinator agent의 session 하나라 step·task 표가 없다: 줄마다 그 session의 상태와
// 그 아래 일하는 자식 session을 보이고, 대화는 탭으로 연다. 상태와 자식은 session store에서 읽는다(run 행은 "어느 session이 run인가"만 안다).

import { type MessageKey, t } from "@lophn/i18n";
import { Field, Select, type SelectOption, Textarea } from "@lophn/ui/input";
import { Button } from "@lophn/ui/primitives";
import { type ReactElement, useMemo, useState } from "react";
import type { Id } from "../../../protocol/base/ids.ts";
import {
  type CodingSession,
  codingSessionsList,
} from "../../../protocol/coding-agent/relay.ts";
import {
  coordinatorRuns,
  coordinatorStart,
  type ListedCoordinatorRun,
} from "../../../protocol/coordinator/mod.ts";
import { DEFAULT_HARNESS_CHOICE } from "../../../protocol/lophn-agent/agent-values.ts";
import {
  resolveInputDefaults,
  validateWorkflowInputs,
  visibleWorkflowInputKeys,
  workflowAgentHandles,
} from "../../../protocol/workflows/inputs.ts";
import {
  readRoute,
  readsOf,
  useCoreRead,
  useFollowedRead,
} from "../desktop/connection/core-read.ts";
import {
  useEventClient,
  useSessions,
} from "../desktop/connection/events/hooks.tsx";
import type { SessionEntry } from "../desktop/connection/events/sessions-store.ts";
import { Avatar } from "../parts/avatar/avatar.tsx";
import { HarnessIcon } from "../parts/harnesses/harness-icon.tsx";
import { harnessOfRuntime } from "../parts/harnesses/harnesses.ts";
import { useHarnesses } from "../parts/harnesses/use-harnesses.tsx";
import { runtimeLabel } from "../workspace/agents/agent-glance.tsx";
import { formatHarnessModel } from "../workspace/agents/model-picker-data.ts";
import type {
  CallableAgentOptionView,
  WorkflowEntryView,
  WorkspaceSource,
} from "../workspace/source.ts";
import listStyles from "./coordinator-runs.module.css";
import { InputsForm } from "./inputs-form.tsx";
import {
  type FaceOf,
  type OpenWorkflowSession,
  type RunShown,
  whenOf,
} from "./model.ts";
import { StateMark } from "./state-mark.tsx";
import pageStyles from "./workflow-page.module.css";

const COORDINATOR_CHOOSES = ":coordinator";

/** 끝난 session은 store에서 빠질 수 있다(창이 뜨기 전에 보관된 것). 없으면 끝난 것으로 본다. */
function shownOf(entry: SessionEntry | undefined): RunShown {
  if (entry === undefined || entry.archived || entry.ended !== null) {
    return "ended";
  }
  if (entry.failed === true) return "blocked";
  // 쉬는 coordinator는 사람의 다음 말을 기다린다.
  return entry.state === "running" ? "running" : "human";
}

function startFailure(code?: string): MessageKey {
  switch (code) {
    case "not_found":
      return "workflow.coordinator.start-not-found";
    case "conflict":
      return "workflow.coordinator.start-conflict";
    case "unauthorized":
    case "forbidden":
      return "workflow.coordinator.start-forbidden";
    default:
      return "workflow.coordinator.start-failed";
  }
}

interface RunMember {
  readonly entry: SessionEntry;
  readonly index: number;
}

/** run의 root 아래 열린 자손을 session store 순서로 보인다. */
function descendantsOf(
  root: string,
  members: ReadonlyMap<string, readonly RunMember[]>,
): SessionEntry[] {
  const found: RunMember[] = [];
  const seen = new Set([root]);
  const pending = [root];
  for (const parent of pending) {
    for (const member of members.get(parent) ?? []) {
      const { entry } = member;
      if (seen.has(entry.session)) continue;
      seen.add(entry.session);
      pending.push(entry.session);
      if (!entry.archived && entry.ended === null) found.push(member);
    }
  }
  return found.sort((a, b) => a.index - b.index).map(({ entry }) => entry);
}

function RunRow({
  run,
  root,
  members,
  coding,
  faceOf,
  onOpenSession,
}: {
  run: ListedCoordinatorRun;
  root: SessionEntry | undefined;
  members: ReadonlyMap<string, readonly RunMember[]>;
  coding: CodingSession | undefined;
  faceOf: FaceOf | undefined;
  onOpenSession: OpenWorkflowSession | null;
}) {
  const [open, setOpen] = useState(false);
  const shown: RunShown =
    run.coding_tab === undefined
      ? shownOf(root)
      : !run.coding_tab.open
        ? "ended"
        : coding?.state === "running"
          ? "running"
          : "human";
  const codingTab =
    run.coding_tab?.open === true
      ? { harness: run.coding_tab.harness, terminal: coding?.terminal }
      : undefined;
  const children = useMemo(
    () => descendantsOf(run.session, members),
    [run.session, members],
  );
  const summary = Object.entries(run.inputs)
    .filter(([, value]) => typeof value !== "object" || Array.isArray(value))
    .map(([key, value]) => `${key}: ${String(value)}`)
    .join(" · ");
  return (
    <li className={listStyles.rowWrap} data-coordinator-run={run.session}>
      <button
        type="button"
        className={listStyles.row}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span className={listStyles.main}>
          <span className={listStyles.title}>
            {summary === "" ? run.workflow : summary}
          </span>
          <span className={listStyles.meta}>
            <StateMark shown={shown} />
            <span>
              {t("workflow.label.started-at", {
                when: whenOf(run.started_at),
              })}
            </span>
            {children.length === 0 ? null : (
              <span>
                {t("workflow.coordinator.children", {
                  count: children.length,
                })}
              </span>
            )}
          </span>
        </span>
      </button>
      {open ? (
        <div className={listStyles.detail} data-coordinator-detail="">
          {onOpenSession === null ? null : (
            <Button
              size="sm"
              onClick={() => onOpenSession(run.session, codingTab)}
            >
              {t("workflow.coordinator.open")}
            </Button>
          )}
          {children.length === 0 ? null : (
            <ul className={listStyles.list}>
              {children.map((child) => (
                <li key={child.session} className={listStyles.rowWrap}>
                  <button
                    type="button"
                    className={listStyles.row}
                    data-coordinator-child={child.session}
                    disabled={onOpenSession === null}
                    onClick={() => onOpenSession?.(child.session)}
                  >
                    <span className={listStyles.main}>
                      <span className={listStyles.title}>
                        {(child.agent === null
                          ? undefined
                          : faceOf?.(child.agent)?.name) ?? child.session}
                      </span>
                      <span className={listStyles.meta}>
                        <StateMark shown={shownOf(child)} />
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </li>
  );
}

export function CoordinatorRuns({
  project,
  entry,
  callableAgents,
  setWorkflowCoordinator,
  onRefresh,
  faceOf,
  onOpenSession,
}: {
  project: string;
  entry: WorkflowEntryView;
  callableAgents: readonly CallableAgentOptionView[];
  setWorkflowCoordinator: WorkspaceSource["setWorkflowCoordinator"];
  onRefresh: () => void;
  faceOf: FaceOf | undefined;
  onOpenSession: OpenWorkflowSession | null;
}): ReactElement {
  const client = useEventClient();
  const harnesses = useHarnesses();
  const { sessions } = useSessions();
  const { loaded: coding } = useCoreRead(codingSessionsList, {
    project: project as Id<"prj">,
  });
  const { byId, members } = useMemo(() => {
    const byId = new Map<string, SessionEntry>();
    const members = new Map<string, RunMember[]>();
    for (const [index, entry] of sessions.entries()) {
      byId.set(entry.session, entry);
      if (entry.spawnedBy === null) continue;
      const member = { entry, index };
      const siblings = members.get(entry.spawnedBy);
      if (siblings === undefined) members.set(entry.spawnedBy, [member]);
      else siblings.push(member);
    }
    return { byId, members };
  }, [sessions]);
  const codingById = useMemo(
    () =>
      new Map(
        coding.state === "ready"
          ? coding.value.sessions.map(
              (entry) => [entry.session, entry] as const,
            )
          : [],
      ),
    [coding],
  );
  const declarations = entry.inputs ?? {};
  const [values, setValues] = useState<Readonly<Record<string, unknown>>>(() =>
    resolveInputDefaults(declarations),
  );
  const [runtimeChoices, setRuntimeChoices] = useState<
    ReadonlyMap<string, string>
  >(() => new Map());
  const [errors, setErrors] = useState<Readonly<Record<string, string>>>({});
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<MessageKey | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string>();
  const [saved, setSaved] = useState<{
    entry: WorkflowEntryView;
    coordinator: string;
  }>();
  const runs = useFollowedRead(
    async (core) => {
      if (entry.id === null) return { ok: true as const, value: [] };
      const read = await readRoute(core, coordinatorRuns, {
        project,
        workflow_id: entry.id,
      } as never);
      return read.ok ? { ok: true as const, value: read.value.runs } : read;
    },
    readsOf(coordinatorRuns, { project, workflow_id: entry.id }),
    `${project}\0${entry.id ?? entry.name}`,
  );
  const shown = resolveInputDefaults(declarations, values);
  const visible = visibleWorkflowInputKeys(declarations, shown);
  const participants = workflowAgentHandles(
    entry.agents,
    declarations,
    Object.fromEntries([...visible].map((key) => [key, shown[key]])),
  );
  const runtimeFields = callableAgents.flatMap((agent) => {
    const launches = agent.harness_launches ?? [];
    if (launches.length < 2 || !participants.has(agent.name)) return [];
    const chosen = runtimeChoices.get(agent.name);
    const options = launches.map(
      (launch): SelectOption => ({
        value: launch.key,
        label: [
          launch.key === DEFAULT_HARNESS_CHOICE
            ? t("agents.label.primary-harness-choice")
            : launch.key,
          runtimeLabel(launch.harness, harnesses),
          formatHarnessModel(launch.config),
        ]
          .filter(Boolean)
          .join(" · "),
        leading: (
          <HarnessIcon
            harness={harnessOfRuntime(harnesses, launch.harness)}
            list={harnesses}
          />
        ),
      }),
    );
    return [
      {
        agent,
        options: [
          {
            value: COORDINATOR_CHOOSES,
            label: t("workflow.coordinator.choose-runtime"),
          },
          ...options,
        ],
        value:
          chosen !== undefined &&
          launches.some((launch) => launch.key === chosen)
            ? chosen
            : COORDINATOR_CHOOSES,
      },
    ];
  });
  const coordinator =
    saved?.entry === entry ? saved.coordinator : entry.coordinator;
  const coordinatorOptions: SelectOption[] = callableAgents.map((agent) => {
    const face = faceOf?.(agent.name);
    return {
      value: agent.name,
      label:
        agent.label === undefined || agent.label === agent.name
          ? agent.name
          : `${agent.label} (${agent.name})`,
      leading:
        face === undefined ? undefined : (
          <Avatar look={face.avatar} size="sm" />
        ),
    };
  });
  if (
    coordinator !== null &&
    !coordinatorOptions.some((option) => option.value === coordinator)
  ) {
    coordinatorOptions.unshift({
      value: coordinator,
      label: coordinator,
      disabled: true,
    });
  }
  const reason = entry.problem?.reason;
  const canSetCoordinator =
    setWorkflowCoordinator !== undefined &&
    (entry.startable ||
      reason === "no_coordinator" ||
      reason === "no_playbook");

  const saveCoordinator = async (next: string) => {
    if (
      entry.id === null ||
      setWorkflowCoordinator === undefined ||
      next === coordinator
    )
      return;
    setSaving(next);
    setSaveError(undefined);
    try {
      const reply = await setWorkflowCoordinator({
        project,
        workflow: entry.id,
        coordinator: next,
      });
      if (reply.ok) {
        setSaved({ entry, coordinator: reply.value.coordinator });
        setFailure(null);
        onRefresh();
      } else {
        setSaveError(t("workflow.coordinator.save-unavailable"));
      }
    } catch {
      setSaveError(t("workflow.coordinator.save-unavailable"));
    } finally {
      setSaving(null);
    }
  };

  const start = async () => {
    const checked = validateWorkflowInputs(declarations, shown, {
      callableAgents: new Set(callableAgents.map((agent) => agent.name)),
    });
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }
    setErrors({});
    setBusy(true);
    setFailure(null);
    try {
      const overrides = runtimeFields.flatMap(({ agent, value }) =>
        value === COORDINATOR_CHOOSES ? [] : [[agent.name, value] as const],
      );
      const reply = await client.core.call({
        kind: coordinatorStart.kind,
        resource: coordinatorStart.resource,
        method: coordinatorStart.method,
        body: {
          workflow: entry.key,
          inputs: checked.value,
          ...(overrides.length === 0
            ? {}
            : { agent_runtimes: Object.fromEntries(overrides) }),
          text,
        },
      });
      if (!reply.ok) {
        setFailure(startFailure(reply.error?.code));
        return;
      }
      setText("");
      runs.reload();
    } catch {
      setFailure(startFailure());
    } finally {
      setBusy(false);
    }
  };

  const listed = runs.loaded.state === "ready" ? runs.loaded.value : [];
  return (
    <>
      <section className={pageStyles.section} data-coordinator-start="">
        {canSetCoordinator ? (
          <Field label={t("workflow.coordinator.label")} error={saveError}>
            <Select
              value={saving ?? coordinator ?? ""}
              options={coordinatorOptions}
              placeholder={t("workflow.placeholder.input-select-agent")}
              disabled={busy || saving !== null || callableAgents.length === 0}
              onValueChange={(next) => void saveCoordinator(next)}
            />
          </Field>
        ) : null}
        <InputsForm
          declarations={declarations}
          values={shown}
          errors={errors}
          callableAgents={callableAgents}
          disabled={busy || !entry.startable}
          onChange={(key, value) => setValues({ ...values, [key]: value })}
        />
        {runtimeFields.map(({ agent, options, value }) => (
          <Field
            key={agent.name}
            label={`${agent.label ?? agent.name} · ${t("agents.label.runtime")}`}
          >
            <Select
              value={value}
              options={options}
              disabled={busy || !entry.startable}
              onValueChange={(next) =>
                setRuntimeChoices((current) =>
                  new Map(current).set(agent.name, next),
                )
              }
            />
          </Field>
        ))}
        <Field label={t("workflow.coordinator.note-label")}>
          <Textarea
            rows={2}
            value={text}
            disabled={busy || !entry.startable}
            onChange={(event) => setText(event.target.value)}
          />
        </Field>
        {coordinator === null ? null : (
          <p className={pageStyles.empty}>
            {t("workflow.coordinator.note", { agent: coordinator })}
          </p>
        )}
        {failure === null ? null : (
          <p className={pageStyles.empty} data-coordinator-failure="">
            {t(failure)}
          </p>
        )}
        <Button
          variant="primary"
          disabled={busy || saving !== null || !entry.startable}
          onClick={() => void start()}
        >
          {t("workflow.coordinator.start")}
        </Button>
      </section>
      <section className={pageStyles.section} data-coordinator-runs="">
        {listed.length === 0 ? (
          <p className={pageStyles.empty}>{t("workflow.empty.instances")}</p>
        ) : (
          <ul className={listStyles.list}>
            {listed.map((run) => (
              <RunRow
                key={run.session}
                run={run}
                root={byId.get(run.session)}
                members={members}
                coding={codingById.get(run.session)}
                faceOf={faceOf}
                onOpenSession={onOpenSession}
              />
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
