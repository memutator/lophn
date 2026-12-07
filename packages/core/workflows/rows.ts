import { err, ok, type Result } from "../../base/mod.ts";
import {
  type WorkflowInstance,
  type WorkflowLine,
  type WorkflowTask,
  workflowInstanceSchema,
  workflowLineSchema,
  workflowTaskSchema,
} from "../../protocol/workflows/mod.ts";

// createSql은 INTEGER를 bigint로 준다. 1n === 1은 늘 거짓이라 Number()·String()으로 읽는다.
export function instanceFromRow(
  row: Record<string, unknown>,
): Result<WorkflowInstance> {
  let inputs: unknown;
  if (row.inputs_json !== undefined && row.inputs_json !== null) {
    try {
      inputs = JSON.parse(String(row.inputs_json));
    } catch {
      return err({ code: "internal", message: "invalid stored workflow" });
    }
  }
  const codeSnapshot =
    typeof row.code_snapshot === "string" && row.code_snapshot.length > 0
      ? row.code_snapshot
      : undefined;
  const openMode =
    row.open_mode === "tab" || row.open_mode === "background"
      ? row.open_mode
      : undefined;
  let participantModes: unknown;
  if (
    row.participant_modes_json !== undefined &&
    row.participant_modes_json !== null
  ) {
    try {
      participantModes = JSON.parse(String(row.participant_modes_json));
    } catch {
      return err({ code: "internal", message: "invalid stored workflow" });
    }
  }
  const title =
    typeof row.title === "string" && row.title.length > 0 ? row.title : null;
  const oneOff = Number(row.one_off ?? 0) === 1;
  const overridden = Number(row.overridden ?? 0) === 1;
  const flowAgent =
    typeof row.flow_agent === "string" && row.flow_agent.length > 0
      ? row.flow_agent
      : undefined;
  const editorSession =
    typeof row.editor_session === "string" && row.editor_session.length > 0
      ? row.editor_session
      : undefined;
  const worktreeId =
    typeof row.worktree_id === "string" && row.worktree_id.length > 0
      ? row.worktree_id
      : undefined;
  const parsed = workflowInstanceSchema.safeParse({
    id: row.id,
    project: row.project,
    workflow: row.workflow,
    workflow_id:
      typeof row.workflow_id === "string" && row.workflow_id.length > 0
        ? row.workflow_id
        : null,
    title,
    input: row.input,
    ...(inputs !== undefined ? { inputs } : {}),
    state: row.state,
    participants: JSON.parse(String(row.participants)),
    steps: JSON.parse(String(row.steps)),
    ...(editorSession !== undefined ? { editor_session: editorSession } : {}),
    ...(worktreeId !== undefined ? { worktree_id: worktreeId } : {}),
    started_by: JSON.parse(String(row.started_by)),
    ...(codeSnapshot !== undefined ? { code_snapshot: codeSnapshot } : {}),
    ...(openMode !== undefined ? { open_mode: openMode } : {}),
    ...(participantModes !== undefined
      ? { participant_modes: participantModes }
      : {}),
    ...(oneOff ? { one_off: true } : {}),
    ...(overridden ? { overridden: true } : {}),
    ...(flowAgent !== undefined ? { flow_agent: flowAgent } : {}),
    created_at: row.created_at,
    finished_at: row.finished_at,
    state_seq: String(row.state_seq),
  });
  return parsed.success
    ? ok(parsed.data)
    : err({ code: "internal", message: "invalid stored workflow" });
}

function parseJsonColumn(value: unknown): { ok: boolean; value: unknown } {
  if (value === undefined || value === null) return { ok: true, value: null };
  try {
    return { ok: true, value: JSON.parse(String(value)) };
  } catch {
    return { ok: false, value: null };
  }
}

export function taskFromRow(
  row: Record<string, unknown>,
): Result<WorkflowTask> {
  const assignee = parseJsonColumn(row.assignee);
  const after = parseJsonColumn(row.after_json);
  const output = parseJsonColumn(row.output_json);
  const error = parseJsonColumn(row.error_json);
  const bad = err({
    code: "internal",
    message: "invalid stored workflow task",
  } as const);
  if (!assignee.ok || !after.ok || !output.ok || !error.ok) return bad;
  const text = (v: unknown) =>
    v === undefined || v === null ? null : String(v);
  const parsed = workflowTaskSchema.safeParse({
    instance: row.instance,
    key: row.key,
    seq: Number(row.seq),
    kind: row.kind,
    step: text(row.step),
    assignee: assignee.value,
    after: after.value ?? [],
    wait: row.wait,
    state: row.state,
    handle_ref: text(row.handle_ref),
    input: text(row.input),
    output: output.value,
    error: error.value,
    added_at: row.added_at,
    started_at: text(row.started_at),
    finished_at: text(row.finished_at),
  });
  return parsed.success ? ok(parsed.data) : bad;
}

// kind에 없는 칸은 schema가 버린다(step은 ended·stopped에 없고 text는 report·started만 쓴다).
export function lineFromRow(
  row: Record<string, unknown>,
): Result<WorkflowLine> {
  const parsed = workflowLineSchema.safeParse({
    instance: row.instance,
    seq: String(row.seq),
    at: row.at,
    kind: row.kind,
    by: JSON.parse(String(row.by)),
    step: row.step,
    text: row.body,
    ...(row.data === null ? {} : JSON.parse(String(row.data))),
  });
  return parsed.success
    ? ok(parsed.data)
    : err({ code: "internal", message: "invalid stored workflow line" });
}

// 남길 줄: instance, seq, at은 appendLine이 채운다.
export type NewLine = WorkflowLine extends infer L
  ? L extends unknown
    ? Omit<L, "instance" | "seq" | "at">
    : never
  : never;

// 줄을 step, body(started·report의 글), data(나머지 칸)로 가른다.
export function lineColumns(line: NewLine): {
  step: string | null;
  body: string | null;
  data: string | null;
} {
  const {
    kind: _kind,
    by: _by,
    step,
    text,
    ...rest
  } = line as Record<string, unknown> & { step?: string | null; text?: string };
  return {
    step: step ?? null,
    body: text ?? null,
    data: Object.keys(rest).length === 0 ? null : JSON.stringify(rest),
  };
}
