import { err, ok, type Result } from "../../base/mod.ts";
import type { Id } from "../../protocol/base/mod.ts";
import {
  MESSAGE_BODY_FIELD,
  MESSAGE_BODY_OWNER_KIND,
  type PermissionMode,
  type Workspace,
} from "../../protocol/lophn-agent/mod.ts";
import type { SchemaStep, Sql } from "../../protocol/server/mod.ts";
import type {
  InstanceStep,
  Participant,
  ReportLine,
  SessionOpenMode,
  StartedBy,
  TaskAssignee,
  WorkflowInstance,
  WorkflowLine,
  WorkflowOutcomeError,
  WorkflowState,
  WorkflowTask,
  WorkflowTaskState,
} from "../../protocol/workflows/mod.ts";
import { currentHarnessIds } from "../agent-sessions/mod.ts";
import {
  instanceFromRow,
  lineColumns,
  lineFromRow,
  type NewLine,
  taskFromRow,
} from "./rows.ts";

type Query = Pick<Sql, "get" | "all">;
type Write = Pick<Sql, "get" | "run">;

// instance가 어느 정의에서 시작했는지 가리키는 정의 id다(`workflow.yaml`의 id). 일회성 instance와 정의가 없던 옛 행은 NULL이다.
// 이름 칸(`workflow`)은 시작한 때의 이름으로 남는다. WIRINGS 맨 뒤 wiring의 schemaStepsAfterTeams 끝에서 잇는다(schema-steps.lock.json).
export const WORKFLOW_ID_SCHEMA_STEP: SchemaStep = {
  id: "workflows.instances-workflow-id",
  sql: `ALTER TABLE workflow_instances ADD COLUMN workflow_id TEXT;
CREATE INDEX workflow_instances_workflow_id ON workflow_instances(workflow_id, id);`,
};

// running instance의 derived_status를 움직이는 줄 kind들. edit·started·code_updated는 진행/막힘 판정을 지우지 않는다.
export const STATUS_LINE_KINDS = [
  "handed",
  "retried",
  "report",
  "step_stalled",
  "not_handed",
  "lophn_restarted",
  "program_exited",
  "escalated",
] as const;
export type StatusLineKind = (typeof STATUS_LINE_KINDS)[number];

const STATUS_KINDS_SQL = STATUS_LINE_KINDS.map((k) => `'${k}'`).join(", ");
const MAX_REFS = 100;
const MAX_REF_LENGTH = 1024;
const MAX_INSTANCE_SESSIONS = 100;
const ASSISTANT_PREVIEW_CANDIDATES = 5;

export type InstanceSessionRow = {
  id: string;
  parent: string | null;
  agent: string;
  workspace: Workspace | null;
  step: string | null;
  lifecycle: "open" | "archived";
  in_tab: boolean;
  harness: string | null;
  cli_session: string | null;
  runs_on: string | null;
  worktree_id: string | null;
};

// 기록 event 없이 표 안에서 이어 센다.
function nextStateSeq(sql: Pick<Sql, "get">): number {
  const row = sql.get(
    "SELECT coalesce(max(state_seq), 0) + 1 AS next FROM workflow_instances",
    [],
  );
  return row === undefined ? 1 : Number(row["next"]);
}

