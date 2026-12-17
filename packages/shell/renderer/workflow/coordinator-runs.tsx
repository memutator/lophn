// run을 펼쳤을 때만 지난 답변과 종료된 session을 읽는다. 지금 도는 turn은 session store를 따른다.

import { type MessageKey, t } from "@lophn/i18n";
import { Field, Select, type SelectOption, Textarea } from "@lophn/ui/input";
import { Button } from "@lophn/ui/primitives";
import { type ReactElement, useEffect, useMemo, useState } from "react";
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
  type OpenWorkflowRunDesk,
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
  return entry.state === "running"
    ? "running"
    : entry.state === "waiting"
      ? "human"
      : "idle";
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

type RunProps = {
  run: ListedCoordinatorRun;
  byId: ReadonlyMap<string, SessionEntry>;
  codingById: ReadonlyMap<string | null, CodingSession>;
  faceOf: FaceOf | undefined;
  onOpenSession: OpenWorkflowSession | null;
};

function runValue(value: unknown): string {
  return typeof value === "string" && value !== ""
    ? value
    : JSON.stringify(value);
}

function runDeskLabel(
  run: ListedCoordinatorRun,
  workflowName: string,
): string | undefined {
  const raw =
    Object.values(run.inputs).map(runValue).join(" · ") ||
    run.start_options?.text ||
    "";
  const singleLine = raw.replace(/\s+/g, " ").trim();
  if (singleLine === "") return undefined;
  const brief =
    singleLine.length > 28 ? `${singleLine.slice(0, 27)}…` : singleLine;
  return `${workflowName} · ${brief}`;
}

