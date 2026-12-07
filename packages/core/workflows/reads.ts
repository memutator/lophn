import { readFileSync } from "node:fs";
import { err, ok, parseSeq } from "../../base/mod.ts";
import {
  createProductRedactor,
  type TextRedactor,
} from "../../base/redaction/mod.ts";
import type { Id } from "../../protocol/base/mod.ts";
import { MESSAGE_CONTENT_MAX_BYTES } from "../../protocol/lophn-agent/mod.ts";
import type {
  ReadDefinition,
  ReadSnapshot,
  Sql,
} from "../../protocol/server/mod.ts";
import {
  type DerivedStatus,
  type RemoteStep,
  type WorkflowChildSummary,
  type WorkflowInstance,
  type WorkflowLine,
  type WorkflowSessionNode,
  type WorkflowState,
  type WorkflowTask,
  type WorkflowWorktreeSummary,
  workflowFolder,
  workflowInstanceActivity,
  workflowInstanceList,
  workflowInstanceRead,
} from "../../protocol/workflows/mod.ts";
import { dataRootOf } from "../lophn-agent/agents/mod.ts";
import {
  bodyContentOf,
  readHarnessLaunch,
} from "../lophn-agent/session/mod.ts";
import { sessionStateOf } from "../lophn-agent/session/state.ts";
import { objectPathFor } from "../storage/blobs/mod.ts";
import { KNOWN_SECRETS, type KnownSecretMatch } from "../storage/ledger/mod.ts";
import { definitionPlace, hasDefinitionsTable } from "./definitions.ts";
import { remoteStepsOf } from "./remote.ts";
import { hasWorkflowSnapshotChanged } from "./snapshot.ts";
import {
  hasActivity,
  hasColumn,
  hasTable,
  type InstanceSessionRow,
  isYamlInstance,
  lastAssistantMessageBlobs,
  lastFailedTurnReason,
  lastLine,
  lastReports,
  lastStatusLineKind,
  listInstances,
  loadChildInstances,
  loadInstance,
  loadInstanceSessions,
  loadLines,
  loadReportRefs,
  loadTasks,
  type StatusLineKind,
} from "./store.ts";

const LINES = 200;

// 목록은 run마다 상태와 한 줄 글만 보인다. report의 data는 flow가 넣은 값이라 run을 열었을 때만 싣는다.
function summaryLine(line: WorkflowLine | null): WorkflowLine | null {
  if (line?.kind !== "report" || line.data === undefined) return line;
  const { data: _data, ...rest } = line;
  return rest;
}
const PAGE = 50;
const PREVIEW_MAX_CHARS = 160;
const PREVIEW_SOURCE = {
  concern: "workflows",
  revision: "1",
  scope: "session-preview",
};

export type WorkflowReadDeps = {
  /** test에서 blob root를 명시할 때 쓴다. 생략하면 ledger 파일 위치로 푼다. */
  dataRoot?: string;
  /** test에서 파일 읽기를 바꿀 때 쓴다. */
  readBlobFile?: (path: string) => Uint8Array | null;
};

type Query = Pick<Sql, "get" | "all">;

function defaultReadBlobFile(path: string): Uint8Array | null {
  try {
    return readFileSync(path);
  } catch {
    return null;
  }
}

function knownSecretsOf(snapshot: ReadSnapshot): KnownSecretMatch | undefined {
  if (typeof snapshot.port !== "function") return undefined;
  try {
    return snapshot.port(KNOWN_SECRETS);
  } catch {
    return undefined;
  }
}

// 공백과 줄바꿈을 한 칸으로 접고 최대 max자로 자른다(UTF-16 서로게이트 쌍 중간에서 자르지 않는다).
export function truncatePreview(text: string, max = PREVIEW_MAX_CHARS): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  let end = max - 1;
  const code = flat.charCodeAt(end - 1);
  if (code >= 0xd800 && code <= 0xdbff) end -= 1;
  return `${flat.slice(0, end)}…`;
}

