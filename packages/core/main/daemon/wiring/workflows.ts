import { createIdSource, err, ok, type Result } from "../../../../base/mod.ts";
import {
  type ToolGateResult,
  toolGateCheck,
} from "../../../../protocol/approvals/mod.ts";
import { type Id, parseActor } from "../../../../protocol/base/mod.ts";
import { a2aResult } from "../../../../protocol/lophn-agent/call-result.ts";
import {
  agentCards,
  isCodingBuiltin,
  isHarnessRuntime,
  lophnIdOf,
  messageBody,
  receivedMessageList,
  stopTurn,
  type TurnOutcome,
  turnList,
  turnRead,
  workspaceSessionOpen,
  workspaceSessionRead,
} from "../../../../protocol/lophn-agent/mod.ts";
import type {
  AuthenticatedContext,
  Input,
  Output,
} from "../../../../protocol/server/mod.ts";
import {
  type HandoffPlan,
  type LineBy,
  type StartedBy,
  WORKFLOW_TEXT_MAX_BYTES,
  type WorkflowSoftOutput,
  type WorkflowTitleRequest,
  workflowCheck,
  workflowCheckpointUpsert,
  workflowDelete,
  workflowEdit,
  workflowExport,
  workflowFolder,
  workflowImport,
  workflowInstanceApply,
  workflowInstanceCreate,
  workflowInstanceRead,
  workflowInstanceRename,
  workflowInstanceSetAiTitle,
  workflowList,
  workflowOpenEditor,
  workflowOverrideCode,
  workflowRename,
  workflowResume,
  workflowRetry,
  workflowRun,
  workflowSave,
  workflowSetDefaults,
  workflowStart,
  workflowStop,
  workflowTitleRequestTake,
} from "../../../../protocol/workflows/mod.ts";
import {
  defaultModeSetting,
  workflowModesSetting,
} from "../../../approvals/mod.ts";
import {
  type BodyPrepare,
  prepareBytes,
} from "../../../lophn-agent/session/message-body.ts";
import { hasUnstartedSessionMessages } from "../../../lophn-agent/session/message-commands.ts";
import { loadSession } from "../../../lophn-agent/session/model.ts";
import { ledgerSnapshot } from "../../../lophn-agent/session/rewind/files.ts";
import { countActiveWaits } from "../../../lophn-agent/waits/mod.ts";
import { workspaceDepsOf } from "../../../lophn-agent/workspaces/mod.ts";
import {
  AGENT_CALL_SETTLED_TOPIC,
  type AgentCallSettledNotice,
  callsWorkflowAdopt,
  countOpenOutgoingCalls,
  remoteWorkspaceOf,
  WORKFLOW_CALL_SETTLED_TOPIC,
  type WorkflowCallSettledNotice,
} from "../../../router/mod.ts";
import { turnOfCredential } from "../../../server/identity/model.ts";
import type { MemoryHandler } from "../../../server/mod.ts";
import {
  type CommandEnvelope,
  type KnownSecretMatch,
  type Writer,
  withAfterCommit,
} from "../../../storage/ledger/mod.ts";
import {
  type AgentCallsSettledEvent,
  type AgentPrimitivePorts,
  type AgentTurnEndedEvent,
  type AgentTurnStartedEvent,
  captureWorkflowFilesSnapshot,
  captureWorkflowSnapshot,
  createWorkflowService,
  loadCheckpoints,
  loadChildInstances,
  mapTurnOutcomeToReason,
  readSnapshotFiles,
  readWorkflowFolderFiles,
  redactCheckpointPayload,
  remoteHandOf,
  runningInstances,
  sessionTasksOf,
  type WorkflowFlows,
  type WorkflowOutcome,
  type WorkflowRemote,
  type WorkflowRunApprover,
  type WorkflowSnapshots,
  workflowsNoHarnessKindSteps,
  workflowYamlToFlowStep,
} from "../../../workflows/mod.ts";
import { redactJsonValues } from "../../../workflows/plan.ts";
import type { WorkflowAgents } from "../../../workflows/ports.ts";
import { checkFlowFiles, checkWorkflow } from "../../flow-host/check.ts";
import { createProductRedactor, type WiringFactory } from "./context.ts";
import { prepareTexts } from "./router.ts";
import { turnAnswer } from "./turn-answer.ts";
import { workflowModesByIdStep } from "./workflow-modes-step.ts";
import {
  createWorkflowDefinitions,
  createWorkflowFiles,
  removeWorkflowFromLayouts,
  withWorkflowDirectory,
  workflowDefinitionIdsStep,
  workflowLayoutIdsStep,
  workflowLedgerIdsStep,
} from "./workflows-files.ts";

// workflow service가 상태를 읽고 쓰고 turn을 멈추는 core 안 machine 자격이다. step 메시지 본문 blob은 command를 부른
// 자격의 이름으로 준비돼 있어야 받는 session 기록이 읽는다(agent-call.md). 기동 때 ledger에 기록한다.
const WORKFLOWS_PRINCIPAL = "machine:workflows";
const WORKFLOWS_CONTEXT: AuthenticatedContext = {
  principal: WORKFLOWS_PRINCIPAL,
  actor: "machine",
  scope: {
    operations: [
      workflowInstanceCreate.name,
      workflowInstanceApply.name,
      workflowCheckpointUpsert.name,
      workflowInstanceRead.name,
      agentCards.name,
      callsWorkflowAdopt.name,
      receivedMessageList.name,
      messageBody.name,
      turnRead.name,
      turnList.name,
      stopTurn.name,
      workspaceSessionRead.name,
    ],
    targets: {},
  },
  conditions: {},
  credential_ref: WORKFLOWS_PRINCIPAL,
};

const SOURCE = {
  concern: "workflows",
  revision: "1",
  scope: "step-text",
};

const route = (r: { resource: string; method: string }) =>
  `${r.resource}/${r.method}`;

