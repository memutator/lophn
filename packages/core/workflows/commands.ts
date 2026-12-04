import { err, ok, type Result } from "../../base/mod.ts";
import { type Id, parseActor } from "../../protocol/base/mod.ts";
import { textBlocks } from "../../protocol/lophn-agent/content-block.ts";
import type { PermissionMode } from "../../protocol/lophn-agent/mod.ts";
import type {
  CommandDefinition,
  RequestContext,
  Tx,
} from "../../protocol/server/mod.ts";
import {
  type HandoffPlan,
  type HandResult,
  type InstanceStep,
  type NewTaskRow,
  type NotHandedReason,
  type Participant,
  type StartedBy,
  type WorkflowEdit,
  type WorkflowInstance,
  type WorkflowState,
  workflowCheckpointUpsert,
  workflowInstanceApply,
  workflowInstanceCreate,
  workflowInstanceRename,
  workflowInstanceSetAiTitle,
} from "../../protocol/workflows/mod.ts";
import { objectGraphRead } from "../object-graph/ports.ts";
import { FAILURE_TEXTS, type Router, routerFor } from "../router/mod.ts";
import { lophnEvent } from "../storage/ledger/after-commit.ts";
import {
  WORKFLOW_SNAPSHOT_BLOB_FIELD_NAME,
  WORKFLOW_SNAPSHOT_BLOB_OWNER_KIND,
  WORKFLOW_SNAPSHOT_BLOB_PURPOSE,
} from "./checkpoint-schema.ts";
import { upsertCheckpointRow } from "./checkpoints.ts";
import { remoteCallsOf } from "./remote.ts";
import type { NewLine } from "./rows.ts";
import { EMPTY_FILE_SHA256, parseSnapshotManifest } from "./snapshot.ts";
import {
  appendLine,
  hasColumn,
  hasTable,
  insertInstance,
  insertTask,
  isYamlInstance,
  loadInstance,
  loadTask,
  updateInstance,
  updateInstanceTitle,
  updateTask,
} from "./store.ts";
import { isOpenTask } from "./tasks.ts";
import { renameWorkflowTitle } from "./title-schema.ts";

function registerSnapshotBlobRefs(
  tx: Tx,
  ctx: RequestContext,
  instance: string,
  manifestJson: string | null | undefined,
): Result<void> {
  if (
    manifestJson === undefined ||
    manifestJson === null ||
    typeof tx.registerBlobRef !== "function" ||
    !hasTable(tx.sql, "blob_refs")
  ) {
    return ok(undefined);
  }
  const parsed = parseSnapshotManifest(manifestJson);
  if (!parsed.ok) return parsed;
  const seen = new Set<string>();
  for (const file of parsed.value.files) {
    if (
      file.size_bytes === undefined ||
      file.size_bytes === 0 ||
      file.blob_id === EMPTY_FILE_SHA256 ||
      seen.has(file.blob_id)
    ) {
      continue;
    }
    seen.add(file.blob_id);
    const exists = tx.sql.get(
      `SELECT 1 AS found FROM blob_refs
       WHERE owner_kind = ? AND owner_key = ? AND field = ? AND hash = ?`,
      [
        WORKFLOW_SNAPSHOT_BLOB_OWNER_KIND,
        instance,
        WORKFLOW_SNAPSHOT_BLOB_FIELD_NAME,
        file.blob_id,
      ],
    );
    if (exists !== undefined) continue;
    const registered = tx.registerBlobRef({
      owner_kind: WORKFLOW_SNAPSHOT_BLOB_OWNER_KIND,
      owner_key: instance,
      field: WORKFLOW_SNAPSHOT_BLOB_FIELD_NAME,
      registered_seq: "1",
      source: {
        kind: "prepared",
        blob: {
          preparation: file.blob_id,
          principal: ctx.principal,
          purpose: WORKFLOW_SNAPSHOT_BLOB_PURPOSE,
          hash: file.blob_id,
          size_bytes: file.size_bytes,
        },
      },
    });
    if (!registered.ok) return registered;
  }
  return ok(undefined);
}

function fail(
  code: "forbidden" | "not_found" | "conflict",
  message: string,
): Result<never> {
  return err({ code, message });
}

const notMachine = (ctx: RequestContext) =>
  parseActor(ctx.actor)?.kind !== "machine";

const LOPHN = { kind: "lophn" } as const;

// 한 command 동안 메모리에 모은 변화다. 끝에 updateInstance를 한 번 부른다.
type Draft = {
  state: WorkflowState;
  participants: Record<string, Participant>;
  steps: InstanceStep[];
  finished_at: string | null;
  editor_session?: Id<"ses"> | null;
};

type Scope = {
  tx: Tx;
  instance: string;
  // 다른 컴퓨터로 넘기는 mail의 이름과 보내는 workspace.
  workflow: string;
  project: string;
  // `lophn` event의 started_by다. 듣는 쪽이 자기가 시작한 instance의 event를 걸러낸다.
  startedBy: StartedBy["kind"];
  at: string;
  participantModes?: Record<string, PermissionMode>;
  // YAML task 행을 고친다(flow의 task는 checkpoint 쓰기가 고친다).
  tracksTasks: boolean;
  draft: Draft;
};

