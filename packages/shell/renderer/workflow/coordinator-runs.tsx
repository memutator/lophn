// coordinator workflow의 시작 폼과 run 목록이다. run은 coordinator agent의 session 하나라 step·task 표가 없다: 줄마다 그 session의 상태와
// 그 아래 일하는 자식 session을 보이고, 대화는 탭으로 연다. 상태와 자식은 session store에서 읽는다(run 행은 "어느 session이 run인가"만 안다).
import { type ReactElement, useState } from "react";
import { Field, Textarea } from "@lophn/ui/input";
import { Button } from "@lophn/ui/primitives";
import { t } from "@lophn/i18n";

import {
  type CoordinatorRun,
  coordinatorRuns,
  coordinatorStart,
} from "../../../protocol/coordinator/mod.ts";
import {
  resolveInputDefaults,
  validateWorkflowInputs,
} from "../../../protocol/workflows/inputs.ts";
import { readRoute, useFollowedRead } from "../desktop/connection/core-read.ts";
import {
  useEventClient,
  useSessions,
} from "../desktop/connection/events/hooks.tsx";
import type { SessionEntry } from "../desktop/connection/events/sessions-store.ts";
import type {
  CallableAgentOptionView,
  WorkflowEntryView,
} from "../workspace/source.ts";
import { InputsForm } from "./inputs-form.tsx";
import { type FaceOf, type RunShown, whenOf } from "./model.ts";
import listStyles from "./coordinator-runs.module.css";
import { StateMark } from "./state-mark.tsx";
import pageStyles from "./workflow-page.module.css";

/** 끝난 session은 store에서 빠질 수 있다(창이 뜨기 전에 보관된 것). 없으면 끝난 것으로 본다. */
function shownOf(entry: SessionEntry | undefined): RunShown {
  if (entry === undefined || entry.archived || entry.ended !== null) {
    return "ended";
  }
  if (entry.failed === true) return "blocked";
  // 쉬는 coordinator는 사람의 다음 말을 기다린다.
  return entry.state === "running" ? "running" : "human";
}

/** run의 root 아래 열린 자손. spawn tree를 따라 내려간다. */
function descendantsOf(
  root: string,
  sessions: readonly SessionEntry[],
): SessionEntry[] {
  const found: SessionEntry[] = [];
  const seen = new Set([root]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const one of sessions) {
      if (
        one.spawnedBy !== null &&
        seen.has(one.spawnedBy) &&
        !seen.has(one.session)
      ) {
        seen.add(one.session);
        found.push(one);
        grew = true;
      }
    }
  }
  return found.filter((one) => !one.archived && one.ended === null);
}

function RunRow({
  run,
  sessions,
  faceOf,
  onOpenSession,
}: {
  run: CoordinatorRun;
  sessions: readonly SessionEntry[];
  faceOf: FaceOf | undefined;
  onOpenSession: ((session: string) => void) | null;
}) {
  const [open, setOpen] = useState(false);
  const root = sessions.find((one) => one.session === run.session);
  const children = descendantsOf(run.session, sessions);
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
            <StateMark shown={shownOf(root)} />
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
            <Button size="sm" onClick={() => onOpenSession(run.session)}>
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
  faceOf,
  onOpenSession,
}: {
  project: string;
  entry: WorkflowEntryView;
  callableAgents: readonly CallableAgentOptionView[];
  faceOf: FaceOf | undefined;
  onOpenSession: ((session: string) => void) | null;
}): ReactElement {
  const client = useEventClient();
  const { sessions } = useSessions();
  const declarations = entry.inputs ?? {};
  const [values, setValues] = useState<Readonly<Record<string, unknown>>>(() =>
    resolveInputDefaults(declarations),
  );
  const [errors, setErrors] = useState<Readonly<Record<string, string>>>({});
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const runs = useFollowedRead(
    async (core) => {
      if (entry.id === null) return { ok: true as const, value: [] };
      const read = await readRoute(core, coordinatorRuns, {
        project,
        workflow_id: entry.id,
      } as never);
      return read.ok ? { ok: true as const, value: read.value.runs } : read;
    },
    ["coordinator_runs"],
    `${project}\0${entry.id ?? entry.name}`,
  );
  const shown = resolveInputDefaults(declarations, values);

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
    const reply = await client.core.call({
      kind: coordinatorStart.kind,
      resource: coordinatorStart.resource,
      method: coordinatorStart.method,
      body: { workflow: entry.key, inputs: checked.value, text },
    });
    setBusy(false);
    if (!reply.ok) {
      setFailure(reply.error?.message ?? reply.error?.code ?? "internal");
      return;
    }
    setText("");
    runs.reload();
  };

  const listed = runs.loaded.state === "ready" ? runs.loaded.value : [];
  return (
    <>
      <section className={pageStyles.section} data-coordinator-start="">
        <InputsForm
          declarations={declarations}
          values={shown}
          errors={errors}
          callableAgents={callableAgents}
          disabled={busy || !entry.startable}
          onChange={(key, value) => setValues({ ...values, [key]: value })}
        />
        <Field label={t("workflow.coordinator.note-label")}>
          <Textarea
            rows={2}
            value={text}
            disabled={busy || !entry.startable}
            onChange={(event) => setText(event.target.value)}
          />
        </Field>
        <p className={pageStyles.empty}>
          {t("workflow.coordinator.note", { agent: entry.coordinator ?? "" })}
        </p>
        {failure === null ? null : (
          <p className={pageStyles.empty} data-coordinator-failure="">
            {t("workflow.coordinator.failed", { reason: failure })}
          </p>
        )}
        <Button
          variant="primary"
          disabled={busy || !entry.startable}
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
                sessions={sessions}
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