export function insertInstance(
  sql: Write,
  instance: {
    id: Id<"wfi">;
    project: Id<"prj">;
    workflow: string;
    workflow_id?: string;
    title?: string | null;
    input: string;
    inputs?: Record<string, unknown>;
    code_snapshot?: string | null;
    open_mode?: SessionOpenMode | null;
    participant_modes?: Record<string, PermissionMode>;
    one_off?: boolean;
    overridden?: boolean;
    flow_agent?: string | null;
    editor_session?: Id<"ses"> | null;
    worktree_id?: Id<"wkt"> | null;
    participants: Record<string, Participant>;
    steps: InstanceStep[];
    started_by: StartedBy;
    created_at: string;
  },
): void {
  const cols = [
    "id",
    "project",
    "workflow",
    "input",
    "state",
    "participants",
    "steps",
    "started_by",
    "created_at",
    "state_seq",
  ];
  const values: (string | number | null)[] = [
    instance.id,
    instance.project,
    instance.workflow,
    instance.input,
    "running",
    JSON.stringify(instance.participants),
    JSON.stringify(instance.steps),
    JSON.stringify(instance.started_by),
    instance.created_at,
    nextStateSeq(sql),
  ];
  if (instance.workflow_id !== undefined) {
    cols.push("workflow_id");
    values.push(instance.workflow_id);
  }
  if (
    instance.title !== undefined &&
    instance.title !== null &&
    hasColumn(sql, "workflow_instances", "title")
  ) {
    cols.push("title");
    values.push(instance.title);
  }
  if (instance.inputs !== undefined) {
    cols.push("inputs_json");
    values.push(JSON.stringify(instance.inputs));
  }
  if (instance.code_snapshot !== undefined && instance.code_snapshot !== null) {
    cols.push("code_snapshot");
    values.push(instance.code_snapshot);
  }
  if (instance.open_mode !== undefined && instance.open_mode !== null) {
    cols.push("open_mode");
    values.push(instance.open_mode);
  }
  if (
    instance.participant_modes !== undefined &&
    Object.keys(instance.participant_modes).length > 0 &&
    hasColumn(sql, "workflow_instances", "participant_modes_json")
  ) {
    cols.push("participant_modes_json");
    values.push(JSON.stringify(instance.participant_modes));
  }
  if (
    instance.one_off === true &&
    hasColumn(sql, "workflow_instances", "one_off")
  ) {
    cols.push("one_off");
    values.push(1);
  }
  if (
    instance.overridden === true &&
    hasColumn(sql, "workflow_instances", "overridden")
  ) {
    cols.push("overridden");
    values.push(1);
  }
  if (
    instance.flow_agent !== undefined &&
    instance.flow_agent !== null &&
    hasColumn(sql, "workflow_instances", "flow_agent")
  ) {
    cols.push("flow_agent");
    values.push(instance.flow_agent);
  }
  if (
    instance.editor_session !== undefined &&
    instance.editor_session !== null &&
    hasColumn(sql, "workflow_instances", "editor_session")
  ) {
    cols.push("editor_session");
    values.push(instance.editor_session);
  }
  if (
    instance.worktree_id !== undefined &&
    instance.worktree_id !== null &&
    hasColumn(sql, "workflow_instances", "worktree_id")
  ) {
    cols.push("worktree_id");
    values.push(instance.worktree_id);
  }
  const placeholders = cols.map(() => "?").join(", ");
  sql.run(
    `INSERT INTO workflow_instances (${cols.join(", ")}) VALUES (${placeholders})`,
    values,
  );
}

export function updateInstanceTitle(
  sql: Write,
  id: string,
  title: string,
): Result<string> {
  const seq = nextStateSeq(sql);
  const changed = sql.run(
    "UPDATE workflow_instances SET title = ?, state_seq = ? WHERE id = ?",
    [title, seq, id],
  );
  return Number(changed.changes) === 1
    ? ok(String(seq))
    : err({ code: "not_found", message: "workflow instance not found" });
}

export function loadInstance(
  sql: Pick<Sql, "get">,
  id: string,
): Result<WorkflowInstance | null> {
  const row = sql.get("SELECT * FROM workflow_instances WHERE id = ?", [id]);
  return row === undefined ? ok(null) : instanceFromRow(row);
}

export function updateInstance(
  sql: Write,
  id: string,
  change: {
    state: WorkflowState;
    participants?: Record<string, Participant>;
    steps: InstanceStep[];
    finished_at: string | null;
    editor_session?: Id<"ses"> | null;
  },
): Result<void> {
  const sets = ["state = ?", "steps = ?", "finished_at = ?", "state_seq = ?"];
  const params: (string | number | null)[] = [
    change.state,
    JSON.stringify(change.steps),
    change.finished_at,
    nextStateSeq(sql),
  ];
  if (change.participants !== undefined) {
    sets.push("participants = ?");
    params.push(JSON.stringify(change.participants));
  }
  if (
    change.editor_session !== undefined &&
    hasColumn(sql, "workflow_instances", "editor_session")
  ) {
    sets.push("editor_session = ?");
    params.push(change.editor_session);
  }
  params.push(id);
  const changed = sql.run(
    `UPDATE workflow_instances SET ${sets.join(", ")} WHERE id = ?`,
    params,
  );
  return Number(changed.changes) === 1
    ? ok(undefined)
    : err({ code: "not_found", message: "workflow instance not found" });
}