function workflowEventBase(
  scope: Pick<Scope, "instance" | "workflow" | "project" | "startedBy">,
) {
  return {
    instance: scope.instance as Id<"wfi">,
    workflow: scope.workflow,
    project: scope.project as Id<"prj">,
    started_by: scope.startedBy,
    workspace: { kind: "project" as const, id: scope.project as Id<"prj"> },
  };
}

const addLine = (scope: Scope, line: NewLine) =>
  appendLine(scope.tx.sql, scope.instance, scope.at, line);

// running이었을 때만 끝을 기록한다. 같은 끝을 두 번 남기지 않는다.
function endDraft(scope: Scope): void {
  if (scope.draft.state !== "running") return;
  addLine(scope, { kind: "ended", by: LOPHN });
  scope.draft.state = "ended";
  scope.draft.finished_at = scope.at;
}

// YAML instance는 열린 task(pending·started·failed·interrupted)가 하나도 없으면 끝난다. 어떤 변화가 그렇게 했는지는 보지 않는다.
function endWhenClosed(scope: Scope): void {
  if (!scope.tracksTasks || scope.draft.state !== "running") return;
  const open = scope.tx.sql.get(
    `SELECT 1 AS found FROM workflow_tasks
     WHERE instance = ? AND state IN ('pending', 'started', 'failed', 'interrupted') LIMIT 1`,
    [scope.instance],
  );
  if (open === undefined) endDraft(scope);
}

// 하네스 선택 오류는 session을 열기 전에 생긴다. YAML은 그 task만 막고 다른 Router 오류는 tx를 되돌린다.
function handOff(
  scope: Scope,
  router: (tx: Tx) => Result<Router>,
  plan: HandoffPlan,
): Result<HandResult> {
  const notHanded = (
    reason: NotHandedReason,
    message: string,
  ): Result<HandResult> => {
    addLine(scope, {
      kind: "not_handed",
      by: LOPHN,
      step: plan.step,
      task: plan.task,
      reason,
      message,
    });
    if (scope.tracksTasks) {
      updateTask(scope.tx.sql, scope.instance, plan.task, {
        state: "failed",
        ...(plan.assignee !== null ? { assignee: plan.assignee } : {}),
        error: { reason: "unavailable", message },
        at: scope.at,
      });
    }
    return ok({
      task: plan.task,
      step: plan.step,
      outcome: "not_handed",
      reason,
      message,
    });
  };
  if (plan.unresolved !== null) {
    return notHanded(plan.unresolved.reason, plan.unresolved.message);
  }
  const delivery = plan.delivery!;
  const made = router(scope.tx);
  if (!made.ok) return made;
  if ("remote" in delivery) {
    if (plan.harness_choice !== undefined) {
      return notHanded(
        "unresolved",
        "harness choices require a local participant",
      );
    }
    // 다른 컴퓨터의 참가자: call mail로 낸다. 받은 session은 그 컴퓨터가 받은 뒤에 안다.
    const sent = made.value.sendStep(scope.tx, {
      instance: scope.instance,
      step: plan.step,
      task: plan.task,
      workflow: scope.workflow,
      workspace: { kind: "project", id: scope.project },
      peer: {
        machine: delivery.remote.machine,
        computer: delivery.remote.computer,
      },
      address: delivery.remote.address,
      body: textBlocks(delivery.body),
    });
    // 넘길 수 없는 step(redaction 뒤 64 KiB를 넘는 글, 그 사이 private이 된 project)은 이 컴퓨터의 넘기기처럼 not_handed 줄이다.
    if (!sent.ok) {
      if (
        sent.error.code !== "invalid_input" &&
        sent.error.code !== "forbidden"
      ) {
        return sent;
      }
      return notHanded("unresolved", sent.error.message);
    }
    return handed(scope, plan, null, {
      machine: delivery.remote.machine,
      computer: delivery.remote.computer,
      call: sent.value.call,
    });
  }
  // 권한 단계는 맡은 agent가 아니라 그 task가 채우는 자리(role)로 정한다. 다른 agent에게 맡겨도 set_participant보다 넓어지지 않는다.
  const participantMode =
    plan.permission_mode ??
    (plan.participant !== null
      ? scope.participantModes?.[plan.participant]
      : undefined);
  const routeInput: Parameters<Router["route"]>[1] & {
    permissionMode?: PermissionMode;
  } = {
    from: { kind: "program" },
    to: delivery.to,
    reply: "result",
    body: textBlocks(delivery.body),
    refs: [],
    reply_to: null,
    dedup: null,
    kind: "call",
    delivery: "next_turn",
    workflow: { instance: scope.instance as Id<"wfi">, task: plan.task },
    workflowOrigin: {
      project: scope.project as Id<"prj">,
      workflow: scope.workflow,
      instance: scope.instance as Id<"wfi">,
      step: plan.step,
    },
    ...(plan.open !== undefined ? { open: plan.open } : {}),
    ...(participantMode !== undefined
      ? { permissionMode: participantMode }
      : {}),
    ...(plan.worktree_id !== undefined
      ? { worktreeId: plan.worktree_id as Id<"wkt"> }
      : {}),
    ...(plan.credential !== undefined ? { credential: plan.credential } : {}),
    ...(plan.harness_account !== undefined
      ? { harnessAccount: plan.harness_account }
      : {}),
    // 사람 step(by: me / human())은 사람이 바로 대화·질문(ask)·승인에 답하는 자리이므로 attended turn으로 연다.
    ...(plan.harness_choice === undefined
      ? {}
      : { harnessChoice: plan.harness_choice }),
    unattended: !plan.human_turn,
  };
  const routed = made.value.route(scope.tx, routeInput);
  if (!routed.ok) {
    return scope.tracksTasks &&
      routed.error.code === "invalid_input" &&
      routed.error.details?.field === "harness_choice"
      ? notHanded("unresolved", routed.error.message)
      : routed;
  }
  if (routed.value.state === "failed") {
    return notHanded("unresolved", FAILURE_TEXTS[routed.value.fail_reason!]);
  }
  return handed(scope, plan, routed.value.session as Id<"ses">, null);
}