// 저장 상태(running|ended|stopped)와 task·연결 세션·원격 step 상태(flow는 줄도)에서 계산 상태(derived_status)를 구한다.
// YAML: 막힌(failed·interrupted) task가 있으면 blocked, 사람 task가 돌면 needs_you다.
// flow: task 실패는 code가 받는 값이라 막힘이 아니다. 끝난 process·stall·재시작 줄과 처리되지 않은 interrupted가 막힘이다.
export function deriveWorkflowStatus(input: {
  state: WorkflowState;
  flow: boolean;
  latestStatusLine: StatusLineKind | null;
  sessions: readonly Pick<WorkflowSessionNode, "waiting_for">[];
  remoteSteps: readonly Pick<RemoteStep, "delivery">[];
  tasks: readonly Pick<WorkflowTask, "kind" | "state" | "assignee">[];
}): DerivedStatus {
  if (input.state === "ended") return "ended";
  if (input.state === "stopped") return "stopped";
  if (input.sessions.some((s) => s.waiting_for !== null)) return "needs_you";
  const held = input.remoteSteps.some((step) => step.delivery === "held");
  if (!input.flow) {
    if (
      input.tasks.some((t) => t.state === "failed" || t.state === "interrupted")
    ) {
      return "blocked";
    }
    if (
      held ||
      input.tasks.some((t) => t.state === "started" && t.assignee?.human)
    ) {
      return "needs_you";
    }
    return "working";
  }
  if (
    input.latestStatusLine === "step_stalled" ||
    input.latestStatusLine === "not_handed" ||
    input.latestStatusLine === "lophn_restarted" ||
    input.latestStatusLine === "program_exited"
  ) {
    return "blocked";
  }
  const tasks = input.tasks;
  const lastInterruptedIdx = tasks.findLastIndex(
    (t) => t.state === "interrupted",
  );
  if (lastInterruptedIdx >= 0) {
    // 이후 새 task가 시작·완료됐거나 사용자가 retried/escalated/report로 진행시켰으면 미처리 중단이 아니다.
    const progressedAfter =
      tasks.length - 1 > lastInterruptedIdx ||
      input.latestStatusLine === "retried" ||
      input.latestStatusLine === "report" ||
      input.latestStatusLine === "escalated";
    if (!progressedAfter) return "blocked";
  }
  if (
    input.latestStatusLine === "escalated" ||
    tasks.some((t) => t.kind === "human" && t.state === "started") ||
    held
  ) {
    return "needs_you";
  }
  return "working";
}

const OPEN_STATES = new Set(["pending", "started", "failed", "interrupted"]);

export function openTasksOf(tasks: readonly WorkflowTask[]) {
  return tasks
    .filter((t) => OPEN_STATES.has(t.state) && !t.key.includes("/"))
    .map((t) => ({
      task: t.key,
      step: t.step,
      state: t.state,
      human_turn: t.assignee?.human === true || t.kind === "human",
    }));
}

function sessionLiveState(
  sql: Pick<Sql, "get">,
  row: InstanceSessionRow,
  tables: { turns: boolean; toolCalls: boolean },
): Pick<WorkflowSessionNode, "state" | "waiting_for"> {
  if (row.runs_on !== null || !tables.turns) {
    return { state: "unknown", waiting_for: null };
  }
  if (tables.toolCalls) {
    const derived = sessionStateOf(sql, row.id);
    // GUI 터미널 팀원은 ledger turn 루프를 타지 않아 도는 turn이 없으면 실제 상태를 알 수 없다.
    if (row.in_tab && row.lifecycle === "open" && derived.state === "idle") {
      return { state: "unknown", waiting_for: null };
    }
    return derived;
  }
  const running =
    sql.get(
      "SELECT 1 AS found FROM turns WHERE session = ? AND state = 'running' LIMIT 1",
      [row.id],
    ) !== undefined;
  if (running) return { state: "running", waiting_for: null };
  return row.in_tab && row.lifecycle === "open"
    ? { state: "unknown", waiting_for: null }
    : { state: "idle", waiting_for: null };
}

function assistantPreviewOf(
  sql: Query,
  session: string,
  dataRoot: string | null,
  readBlobFile: (path: string) => Uint8Array | null,
  redact: TextRedactor,
): string | null {
  if (dataRoot === null) return null;
  for (const blob of lastAssistantMessageBlobs(sql, session)) {
    if (blob.size < 1 || blob.size > MESSAGE_CONTENT_MAX_BYTES) continue;
    const bytes = readBlobFile(objectPathFor(dataRoot, blob.hash));
    if (bytes === null) continue;
    const content = bodyContentOf(bytes);
    if (!content.ok) continue;
    const raw = content.value.parts
      .flatMap((part) => (part.kind === "text" ? [part.text] : []))
      .join("\n");
    if (raw.trim() === "") continue;
    // 자르기 전에 먼저 redaction해야 잘린 secret 앞부분이 새지 않는다.
    const safe = redact(PREVIEW_SOURCE, "text/plain", raw);
    if (safe === null) return null;
    const preview = truncatePreview(safe, PREVIEW_MAX_CHARS);
    if (preview !== "") return preview;
  }
  return null;
}

