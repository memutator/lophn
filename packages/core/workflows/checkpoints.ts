import { err, ok, type Result } from "../../base/mod.ts";
import type { Id } from "../../protocol/base/mod.ts";
import type { Sql } from "../../protocol/server/mod.ts";
import type {
  WorkflowCheckpoint,
  WorkflowCheckpointKind,
  WorkflowCheckpointState,
  TaskAssignee,
  WorkflowOutcomeError,
  WorkflowTask,
} from "../../protocol/workflows/mod.ts";
import type { WorkflowOutcome } from "./agent-primitive.ts";
import { redactJsonValues } from "./plan.ts";
import { insertTask, loadTask, loadTasks, updateTask } from "./store.ts";

type Query = Pick<Sql, "get" | "all">;
type Write = Pick<Sql, "get" | "run">;

export type UpsertCheckpointRowInput = {
  instance: string;
  key: string;
  kind: WorkflowCheckpointKind;
  state: WorkflowCheckpointState;
  handle_ref?: string | null;
  output?: unknown;
  error?: WorkflowOutcomeError | null;
  assignee?: TaskAssignee;
  at: string;
};

// flow의 durable checkpoint를 그 task 행에 2단계로 쓴다(started -> completed | failed | interrupted).
// 처음 쓰면 task를 더한다(step·assignee·after 없음). started_at은 처음 시각을 지키고, handle_ref는 생략하면 그대로다.
export function upsertCheckpointRow(
  sql: Write,
  input: UpsertCheckpointRowInput,
): Result<WorkflowCheckpoint> {
  const existing = loadTask(sql, input.instance, input.key);
  if (!existing.ok) return existing;
  if (existing.value === null) {
    insertTask(sql, {
      instance: input.instance,
      key: input.key,
      kind: input.kind,
      step: null,
      assignee: input.assignee ?? null,
      after: [],
      wait: "all",
      state: "started",
      handle_ref: input.handle_ref ?? null,
      at: input.at,
    });
  }
  updateTask(sql, input.instance, input.key, {
    state: input.state,
    ...(input.handle_ref !== undefined ? { handle_ref: input.handle_ref } : {}),
    ...(input.state === "completed"
      ? input.output !== undefined
        ? { output: input.output }
        : {}
      : { output: null }),
    ...(input.state === "failed" || input.state === "interrupted"
      ? input.error !== undefined
        ? { error: input.error }
        : {}
      : { error: null }),
    at: input.at,
  });
  sql.run("UPDATE workflow_tasks SET kind = ? WHERE instance = ? AND key = ?", [
    input.kind,
    input.instance,
    input.key,
  ]);
  const loaded = loadCheckpoint(sql, input.instance, input.key);
  if (!loaded.ok) return loaded;
  if (loaded.value === null) {
    return err({ code: "internal", message: "checkpoint write disappeared" });
  }
  return ok(loaded.value);
}

// task를 flow 통로의 checkpoint 모양으로 본다. pending은 flow에 없고, cancelled는 실패 값(cancelled)이다.
export function checkpointOfTask(
  task: WorkflowTask,
): WorkflowCheckpoint | null {
  const { state } = task;
  if (state === "pending") return null;
  const cancelled = state === "cancelled";
  return {
    instance: task.instance,
    key: task.key,
    kind: task.kind,
    state: state === "cancelled" ? "failed" : state,
    handle_ref: task.handle_ref,
    output: task.output,
    error:
      task.error ??
      (cancelled ? { reason: "cancelled", message: "task cancelled" } : null),
    started_at: task.started_at ?? task.added_at,
    finished_at: task.finished_at,
  };
}

export function loadCheckpoint(
  sql: Pick<Sql, "get">,
  instance: string,
  key: string,
): Result<WorkflowCheckpoint | null> {
  const task = loadTask(sql, instance, key);
  if (!task.ok) return task;
  return ok(task.value === null ? null : checkpointOfTask(task.value));
}

export function loadCheckpoints(
  sql: Query,
  instance: string,
): Result<WorkflowCheckpoint[]> {
  const tasks = loadTasks(sql, instance);
  if (!tasks.ok) return tasks;
  return ok(
    tasks.value.flatMap((task) => {
      const cp = checkpointOfTask(task);
      return cp === null ? [] : [cp];
    }),
  );
}

// checkpoint의 output과 error를 저장 전에 재귀 redaction한다. 한 문자열이라도 redaction이 끝나지 않으면 fail-closed다.
export function redactCheckpointPayload<
  T extends { output?: unknown; error?: WorkflowOutcomeError | null },
>(payload: T, redact: (text: string) => string | null): Result<T> {
  let nextOutput = payload.output;
  if (payload.output !== undefined && payload.output !== null) {
    const safeOutput = redactJsonValues(payload.output, redact);
    if (!safeOutput.ok) {
      return err({
        code: "unavailable",
        message: "workflow checkpoint redaction did not finish",
      });
    }
    nextOutput = safeOutput.value;
  }
  let nextError = payload.error;
  if (payload.error !== undefined && payload.error !== null) {
    const safeMessage = redact(payload.error.message);
    if (safeMessage === null) {
      return err({
        code: "unavailable",
        message: "workflow checkpoint redaction did not finish",
      });
    }
    nextError = {
      ...payload.error,
      message: safeMessage,
    };
  }
  return ok({
    ...payload,
    ...(payload.output !== undefined ? { output: nextOutput } : {}),
    ...(payload.error !== undefined ? { error: nextError } : {}),
  });
}

// replay 시 이미 끝났거나 중단된 checkpoint를 WorkflowOutcome으로 돌려준다(started는 null).
export function checkpointToOutcome<T>(
  checkpoint: WorkflowCheckpoint,
): WorkflowOutcome<T> | null {
  if (checkpoint.state === "completed") {
    return { ok: true, result: checkpoint.output as T };
  }
  if (checkpoint.state === "failed") {
    const rawSession =
      checkpoint.error?.session ??
      (checkpoint.handle_ref?.startsWith("ses_")
        ? checkpoint.handle_ref
        : undefined);
    const session = rawSession as Id<"ses"> | undefined;
    return {
      ok: false,
      reason: checkpoint.error?.reason ?? "internal",
      message: checkpoint.error?.message ?? "checkpoint failed",
      ...(session !== undefined ? { session } : {}),
    };
  }
  if (checkpoint.state === "interrupted") {
    const rawSession =
      checkpoint.error?.session ??
      (checkpoint.handle_ref?.startsWith("ses_")
        ? checkpoint.handle_ref
        : undefined);
    const session = rawSession as Id<"ses"> | undefined;
    return {
      ok: false,
      reason: checkpoint.error?.reason ?? "interrupted",
      message:
        checkpoint.error?.message ?? "lophn restarted while step was running",
      ...(session !== undefined ? { session } : {}),
    };
  }
  return null;
}