// flow code 없이 시작 step으로 시작한 instance(YAML 축약형). flow는 started 줄의 step이 null이다.
export function isYamlInstance(
  sql: Pick<Sql, "get">,
  instance: string,
): boolean {
  return (
    sql.get(
      `SELECT 1 AS found FROM workflow_instances i
       WHERE i.id = ? AND i.code_snapshot IS NULL AND EXISTS (
         SELECT 1 FROM workflow_lines l
         WHERE l.instance = i.id AND l.kind = 'started' AND l.step IS NOT NULL)`,
      [instance],
    ) !== undefined
  );
}

// instance의 task 전부, 더한 순서.
export function loadTasks(
  sql: Query,
  instance: string,
): Result<WorkflowTask[]> {
  if (!hasTable(sql, "workflow_tasks")) return ok([]);
  const out: WorkflowTask[] = [];
  for (const row of sql.all(
    "SELECT * FROM workflow_tasks WHERE instance = ? ORDER BY seq, rowid",
    [instance],
  )) {
    const task = taskFromRow(row);
    if (!task.ok) return task;
    out.push(task.value);
  }
  return ok(out);
}

// 그 session이 맡은 task 전부(workflow_tasks_handle index).
export function sessionTasksOf(
  sql: Query,
  session: string,
): Result<WorkflowTask[]> {
  if (!hasTable(sql, "workflow_tasks")) return ok([]);
  const out: WorkflowTask[] = [];
  for (const row of sql.all(
    "SELECT * FROM workflow_tasks WHERE handle_ref = ? ORDER BY instance, seq",
    [session],
  )) {
    const task = taskFromRow(row);
    if (!task.ok) return task;
    out.push(task.value);
  }
  return ok(out);
}

export function loadTask(
  sql: Pick<Sql, "get">,
  instance: string,
  key: string,
): Result<WorkflowTask | null> {
  if (!hasTable(sql, "workflow_tasks")) return ok(null);
  const row = sql.get(
    "SELECT * FROM workflow_tasks WHERE instance = ? AND key = ?",
    [instance, key],
  );
  return row === undefined ? ok(null) : taskFromRow(row);
}

export function nextTaskSeq(sql: Pick<Sql, "get">, instance: string): number {
  const row = sql.get(
    "SELECT coalesce(max(seq), 0) + 1 AS next FROM workflow_tasks WHERE instance = ?",
    [instance],
  );
  return Number(row?.["next"] ?? 1);
}

export function insertTask(
  sql: Write,
  task: {
    instance: string;
    key: string;
    kind: WorkflowTask["kind"];
    step: string | null;
    assignee: TaskAssignee | null;
    after: readonly string[];
    wait: WorkflowTask["wait"];
    state: WorkflowTaskState;
    handle_ref?: string | null;
    input?: string | null;
    at: string;
  },
): void {
  sql.run(
    `INSERT INTO workflow_tasks
       (instance, key, seq, kind, step, assignee, after_json, wait, state, handle_ref, input, added_at, started_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      task.instance,
      task.key,
      nextTaskSeq(sql, task.instance),
      task.kind,
      task.step,
      task.assignee === null ? null : JSON.stringify(task.assignee),
      JSON.stringify(task.after),
      task.wait,
      task.state,
      task.handle_ref ?? null,
      task.input ?? null,
      task.at,
      task.state === "pending" ? null : task.at,
    ],
  );
}

// 준 칸만 고친다. started가 되면 started_at을 처음 한 번만 적고, 끝난 상태가 되면 finished_at을 적는다.
export function updateTask(
  sql: Write,
  instance: string,
  key: string,
  change: {
    state?: WorkflowTaskState;
    assignee?: TaskAssignee | null;
    handle_ref?: string | null;
    output?: unknown;
    error?: WorkflowOutcomeError | null;
    at: string;
  },
): void {
  const sets: string[] = [];
  const params: (string | number | null)[] = [];
  if (change.state !== undefined) {
    sets.push("state = ?");
    params.push(change.state);
    if (change.state === "started") {
      sets.push("started_at = coalesce(started_at, ?)", "finished_at = NULL");
      params.push(change.at);
    } else if (change.state !== "pending") {
      sets.push("finished_at = ?");
      params.push(change.at);
    }
  }
  if (change.assignee !== undefined) {
    sets.push("assignee = ?");
    params.push(
      change.assignee === null ? null : JSON.stringify(change.assignee),
    );
  }
  if (change.handle_ref !== undefined) {
    sets.push("handle_ref = ?");
    params.push(change.handle_ref);
  }
  if (change.output !== undefined) {
    sets.push("output_json = ?");
    params.push(change.output === null ? null : JSON.stringify(change.output));
  }
  if (change.error !== undefined) {
    sets.push("error_json = ?");
    params.push(change.error === null ? null : JSON.stringify(change.error));
  }
  if (sets.length === 0) return;
  params.push(instance, key);
  sql.run(
    `UPDATE workflow_tasks SET ${sets.join(", ")} WHERE instance = ? AND key = ?`,
    params,
  );
}

// seq는 그 instance 안에서 이어 센다. 한 tx 안에서 여럿 남겨도 이어진다.
export function appendLine(
  sql: Write,
  instance: string,
  at: string,
  line: NewLine,
): string {
  const next = Number(
    sql.get(
      "SELECT coalesce(max(seq), 0) + 1 AS next FROM workflow_lines WHERE instance = ?",
      [instance],
    )?.["next"] ?? 1,
  );
  const { step, body, data } = lineColumns(line);
  sql.run(
    `INSERT INTO workflow_lines (instance, seq, at, kind, by, step, body, data)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [instance, next, at, line.kind, JSON.stringify(line.by), step, body, data],
  );
  return String(next);
}