function handed(
  scope: Scope,
  plan: HandoffPlan,
  receiver: Id<"ses"> | null,
  remote: { machine: string; computer: string; call: string } | null,
): Result<HandResult> {
  addLine(scope, {
    kind: "handed",
    by: LOPHN,
    step: plan.step,
    task: plan.task,
    participant: plan.participant!,
    receiver,
    human_turn: plan.human_turn,
    cause: plan.cause,
    session: plan.session,
    remote,
  });
  if (scope.tracksTasks) {
    updateTask(scope.tx.sql, scope.instance, plan.task, {
      state: "started",
      ...(plan.assignee !== null ? { assignee: plan.assignee } : {}),
      handle_ref: receiver ?? remote?.call ?? null,
      error: null,
      at: scope.at,
    });
  }
  lophnEvent(scope.tx, "workflow.step_handed", {
    ...workflowEventBase(scope),
    step: plan.step,
    to: plan.human_turn ? "human" : "agent",
    session: receiver,
  });
  // ended는 넘긴 뒤에만 running으로 돌아온다. 못 넘긴 고치기가 아무도 일하지 않는 running을 만들지 않는다.
  if (scope.draft.state === "ended") {
    scope.draft.state = "running";
    scope.draft.finished_at = null;
  }
  return ok({
    task: plan.task,
    step: plan.step,
    outcome: "handed",
    receiver,
    human_turn: plan.human_turn,
  });
}

function insertNewTasks(scope: Scope, rows: readonly NewTaskRow[]): void {
  for (const row of rows) {
    insertTask(scope.tx.sql, {
      instance: scope.instance,
      key: row.key,
      kind: row.kind,
      step: row.step,
      assignee: row.assignee,
      after: row.after,
      wait: row.wait,
      state: "pending",
      input: row.input,
      at: scope.at,
    });
  }
}

// 열린 task를 취소한다. 다른 컴퓨터로 보낸 열린 call은 거둔다(이 컴퓨터의 session turn은 service가 commit 뒤에 멈춘다).
function cancelTasks(
  scope: Scope,
  router: (tx: Tx) => Result<Router>,
  keys: readonly string[],
  message: string,
): Result<void> {
  if (keys.length === 0) return ok(undefined);
  const openRemote = new Set(remoteCallsOf(scope.tx.sql, scope.instance));
  const withdraw: string[] = [];
  for (const key of keys) {
    const task = loadTask(scope.tx.sql, scope.instance, key);
    if (!task.ok) return task;
    if (task.value === null || !isOpenTask(task.value)) continue;
    updateTask(scope.tx.sql, scope.instance, key, {
      state: "cancelled",
      error: { reason: "cancelled", message },
      at: scope.at,
    });
    const ref = task.value.handle_ref;
    if (ref !== null && openRemote.has(ref)) withdraw.push(ref);
  }
  if (withdraw.length === 0) return ok(undefined);
  const made = router(scope.tx);
  if (!made.ok) return made;
  for (const call of withdraw) {
    const withdrawn = made.value.cancel(scope.tx, { kind: "human" }, { call });
    if (!withdrawn.ok) return withdrawn;
  }
  return ok(undefined);
}

