import { err, ok, type Result } from "../../../base/mod.ts";
import type { Id } from "../../../protocol/base/ids.ts";
import {
  type AgentId,
  DEFAULT_PERMISSION_MODE,
  type HarnessLaunch,
  isLophn,
  minPermissionMode,
  type PermissionMode,
  type Workspace,
} from "../../../protocol/lophn-agent/mod.ts";
import type { TeamLimits } from "../../../protocol/lophn-agent/team.ts";
import type { Tx } from "../../../protocol/server/mod.ts";
import {
  type WorkflowOrigin,
  workflowOriginSchema,
} from "../../../protocol/workflows/values.ts";
import {
  activeHarnessAccount,
  loadHarnessAccount,
  resolveHarnessAccountRef,
} from "../../harness-accounts/store.ts";
import { launchOfAgent } from "../agents/directory.ts";
import { pinsText, resolveCredentialRef } from "../session/credential-pin.ts";
import {
  type AgentSessionRow,
  loadSession,
  nextSessionSeq,
  workspaceOf,
} from "../session/model.ts";
import type { SessionOpener } from "../session/opener-column-schema.ts";
import type { EndDeps, OpenDeps, WorkspaceDeps } from "./ports.ts";

// session을 열고 끝내는 규칙. command(`OpenSession`, `ArchiveSession`, `DeleteSession`)와 Router의
// SessionDirectory가 같이 쓴다.

function fail<T = never>(
  code: "not_found" | "conflict" | "invalid_input",
  message: string,
): Result<T> {
  return err({ code, message });
}

// workspace(project나 앱)가 지금 session을 열 수 있는 곳인지. 없거나 보관됐으면 conflict다.
function workspaceUsable(
  deps: WorkspaceDeps,
  workspace: Workspace,
): Result<void> {
  const state = deps.graph.state(workspace);
  if (state === "missing") {
    return fail("conflict", "the workspace does not exist");
  }
  if (state === "archived") {
    return fail("conflict", "the workspace is archived");
  }
  return ok(undefined);
}

// parent가 새 자식을 열어도 팀이 상한 안인지. core는 desk를 모르므로 root(조상 중 spawned_by가 없는 session) 아래 열린 자손 수로 센다.
// 부모가 지워져 끊긴 사슬은 남은 가장 위가 root다.
export function checkSpawnSlot(
  tx: Tx,
  parent: Id<"ses">,
  limits: TeamLimits,
): Result<void> {
  const top = tx.sql.get(
    `with recursive up(id, parent, depth) as (
       select id, spawned_by, 0 from sessions where id = ?
       union all
       select s.id, s.spawned_by, up.depth + 1 from sessions s join up on s.id = up.parent
     ) select id, depth from up order by depth desc limit 1`,
    [parent],
  );
  if (top === undefined) return fail("not_found", "session not found");
  // root가 0이고 새 자식은 부모보다 한 칸 아래다.
  if (Number(top["depth"]) + 1 > limits.max_depth) {
    return fail(
      "conflict",
      "the team is too deep for another member; do the work yourself or ask your parent",
    );
  }
  const members = tx.sql.get(
    `with recursive down(id) as (
       select id from sessions where spawned_by = ?
       union all
       select s.id from sessions s join down on s.spawned_by = down.id
     ) select count(*) as n from sessions where id in (select id from down) and lifecycle = 'open'`,
    [top["id"]],
  );
  if (Number(members?.["n"]) >= limits.max_members) {
    return fail(
      "conflict",
      "the team is full; do the work yourself or ask your parent",
    );
  }
  return ok(undefined);
}