function parseLines(rows: Record<string, unknown>[]): Result<WorkflowLine[]> {
  const lines: WorkflowLine[] = [];
  for (const row of rows) {
    const line = lineFromRow(row);
    if (!line.ok) return line;
    lines.push(line.value);
  }
  return ok(lines);
}

// seq > after 오름차순. limit이 null이면 끝까지다.
export function loadLines(
  sql: Query,
  instance: string,
  page: { after: number; limit: number | null },
): Result<WorkflowLine[]> {
  return parseLines(
    sql.all(
      `SELECT * FROM workflow_lines WHERE instance = ? AND seq > ?
     ORDER BY seq LIMIT ?`,
      [instance, page.after, page.limit ?? -1],
    ),
  );
}

// step마다 seq가 가장 큰 report 줄이다.
export function lastReports(
  sql: Query,
  instance: string,
): Result<Record<string, ReportLine>> {
  const lines = parseLines(
    sql.all(
      `SELECT * FROM workflow_lines AS l
     WHERE instance = ? AND kind = 'report' AND seq = (
       SELECT max(seq) FROM workflow_lines
       WHERE instance = l.instance AND kind = 'report' AND step = l.step
     )`,
      [instance],
    ),
  );
  if (!lines.ok) return lines;
  const reports: Record<string, ReportLine> = {};
  for (const line of lines.value) {
    if (line.kind === "report") reports[line.step] = line;
  }
  return ok(reports);
}

export function lastLine(
  sql: Query,
  instance: string,
): Result<WorkflowLine | null> {
  const lines = parseLines(
    sql.all(
      "SELECT * FROM workflow_lines WHERE instance = ? ORDER BY seq DESC LIMIT 1",
      [instance],
    ),
  );
  return lines.ok ? ok(lines.value[0] ?? null) : lines;
}

function parseInstances(
  rows: Record<string, unknown>[],
): Result<WorkflowInstance[]> {
  const instances: WorkflowInstance[] = [];
  for (const row of rows) {
    const instance = instanceFromRow(row);
    if (!instance.ok) return instance;
    instances.push(instance.value);
  }
  return ok(instances);
}