// 정의(step)와 참가자 고치기. task 더하기·취소는 command가 tasks 입력으로 한다.
function editInstance(
  participants: Record<string, Participant>,
  steps: InstanceStep[],
  edit: WorkflowEdit,
): Result<{
  participants: Record<string, Participant>;
  steps: InstanceStep[];
  step: string | null;
}> {
  const index = (name: string) => steps.findIndex((s) => s.name === name);
  switch (edit.op) {
    case "add_task": {
      // 아직 없는 step 이름이면 그 정의를 끝에 더한다(prompt와 참가자 by를 service가 확인했다).
      if (index(edit.step) >= 0 || edit.prompt === undefined) {
        return ok({ participants, steps, step: edit.step });
      }
      const def: InstanceStep = {
        name: edit.step,
        by: edit.by!,
        with: edit.with ?? null,
        prompt: edit.prompt,
        in: edit.in ?? "",
        out: edit.out ?? "",
        next: edit.next ?? [],
        ...(edit.open !== undefined ? { open: edit.open } : {}),
        ...(edit.worktree === "new" || edit.worktree === "inherit"
          ? { worktree: edit.worktree }
          : {}),
      };
      return ok({ participants, steps: [...steps, def], step: edit.step });
    }
    case "cancel_task":
      return ok({ participants, steps, step: null });
    case "update_step": {
      const at = index(edit.name);
      if (at < 0) return fail("not_found", "step not found");
      const next = [...steps];
      // undefined는 덮지 않는다. with: null은 비운다. open·worktree·parallel·needs·join: null은 지운다.
      const patch = Object.fromEntries(
        Object.entries(edit.patch).filter(
          ([k, v]) =>
            v !== undefined &&
            !(
              (k === "open" ||
                k === "worktree" ||
                k === "parallel" ||
                k === "needs" ||
                k === "join") &&
              v === null
            ),
        ),
      );
      const updated = { ...next[at]!, ...patch };
      if (edit.patch.open === null) delete updated.open;
      if (edit.patch.worktree === null) delete updated.worktree;
      if (edit.patch.parallel === null) delete updated.parallel;
      if (edit.patch.needs === null) delete updated.needs;
      if (edit.patch.join === null) delete updated.join;
      next[at] = updated;
      return ok({ participants, steps: next, step: edit.name });
    }
    case "remove_step": {
      const at = index(edit.name);
      if (at < 0) return fail("not_found", "step not found");
      return ok({
        participants,
        steps: steps.filter((_, i) => i !== at),
        step: edit.name,
      });
    }
    case "set_participant": {
      return ok({
        participants: { ...participants, [edit.key]: edit.participant },
        steps,
        step: null,
      });
    }
    case "remove_participant": {
      if (!Object.hasOwn(participants, edit.key)) {
        return fail("not_found", "participant not found");
      }
      const next = { ...participants };
      delete next[edit.key];
      return ok({ participants: next, steps, step: null });
    }
  }
}