// session의 마지막 agent 메시지 글의 앞 160자(redaction을 먼저 거친 것). 읽을 수 없으면 null이다. a2a session 목록이 같은 길이로 보인다.
export function lastAnswerOf(
  view: { sql: Query } & Partial<Pick<ReadSnapshot, "port">>,
  session: string,
): string | null {
  if (!hasTable(view.sql, "messages") || !hasTable(view.sql, "blob_refs")) {
    return null;
  }
  const root = dataRootOf(view.sql, undefined);
  if (!root.ok) return null;
  return assistantPreviewOf(
    view.sql,
    session,
    root.value,
    defaultReadBlobFile,
    createProductRedactor(knownSecretsOf(view as ReadSnapshot)),
  );
}

function buildSessionNodes(
  snapshot: ReadSnapshot,
  instance: string,
  deps: WorkflowReadDeps,
): WorkflowSessionNode[] {
  const rows = loadInstanceSessions(snapshot.sql, instance);
  if (rows.length === 0) return [];
  const tables = {
    turns: hasTable(snapshot.sql, "turns"),
    toolCalls: hasTable(snapshot.sql, "tool_calls"),
    messages: hasTable(snapshot.sql, "messages"),
    blobRefs: hasTable(snapshot.sql, "blob_refs"),
  };
  const redact = createProductRedactor(knownSecretsOf(snapshot));
  const root =
    tables.messages && tables.blobRefs
      ? dataRootOf(snapshot.sql, deps.dataRoot)
      : err({ code: "unavailable", message: "no messages" });
  const dataRoot = root.ok ? root.value : null;
  const readBlobFile = deps.readBlobFile ?? defaultReadBlobFile;
  return rows.map((row) => {
    const live = sessionLiveState(snapshot.sql, row, tables);
    const rawError =
      tables.turns && row.runs_on === null
        ? lastFailedTurnReason(snapshot.sql, row.id)
        : null;
    const lastError =
      rawError === null ? null : redact(PREVIEW_SOURCE, "text/plain", rawError);
    const lastPreview =
      tables.messages && tables.blobRefs && row.runs_on === null
        ? assistantPreviewOf(
            snapshot.sql,
            row.id,
            dataRoot,
            readBlobFile,
            redact,
          )
        : null;
    return {
      session: row.id as Id<"ses">,
      parent: row.parent as Id<"ses"> | null,
      agent: row.agent,
      workspace: row.workspace,
      ...(row.step === null ? {} : { step: row.step }),
      state: live.state,
      waiting_for: live.waiting_for,
      last_assistant_preview: lastPreview,
      last_error: lastError,
      ...(row.in_tab ? { in_tab: true } : {}),
      ...(row.harness !== null ? { harness: row.harness } : {}),
      ...(row.cli_session !== null ? { cli_session: row.cli_session } : {}),
      ...(row.worktree_id !== null
        ? { worktree_id: row.worktree_id as Id<"wkt"> }
        : {}),
    };
  });
}

function hasWaitingSession(sql: Query, instance: string): boolean {
  const rows = loadInstanceSessions(sql, instance);
  if (rows.length === 0) return false;
  const tables = {
    turns: hasTable(sql, "turns"),
    toolCalls: hasTable(sql, "tool_calls"),
  };
  if (!tables.turns || !tables.toolCalls) return false;
  for (const row of rows) {
    if (row.lifecycle !== "open" || row.runs_on !== null) continue;
    if (sessionStateOf(sql, row.id).waiting_for !== null) return true;
  }
  return false;
}