// 새것이 앞이다. 준 칸은 모두 AND로 건다. after는 page 마지막 instance id다.
export function listInstances(
  sql: Query,
  filter: {
    project: string;
    workflow_id?: string;
    state?: WorkflowState;
    one_off?: boolean;
    after?: string;
    limit: number;
  },
): Result<WorkflowInstance[]> {
  const where = ["project = ?"];
  const params: (string | number)[] = [filter.project];
  if (filter.workflow_id !== undefined) {
    where.push("workflow_id = ?");
    params.push(filter.workflow_id);
  }
  if (filter.state !== undefined) {
    where.push("state = ?");
    params.push(filter.state);
  }
  if (
    filter.one_off !== undefined &&
    hasColumn(sql, "workflow_instances", "one_off")
  ) {
    where.push("one_off = ?");
    params.push(filter.one_off ? 1 : 0);
  }
  if (filter.after !== undefined) {
    where.push("id < ?");
    params.push(filter.after);
  }
  params.push(filter.limit);
  return parseInstances(
    sql.all(
      `SELECT * FROM workflow_instances WHERE ${where.join(" AND ")}
     ORDER BY id DESC LIMIT ?`,
      params,
    ),
  );
}

// 모든 project의 running instance.
export function runningInstances(sql: Query): Result<WorkflowInstance[]> {
  return parseInstances(
    sql.all(
      "SELECT * FROM workflow_instances WHERE state = 'running' ORDER BY id",
      [],
    ),
  );
}

// 특정 상위 workflow instance가 workflow() primitive로 띄운 직계 자식 sub-workflow instance 목록.
export function loadChildInstances(
  sql: Query,
  parentInstance: string,
): Result<WorkflowInstance[]> {
  return parseInstances(
    sql.all(
      `SELECT * FROM workflow_instances
       WHERE started_by ->> '$.kind' = 'workflow'
         AND started_by ->> '$.instance' = ?
       ORDER BY id ASC`,
      [parentInstance],
    ),
  );
}

// idle-exit가 보는 일. project를 가리지 않고 running인 instance가 있으면 true다.
export function hasActivity(sql: Query): Result<boolean> {
  const row = sql.get(
    "SELECT EXISTS (SELECT 1 FROM workflow_instances WHERE state = 'running') AS busy",
    [],
  );
  return ok(Number(row?.["busy"] ?? 0) === 1);
}

// derived_status를 결정하는 가장 나중 줄의 kind. cursor로 자른 페이지 밖 이력도 보려고 표에서 바로 읽는다.
export function lastStatusLineKind(
  sql: Pick<Sql, "get">,
  instance: string,
): StatusLineKind | null {
  const row = sql.get(
    `SELECT kind FROM workflow_lines
     WHERE instance = ? AND kind IN (${STATUS_KINDS_SQL})
     ORDER BY seq DESC LIMIT 1`,
    [instance],
  );
  return row === undefined ? null : (String(row["kind"]) as StatusLineKind);
}

// report 줄에 명시적으로 적힌 refs 경로만 순서대로 중복 없이 모은다. 파일 시스템 추정은 하지 않는다.
export function loadReportRefs(sql: Query, instance: string): string[] {
  const rows = sql.all(
    `SELECT json_extract(data, '$.refs') AS refs FROM workflow_lines
     WHERE instance = ? AND kind = 'report' AND json_type(data, '$.refs') = 'array'
     ORDER BY seq LIMIT 500`,
    [instance],
  );
  const seen = new Set<string>();
  for (const row of rows) {
    if (seen.size >= MAX_REFS) break;
    const raw = row["refs"];
    if (typeof raw !== "string") continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      continue;
    }
    if (!Array.isArray(parsed)) continue;
    for (const item of parsed) {
      if (
        typeof item === "string" &&
        item.length > 0 &&
        item.length <= MAX_REF_LENGTH
      ) {
        seen.add(item);
        if (seen.size >= MAX_REFS) break;
      }
    }
  }
  return [...seen];
}

// workflow 표만 올린 단위 test DB에서 sessions·turns 표가 없을 때 깨지지 않게 확인한다.
export function hasTable(sql: Pick<Sql, "get">, name: string): boolean {
  return (
    sql.get(
      "SELECT 1 AS found FROM sqlite_master WHERE type = 'table' AND name = ?",
      [name],
    ) !== undefined
  );
}

// 초기 schema만 올린 단위 test DB에서 나중에 더한 열 유무를 확인한다.
export function hasColumn(
  sql: Pick<Sql, "get">,
  table: string,
  column: string,
): boolean {
  return (
    sql.get(
      `SELECT 1 AS found FROM pragma_table_info('${table}') WHERE name = ?`,
      [column],
    ) !== undefined
  );
}