export function startSession(
  tx: Tx,
  deps: OpenDeps,
  input: {
    id: string;
    agent: AgentId;
    workspace: Workspace | null;
    // 다른 workspace의 session이 불러 열었으면 그 workspace.
    calledFrom?: Workspace | null;
    // `spawn`이 열었으면 연 session.
    spawnedBy?: Id<"ses"> | null;
    // 앱이 열었으면 그 앱. 앱은 자기가 연 session만 끝낼 수 있다.
    openedByApp?: string | null;
    // 터미널 GUI 탭의 팀원 session이다. 없으면 터미널 없는 background 실행이다.
    tab?: true;
    // 다른 컴퓨터의 mail이 열었으면 그 기계.
    openedByMachine?: string | null;
    // 다른 컴퓨터의 mail이 연 session이 이 컴퓨터에서 spawn·호출해 이어받은 기계.
    remoteOrigin?: string | null;
    // 누가 열었는가(기본 person). 열 때 정해 바뀌지 않는다.
    opener?: SessionOpener;
    // false면 다른 컴퓨터의 비신뢰 mail이라 단계를 최대 workspace로 제한한다(full 금지).
    skipAllowed?: boolean;
    // 전역 기본 권한 단계(`approvals.default_mode`). 없으면 deps.defaultMode() 또는 'workspace'.
    defaultMode?: PermissionMode;
    // workflow participant 등 명시 단계 override.
    permissionMode?: PermissionMode;
    // 팀 자식의 부모 단계 override(생략하면 spawnedBy session에서 읽는다).
    parentMode?: PermissionMode;
    // workflow step이 새로 여는 session이면 시작 시점에 workflow_origin을 바로 적는다(생략하면 spawnedBy에서 상속).
    workflowOrigin?: WorkflowOrigin | null;
    // worktree에 묶어 여는 project session. 열 때 고정되며 removing·removed·missing이면 conflict다.
    worktreeId?: string | null;
    // 이 session이 쓸 provider 계정(지정 값: id, id 앞머리, 이름, 이메일). lophn session만 받는다.
    credential?: string;
    // Claude Code·Codex session이 쓸 그 harness 계정(지정 값, `default`는 사람의 기본 로그인). 없으면 그 harness의 active다.
    harnessAccount?: string;
    harnessChoice?: string;
    // fork는 출처의 제목, model 선택, 출처 표시, 고정한 계정을 이어받는다(같은 계정이어야 prompt cache가 산다).
    // permission_mode는 가져가지 않고 정의·전역 기본값으로 시작한다.
    inherit?: {
      title: string | null;
      model_selection: string | null;
      forked_from: { session: string; through_seq: bigint } | null;
      credentials?: string | null;
      harness_account?: string | null;
      harness_launch?: HarnessLaunch | null;
    };
  },
): Result<AgentSessionRow> {
  const definition = deps.agents.agent(input.agent);
  if (definition === null) return fail("not_found", "agent not found");
  // 범위 agent는 그 workspace에서만 열린다. 밖에서는 없는 agent다. lophn은 Home lophn도 Home에서만 열린다.
  const scope = definition.workspace;
  const inScope =
    scope === null || input.workspace === null
      ? scope === input.workspace
      : input.workspace.kind === scope.kind && input.workspace.id === scope.id;
  if ((scope !== null || isLophn(input.agent)) && !inScope) {
    return fail("not_found", "agent not found");
  }
  // harness runtime의 session은 열 때 그 harness로 정해 바뀌지 않는다.
  const launch =
    input.inherit?.harness_launch !== undefined
      ? input.inherit.harness_launch
      : (launchOfAgent(definition, input.harnessChoice) ?? null);
  if (input.harnessChoice !== undefined && launch === null) {
    return err({
      code: "invalid_input",
      message: `unknown harness choice "${input.harnessChoice}" for ${definition.handle}`,
      details: { field: "harness_choice" },
    });
  }
  const harness = launch?.harness ?? null;
  const workspace = input.workspace;
  if (workspace !== null) {
    const usable = workspaceUsable(deps, workspace);
    if (!usable.ok) return usable;
  }
  const worktreeId = input.worktreeId ?? null;
  if (worktreeId !== null) {
    if (workspace?.kind !== "project") {
      return fail(
        "invalid_input",
        "worktree_id can only be used with a project workspace",
      );
    }
    const wt = tx.sql.get(
      "select project_id, status from project_worktrees where id = ?",
      [worktreeId],
    );
    if (wt === undefined || String(wt["project_id"]) !== workspace.id) {
      return fail("not_found", "worktree not found in this project");
    }
    const wtStatus = String(wt["status"]);
    if (wtStatus !== "ready") {
      return fail(
        "conflict",
        `worktree is ${wtStatus} and cannot be used to open a session`,
      );
    }
  }
  const baseDefault =
    input.defaultMode ?? deps.defaultMode?.() ?? DEFAULT_PERMISSION_MODE;
  let permissionMode: PermissionMode =
    input.permissionMode ?? definition.permissionMode ?? baseDefault;
  if (input.skipAllowed === false) {
    permissionMode = minPermissionMode(permissionMode, "workspace");
  }
  if (input.spawnedBy !== undefined && input.spawnedBy !== null) {
    const parentMode =
      input.parentMode ?? loadSession(tx, input.spawnedBy)?.permission_mode;
    if (parentMode !== undefined) {
      permissionMode = minPermissionMode(parentMode, permissionMode);
    }
  }
  let credentials = input.inherit?.credentials ?? null;
  if (input.credential !== undefined) {
    if (harness !== null) {
      return fail(
        "invalid_input",
        "a coding agent session uses a harness account, not a provider credential",
      );
    }
    const pinned = resolveCredentialRef(tx.sql, input.credential);
    if (!pinned.ok) return pinned;
    credentials = pinsText({
      [pinned.value.provider]: {
        credential: pinned.value.credential,
        source: "explicit",
      },
    });
  }
  // harness session은 열 때 계정이 정해진다. 지정 없으면 preset의 기본 계정, 그다음 그 harness의 active(없으면 사람의 기본 로그인)다.
  let harnessAccount: string | null = null;
  if (harness !== null) {
    let chosen: string | null;
    if (input.harnessAccount !== undefined) {
      const resolved = resolveHarnessAccountRef(
        tx.sql,
        harness,
        input.harnessAccount,
      );
      if (!resolved.ok) return resolved;
      chosen = resolved.value;
    } else {
      const presetAccount =
        definition.harnessAccount !== undefined
          ? resolveHarnessAccountRef(tx.sql, harness, definition.harnessAccount)
          : null;
      chosen =
        presetAccount !== null && presetAccount.ok
          ? presetAccount.value
          : input.inherit?.harness_account !== undefined
            ? input.inherit.harness_account
            : activeHarnessAccount(tx.sql, harness);
    }
    if (chosen !== null) {
      const account = loadHarnessAccount(tx.sql, chosen);
      if (account === undefined || account.harness !== harness) {
        return fail("not_found", "harness account not found");
      }
    }
    harnessAccount = chosen;
  } else if (input.harnessAccount !== undefined) {
    return fail(
      "invalid_input",
      "only a Claude Code or Codex session uses a harness account",
    );
  }
  const seq = nextSessionSeq(tx);
  const kind = workspace?.kind ?? null;
  const id = workspace?.id ?? null;
  const inherit = input.inherit;
  const explicitOrigin =
    input.workflowOrigin != null ? JSON.stringify(input.workflowOrigin) : null;
  tx.sql.run(
    `insert into sessions (id, agent, project, app, workspace_kind,
       workspace_id, title, lifecycle, forked_from_session, forked_from_through_seq,
       model_selection, permission_mode, harness, in_tab, called_from_kind, called_from_id, spawned_by, opened_by_app, opened_by_machine, remote_origin,
       opener, workflow_origin, worktree_id, credentials, harness_account, harness_launch, created_seq, state_seq)
     values (?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
       ?, coalesce(?, (select workflow_origin from sessions where id = ?)), ?, ?, ?, ?, ?, ?)`,
    [
      input.id,
      input.agent,
      kind === "project" ? id : null,
      kind === "app" ? id : null,
      kind,
      id,
      inherit?.title ?? null,
      inherit?.forked_from?.session ?? null,
      inherit?.forked_from?.through_seq ?? null,
      inherit?.model_selection ?? null,
      permissionMode,
      harness,
      input.tab === true && harness !== null ? 1 : 0,
      input.calledFrom?.kind ?? null,
      input.calledFrom?.id ?? null,
      input.spawnedBy ?? null,
      input.openedByApp ?? null,
      input.openedByMachine ?? null,
      input.remoteOrigin ?? null,
      input.opener ?? "person",
      explicitOrigin,
      // spawn 자식은 부모의 workflow_origin을 열 때 이어받는다. fork와 일반 call은 spawnedBy가 없어 null이다.
      input.spawnedBy ?? null,
      worktreeId,
      credentials,
      harnessAccount,
      launch === null ? null : JSON.stringify(launch),
      seq,
      seq,
    ],
  );
  const row = loadSession(tx, input.id)!;
  let workflowOrigin: WorkflowOrigin | null = null;
  if (row.workflow_origin !== null) {
    try {
      const parsed = workflowOriginSchema.safeParse(
        JSON.parse(row.workflow_origin),
      );
      if (parsed.success) workflowOrigin = parsed.data;
    } catch {
      // 손상된 값은 무시한다.
    }
  }
  deps.publish({
    session: row.id as Id<"ses">,
    type: "SessionStarted",
    at: tx.now(),
    payload: {
      agent: row.agent,
      workspace: workspaceOf(row),
      spawned_by: row.spawned_by as Id<"ses"> | null,
      revived: false,
      ...(workflowOrigin === null ? {} : { workflow_origin: workflowOrigin }),
    },
  });
  return ok(row);
}