// 시작 입력(text·inputs), report·task 더하기·retried·escalated의 글, step_stalled 오류 글, report의 refs/data,
// checkpoint의 output/error, step 메시지 본문을 재귀 fail-closed redaction한다.
// 줄의 글과 inputs_json·checkpoint에도 원문 secret이 남지 않게 같은 redactor를 지난다.
export function withStepText(
  writer: Writer,
  deps: {
    relay(): BodyPrepare | undefined;
    known(): KnownSecretMatch | undefined;
  },
): Writer {
  async function prepare(
    ctx: AuthenticatedContext,
    envelope: CommandEnvelope,
  ): Promise<Result<CommandEnvelope>> {
    // `lophn result`가 적는 산출물 경로와 구조화 값은 AI가 쓴 글이라 ledger에 닿기 전에 같은 redactor를 지난다.
    if (envelope.command === a2aResult.name) {
      const raw = envelope.input as Input<typeof a2aResult>;
      const redact = createProductRedactor(deps.known());
      let unfinished = false;
      const refs = raw.refs?.map((ref) => {
        const done = redact(SOURCE, "text/plain", ref);
        if (done === null) unfinished = true;
        return done ?? ref;
      });
      const data =
        raw.data === undefined
          ? undefined
          : redactJsonValues(raw.data, (text) =>
              redact(SOURCE, "text/plain", text),
            );
      if (unfinished || (data !== undefined && !data.ok)) {
        return err({
          code: "unavailable",
          message: "workflow text redaction did not finish",
        });
      }
      return ok({
        ...envelope,
        input: {
          ...raw,
          ...(refs === undefined ? {} : { refs }),
          ...(data === undefined ? {} : { data: data.value }),
        },
      });
    }
    const create = envelope.command === workflowInstanceCreate.name;
    const applyCmd = envelope.command === workflowInstanceApply.name;
    const upsertCp = envelope.command === workflowCheckpointUpsert.name;
    const renameInst = envelope.command === workflowInstanceRename.name;
    const aiTitleInst = envelope.command === workflowInstanceSetAiTitle.name;
    if (!create && !applyCmd && !upsertCp && !renameInst && !aiTitleInst) {
      return ok(envelope);
    }
    const redact = createProductRedactor(deps.known());
    let unfinished = false;
    const safe = (text: string): string => {
      const done = redact(SOURCE, "text/plain", text);
      if (done === null) unfinished = true;
      return done ?? text;
    };
    const safeJson = (value: unknown): unknown => {
      const done = redactJsonValues(value, (text) =>
        redact(SOURCE, "text/plain", text),
      );
      if (!done.ok) {
        unfinished = true;
        return value;
      }
      return done.value;
    };

    if (renameInst || aiTitleInst) {
      const raw = envelope.input as
        | Input<typeof workflowInstanceRename>
        | Input<typeof workflowInstanceSetAiTitle>;
      const title = safe(raw.title);
      if (unfinished) {
        return err({
          code: "unavailable",
          message: "workflow text redaction did not finish",
        });
      }
      return ok({ ...envelope, input: { ...raw, title } });
    }
    if (upsertCp) {
      const raw = envelope.input as Input<typeof workflowCheckpointUpsert>;
      const redacted = redactCheckpointPayload(
        {
          ...(raw.output !== undefined ? { output: raw.output } : {}),
          ...(raw.error !== undefined ? { error: raw.error } : {}),
        },
        (text) => redact(SOURCE, "text/plain", text),
      );
      if (!redacted.ok) return redacted;
      return ok({
        ...envelope,
        input: {
          ...raw,
          ...(redacted.value.output !== undefined
            ? { output: redacted.value.output }
            : {}),
          ...(redacted.value.error !== undefined
            ? { error: redacted.value.error }
            : {}),
        },
      });
    }

    const bodies: string[] = [];
    const safeHandoff = <H extends { delivery: { body: string } | null }>(
      handoff: H,
    ): H => {
      if (handoff.delivery === null) return handoff;
      const body = safe(handoff.delivery.body);
      bodies.push(body);
      return { ...handoff, delivery: { ...handoff.delivery, body } };
    };
    let input:
      | Input<typeof workflowInstanceCreate>
      | Input<typeof workflowInstanceApply>;
    if (create) {
      const raw = envelope.input as Input<typeof workflowInstanceCreate>;
      input = {
        ...raw,
        ...(typeof raw.title === "string" ? { title: safe(raw.title) } : {}),
        input: safe(raw.input),
        ...(raw.inputs !== undefined
          ? { inputs: safeJson(raw.inputs) as Record<string, unknown> }
          : {}),
        handoff: raw.handoff === null ? null : safeHandoff(raw.handoff),
      };
    } else {
      const raw = envelope.input as Input<typeof workflowInstanceApply>;
      const change = raw.change;
      let nextChange: Input<typeof workflowInstanceApply>["change"] = change;
      switch (change.kind) {
        case "report":
          nextChange = {
            ...change,
            text: safe(change.text),
            ...(change.refs !== undefined
              ? { refs: change.refs.map(safe) }
              : {}),
            ...(change.data !== undefined
              ? { data: safeJson(change.data) as typeof change.data }
              : {}),
          };
          break;
        case "edit":
          if (change.edit.op === "add_task") {
            const edit = change.edit;
            nextChange = {
              ...change,
              edit: {
                ...edit,
                ...(edit.text !== undefined ? { text: safe(edit.text) } : {}),
                ...(edit.prompt !== undefined
                  ? { prompt: safe(edit.prompt) }
                  : {}),
                ...(edit.in !== undefined ? { in: safe(edit.in) } : {}),
                ...(edit.out !== undefined ? { out: safe(edit.out) } : {}),
              },
            };
          }
          break;
        case "program_exited":
          // process stderr는 AI가 짠 code가 쓴 글이다. 줄에 남는 글은 여기가 마지막 관문이다.
          nextChange = { ...change, stderr_tail: safe(change.stderr_tail) };
          break;
        case "step_stalled":
          if (change.message !== undefined) {
            nextChange = { ...change, message: safe(change.message) };
          }
          break;
        case "retried":
          if (change.body !== undefined) {
            const body = safe(change.body);
            bodies.push(body);
            nextChange = { ...change, body };
          }
          break;
        case "escalated":
          nextChange = { ...change, text: safe(change.text) };
          break;
      }
      input = {
        ...raw,
        change: nextChange,
        ...(raw.tasks !== undefined
          ? {
              tasks: {
                ...raw.tasks,
                ...(raw.tasks.create !== undefined
                  ? {
                      create: raw.tasks.create.map((t) => ({
                        ...t,
                        input: t.input === null ? null : safe(t.input),
                      })),
                    }
                  : {}),
              },
            }
          : {}),
        ...(raw.handoffs !== undefined
          ? { handoffs: raw.handoffs.map(safeHandoff) }
          : {}),
      };
    }
    if (unfinished) {
      return err({
        code: "unavailable",
        message: "workflow text redaction did not finish",
      });
    }
    if (bodies.length > 0) {
      const relay = deps.relay();
      if (relay === undefined) {
        return err({
          code: "unavailable",
          message: "blob preparation is not available",
        });
      }
      const prepared = await prepareTexts(relay, ctx, bodies);
      if (!prepared.ok) return prepared;
    }
    return ok({ ...envelope, input });
  }
  return {
    ...writer,
    async command(ctx, envelope) {
      const ready = await prepare(ctx, envelope);
      if (!ready.ok) return ready;
      return await writer.command(ctx, ready.value);
    },
  };
}

function formatAgentStepBody(input: {
  prompt: string;
  input?: unknown;
  schema?: Record<string, unknown>;
}): string {
  const sections = [input.prompt];
  if (input.input !== undefined) {
    sections.push(`Input:\n${JSON.stringify(input.input, null, 2)}`);
  }
  if (input.schema !== undefined) {
    sections.push(`Output schema:\n${JSON.stringify(input.schema, null, 2)}`);
  }
  return sections.join("\n\n");
}