// 이 instance의 workflow_origin을 가진 session 목록(sessions_workflow_instance partial index 사용).
export function loadInstanceSessions(
  sql: Query,
  instance: string,
): InstanceSessionRow[] {
  if (!hasTable(sql, "sessions")) return [];
  const hasWorktree = hasColumn(sql, "sessions", "worktree_id");
  const rows = sql.all(
    `SELECT id, agent, workspace_kind, workspace_id, lifecycle, in_tab, harness, runs_on, spawned_by,
            workflow_origin ->> '$.step' AS origin_step${hasWorktree ? ", worktree_id" : ""}
     FROM sessions
     WHERE workflow_origin IS NOT NULL AND workflow_origin ->> '$.instance' = ?
     ORDER BY created_seq LIMIT ?`,
    [instance, MAX_INSTANCE_SESSIONS],
  );
  const clis = hasTable(sql, "session_harness_ids")
    ? currentHarnessIds(
        sql,
        rows.map((row) => String(row["id"])),
      )
    : new Map<string, string>();
  return rows.map((row) => {
    const kind =
      row["workspace_kind"] === null || row["workspace_kind"] === undefined
        ? null
        : String(row["workspace_kind"]);
    const id =
      row["workspace_id"] === null || row["workspace_id"] === undefined
        ? null
        : String(row["workspace_id"]);
    return {
      id: String(row["id"]),
      parent:
        row["spawned_by"] === null || row["spawned_by"] === undefined
          ? null
          : String(row["spawned_by"]),
      agent: String(row["agent"]),
      workspace:
        (kind === "project" || kind === "app") && id !== null
          ? ({ kind, id } as Workspace)
          : null,
      step: typeof row["origin_step"] === "string" ? row["origin_step"] : null,
      lifecycle: String(row["lifecycle"]) === "archived" ? "archived" : "open",
      in_tab: Number(row["in_tab"] ?? 0) === 1,
      harness:
        row["harness"] === null || row["harness"] === undefined
          ? null
          : String(row["harness"]),
      cli_session: clis.get(String(row["id"])) ?? null,
      runs_on:
        row["runs_on"] === null || row["runs_on"] === undefined
          ? null
          : String(row["runs_on"]),
      worktree_id:
        row["worktree_id"] === null || row["worktree_id"] === undefined
          ? null
          : String(row["worktree_id"]),
    };
  });
}

// 가장 마지막 turn이 실패로 끝났으면 그 이유를 돌려준다. 새 turn이 돌거나 완료했으면 null이다.
export function lastFailedTurnReason(
  sql: Pick<Sql, "get">,
  session: string,
): string | null {
  const row = sql.get(
    `SELECT state, outcome_kind, outcome_reason FROM turns
     WHERE session = ? ORDER BY rowid DESC LIMIT 1`,
    [session],
  );
  if (
    row === undefined ||
    String(row["state"]) !== "finished" ||
    String(row["outcome_kind"]) !== "failed"
  ) {
    return null;
  }
  const reason = row["outcome_reason"];
  return typeof reason === "string" && reason.length > 0 ? reason : null;
}

// 이 session이 자기 답으로 남긴 최근 assistant 메시지 blob 참조(최신순).
export function lastAssistantMessageBlobs(
  sql: Query,
  session: string,
): { hash: string; size: number }[] {
  const rows = sql.all(
    `SELECT m.body AS hash, r.size_bytes AS size_bytes
     FROM messages m
     JOIN blob_refs r
       ON r.owner_kind = ? AND r.owner_key = m.id AND r.field = ?
     WHERE m.session = ? AND m.from_kind = 'agent' AND m.from_ref = ?
     ORDER BY m.created_seq DESC LIMIT ?`,
    [
      MESSAGE_BODY_OWNER_KIND,
      MESSAGE_BODY_FIELD,
      session,
      session,
      ASSISTANT_PREVIEW_CANDIDATES,
    ],
  );
  const out: { hash: string; size: number }[] = [];
  for (const row of rows) {
    const hash = row["hash"];
    const size = row["size_bytes"];
    if (
      typeof hash === "string" &&
      (typeof size === "bigint" || typeof size === "number")
    ) {
      out.push({ hash, size: Number(size) });
    }
  }
  return out;
}