function RunDetail({ run, byId, codingById, faceOf, onOpenSession }: RunProps) {
  const { loaded, reload } = useCoreRead(coordinatorRuns, {
    project: run.project,
    workflow_id: run.workflow_id,
    session: run.session,
  });
  const [openError, setOpenError] = useState<{
    session: string;
    message: string;
  } | null>(null);
  const harnesses = useHarnesses();
  const activity =
    loaded.state === "ready" ? (loaded.value.runs[0]?.activity ?? []) : [];
  const client = useEventClient();
  useEffect(
    () =>
      client.subscribe({ types: ["TurnEnded"] }, (msg) => {
        if (msg.kind === "event" && msg.event.type === "TurnEnded") {
          const { session } = msg.event;
          if (
            session === run.session ||
            activity.some((item) => item.session === session)
          )
            reload();
        }
      }),
    [client, activity, reload, run.session],
  );
  const options = run.start_options;
  const rows = [
    ...(options
      ? [[t("workflow.coordinator.label"), options.coordinator]]
      : []),
    ...Object.entries(run.inputs).map(([key, value]) => [key, runValue(value)]),
    ...Object.entries(options?.runtimes ?? run.agent_runtimes ?? {}).map(
      ([agent, choice]) => [
        `${faceOf?.(agent)?.name ?? agent} · ${t("agents.label.runtime")}`,
        choice ?? t("workflow.coordinator.choose-runtime"),
      ],
    ),
    ...(options?.text
      ? [[t("workflow.coordinator.note-label"), options.text]]
      : []),
  ];
  return (
    <div className={listStyles.detail} data-coordinator-detail="">
      <strong>{t("workflow.heading.progress")}</strong>
      {loaded.state === "failed" ? (
        <Button size="sm" onClick={reload}>
          {t("workflow.button.refresh")}
        </Button>
      ) : null}
      <ol className={listStyles.list}>
        {activity.map((item) => {
          const root = item.session === run.session;
          const coding = codingById.get(item.session);
          const live = byId.get(item.session);
          const state = coding?.state ?? live?.state;
          const shown: RunShown = !item.open
            ? "ended"
            : state === "running"
              ? "running"
              : state === "waiting"
                ? "human"
                : (live?.failed ?? item.failed)
                  ? "blocked"
                  : "idle";
          const runtime = [
            item.harness && runtimeLabel(item.harness, harnesses),
            item.harness &&
              !item.in_tab &&
              t("agents.label.session-open-background"),
            item.launch?.key,
            formatHarnessModel(item.launch?.config),
          ]
            .filter(Boolean)
            .join(" · ");
          const face = faceOf?.(item.agent, item.harness);
          return (
            <li className={listStyles.rowWrap} key={item.session}>
              <button
                type="button"
                className={listStyles.row}
                disabled={onOpenSession === null}
                onClick={() => {
                  setOpenError(null);
                  void Promise.resolve(
                    onOpenSession?.(
                      item.session,
                      item.in_tab && item.open && item.harness
                        ? { harness: item.harness, terminal: coding?.terminal }
                        : undefined,
                      {
                        session: run.session,
                        label: runDeskLabel(run, run.workflow),
                      },
                    ),
                  ).then((message) => {
                    if (typeof message === "string" && message !== "") {
                      setOpenError({ session: item.session, message });
                    }
                  });
                }}
              >
                {face && <Avatar look={face.avatar} size="sm" />}
                <span className={listStyles.main}>
                  <span className={listStyles.meta}>
                    <StateMark shown={shown} />
                    <strong>
                      {root ? t("workflow.coordinator.label") : null}
                      {root ? " · " : ""}
                      {face?.name ??
                        (root ? options?.coordinator : undefined) ??
                        item.agent}
                    </strong>
                    {runtime}
                  </span>
                  {!root && item.title && (
                    <span className={listStyles.title}>{item.title}</span>
                  )}
                  {item.last_answer && (
                    <span className={listStyles.answer}>
                      {item.last_answer}
                    </span>
                  )}
                </span>
                <span className={listStyles.meta}>
                  {t("workflow.coordinator.open")}
                </span>
              </button>
              {openError?.session === item.session ? (
                <p className={listStyles.error} role="alert">
                  {openError.message}
                </p>
              ) : null}
            </li>
          );
        })}
      </ol>
      {rows.length > 0 && (
        <details className={listStyles.options} open>
          <summary>{t("workflow.label.run-options")}</summary>
          <dl>
            {rows.map(([key, value], i) => (
              <div key={i}>
                <dt>{key}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </details>
      )}
    </div>
  );
}

function RunRow(
  props: RunProps & {
    expanded: boolean;
    toggle: () => void;
    members: ReadonlyMap<string, readonly RunMember[]>;
  },
) {
  const { run, byId, codingById, expanded, toggle, members, faceOf } = props;
  const coding = codingById.get(run.session);
  const children = useMemo(
    () => descendantsOf(run.session, members),
    [run.session, members],
  );
  const working = children.filter((child) => child.state === "running");
  const root = byId.get(run.session);
  const shown: RunShown =
    working.length > 0 || coding?.state === "running"
      ? "running"
      : children.some((child) => child.state === "waiting") ||
          coding?.state === "waiting"
        ? "human"
        : run.coding_tab
          ? run.coding_tab.open
            ? "idle"
            : "ended"
          : shownOf(root);
  const summary =
    Object.values(run.inputs).map(runValue).join(" · ") ||
    run.start_options?.text;
  return (
    <li className={listStyles.rowWrap} data-coordinator-run={run.session}>
      <button
        type="button"
        className={listStyles.row}
        aria-expanded={expanded}
        onClick={toggle}
      >
        <span className={listStyles.main}>
          <span className={listStyles.title}>{summary || run.workflow}</span>
          <span className={listStyles.meta}>
            <StateMark shown={shown} />
            {working
              .map(
                (child) =>
                  child.agent && (faceOf?.(child.agent)?.name ?? child.agent),
              )
              .filter(Boolean)
              .join(", ")}
            <span>
              {t("workflow.label.started-at", { when: whenOf(run.started_at) })}
            </span>
          </span>
        </span>
        <span aria-hidden="true">{expanded ? "−" : "+"}</span>
      </button>
      {expanded && <RunDetail {...props} />}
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
  onStartRun,
}: {
  project: string;
  entry: WorkflowEntryView;
  callableAgents: readonly CallableAgentOptionView[];
  setWorkflowCoordinator: WorkspaceSource["setWorkflowCoordinator"];
  onRefresh: () => void;
  faceOf: FaceOf | undefined;
  onOpenSession: OpenWorkflowSession | null;
  onStartRun?: OpenWorkflowRunDesk | null;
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
  const [expanded, setExpanded] = useState<string | null>();
  const [newRun, setNewRun] = useState(false);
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
    if (!participants.has(agent.name)) return [];
    const chosen =
      runtimeChoices.get(agent.name) ??
      agent.default_harness_choice ??
      DEFAULT_HARNESS_CHOICE;
    if (launches.length < 2 && !runtimeChoices.has(agent.name)) return [];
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
        value: chosen,
        missing:
          chosen !== COORDINATOR_CHOOSES &&
          !launches.some((launch) => launch.key === chosen),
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
      const overrides = runtimeFields.map(
        ({ agent, value }) =>
          [agent.name, value === COORDINATOR_CHOOSES ? null : value] as const,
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
        setFailure(
          reply.error?.code === "invalid_input"
            ? "workflow.coordinator.runtime-missing"
            : startFailure(reply.error?.code),
        );
        return;
      }
      setText("");
      const started = (reply.value as { run: ListedCoordinatorRun }).run;
      setExpanded(started.session);
      setNewRun(false);
      runs.reload();
      onStartRun?.({
        session: started.session,
        workflowId: started.workflow_id,
        label: runDeskLabel(started, entry.name),
      });
    } catch {
      setFailure(startFailure());
    } finally {
      setBusy(false);
    }
  };

  const listed = runs.loaded.state === "ready" ? runs.loaded.value : [];
  const showForm = listed.length === 0 || newRun;
  const current = expanded === undefined ? listed[0]?.session : expanded;
  return (
    <>
      <div className={listStyles.toolbar}>
        <strong>
          {showForm ? t("workflow.label.new-run") : t("workflow.heading.runs")}
        </strong>
        {listed.length > 0 && (
          <Button size="sm" onClick={() => setNewRun(!showForm)}>
            {showForm
              ? t("workflow.heading.runs")
              : t("workflow.label.new-run")}
          </Button>
        )}
      </div>
      <div hidden={!showForm}>
        <section className={pageStyles.section} data-coordinator-start="">
          {canSetCoordinator ? (
            <Field label={t("workflow.coordinator.label")} error={saveError}>
              <Select
                value={saving ?? coordinator ?? ""}
                options={coordinatorOptions}
                placeholder={t("workflow.placeholder.input-select-agent")}
                disabled={
                  busy || saving !== null || callableAgents.length === 0
                }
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
          {runtimeFields.map(({ agent, options, value, missing }) => (
            <Field
              key={agent.name}
              error={
                missing ? t("workflow.coordinator.runtime-missing") : undefined
              }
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
            disabled={
              busy ||
              saving !== null ||
              !entry.startable ||
              runtimeFields.some((field) => field.missing)
            }
            onClick={() => void start()}
          >
            {t("workflow.coordinator.start")}
          </Button>
        </section>
      </div>
      <div hidden={showForm && listed.length > 0}>
        {runs.loaded.state === "failed" && (
          <Button size="sm" onClick={runs.reload}>
            {t("workflow.button.refresh")}
          </Button>
        )}
        <section className={pageStyles.section} data-coordinator-runs="">
          {runs.loaded.state !== "ready" ? null : listed.length === 0 ? (
            <p className={pageStyles.empty}>{t("workflow.empty.instances")}</p>
          ) : (
            <ul className={listStyles.list}>
              {listed.map((run) => (
                <RunRow
                  key={run.session}
                  run={run}
                  expanded={current === run.session}
                  toggle={() =>
                    setExpanded(current === run.session ? null : run.session)
                  }
                  byId={byId}
                  members={members}
                  codingById={codingById}
                  faceOf={faceOf}
                  onOpenSession={onOpenSession}
                />
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