export function createWorkflowCommands(
  router: (tx: Tx) => Result<Router> = routerFor,
): {
  create: CommandDefinition<typeof workflowInstanceCreate>;
  apply: CommandDefinition<typeof workflowInstanceApply>;
  upsertCheckpoint: CommandDefinition<typeof workflowCheckpointUpsert>;
  rename: CommandDefinition<typeof workflowInstanceRename>;
  setAiTitle: CommandDefinition<typeof workflowInstanceSetAiTitle>;
} {
  // before는 이 command가 시작할 때의 저장 상태다. running에서 ended가 되거나 stopped가 아니던 것이 stopped가 되면 끝을 낸다.
  function finish(
    tx: Tx,
    scope: Scope,
    before: WorkflowState,
  ): Result<WorkflowInstance> {
    const updated = updateInstance(tx.sql, scope.instance, scope.draft);
    if (!updated.ok) return updated;
    const after = scope.draft.state;
    if (after !== before && (after === "ended" || after === "stopped")) {
      lophnEvent(tx, "workflow.ended", {
        ...workflowEventBase(scope),
        outcome: after === "ended" ? "completed" : "stopped",
      });
    }
    const loaded = loadInstance(tx.sql, scope.instance);
    if (!loaded.ok) return loaded;
    const instance = loaded.value!;
    return ok(instance);
  }

  return {
    create: {
      route: workflowInstanceCreate,
      handle(tx, ctx, input) {
        if (notMachine(ctx)) {
          return fail("forbidden", "only core creates a workflow instance");
        }
        if (
          tx
            .port(objectGraphRead)
            .state({ kind: "project", id: input.project }) === "missing"
        ) {
          return fail("not_found", "project not found");
        }
        if (
          tx.sql.get("SELECT id FROM workflow_instances WHERE id = ?", [
            input.id,
          ])
        ) {
          return fail("conflict", "workflow instance id already exists");
        }
        const registered = registerSnapshotBlobRefs(
          tx,
          ctx,
          input.id,
          input.code_snapshot,
        );
        if (!registered.ok) return registered;
        const at = tx.now();
        const plan = input.handoff;
        insertInstance(tx.sql, {
          id: input.id as Id<"wfi">,
          project: input.project as Id<"prj">,
          workflow: input.workflow,
          ...(input.workflow_id != null
            ? { workflow_id: input.workflow_id }
            : {}),
          ...(input.title !== undefined ? { title: input.title } : {}),
          input: input.input,
          ...(input.inputs !== undefined ? { inputs: input.inputs } : {}),
          ...(input.code_snapshot !== undefined
            ? { code_snapshot: input.code_snapshot }
            : {}),
          ...(input.open_mode !== undefined
            ? { open_mode: input.open_mode }
            : {}),
          ...(input.participant_modes !== undefined
            ? { participant_modes: input.participant_modes }
            : {}),
          ...(input.one_off === true ? { one_off: true } : {}),
          ...(input.overridden === true ? { overridden: true } : {}),
          ...(input.flow_agent !== undefined
            ? { flow_agent: input.flow_agent }
            : {}),
          ...(input.editor_session !== undefined
            ? { editor_session: input.editor_session as Id<"ses"> | null }
            : {}),
          ...(input.worktree_id !== undefined
            ? { worktree_id: input.worktree_id as Id<"wkt"> | null }
            : {}),
          participants: input.participants,
          steps: input.steps,
          started_by: input.started_by,
          created_at: at,
        });
        const scope: Scope = {
          tx,
          instance: input.id,
          workflow: input.workflow,
          project: input.project,
          startedBy: input.started_by.kind,
          at,
          ...(input.participant_modes !== undefined
            ? { participantModes: input.participant_modes }
            : {}),
          tracksTasks: plan !== null,
          draft: {
            state: "running",
            participants: input.participants,
            steps: input.steps,
            finished_at: null,
          },
        };
        addLine(scope, {
          kind: "started",
          by: input.started_by,
          step: plan?.step ?? null,
          text: input.input,
        });
        let handedFirst: HandResult | null = null;
        if (plan !== null) {
          insertTask(tx.sql, {
            instance: input.id,
            key: plan.task,
            kind: plan.human_turn ? "human" : "agent",
            step: plan.step,
            assignee: plan.assignee,
            after: [],
            wait: "all",
            state: "pending",
            at,
          });
          const one = handOff(scope, router, plan);
          if (!one.ok) return one;
          handedFirst = one.value;
        }
        const instance = finish(tx, scope, "running");
        return instance.ok
          ? ok({ instance: instance.value, handed: handedFirst })
          : instance;
      },
    },
    apply: {
      route: workflowInstanceApply,
      handle(tx, ctx, input, compare) {
        if (notMachine(ctx)) {
          return fail("forbidden", "only core changes a workflow instance");
        }
        const loaded = loadInstance(tx.sql, input.instance);
        if (!loaded.ok) return loaded;
        const current = loaded.value;
        if (current === null) {
          return fail("not_found", "workflow instance not found");
        }
        if (
          tx
            .port(objectGraphRead)
            .state({ kind: "project", id: current.project }) === "missing"
        ) {
          return fail("not_found", "project not found");
        }
        if (current.state_seq !== compare.state_seq) {
          return fail("conflict", "workflow instance changed");
        }
        const change = input.change;
        const scope: Scope = {
          tx,
          instance: input.instance,
          workflow: current.workflow,
          project: current.project,
          startedBy: current.started_by.kind,
          at: tx.now(),
          ...(current.participant_modes !== undefined
            ? { participantModes: current.participant_modes }
            : {}),
          // flow의 agent()·human() 넘기기(handoff)는 checkpoint 쓰기가 그 task를 고친다.
          tracksTasks:
            change.kind !== "handoff" && isYamlInstance(tx.sql, input.instance),
          draft: {
            state: current.state,
            participants: current.participants,
            steps: current.steps,
            finished_at: current.finished_at,
          },
        };
        const stopped = current.state === "stopped";
        // stopped면 넘기지 않는다. 늦게 온 report의 줄만 남긴다.
        const plans: HandoffPlan[] = stopped ? [] : (input.handoffs ?? []);
        let line: string;
        const handedAll: HandResult[] = [];
        const handAll = (): Result<void> => {
          for (const p of plans) {
            const done = handOff(scope, router, p);
            if (!done.ok) return done;
            handedAll.push(done.value);
          }
          return ok(undefined);
        };
        // 새 task를 만들고, 취소하고, 시작할 task를 넘긴다. YAML instance만 task를 고친다.
        const applyTasks = (message: string): Result<void> => {
          if (stopped) return ok(undefined);
          if (scope.tracksTasks) {
            insertNewTasks(scope, input.tasks?.create ?? []);
            const cancelled = cancelTasks(
              scope,
              router,
              input.tasks?.cancel ?? [],
              message,
            );
            if (!cancelled.ok) return cancelled;
          }
          return handAll();
        };
        switch (change.kind) {
          case "report": {
            // 다른 컴퓨터의 참가자가 낸 report: 그 step을 넘긴 call의 reply mail이어야 하고 한 번만 적용한다.
            if (input.mail !== undefined) {
              const made = router(tx);
              if (!made.ok) return made;
              const accepted = made.value.acceptStepReport(tx, input.mail);
              if (!accepted.ok) return accepted;
            }
            line = addLine(scope, {
              kind: "report",
              by: input.by,
              step: change.step,
              task: change.task,
              text: change.text,
              next: change.next,
              session: change.session,
              ...(change.refs !== undefined ? { refs: change.refs } : {}),
              ...(change.data !== undefined ? { data: change.data } : {}),
            });
            if (input.by.kind === "program") {
              // flow는 넘기지 않는다. stopped나 ended 뒤의 report는 줄만 남고 다시 running이 되지 않는다.
              if (
                scope.draft.state === "running" &&
                change.next.includes("end")
              ) {
                endDraft(scope);
              }
              break;
            }
            // 다른 컴퓨터가 next 없이(또는 고를 수 없는 next로) 낸 결과: call은 닫혔지만 어디로 가는지 정하지 않았다. task는 stall로 사람에게 보인다.
            if (
              input.mail !== undefined &&
              change.next.length === 0 &&
              !stopped &&
              change.task !== null &&
              scope.tracksTasks
            ) {
              const message = `${input.by.kind === "remote" ? input.by.computer : "the other computer"} finished the step without a usable next step (lophn result --next); add the next task with lophn workflow add`;
              addLine(scope, {
                kind: "step_stalled",
                by: LOPHN,
                step: change.step,
                task: change.task,
                session: null,
                reason: "no_next",
                message,
              });
              updateTask(tx.sql, input.instance, change.task, {
                state: "interrupted",
                error: { reason: "stalled", message },
                at: scope.at,
              });
              break;
            }
            if (stopped || change.next.length === 0 || change.task === null) {
              break;
            }
            if (scope.tracksTasks) {
              const answered = loadTask(tx.sql, input.instance, change.task);
              if (!answered.ok) return answered;
              if (answered.value?.assignee?.human === true) {
                lophnEvent(tx, "workflow.human_answered", {
                  ...workflowEventBase(scope),
                  step: change.step,
                });
              }
              updateTask(tx.sql, input.instance, change.task, {
                state: "completed",
                output: {
                  summary: change.text,
                  ...(change.refs !== undefined ? { refs: change.refs } : {}),
                  ...(change.data !== undefined ? { data: change.data } : {}),
                },
                error: null,
                at: scope.at,
              });
            }
            const done = applyTasks(
              "superseded when another task in its join finished first",
            );
            if (!done.ok) return done;
            break;
          }
          case "edit": {
            if (stopped) {
              return fail("conflict", "workflow instance is stopped");
            }
            const edited = editInstance(
              scope.draft.participants,
              scope.draft.steps,
              change.edit,
            );
            if (!edited.ok) return edited;
            const definitionChanged =
              edited.value.steps !== scope.draft.steps ||
              edited.value.participants !== scope.draft.participants;
            scope.draft.participants = edited.value.participants;
            scope.draft.steps = edited.value.steps;
            if (
              definitionChanged &&
              hasColumn(tx.sql, "workflow_instances", "overridden")
            ) {
              tx.sql.run(
                "UPDATE workflow_instances SET overridden = 1 WHERE id = ?",
                [input.instance],
              );
            }
            const task =
              change.edit.op === "add_task"
                ? (input.tasks?.create?.[0]?.key ?? null)
                : change.edit.op === "cancel_task"
                  ? change.edit.task
                  : null;
            line = addLine(scope, {
              kind: "edit",
              by: input.by,
              op: change.edit.op,
              step: edited.value.step,
              task,
              detail: change.edit,
            });
            const done = applyTasks(
              change.edit.op === "cancel_task"
                ? "cancelled by an edit"
                : "superseded when another task in its join finished first",
            );
            if (!done.ok) return done;
            break;
          }
          case "stop": {
            if (stopped) {
              return fail("conflict", "workflow instance is stopped");
            }
            line = addLine(scope, {
              kind: "stopped",
              by: input.by as { kind: "user" },
            });
            // 다른 컴퓨터로 넘긴 열린 step을 거둔다(낼 call mail을 지우고 cancel mail을 낸다). 끝난 call은 그대로다.
            const calls = remoteCallsOf(tx.sql, input.instance);
            if (calls.length > 0) {
              const made = router(tx);
              if (!made.ok) return made;
              for (const call of calls) {
                const withdrawn = made.value.cancel(
                  tx,
                  { kind: "human" },
                  { call },
                );
                if (!withdrawn.ok) return withdrawn;
              }
            }
            // 멈춘 run의 열린 task는 다시 돌지 않는다.
            tx.sql.run(
              `UPDATE workflow_tasks SET state = 'cancelled', finished_at = ?,
                 error_json = json_object('reason', 'cancelled', 'message', 'workflow stopped')
               WHERE instance = ? AND state IN ('pending', 'started', 'failed', 'interrupted')`,
              [scope.at, input.instance],
            );
            scope.draft.state = "stopped";
            scope.draft.finished_at ??= scope.at;
            break;
          }
          case "lophn_restarted": {
            line = addLine(scope, {
              kind: "lophn_restarted",
              by: LOPHN,
              step: change.step,
              task: change.task,
              receiver: change.receiver,
            });
            if (scope.tracksTasks && change.task !== null) {
              const task = loadTask(tx.sql, input.instance, change.task);
              if (!task.ok) return task;
              if (task.value?.state === "started") {
                updateTask(tx.sql, input.instance, change.task, {
                  state: "interrupted",
                  error: {
                    reason: "interrupted",
                    message: "lophn restarted while the task was running",
                    session: change.receiver,
                  },
                  at: scope.at,
                });
              }
            }
            break;
          }
          case "program_exited": {
            // 정상 종료(code === 0)만 ended로 닫는다. 비정상 종료·미처리 예외는 running을 유지해 blocked + Resume 가능으로 둔다.
            line = addLine(scope, {
              kind: "program_exited",
              by: LOPHN,
              code: change.code,
              stderr_tail: change.stderr_tail,
            });
            if (change.code === 0) {
              endDraft(scope);
            }
            break;
          }
          case "flow_restarted": {
            // 재시작으로 끊긴 flow instance는 lophn_restarted 줄을 남기고 running(blocked)으로 둔다.
            line = addLine(scope, {
              kind: "lophn_restarted",
              by: LOPHN,
              step: null,
              task: null,
              receiver: null,
            });
            break;
          }
          case "step_stalled": {
            line = addLine(scope, {
              kind: "step_stalled",
              by: LOPHN,
              step: change.step,
              task: change.task,
              session: change.session,
              ...(change.reason !== undefined ? { reason: change.reason } : {}),
              ...(change.message !== undefined
                ? { message: change.message }
                : {}),
            });
            const stalledTask =
              scope.tracksTasks && change.task !== null
                ? loadTask(tx.sql, input.instance, change.task)
                : null;
            if (stalledTask !== null && !stalledTask.ok) return stalledTask;
            if (stalledTask?.value?.state === "started") {
              updateTask(tx.sql, input.instance, change.task!, {
                state: "interrupted",
                error: {
                  reason: "stalled",
                  message: change.message ?? "the turn ended without a result",
                  ...(change.session !== null
                    ? { session: change.session as Id<"ses"> }
                    : {}),
                },
                at: scope.at,
              });
            }
            break;
          }
          case "retried": {
            if (scope.draft.state !== "running") {
              return fail("conflict", "workflow instance is not running");
            }
            line = addLine(scope, {
              kind: "retried",
              by: { kind: "user" },
              step: change.step,
              task: change.task,
              session: change.session,
            });
            const task =
              change.task === null
                ? null
                : loadTask(tx.sql, input.instance, change.task);
            if (task !== null && !task.ok) return task;
            const humanTask = task?.value?.assignee?.human === true;
            if (change.session !== null && change.body !== undefined) {
              const made = router(tx);
              if (!made.ok) return made;
              // 기록된 같은 session에만 넣는다(fallback: "new" 없음 — 새 session으로 처음부터 돌리지 않는다).
              const routed = made.value.route(tx, {
                from: { kind: "program" },
                to: { session: change.session as Id<"ses"> },
                reply: "result",
                body: textBlocks(change.body),
                refs: [],
                reply_to: null,
                dedup: null,
                kind: "call",
                delivery: "next_turn",
                workflow: {
                  instance: scope.instance as Id<"wfi">,
                  task: change.task ?? change.step,
                },
                workflowOrigin: {
                  project: scope.project as Id<"prj">,
                  workflow: scope.workflow,
                  instance: scope.instance as Id<"wfi">,
                  step: change.step,
                },
                unattended: !humanTask,
              });
              if (!routed.ok) return routed;
              if (routed.value.state === "failed") {
                return fail(
                  "conflict",
                  FAILURE_TEXTS[routed.value.fail_reason!],
                );
              }
            }
            if (
              change.session !== null &&
              scope.tracksTasks &&
              change.task !== null
            ) {
              updateTask(tx.sql, input.instance, change.task, {
                state: "started",
                error: null,
                at: scope.at,
              });
            } else if (change.session === null) {
              const done = handAll();
              if (!done.ok) return done;
            }
            break;
          }
          case "code_updated": {
            if (stopped) {
              return fail("conflict", "workflow instance is stopped");
            }
            const registered = registerSnapshotBlobRefs(
              tx,
              ctx,
              input.instance,
              change.code_snapshot,
            );
            if (!registered.ok) return registered;
            const sets = ["code_snapshot = ?"];
            const params: (string | number | null)[] = [change.code_snapshot];
            if (
              change.overridden === true &&
              hasColumn(tx.sql, "workflow_instances", "overridden")
            ) {
              sets.push("overridden = 1");
            }
            if (
              change.flow_agent !== undefined &&
              hasColumn(tx.sql, "workflow_instances", "flow_agent")
            ) {
              sets.push("flow_agent = ?");
              params.push(change.flow_agent);
            }
            params.push(input.instance);
            tx.sql.run(
              `UPDATE workflow_instances SET ${sets.join(", ")} WHERE id = ?`,
              params,
            );
            line = addLine(scope, {
              kind: "code_updated",
              by: input.by,
            });
            break;
          }
          case "escalated": {
            if (stopped) {
              return fail("conflict", "workflow instance is stopped");
            }
            line = addLine(scope, {
              kind: "escalated",
              by: input.by,
              step: change.step,
              text: change.text,
            });
            break;
          }
          case "handoff": {
            if (stopped) {
              return fail("conflict", "workflow instance is stopped");
            }
            if (plans.length === 0) {
              return fail("conflict", "handoff plan is required");
            }
            const done = handAll();
            if (!done.ok) return done;
            const lastSeq = tx.sql.get(
              "SELECT max(seq) AS seq FROM workflow_lines WHERE instance = ?",
              [input.instance],
            );
            line = String(lastSeq?.["seq"] ?? 1);
            break;
          }
          case "set_editor_session": {
            scope.draft.editor_session = change.session as Id<"ses"> | null;
            const lastSeq = tx.sql.get(
              "SELECT max(seq) AS seq FROM workflow_lines WHERE instance = ?",
              [input.instance],
            );
            line = String(lastSeq?.["seq"] ?? 1);
            break;
          }
        }
        endWhenClosed(scope);
        const instance = finish(tx, scope, current.state);
        return instance.ok
          ? ok({ instance: instance.value, line, handed: handedAll })
          : instance;
      },
    },
    upsertCheckpoint: {
      route: workflowCheckpointUpsert,
      handle(tx, ctx, input) {
        if (notMachine(ctx)) {
          return fail("forbidden", "only core writes a workflow checkpoint");
        }
        const loaded = loadInstance(tx.sql, input.instance);
        if (!loaded.ok) return loaded;
        if (loaded.value === null) {
          return fail("not_found", "workflow instance not found");
        }
        const before = loadTask(tx.sql, input.instance, input.key);
        if (!before.ok) return before;
        const upserted = upsertCheckpointRow(tx.sql, {
          instance: input.instance,
          key: input.key,
          kind: input.kind,
          state: input.state,
          ...(input.handle_ref !== undefined
            ? { handle_ref: input.handle_ref }
            : {}),
          ...(input.output !== undefined ? { output: input.output } : {}),
          ...(input.error !== undefined ? { error: input.error } : {}),
          ...(input.assignee !== undefined ? { assignee: input.assignee } : {}),
          at: tx.now(),
        });
        if (!upserted.ok) return upserted;
        // 사람 checkpoint(flow의 human())가 처음 completed가 된 때가 사람의 답이다.
        if (
          input.kind === "human" &&
          input.state === "completed" &&
          before.value?.state !== "completed"
        ) {
          lophnEvent(tx, "workflow.human_answered", {
            ...workflowEventBase({
              instance: loaded.value.id,
              workflow: loaded.value.workflow,
              project: loaded.value.project,
              startedBy: loaded.value.started_by.kind,
            }),
            step: before.value?.step ?? null,
          });
        }
        return ok({ checkpoint: upserted.value });
      },
    },
    rename: {
      route: workflowInstanceRename,
      handle(tx, ctx, input) {
        if (parseActor(ctx.actor)?.kind !== "user") {
          return fail("forbidden", "only the user renames a workflow instance");
        }
        const loaded = loadInstance(tx.sql, input.instance);
        if (!loaded.ok) return loaded;
        const current = loaded.value;
        if (current === null) {
          return fail("not_found", "workflow instance not found");
        }
        const checked = renameWorkflowTitle(input.title);
        if (!checked.ok) return checked;
        if (current.title === checked.value) {
          return ok({
            id: current.id,
            title: checked.value,
            state_seq: current.state_seq,
          });
        }
        const updated = updateInstanceTitle(tx.sql, current.id, checked.value);
        if (!updated.ok) return updated;
        return ok({
          id: current.id,
          title: checked.value,
          state_seq: updated.value,
        });
      },
    },
    setAiTitle: {
      route: workflowInstanceSetAiTitle,
      handle(tx, ctx, input) {
        if (notMachine(ctx)) {
          return fail(
            "forbidden",
            "only core sets a workflow instance AI title",
          );
        }
        const loaded = loadInstance(tx.sql, input.instance);
        if (!loaded.ok) return loaded;
        const current = loaded.value;
        if (current === null) {
          return fail("not_found", "workflow instance not found");
        }
        const checked = renameWorkflowTitle(input.title);
        if (!checked.ok) return checked;
        const currentTitle = current.title ?? null;
        if (currentTitle !== input.expected || currentTitle === checked.value) {
          return ok({
            id: current.id,
            title: currentTitle,
            changed: false,
            state_seq: current.state_seq,
          });
        }
        const updated = updateInstanceTitle(tx.sql, current.id, checked.value);
        if (!updated.ok) return updated;
        return ok({
          id: current.id,
          title: checked.value,
          changed: true,
          state_seq: updated.value,
        });
      },
    },
  };
}