function deriveSummaryStatus(
  sql: Query,
  instance: WorkflowInstance,
  tasks: readonly WorkflowTask[],
): DerivedStatus {
  if (instance.state === "ended" || instance.state === "stopped") {
    return instance.state;
  }
  const waiting = hasWaitingSession(sql, instance.id);
  const flow = !isYamlInstance(sql, instance.id);
  return deriveWorkflowStatus({
    state: instance.state,
    flow,
    latestStatusLine:
      waiting || !flow ? null : lastStatusLineKind(sql, instance.id),
    sessions: waiting ? [{ waiting_for: "approval" }] : [],
    remoteSteps: waiting ? [] : remoteStepsOf(sql, instance.id),
    tasks,
  });
}

export function createWorkflowReads(deps: WorkflowReadDeps = {}): {
  read: ReadDefinition<typeof workflowInstanceRead>;
  list: ReadDefinition<typeof workflowInstanceList>;
  activity: ReadDefinition<typeof workflowInstanceActivity>;
} {
  return {
    read: {
      route: workflowInstanceRead,
      handle(snapshot, _ctx, input) {
        let after = 0;
        if (input.cursor !== undefined) {
          const seq = parseSeq(input.cursor);
          if (!seq.ok) {
            return err({ code: "invalid_input", message: "invalid cursor" });
          }
          after = Number(seq.value);
        }
        const found = loadInstance(snapshot.sql, input.instance);
        if (!found.ok) return found;
        if (found.value === null) {
          return err({
            code: "not_found",
            message: "workflow instance not found",
          });
        }
        const reports = lastReports(snapshot.sql, input.instance);
        if (!reports.ok) return reports;
        const loaded = loadLines(snapshot.sql, input.instance, {
          after,
          limit: LINES + 1,
        });
        if (!loaded.ok) return loaded;
        const tasksLoaded = loadTasks(snapshot.sql, input.instance);
        if (!tasksLoaded.ok) return tasksLoaded;
        const launches = new Map(
          (hasColumn(snapshot.sql, "sessions", "harness_launch")
            ? snapshot.sql.all(
                `select t.key, s.harness_launch
             from workflow_tasks t join sessions s on s.id = t.handle_ref
             where t.instance = ? and s.harness_launch is not null`,
                [input.instance],
              )
            : []
          ).map((row) => [
            String(row.key),
            readHarnessLaunch(row.harness_launch),
          ]),
        );
        const childInstancesLoaded = loadChildInstances(
          snapshot.sql,
          input.instance,
        );
        if (!childInstancesLoaded.ok) return childInstancesLoaded;
        const children: WorkflowChildSummary[] = [];
        for (const child of childInstancesLoaded.value) {
          const childTasks = loadTasks(snapshot.sql, child.id);
          if (!childTasks.ok) return childTasks;
          children.push({
            instance: child.id,
            workflow: child.workflow,
            workflow_id: child.workflow_id ?? null,
            title: child.title ?? null,
            state: child.state,
            derived_status: deriveSummaryStatus(
              snapshot.sql,
              child,
              childTasks.value,
            ),
            started_at: child.created_at,
            ended_at: child.finished_at,
          });
        }
        const lines = loaded.value.slice(0, LINES);
        const remoteSteps = remoteStepsOf(snapshot.sql, input.instance);
        const sessions = buildSessionNodes(snapshot, input.instance, deps);
        const worktreeIds = new Set<string>();
        if (found.value.worktree_id != null) {
          worktreeIds.add(found.value.worktree_id);
        }
        for (const s of sessions) {
          if (s.worktree_id != null) worktreeIds.add(s.worktree_id);
        }
        const worktrees: WorkflowWorktreeSummary[] = [];
        if (
          worktreeIds.size > 0 &&
          hasTable(snapshot.sql, "project_worktrees")
        ) {
          const ids = [...worktreeIds];
          const placeholders = ids.map(() => "?").join(", ");
          const wtRows = snapshot.sql.all(
            `SELECT id, branch, label, path, status, provenance
             FROM project_worktrees
             WHERE id IN (${placeholders})`,
            ids,
          );
          const byId = new Map(wtRows.map((r) => [String(r["id"]), r]));
          for (const id of ids) {
            const row = byId.get(id);
            if (row === undefined) continue;
            worktrees.push({
              id: String(row["id"]) as Id<"wkt">,
              branch:
                row["branch"] === null || row["branch"] === undefined
                  ? null
                  : String(row["branch"]),
              label: String(row["label"] ?? ""),
              path: String(row["path"] ?? ""),
              status: String(
                row["status"],
              ) as WorkflowWorktreeSummary["status"],
              provenance: String(
                row["provenance"],
              ) as WorkflowWorktreeSummary["provenance"],
            });
          }
        }
        const refs = loadReportRefs(snapshot.sql, input.instance);
        const flow = !isYamlInstance(snapshot.sql, input.instance);
        const derivedStatus = deriveWorkflowStatus({
          state: found.value.state,
          flow,
          latestStatusLine:
            found.value.state === "running" && flow
              ? lastStatusLineKind(snapshot.sql, input.instance)
              : null,
          sessions,
          remoteSteps,
          tasks: tasksLoaded.value,
        });
        let codeChanged: boolean | undefined;
        if (
          flow &&
          found.value.one_off !== true &&
          typeof found.value.code_snapshot === "string" &&
          found.value.code_snapshot.length > 0
        ) {
          const root = dataRootOf(snapshot.sql, deps.dataRoot);
          const folder =
            found.value.workflow_id != null && hasDefinitionsTable(snapshot.sql)
              ? (() => {
                  const at = definitionPlace(
                    snapshot.sql,
                    found.value.workflow_id!,
                  );
                  return at !== null && at.project === found.value.project
                    ? at.name
                    : null;
                })()
              : found.value.workflow;
          if (root.ok && folder !== null) {
            codeChanged = hasWorkflowSnapshotChanged(
              workflowFolder(root.value, found.value.project, folder),
              found.value.code_snapshot,
            );
          }
        }
        return ok({
          instance: found.value,
          last_reports: reports.value,
          lines,
          remote_steps: remoteSteps,
          derived_status: derivedStatus,
          sessions,
          refs,
          tasks: tasksLoaded.value.map((task) => {
            const launch = launches.get(task.key);
            return launch == null ? task : { ...task, harness_launch: launch };
          }),
          children,
          ...(worktrees.length > 0 ? { worktrees } : {}),
          ...(codeChanged === undefined ? {} : { code_changed: codeChanged }),
          as_of_seq: snapshot.as_of_seq,
          next_cursor:
            loaded.value.length > LINES ? lines[lines.length - 1]!.seq : null,
        });
      },
    },
    list: {
      route: workflowInstanceList,
      handle(snapshot, _ctx, input) {
        const loaded = listInstances(snapshot.sql, {
          project: input.project,
          ...(input.workflow_id === undefined
            ? {}
            : { workflow_id: input.workflow_id }),
          ...(input.state === undefined ? {} : { state: input.state }),
          ...(input.one_off === undefined ? {} : { one_off: input.one_off }),
          ...(input.cursor === undefined ? {} : { after: input.cursor }),
          limit: PAGE + 1,
        });
        if (!loaded.ok) return loaded;
        const page = loaded.value.slice(0, PAGE);
        const instances = [];
        for (const instance of page) {
          const last = lastLine(snapshot.sql, instance.id);
          if (!last.ok) return last;
          const tasks = loadTasks(snapshot.sql, instance.id);
          if (!tasks.ok) return tasks;
          const derivedStatus = deriveSummaryStatus(
            snapshot.sql,
            instance,
            tasks.value,
          );
          instances.push({
            id: instance.id,
            project: instance.project,
            workflow: instance.workflow,
            workflow_id: instance.workflow_id ?? null,
            title: instance.title ?? null,
            state: instance.state,
            open_tasks: openTasksOf(tasks.value),
            input: instance.input,
            ...(instance.inputs !== undefined
              ? { inputs: instance.inputs }
              : {}),
            started_by: instance.started_by,
            ...(instance.worktree_id != null
              ? { worktree_id: instance.worktree_id }
              : {}),
            ...(instance.one_off === true ? { one_off: true } : {}),
            ...(instance.overridden === true ? { overridden: true } : {}),
            created_at: instance.created_at,
            finished_at: instance.finished_at,
            last_line: summaryLine(last.value),
            derived_status: derivedStatus,
          });
        }
        return ok({
          instances,
          as_of_seq: snapshot.as_of_seq,
          next_cursor:
            loaded.value.length > PAGE ? page[page.length - 1]!.id : null,
        });
      },
    },
    activity: {
      route: workflowInstanceActivity,
      handle(snapshot) {
        const busy = hasActivity(snapshot.sql);
        return busy.ok
          ? ok({
              busy: busy.value,
              as_of_seq: snapshot.as_of_seq,
              next_cursor: null,
            })
          : busy;
      },
    },
  };
}