// 다른 컴퓨터에 연 팀원의 자리(`spawn --on`). agent는 그 컴퓨터의 handle 그대로이고(정의는 기계마다다) workspace는 부모의 것이다.
// turn, 받은 메시지, queue는 이 기계에 없다. 상한은 부른 쪽이 먼저 셌다. `SessionStarted`는 내지 않는다: 그 agent는 이 컴퓨터의
// agent id가 아니다. 화면은 `StateChanged{sessions}`(Router가 낸다)로 다시 읽는다.
export function startMemberSession(
  tx: Tx,
  input: {
    id: string;
    handle: string;
    workspace: Workspace | null;
    parent: Id<"ses">;
    machine: Id<"mch">;
  },
): Result<AgentSessionRow> {
  const seq = nextSessionSeq(tx);
  const kind = input.workspace?.kind ?? null;
  const id = input.workspace?.id ?? null;
  tx.sql.run(
    `insert into sessions (id, agent, project, app, workspace_kind, workspace_id, lifecycle,
       spawned_by, runs_on, opener, workflow_origin, created_seq, state_seq)
     values (?, ?, ?, ?, ?, ?, 'open', ?, ?, 'agent',
       (select workflow_origin from sessions where id = ?), ?, ?)`,
    [
      input.id,
      input.handle,
      kind === "project" ? id : null,
      kind === "app" ? id : null,
      kind,
      id,
      input.parent,
      input.machine,
      input.parent,
      seq,
      seq,
    ],
  );
  return ok(loadSession(tx, input.id)!);
}

// archive와 지움이 묶는 영향이다. 모두 같은 tx 안이다. 보낸 call의 답은 받은 session에만 남으므로 하지 않는다.
export function endSession(
  tx: Tx,
  deps: EndDeps,
  session: AgentSessionRow,
  reason: "archived" | "deleted",
): Result<void> {
  const id = session.id as Id<"ses">;
  const interrupted = deps.interruptRunningTurns(tx, id);
  if (!interrupted.ok) return interrupted;
  const failed = deps.effects.failReceivedCalls(tx, id);
  if (!failed.ok) return failed;
  const cancelled = deps.effects.cancelPendingRequests(tx, id);
  if (!cancelled.ok) return cancelled;
  deps.clearQueue(tx, id);
  deps.publish(tx, {
    session: id,
    type: "SessionEnded",
    at: tx.now(),
    payload: { reason },
  });
  return ok(undefined);
}