// 규칙은 workflows module의 service가 갖는다. 여기는 port를 core에 잇기만 한다.
// router 뒤에 돈다: 켤 때 router가 돌던 turn을 닫은 뒤여야 끊긴 step을 알아본다(runs와 같다).
export const workflowsWiring: WiringFactory = () => {
  let service: ReturnType<typeof createWorkflowService> | undefined;
  let unsubscribe: (() => void) | undefined;
  let unsubscribePersonTurns: (() => void) | undefined;
  const turnEndedListeners = new Set<(event: AgentTurnEndedEvent) => void>();
  const turnStartedListeners = new Set<
    (event: AgentTurnStartedEvent) => void
  >();
  const callsSettledListeners = new Set<
    (event: AgentCallsSettledEvent) => void
  >();
  // 같은 session의 TurnStarted/TurnEnded 처리가 비동기 경합으로 역전되지 않도록 직렬화한다.
  const sessionWork = new Map<Id<"ses">, Promise<void>>();
  function enqueueSessionWork(
    session: Id<"ses">,
    task: () => Promise<void>,
    onError: (error: unknown) => void,
  ): void {
    const prev = sessionWork.get(session) ?? Promise.resolve();
    const next = prev
      .then(task)
      .catch(onError)
      .finally(() => {
        if (sessionWork.get(session) === next) {
          sessionWork.delete(session);
        }
      });
    sessionWork.set(session, next);
  }
  // 새로 시작된 workflow instance의 AI 제목 생성 대기열(agent-runtime이 가져간다).
  const titleQueue: WorkflowTitleRequest[] = [];
  const MAX_TITLE_QUEUE = 64;
  let readHelper:
    | (<T>(
        r: { resource: string; method: string },
        input: unknown,
      ) => Promise<Result<T>>)
    | undefined;

  return {
    name: "workflows",
    schemaStepsAfterTeams: workflowsNoHarnessKindSteps,
    // 정의에 id를 주고 이름으로 가리키던 ledger 행과 창 배치를 그 id로 옮긴다. 이 순서다(앞 step의 id를 뒤 step이 읽는다).
    dataSteps: [
      workflowDefinitionIdsStep,
      workflowLedgerIdsStep,
      workflowLayoutIdsStep,
      // 정의 id가 생긴 뒤에 도는 step이라 setting-declarations가 아니라 여기에 둔다.
      workflowModesByIdStep,
      workflowYamlToFlowStep,
    ],
    records: () => [WORKFLOWS_CONTEXT],
    build(ctx) {
      const ids = createIdSource({ clock: ctx.clock, random: ctx.random });
      // workflow를 지운 뒤(그래프가 commit한 다음) 창 배치 file에서 그 정의 id의 desk와 탭을 걷는다.
      ctx.objects.cleanup({
        kind: "workflow",
        name: "workflows.layout",
        on: "removed",
        run: (id) => removeWorkflowFromLayouts(ctx.root.path, id),
      });
      const definitions = createWorkflowDefinitions(ctx.ledgerPath, ids);
      // 접은 writer를 쓴다. 날 writer는 본문 준비와 queue 적용을 건너뛰어 step 메시지로 turn이 열리지 않는다.
      // ctx.writer는 build가 다 끝난 뒤 채워지므로 부를 때 읽는다.
      const command = async <T>(
        r: { name: string },
        input: unknown,
        compare: unknown = {},
      ): Promise<Result<T>> => {
        const done = await ctx.writer.command(WORKFLOWS_CONTEXT, {
          command: r.name,
          input,
          idempotency_key: ids.newId("idk"),
          compare,
          prepared: [],
        });
        return done.ok ? ok(done.value.result as T) : done;
      };
      const read = async <T>(
        r: { resource: string; method: string },
        input: unknown,
      ): Promise<Result<T>> =>
        (await ctx.runtime.reads.get(route(r))!(
          WORKFLOWS_CONTEXT,
          input,
        )) as Result<T>;
      readHelper = read;

      // 끝까지 cursor를 따라 모은다.
      async function readAll<T extends { next_cursor?: string | null }>(
        r: { resource: string; method: string },
        input: Record<string, unknown>,
      ): Promise<Result<T[]>> {
        const pages: T[] = [];
        let cursor: string | undefined;
        for (;;) {
          const page = await read<T>(r, {
            ...input,
            ...(cursor === undefined ? {} : { cursor }),
          });
          if (!page.ok) return page;
          pages.push(page.value);
          const next = page.value.next_cursor;
          if (next === null || next === undefined) return ok(pages);
          cursor = next;
        }
      }

      const readTurn = (turn: Id<"trn">) =>
        read<Output<typeof turnRead>>(turnRead, { turn });

      const projects = {
        resolve(ref: string) {
          const found = ledgerSnapshot(ctx.ledgerPath, (lookup) =>
            workspaceDepsOf(lookup.sql).projects.projectByName(ref),
          );
          if (!found.ok) return Promise.resolve(found);
          return Promise.resolve(
            found.value === null
              ? err({
                  code: "not_found" as const,
                  message: "project not found",
                })
              : ok({ id: found.value.id, name: found.value.name }),
          );
        },
        nameOf(project: Id<"prj">) {
          const found = ledgerSnapshot(ctx.ledgerPath, (lookup) =>
            workspaceDepsOf(lookup.sql).projects.project(project),
          );
          if (!found.ok) return Promise.resolve(found);
          return Promise.resolve(
            found.value === null
              ? err({
                  code: "not_found" as const,
                  message: "project not found",
                })
              : ok(found.value.name),
          );
        },
      };

      const turns = {
        // 그 session에서 도는 turn을 모두 멈춘다. state_seq가 checkpoint로 움직여 compare가 어긋나면 다시 읽어 건다.
        async stopSession(session: Id<"ses">) {
          const running = await read<Output<typeof turnList>>(turnList, {
            session,
            state: "running",
          });
          if (!running.ok) return running;
          for (const { id: turn } of running.value.turns) {
            for (let attempt = 0; ; attempt++) {
              const record = await readTurn(turn as Id<"trn">);
              if (!record.ok) return record;
              if (record.value.turn.state !== "running") break;
              const stopped = await command(
                stopTurn,
                {
                  turn,
                  request_key: `workflow:${turn}`,
                  reason: "user_stopped",
                },
                { state_seq: record.value.turn.state_seq },
              );
              if (stopped.ok) break;
              if (stopped.error.code !== "conflict" || attempt >= 2) {
                return stopped;
              }
            }
          }
          return ok(undefined);
        },
        async stepTurn(session: Id<"ses">, instance: Id<"wfi">, task: string) {
          const pages = await readAll<Output<typeof receivedMessageList>>(
            receivedMessageList,
            { session },
          );
          if (!pages.ok) return pages;
          const found = pages.value
            .flatMap((p) => p.messages)
            .findLast(
              (m) =>
                m.workflow?.instance === instance && m.workflow.task === task,
            );
          if (found === undefined) return ok(null);
          if (found.turn === null) {
            return ok({ turn: null, state: null, outcome: null });
          }
          const record = await readTurn(found.turn as Id<"trn">);
          if (!record.ok) return record;
          const { state, outcome } = record.value.turn;
          return ok({ turn: found.turn as Id<"trn">, state, outcome });
        },
        async adoptCall(input: {
          session: Id<"ses">;
          instance: Id<"wfi">;
          task: string;
          unattended: boolean;
        }) {
          const done = await command(callsWorkflowAdopt, {
            session: input.session,
            instance: input.instance,
            task: input.task,
            unattended: input.unattended,
          });
          return done.ok ? ok(undefined) : done;
        },
        // 맡긴 일의 결과를 기다리거나 기다림(`wake`, `monitor`)이 걸린 session은 turn이 끝나도 아직 일하는 중이다.
        openOutgoingCalls(session: Id<"ses">) {
          const found = ledgerSnapshot(
            ctx.ledgerPath,
            (lookup) =>
              countOpenOutgoingCalls(lookup, session) +
              countActiveWaits(lookup.sql, session),
          );
          return Promise.resolve(found);
        },
        isTurnRunning(session: Id<"ses">) {
          const found = ledgerSnapshot(
            ctx.ledgerPath,
            (lookup) =>
              lookup.sql.get(
                "SELECT 1 AS found FROM turns WHERE session = ? AND state = 'running' LIMIT 1",
                [session],
              ) !== undefined,
          );
          return Promise.resolve(found);
        },
        hasPendingMessages(session: Id<"ses">) {
          const found = ledgerSnapshot(ctx.ledgerPath, (lookup) =>
            hasUnstartedSessionMessages(lookup.sql, session),
          );
          return Promise.resolve(found);
        },
        lastTurn(session: Id<"ses">) {
          const found = ledgerSnapshot(ctx.ledgerPath, (lookup) => {
            const row = lookup.sql.get(
              `SELECT id, state, outcome_kind, outcome_reason
               FROM turns WHERE session = ? ORDER BY rowid DESC LIMIT 1`,
              [session],
            );
            if (row === undefined) return null;
            const state = String(row["state"]) as "running" | "finished";
            const kind = row["outcome_kind"];
            const reason = row["outcome_reason"];
            const outcome =
              typeof kind === "string" && typeof reason === "string"
                ? ({ kind, reason } as Output<
                    typeof turnRead
                  >["turn"]["outcome"])
                : null;
            return {
              turn: String(row["id"]) as Id<"trn">,
              state,
              outcome,
            };
          });
          return Promise.resolve(found);
        },
      };

      const store = {
        create: (input: Input<typeof workflowInstanceCreate>) =>
          command<Output<typeof workflowInstanceCreate>>(
            workflowInstanceCreate,
            input,
          ),
        apply: (
          input: Input<typeof workflowInstanceApply>,
          compare: { state_seq: string },
        ) =>
          command<Output<typeof workflowInstanceApply>>(
            workflowInstanceApply,
            input,
            compare,
          ),
        upsertCheckpoint: (input: Input<typeof workflowCheckpointUpsert>) =>
          command<Output<typeof workflowCheckpointUpsert>>(
            workflowCheckpointUpsert,
            input,
          ),
        async read(instance: Id<"wfi">) {
          const pages = await readAll<Output<typeof workflowInstanceRead>>(
            workflowInstanceRead,
            { instance },
          );
          if (!pages.ok) return pages;
          // 마지막 쪽이 가장 새 instance와 last_reports다.
          const last = pages.value[pages.value.length - 1]!;
          return ok({ ...last, lines: pages.value.flatMap((p) => p.lines) });
        },
        running() {
          const found = ledgerSnapshot(ctx.ledgerPath, (lookup) =>
            runningInstances(lookup.sql),
          );
          return Promise.resolve(found.ok ? found.value : found);
        },
        checkpoints(instance: Id<"wfi">) {
          const found = ledgerSnapshot(ctx.ledgerPath, (lookup) =>
            loadCheckpoints(lookup.sql, instance),
          );
          return Promise.resolve(found.ok ? found.value : found);
        },
        sessionTasks(session: Id<"ses">) {
          const found = ledgerSnapshot(ctx.ledgerPath, (lookup) =>
            sessionTasksOf(lookup.sql, session),
          );
          return Promise.resolve(found.ok ? found.value : found);
        },
        children(parent: Id<"wfi">) {
          const found = ledgerSnapshot(ctx.ledgerPath, (lookup) =>
            loadChildInstances(lookup.sql, parent),
          );
          return Promise.resolve(found.ok ? found.value : found);
        },
      };

      const snapshotBlobStore = () => {
        const relay = ctx.peek.bodyPrepare;
        if (relay === undefined) return null;
        return {
          async put(bytes: Uint8Array, purpose: string) {
            const prepared = await prepareBytes(
              relay,
              WORKFLOWS_CONTEXT,
              purpose,
              bytes,
              "workflow snapshot",
            );
            if (!prepared.ok) return prepared;
            return ok({
              hash: prepared.value,
              sizeBytes: bytes.byteLength,
            });
          },
        };
      };

      const snapshots: WorkflowSnapshots = {
        async capture(project, workflow) {
          const blobStore = snapshotBlobStore();
          if (blobStore === null) {
            return err({
              code: "unavailable",
              message: "blob preparation is not available",
            });
          }
          return await captureWorkflowSnapshot(
            workflowFolder(ctx.root.path, project, workflow),
            blobStore,
          );
        },
        async captureFiles(inputFiles) {
          const blobStore = snapshotBlobStore();
          if (blobStore === null) {
            return err({
              code: "unavailable",
              message: "blob preparation is not available",
            });
          }
          return await captureWorkflowFilesSnapshot(inputFiles, blobStore);
        },
        readFiles(manifestJson) {
          return readSnapshotFiles(manifestJson, { dataRoot: ctx.root.path });
        },
        readFolderFiles(project, workflow) {
          return readWorkflowFolderFiles(
            workflowFolder(ctx.root.path, project, workflow),
          );
        },
      };

      // flowHost는 flows wiring이 나중에 provide한다. 부를 때 읽고, 없으면 launch는 unavailable이다.
      const flows: WorkflowFlows = {
        launch: (start) => {
          const host = ctx.peek.flowHost;
          return host === undefined
            ? Promise.resolve(
                err({
                  code: "unavailable" as const,
                  message: "flow host is not running",
                }),
              )
            : host.launch(start);
        },
        stop: (instance) =>
          ctx.peek.flowHost?.stop(instance) ?? Promise.resolve(ok(undefined)),
      };

      // 다른 컴퓨터의 참가자. 명단은 machine links(remote wiring이 나중에 놓는다)에서 부를 때 읽는다.
      const remote: WorkflowRemote = {
        computer(ref) {
          const links = ctx.peek.machineLinks;
          if (links === undefined) {
            return err({
              code: "unavailable",
              message: "this computer's roster is not ready",
            });
          }
          const found = links.resolve(ref);
          if (!found.ok) return found;
          if (found.value.self || found.value.machine === ctx.machine.id) {
            return err({
              code: "invalid_input",
              message: `${ref} is this computer; leave on out to run the step here`,
            });
          }
          return ok({
            machine: found.value.machine as Id<"mch">,
            computer: found.value.name,
          });
        },
        workspace(name, project) {
          const found = ledgerSnapshot(ctx.ledgerPath, (lookup) =>
            remoteWorkspaceOf(lookup.sql, name ?? { project }, "", {
              kind: "project",
              id: project,
            }),
          );
          return found.ok ? found.value : found;
        },
        handOf(call) {
          const found = ledgerSnapshot(ctx.ledgerPath, (lookup) =>
            remoteHandOf(lookup.sql, call),
          );
          if (!found.ok) return found;
          const hand = found.value;
          return ok(
            hand === null
              ? null
              : { instance: hand.instance as Id<"wfi">, step: hand.step },
          );
        },
      };

      // workflow가 보낸 call의 결과가 돌아왔다. 그 task를 끝내고 next의 task를 시작한다(`lophn result`가 적은 next가 없으면 그 task만 끝난다).
      // 실패·취소한 call은 여기서 보지 않는다: turn이 실패하거나 멈춘 stall은 turnEnded가, 재시작은 reconcile이 줄을 남긴다.
      const log = (event: string, error: unknown) =>
        ctx.telemetry.logger.error({
          component: "workflows",
          event,
          fields: { error: String(error) },
        });
      // 결과 글은 turn의 마지막 글이라 report 글의 한도(8 KiB)를 넘을 수 있다: 넘으면 잘라서 task가 끝나게 한다.
      const clipText = (text: string): string => {
        const bytes = Buffer.from(text, "utf8");
        if (bytes.length <= WORKFLOW_TEXT_MAX_BYTES) return text;
        return `${bytes
          .subarray(0, WORKFLOW_TEXT_MAX_BYTES - 16)
          .toString("utf8")
          .replace(/\uFFFD$/, "")}\n[cut]`;
      };
      function settleWorkflowCall(notice: WorkflowCallSettledNotice): void {
        if (notice.state !== "done" || notice.session === null) return;
        const session = notice.session;
        enqueueSessionWork(
          session,
          async () => {
            if (service === undefined) return;
            const reported = await service.report(
              {
                instance: notice.instance,
                task: notice.task,
                text: clipText(notice.text),
                ...(notice.next === undefined ? {} : { next: notice.next }),
                ...(notice.choice === undefined
                  ? {}
                  : { session: notice.choice }),
                ...(notice.refs === undefined ? {} : { refs: notice.refs }),
                ...(notice.data === undefined
                  ? {}
                  : { data: notice.data as never }),
              },
              { kind: "agent", session },
            );
            // 이미 끝났거나 멈춘 task의 늦은 결과는 줄만 남거나 conflict다. 사람이 볼 일이 아니다.
            if (!reported.ok && reported.error.code !== "conflict") {
              log("result_failed", reported.error.message);
            }
          },
          (e) => log("result_failed", e),
        );
      }

      // project workspace에서 호출 가능한 agent 목록은 reader의 agents/cards를 재사용한다(a2a-lists·app-calls와 같은 출처).
      const agents: WorkflowAgents = {
        async listCallable(project) {
          const listed = await ctx.runtime.readers.read(
            agentCards,
            WORKFLOWS_CONTEXT,
            { workspace: { kind: "project", id: project } },
          );
          if (!listed.ok) return listed;
          const { cards } = listed.value as Output<typeof agentCards>;
          return ok(
            cards.map((card) => ({
              name: card.handle,
              label: card.name,
              kind: card.runtime,
            })),
          );
        },
        defaultOpen(address) {
          const found = ledgerSnapshot(ctx.ledgerPath, (lookup) => {
            const deps = workspaceDepsOf(lookup.sql);
            const resolved = deps.names.resolveAddress(address);
            if (!resolved.ok) return undefined;
            const info = deps.agents.agent(resolved.value.agent);
            return (
              info?.open ??
              (isCodingBuiltin(resolved.value.agent) ? "tab" : "background")
            );
          });
          return Promise.resolve(found.ok ? found.value : undefined);
        },
      };

      const built = createWorkflowService({
        files: createWorkflowFiles(ctx.root.path, definitions),
        definitions,
        projects,
        agents,
        turns,
        store,
        flows,
        remote,
        snapshots,
        flowChecker: (inputFiles) => checkFlowFiles(ctx.root.path, inputFiles),
        objects: ctx.objects,
        worktrees: {
          async create({ project, branch, base, label, branchSeed }) {
            const wt = ctx.peek.worktrees;
            if (wt === undefined) {
              return err({
                code: "unavailable" as const,
                message: "worktrees are not wired",
              });
            }
            const created = await wt.create({
              project,
              ...(branch !== undefined ? { branch } : {}),
              ...(base !== undefined ? { baseRef: base } : {}),
              ...(label !== undefined ? { label } : {}),
              ...(branchSeed !== undefined ? { branchSeed } : {}),
            });
            if (!created.ok) return created;
            const rec = created.value.record;
            return ok({
              id: rec.id as Id<"wkt">,
              branch: rec.branch,
              path: rec.path,
              label: rec.label,
            });
          },
          sessionWorktree(session) {
            const found = ledgerSnapshot(
              ctx.ledgerPath,
              (lookup) => loadSession(lookup, session)?.worktree_id ?? null,
            );
            return found.ok && found.value !== null
              ? (found.value as Id<"wkt">)
              : null;
          },
          resolveReady(project, worktreeId) {
            const wt = ctx.peek.worktrees;
            if (wt === undefined) {
              return err({
                code: "unavailable" as const,
                message: "worktrees are not wired",
              });
            }
            const ready = wt.resolveReady(project, worktreeId);
            if (!ready.ok) return ready;
            return ok({ id: ready.value.id as Id<"wkt"> });
          },
        },
        rememberedModesOf(project, workflow) {
          const id = withWorkflowDirectory(ctx.ledgerPath, (directory) =>
            directory.idOf(project, workflow),
          );
          return id == null
            ? undefined
            : ctx.settings.get(workflowModesSetting)?.[id];
        },
        agentDefaultModeOf(agent, project) {
          const found = ledgerSnapshot(ctx.ledgerPath, (lookup) => {
            const deps = workspaceDepsOf(lookup.sql);
            const resolved = deps.names.resolveAddress({
              agent,
              ...(project === undefined ? {} : { workspace: { project } }),
            });
            if (!resolved.ok) return undefined;
            return deps.agents.agent(resolved.value.agent)?.permissionMode;
          });
          return found.ok ? found.value : undefined;
        },
        globalDefaultMode() {
          return ctx.settings.get(defaultModeSetting);
        },
        isHarnessAgent(agent, project) {
          const found = ledgerSnapshot(ctx.ledgerPath, (lookup) => {
            const deps = workspaceDepsOf(lookup.sql);
            const resolved = deps.names.resolveAddress({
              agent,
              ...(project === undefined ? {} : { workspace: { project } }),
            });
            if (!resolved.ok) return false;
            const info = deps.agents.agent(resolved.value.agent);
            return info !== null && isHarnessRuntime(info.runtime);
          });
          return found.ok ? found.value : false;
        },
        onTitleNeeded(request) {
          if (titleQueue.length >= MAX_TITLE_QUEUE) titleQueue.shift();
          titleQueue.push(request);
          ctx.peek.wakeAgentRuntime?.("workflow_title");
        },
        clock: ctx.clock,
        ids,
        logger: ctx.telemetry.logger,
      });

      const agentPorts: AgentPrimitivePorts = {
        async handOff(input) {
          const plan: HandoffPlan = {
            task: input.task ?? input.origin.step,
            step: input.origin.step,
            participant: input.agent.agent,
            assignee: null,
            human_turn: input.human,
            cause: "start",
            session: input.session === undefined ? "new" : "same",
            ...(input.open !== undefined ? { open: input.open } : {}),
            ...(input.permissionMode !== undefined
              ? { permission_mode: input.permissionMode }
              : {}),
            ...(input.worktreeId !== undefined
              ? { worktree_id: input.worktreeId }
              : {}),
            ...(input.credential !== undefined
              ? { credential: input.credential }
              : {}),
            ...(input.harnessChoice === undefined
              ? {}
              : { harness_choice: input.harnessChoice }),
            ...(input.harnessAccount !== undefined
              ? { harness_account: input.harnessAccount }
              : {}),
            delivery: {
              to:
                input.session === undefined
                  ? input.agent
                  : {
                      ...input.agent,
                      session: input.session,
                      fallback: "new",
                    },
              body: formatAgentStepBody(input),
            },
            unresolved: null,
          };
          const applied = await built.handOffStep({
            instance: input.origin.instance as Id<"wfi">,
            plan,
          });
          if (!applied.ok) {
            return {
              ok: false,
              reason: applied.error.code,
              message: applied.error.message,
            };
          }
          const handed = applied.value.handed[0] ?? null;
          if (handed === null || handed.outcome !== "handed") {
            return {
              ok: false,
              reason: "unavailable",
              message:
                handed?.outcome === "not_handed"
                  ? handed.message
                  : "step was not handed off",
            };
          }
          if (handed.receiver === null) {
            return {
              ok: false,
              reason: "internal",
              message: "local handoff returned no receiver session",
            };
          }
          return { ok: true, session: handed.receiver as Id<"ses"> };
        },
        async handOffRemote(
          input,
        ): Promise<WorkflowOutcome<WorkflowSoftOutput>> {
          const originProject = input.origin.project as Id<"prj">;
          const originInstance = input.origin.instance as Id<"wfi">;
          const computer = remote.computer(input.on);
          if (!computer.ok) {
            return {
              ok: false,
              reason: computer.error.code,
              message: computer.error.message,
            };
          }
          const workspace = remote.workspace(
            input.agent.workspace,
            originProject,
          );
          if (!workspace.ok) {
            return {
              ok: false,
              reason: workspace.error.code,
              message: workspace.error.message,
            };
          }
          const reuse =
            input.session === "same"
              ? (input.sameSession ?? undefined)
              : input.session !== undefined && input.session !== "new"
                ? input.session
                : undefined;
          const plan: HandoffPlan = {
            task: input.task ?? input.origin.step,
            step: input.origin.step,
            participant: input.agent.agent,
            assignee: null,
            human_turn: false,
            cause: "start",
            session: input.session === "same" ? "same" : "new",
            delivery: {
              remote: {
                machine: computer.value.machine,
                computer: computer.value.computer,
                address:
                  reuse === undefined
                    ? { agent: input.agent.agent, workspace: workspace.value }
                    : {
                        agent: input.agent.agent,
                        workspace: workspace.value,
                        session: reuse,
                        fallback: "new",
                      },
              },
              body: formatAgentStepBody(input),
            },
            unresolved: null,
          };
          const applied = await built.handOffStep({
            instance: input.origin.instance as Id<"wfi">,
            plan,
          });
          if (!applied.ok) {
            return {
              ok: false,
              reason: applied.error.code,
              message: applied.error.message,
            };
          }
          const remoteHanded = applied.value.handed[0];
          if (remoteHanded?.outcome !== "handed") {
            return {
              ok: false,
              reason: "unavailable",
              message:
                remoteHanded?.outcome === "not_handed"
                  ? remoteHanded.message
                  : "remote step handoff failed",
            };
          }
          const handedLineSeq = Number(applied.value.line);
          return await new Promise<WorkflowOutcome<WorkflowSoftOutput>>(
            (resolve) => {
              let settled = false;
              const finish = (outcome: WorkflowOutcome<WorkflowSoftOutput>) => {
                if (settled) return;
                settled = true;
                input.signal?.removeEventListener("abort", onAbort);
                offReport();
                offUpdate();
                resolve(outcome);
              };
              const checkState = async () => {
                const current = await store.read(originInstance);
                if (!current.ok || settled) return;
                for (const line of current.value.lines) {
                  if (Number(line.seq) <= handedLineSeq) continue;
                  if (
                    line.kind === "report" &&
                    line.step === input.origin.step &&
                    line.by.kind === "remote"
                  ) {
                    finish({
                      ok: true,
                      result: {
                        summary: line.text,
                        ...(line.refs !== undefined ? { refs: line.refs } : {}),
                        ...(line.data !== undefined ? { data: line.data } : {}),
                      },
                    });
                    return;
                  }
                  if (
                    line.kind === "not_handed" &&
                    line.step === input.origin.step
                  ) {
                    finish({
                      ok: false,
                      reason: "unavailable",
                      message: line.message,
                    });
                    return;
                  }
                }
                if (current.value.instance.state === "stopped") {
                  finish({
                    ok: false,
                    reason: "cancelled",
                    message: "workflow instance was stopped",
                  });
                }
              };
              const onAbort = () => {
                finish({
                  ok: false,
                  reason: "cancelled",
                  message: "remote agent call cancelled",
                });
              };
              if (input.signal !== undefined) {
                if (input.signal.aborted) {
                  onAbort();
                  return;
                }
                input.signal.addEventListener("abort", onAbort, { once: true });
              }
              const offReport = built.subscribeReports((event) => {
                if (
                  event.instance === input.origin.instance &&
                  event.step === input.origin.step
                ) {
                  finish({
                    ok: true,
                    result: {
                      summary: event.summary,
                      ...(event.refs !== undefined ? { refs: event.refs } : {}),
                      ...(event.data !== undefined ? { data: event.data } : {}),
                    },
                  });
                }
              });
              const offUpdate = ctx.bus.subscribe(
                [{ types: ["StateChanged"] }],
                {
                  send(event) {
                    if (event.type !== "StateChanged") return;
                    if (
                      event.payload.changes.some(
                        (c) =>
                          c.name === "workflow_instances" &&
                          c.id === originInstance,
                      )
                    ) {
                      void checkState();
                    }
                  },
                  close() {},
                },
              );
              void checkState();
            },
          );
        },
        async openOutgoingCalls(session) {
          const res = await turns.openOutgoingCalls(session);
          if (!res.ok) throw new Error(res.error.message);
          return res.value;
        },
        subscribeTurnEnded(fn) {
          turnEndedListeners.add(fn);
          return () => {
            turnEndedListeners.delete(fn);
          };
        },
        subscribeTurnStarted(fn) {
          turnStartedListeners.add(fn);
          return () => {
            turnStartedListeners.delete(fn);
          };
        },
        subscribeCallsSettled(fn) {
          callsSettledListeners.add(fn);
          return () => {
            callsSettledListeners.delete(fn);
          };
        },
        subscribeReport(fn) {
          return built.subscribeReports(fn);
        },
        async isTurnRunning(session) {
          const res = await turns.isTurnRunning(session);
          return res.ok ? res.value : false;
        },
        async hasPendingMessages(session) {
          const res = await turns.hasPendingMessages(session);
          return res.ok ? res.value : false;
        },
        async stopSession(session) {
          await turns.stopSession(session);
        },
        async onStalled(info) {
          await built.recordStall({
            instance: info.origin.instance as Id<"wfi">,
            step: info.origin.step,
            ...(info.task !== undefined ? { task: info.task } : {}),
            session: info.session,
            ...(info.reason !== undefined ? { reason: info.reason } : {}),
            ...(info.message !== undefined ? { message: info.message } : {}),
          });
        },
        clock: ctx.clock,
      };
      built.setAgentPorts(agentPorts);

      service = built;
      ctx.provide("workflowService", built);

      // 자격 판정은 하지 않는다. 줄에 적을 by만 호출한 자격에서 정한다.
      const byOf = (who: AuthenticatedContext): LineBy =>
        who.conditions.session === undefined
          ? { kind: "user" }
          : { kind: "agent", session: who.conditions.session as Id<"ses"> };

      const startedByOf = (who: AuthenticatedContext): StartedBy =>
        parseActor(who.actor)?.kind === "agent" &&
        who.conditions.session !== undefined
          ? { kind: "agent", session: who.conditions.session as Id<"ses"> }
          : { kind: "user" };

      const approverFor = (
        who: AuthenticatedContext,
      ): WorkflowRunApprover | undefined => {
        if (parseActor(who.actor)?.kind !== "agent") return undefined;
        return async (request) => {
          const session = who.conditions.session;
          const turn = turnOfCredential(who.conditions, (s) =>
            ctx.sessionActivity.turnOf(s),
          );
          const gate = ctx.runtime.memory.handlers.get(route(toolGateCheck));
          if (
            gate === undefined ||
            request.toolCall === undefined ||
            session === undefined ||
            turn === undefined
          ) {
            return err({
              code: "forbidden",
              message:
                "running or overriding a workflow requires approval; only an attended lophn agent turn can ask",
              details: { reason: "needs_approval" },
            });
          }
          const asked = (await gate(who, {
            session,
            turn,
            tool_call: request.toolCall,
            tool: "lophn",
            call: {
              kind: "workflow_run",
              project: request.project,
              mode: request.mode,
              workflow: request.workflow,
              execution: request.execution,
              lines: [...request.lines],
            },
          })) as Result<ToolGateResult>;
          if (!asked.ok) return asked;
          const outcome = asked.value;
          if (outcome.kind === "run") return ok(undefined);
          if (outcome.kind === "rejected") {
            return err({
              code: "forbidden",
              message:
                outcome.reason === null
                  ? "the person rejected this workflow request"
                  : `the person rejected this workflow request: ${outcome.reason}`,
              details: { reason: "needs_approval" },
            });
          }
          if (outcome.kind === "denied") {
            return err({
              code: "forbidden",
              message: outcome.denial.message,
              details: { reason: outcome.denial.reason_kind },
            });
          }
          return err({
            code: "forbidden",
            message: "the approval request ended before it was decided",
            details: { reason: "needs_approval" },
          });
        };
      };

      const sessionIsRemote = (who: AuthenticatedContext): Result<boolean> => {
        if (parseActor(who.actor)?.kind !== "agent") return ok(false);
        const session = who.conditions.session;
        if (session === undefined) return ok(false);
        return ledgerSnapshot(ctx.ledgerPath, (lookup) => {
          const row = loadSession(lookup, session);
          return (
            row !== undefined &&
            (row.opened_by_machine !== null || row.remote_origin !== null)
          );
        });
      };

      const handler =
        (
          call: (
            input: never,
            who: AuthenticatedContext,
          ) => Promise<Result<unknown>>,
        ): MemoryHandler =>
        (who, input) =>
          call(input as never, who);

      const resolveScopedProject = async (
        who: AuthenticatedContext,
        requested: string | undefined,
      ): Promise<Result<string | null>> => {
        if (parseActor(who.actor)?.kind !== "agent") {
          return ok(requested ?? null);
        }
        const session = who.conditions.session;
        if (session !== undefined) {
          const found = await read<Output<typeof workspaceSessionRead>>(
            workspaceSessionRead,
            { session },
          );
          const workspace = found.ok ? found.value.session.workspace : null;
          if (workspace?.kind === "app") {
            return err({
              code: "forbidden",
              message: "an app agent cannot modify project workflows",
            });
          }
          if (workspace?.kind === "project") {
            if (requested !== undefined && requested !== workspace.id) {
              return err({
                code: "forbidden",
                message:
                  "an agent can only modify workflows in its own project",
              });
            }
            return ok(workspace.id);
          }
          if (found.ok) return ok(requested ?? null);
        }
        if (who.conditions.app !== undefined) {
          return err({
            code: "forbidden",
            message: "an app agent cannot modify project workflows",
          });
        }
        if (who.conditions.project !== undefined) {
          if (requested !== undefined && requested !== who.conditions.project) {
            return err({
              code: "forbidden",
              message: "an agent can only modify workflows in its own project",
            });
          }
          return ok(who.conditions.project);
        }
        return ok(requested ?? null);
      };

      return ok({
        writer: (inner) =>
          withAfterCommit(
            withStepText(inner, {
              relay: () => ctx.bodyPrepare,
              known: () => ctx.knownSecrets,
            }),
            (actions) => {
              for (const action of actions) {
                if (action.topic === WORKFLOW_CALL_SETTLED_TOPIC) {
                  settleWorkflowCall(action.data as WorkflowCallSettledNotice);
                  continue;
                }
                if (
                  callsSettledListeners.size === 0 ||
                  action.topic !== AGENT_CALL_SETTLED_TOPIC
                ) {
                  continue;
                }
                const notice = action.data as AgentCallSettledNotice;
                const event: AgentCallsSettledEvent = {
                  session: notice.session,
                  call: notice.call,
                  state: notice.state,
                  failReason: notice.fail_reason,
                };
                for (const fn of [...callsSettledListeners]) {
                  try {
                    fn(event);
                  } catch {
                    // ignore listener error
                  }
                }
              }
            },
            ctx.telemetry.logger,
          ),
        memory: [
          [
            route(workflowList),
            handler(async (input: Parameters<typeof built.list>[0], who) => {
              // project를 안 적으면 agent가 있는 project다.
              let defaultProject: string | null = null;
              const session = who.conditions.session;
              if (input.project === undefined && session !== undefined) {
                const found = await read<Output<typeof workspaceSessionRead>>(
                  workspaceSessionRead,
                  { session },
                );
                const workspace = found.ok
                  ? found.value.session.workspace
                  : null;
                if (workspace?.kind === "project")
                  defaultProject = workspace.id;
              }
              return built.list(input, defaultProject);
            }),
          ],
          [
            route(workflowStart),
            handler((i) => built.start(i, { kind: "user" })),
          ],
          [
            route(workflowRun),
            handler(async (i: Parameters<typeof built.run>[0], who) => {
              const scoped = await resolveScopedProject(who, undefined);
              if (!scoped.ok) return scoped;
              const remote = sessionIsRemote(who);
              if (!remote.ok) return remote;
              const approver = approverFor(who);
              return built.run(i, startedByOf(who), {
                defaultProject: scoped.value,
                scopedProject: scoped.value,
                ...(approver !== undefined ? { approver } : {}),
                ...(remote.value ? { forbidRemote: true } : {}),
              });
            }),
          ],
          [
            route(workflowOverrideCode),
            handler(
              async (i: Parameters<typeof built.overrideCode>[0], who) => {
                const scoped = await resolveScopedProject(who, undefined);
                if (!scoped.ok) return scoped;
                const approver = approverFor(who);
                return built.overrideCode(i, byOf(who), {
                  scopedProject: scoped.value,
                  ...(approver !== undefined ? { approver } : {}),
                });
              },
            ),
          ],
          [
            route(workflowSave),
            handler(async (i: Parameters<typeof built.save>[0], who) => {
              const scoped = await resolveScopedProject(who, undefined);
              if (!scoped.ok) return scoped;
              return built.save(i, { scopedProject: scoped.value });
            }),
          ],
          [
            route(workflowOpenEditor),
            handler(
              async (
                i: {
                  project: Id<"prj">;
                  workflow: string;
                  instance?: Id<"wfi">;
                },
                who,
              ) => {
                if (parseActor(who.actor)?.kind !== "user") {
                  return err({
                    code: "forbidden",
                    message: "only the user opens a workflow editor session",
                  });
                }
                const agent = lophnIdOf({ kind: "project", id: i.project });
                if (i.instance !== undefined) {
                  const found = await read<Output<typeof workflowInstanceRead>>(
                    workflowInstanceRead,
                    { instance: i.instance },
                  );
                  if (!found.ok) return found;
                  const inst = found.value.instance;
                  if (inst.project !== i.project) {
                    return err({
                      code: "forbidden",
                      message: "workflow instance belongs to another project",
                    });
                  }
                  const existingId = inst.editor_session;
                  if (existingId !== undefined && existingId !== null) {
                    const ses = await read<Output<typeof workspaceSessionRead>>(
                      workspaceSessionRead,
                      { session: existingId },
                    );
                    if (ses.ok && ses.value.session.lifecycle === "open") {
                      return ok({
                        session: existingId,
                        agent: ses.value.session.agent,
                        created: false,
                      });
                    }
                  }
                  const sessionId = ids.newId("ses") as Id<"ses">;
                  const opened = await ctx.writer.command(who, {
                    command: workspaceSessionOpen.name,
                    idempotency_key: `wf-editor:${sessionId}`,
                    input: {
                      id: sessionId,
                      agent,
                      workspace: { kind: "project", id: i.project },
                      title: `Edit workflow: ${inst.workflow} (${inst.id})`,
                    },
                    compare: {},
                    prepared: [],
                  });
                  if (!opened.ok) return opened;
                  const linked = await built.setEditorSession(
                    inst.id as Id<"wfi">,
                    sessionId,
                  );
                  if (!linked.ok) return linked;
                  return ok({ session: sessionId, agent, created: true });
                }
                const sessionId = ids.newId("ses") as Id<"ses">;
                const opened = await ctx.writer.command(who, {
                  command: workspaceSessionOpen.name,
                  idempotency_key: `wf-editor:${sessionId}`,
                  input: {
                    id: sessionId,
                    agent,
                    workspace: { kind: "project", id: i.project },
                    title: `Customize workflow: ${i.workflow}`,
                  },
                  compare: {},
                  prepared: [],
                });
                if (!opened.ok) return opened;
                return ok({ session: sessionId, agent, created: true });
              },
            ),
          ],
          [
            route(workflowEdit),
            handler(async (i: Parameters<typeof built.edit>[0], who) => {
              const remote = sessionIsRemote(who);
              if (!remote.ok) return remote;
              return built.edit(
                i,
                byOf(who),
                remote.value ? { forbidRemote: true } : undefined,
              );
            }),
          ],
          [route(workflowRetry), handler((i) => built.retry(i))],
          [route(workflowResume), handler((i) => built.resume(i))],
          [route(workflowStop), handler((i, who) => built.stop(i, byOf(who)))],
          [
            route(workflowCheck),
            checkWorkflow({
              dataRoot: ctx.root.path,
              resolveProject: projects.resolve,
            }),
          ],
          [
            route(workflowRename),
            handler(async (i: Parameters<typeof built.rename>[0], who) => {
              const scoped = await resolveScopedProject(who, i.project);
              if (!scoped.ok) return scoped;
              return built.rename(i, scoped.value);
            }),
          ],
          [
            route(workflowDelete),
            handler(async (i: Parameters<typeof built.remove>[0], who) => {
              const scoped = await resolveScopedProject(who, i.project);
              if (!scoped.ok) return scoped;
              return built.remove(i, scoped.value);
            }),
          ],
          [
            route(workflowExport),
            handler((i: Parameters<typeof built.exportWorkflow>[0]) =>
              built.exportWorkflow(i),
            ),
          ],
          [
            route(workflowImport),
            handler((i: Parameters<typeof built.importWorkflow>[0]) =>
              built.importWorkflow(i),
            ),
          ],
          [
            route(workflowSetDefaults),
            handler((i: Parameters<typeof built.setDefaults>[0]) =>
              built.setDefaults(i),
            ),
          ],
          [
            route(workflowTitleRequestTake),
            (who) => {
              if (parseActor(who.actor)?.kind !== "machine") {
                return err({
                  code: "forbidden",
                  message: "only agent runtime takes workflow title requests",
                });
              }
              return ok({ request: titleQueue.shift() ?? null });
            },
          ],
        ],
      });
    },
    async start(ctx) {
      // TurnStarted·TurnEnded·StateChanged를 reconcile 전에 구독해 replay 중 도착하는 event를 놓치지 않는다.
      unsubscribe = ctx.bus.subscribe(
        [{ types: ["TurnStarted", "TurnEnded", "StateChanged"] }],
        {
          send(event) {
            if (event.type === "StateChanged") {
              for (const change of event.payload.changes) {
                if (
                  change.name === "workflow_instances" &&
                  change.id !== null
                ) {
                  service!.notifyInstanceUpdated(change.id);
                }
              }
              return;
            }
            if (event.type === "TurnStarted") {
              const session = event.session as Id<"ses">;
              enqueueSessionWork(
                session,
                () => service!.sessionResumed(session),
                (e) => {
                  ctx.telemetry.logger.error({
                    component: "workflows",
                    event: "stall_resume_failed",
                    fields: { error: String(e) },
                  });
                },
              );
              if (turnStartedListeners.size === 0) return;
              const startedEvent: AgentTurnStartedEvent = {
                session,
                turn: event.payload.turn as Id<"trn">,
              };
              for (const fn of [...turnStartedListeners]) {
                try {
                  fn(startedEvent);
                } catch {
                  // ignore
                }
              }
              return;
            }
            if (event.type !== "TurnEnded") return;
            const endedSession = event.session as Id<"ses">;
            enqueueSessionWork(
              endedSession,
              () =>
                service!.turnEnded({
                  session: endedSession,
                  turn: event.payload.turn as Id<"trn">,
                  outcome: event.payload.outcome,
                  error: event.payload.error,
                }),
              (e) => {
                ctx.telemetry.logger.error({
                  component: "workflows",
                  event: "stall_check_failed",
                  fields: { error: String(e) },
                });
              },
            );

            if (turnEndedListeners.size === 0) return;
            const session = event.session as Id<"ses">;
            const turn = event.payload.turn as Id<"trn">;
            const outcome = event.payload.outcome;
            const status =
              outcome.kind === "completed"
                ? "completed"
                : outcome.kind === "interrupted"
                  ? "stopped"
                  : "failed";
            const errorReason =
              outcome.kind === "completed"
                ? undefined
                : mapTurnOutcomeToReason(outcome, event.payload.error?.code);
            const errorMessage =
              outcome.kind === "completed"
                ? undefined
                : (event.payload.error?.message ??
                  outcome.reason.replaceAll("_", " "));

            void (async () => {
              let lastAssistantText: string | null = null;
              if (status === "completed" && readHelper !== undefined) {
                const answer = await turnAnswer(readHelper, session, turn);
                if (answer.ok) lastAssistantText = answer.value;
              }
              const endedEvent: AgentTurnEndedEvent = {
                session,
                turn,
                status,
                ...(errorReason !== undefined ? { errorReason } : {}),
                ...(errorMessage !== undefined ? { errorMessage } : {}),
                lastAssistantText,
              };
              for (const fn of [...turnEndedListeners]) {
                try {
                  fn(endedEvent);
                } catch {
                  // ignore
                }
              }
            })();
          },
          close() {},
        },
      );
      // GUI 터미널 탭에서 사람이 직접 입력한 turn은 ledger turn 없이 돌므로 harnessMembers 알림으로 stall 복구·재판정을 잇는다.
      unsubscribePersonTurns = ctx.peek.harnessMembers?.onPersonTurn?.(
        (event) => {
          const session = event.session as Id<"ses">;
          if (event.kind === "started") {
            enqueueSessionWork(
              session,
              () => service!.sessionResumed(session),
              (e) => {
                ctx.telemetry.logger.error({
                  component: "workflows",
                  event: "stall_resume_failed",
                  fields: { error: String(e) },
                });
              },
            );
            for (const fn of [...turnStartedListeners]) {
              try {
                fn({ session });
              } catch {
                // ignore
              }
            }
            return;
          }
          const outcome: TurnOutcome =
            event.end === "completed"
              ? { kind: "completed", reason: "answer_completed" }
              : event.end === "failed"
                ? { kind: "failed", reason: "model_error" }
                : event.end === "stopped"
                  ? { kind: "failed", reason: "no_answer" }
                  : event.end === "unconfigured"
                    ? { kind: "failed", reason: "configuration_unavailable" }
                    : { kind: "failed", reason: "target_unavailable" };
          const error =
            event.failure !== null
              ? {
                  code:
                    outcome.kind === "failed" ? outcome.reason : "model_error",
                  message: event.failure.message,
                }
              : null;
          enqueueSessionWork(
            session,
            () => service!.turnEnded({ session, outcome, error }),
            (e) => {
              ctx.telemetry.logger.error({
                component: "workflows",
                event: "stall_check_failed",
                fields: { error: String(e) },
              });
            },
          );
          if (turnEndedListeners.size === 0) return;
          const status =
            event.end === "completed"
              ? "completed"
              : event.end === "stopped"
                ? "stopped"
                : "failed";
          const errorReason =
            outcome.kind === "completed"
              ? undefined
              : mapTurnOutcomeToReason(outcome, error?.code);
          const errorMessage =
            outcome.kind === "completed"
              ? undefined
              : (error?.message ?? outcome.reason.replaceAll("_", " "));
          const endedEvent: AgentTurnEndedEvent = {
            session,
            status,
            ...(errorReason !== undefined ? { errorReason } : {}),
            ...(errorMessage !== undefined ? { errorMessage } : {}),
            lastAssistantText: null,
          };
          for (const fn of [...turnEndedListeners]) {
            try {
              fn(endedEvent);
            } catch {
              // ignore
            }
          }
        },
      );
      try {
        await service!.reconcile();
      } catch (e) {
        ctx.telemetry.logger.error({
          component: "workflows",
          event: "reconcile_failed",
          fields: { error: String(e) },
        });
      }
      return ok(undefined);
    },
    closeIntake() {
      unsubscribe?.();
      unsubscribe = undefined;
      unsubscribePersonTurns?.();
      unsubscribePersonTurns = undefined;
      turnEndedListeners.clear();
      turnStartedListeners.clear();
      callsSettledListeners.clear();
      sessionWork.clear();
    },
  };
};
