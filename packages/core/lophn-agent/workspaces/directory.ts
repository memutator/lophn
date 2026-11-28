import { err, ok } from "../../../base/mod.ts";
import type { Id } from "../../../protocol/base/ids.ts";
import {
  isCodingBuiltin,
  isHarnessRuntime,
  type SessionOpenMode,
  type Workspace,
} from "../../../protocol/lophn-agent/mod.ts";
import { DEFAULT_TEAM_LIMITS } from "../../../protocol/lophn-agent/team.ts";
import type { Sql, Tx } from "../../../protocol/server/mod.ts";
import { workflowOriginSchema } from "../../../protocol/workflows/values.ts";
import { teamLimitsAt } from "../../config/setting-declarations.ts";
import type {
  SessionDirectory,
  TargetSession,
  VirtualParent,
} from "../../router/ports.ts";
import { dataRootOf } from "../agents/mod.ts";
import {
  type AgentSessionRow,
  loadSession,
  nextSessionSeq,
  SESSION_COLUMNS,
  sessionRowOf,
  workspaceOf,
} from "../session/model.ts";
import {
  checkSpawnSlot,
  endSession,
  startMemberSession,
  startSession,
} from "./lifecycle.ts";
import { acceptsInput } from "./model.ts";
import type { EndDeps, OpenDeps } from "./ports.ts";

type SessionDirectoryDeps = OpenDeps & {
  // 지금 transaction의 sql이다. Router가 한 tx 안에서 부르는 find와 listOpen이 읽는다.
  sql(): Pick<Sql, "get" | "all">;
  // session을 끝낼 때의 영향(archive). 읽기만 하는 directory는 없다.
  end?: EndDeps;
};

// Router가 쓰는 SessionDirectory를 구현한다. session 행이 곧 받는 곳이다. project 정체는 projects module의 것이라 wiring이 더한다.
export function createSessionDirectory(
  deps: SessionDirectoryDeps,
): Omit<SessionDirectory, "projectOfIdentity" | "identityOfProject"> {
  // 없는 workspace는 보관한 workspace와 같이 새 입력을 받지 못한다.
  function workspaceArchived(workspace: Workspace | null): boolean {
    if (workspace === null) return false;
    const info =
      workspace.kind === "project"
        ? deps.projects.project(workspace.id as Id<"prj">)
        : deps.apps.app(workspace.id as Id<"app">);
    return info === null || info.archived;
  }

  // 부모 밑에 자식 하나가 더 들어가도 팀이 상한 안인지. 설정 파일은 writer Worker 안에서 읽고, 읽지 못하면 기본 상한이다.
  function spawnSlot(tx: Tx, parent: Id<"ses">) {
    const root = dataRootOf(tx.sql, undefined);
    return checkSpawnSlot(
      tx,
      parent,
      root.ok ? teamLimitsAt(root.value) : DEFAULT_TEAM_LIMITS,
    );
  }

  // root의 보이지 않는 부모. workflow engine이 연 root는 그 instance, 앱·job·다른 컴퓨터의 mail이 연 root는 없고, 그 밖의 root는 사람이 열었다.
  function virtualParentOf(row: AgentSessionRow): VirtualParent | null {
    if (row.spawned_by !== null) return null;
    if (row.workflow_origin !== null) {
      try {
        const origin = workflowOriginSchema.safeParse(
          JSON.parse(row.workflow_origin),
        );
        if (origin.success) {
          return { kind: "workflow", instance: origin.data.instance };
        }
      } catch {
        // 손상된 값은 workflow가 연 것으로 보지 않는다.
      }
    }
    if (row.opened_by_app !== null || row.opened_by_machine !== null) {
      return null;
    }
    try {
      const job = deps
        .sql()
        .get("select 1 as found from job_runs where session = ? limit 1", [
          row.id,
        ]);
      if (job !== undefined) return null;
    } catch {
      // job 표가 없는 ledger(부분 schema)는 job이 연 session이 없다.
    }
    return { kind: "person" };
  }

  function targetOf(row: AgentSessionRow): TargetSession {
    return {
      session: row.id as Id<"ses">,
      transport: row.harness === null ? "lophn" : "harness",
      agent: { agent: row.agent, workspace: workspaceOf(row) },
      // 다른 컴퓨터에서 도는 팀원은 이 기계의 queue로 받지 않는다.
      accepting:
        row.runs_on === null &&
        acceptsInput(row, workspaceArchived(workspaceOf(row))),
      open: row.lifecycle === "open",
      spawned_by: row.spawned_by as Id<"ses"> | null,
      virtual_parent: virtualParentOf(row),
      opened_by_machine: row.opened_by_machine as Id<"mch"> | null,
      runs_on: row.runs_on as Id<"mch"> | null,
    };
  }

  function describedOf(raw: Parameters<typeof sessionRowOf>[0]) {
    const row = sessionRowOf(raw);
    const active = raw["last_active_at"];
    const described = deps.names.describe(row.agent);
    return {
      ...targetOf(row),
      ...described,
      description:
        deps.agents.cardOf(described.handle, workspaceOf(row))?.description ??
        null,
      runtime: deps.agents.agent(row.agent)?.runtime ?? "lophn",
      title: row.title,
      last_active_at:
        active === null || active === undefined ? null : String(active),
    };
  }

  return {
    find(session) {
      const row = loadSession({ sql: deps.sql() }, session);
      return row === undefined ? null : targetOf(row);
    },
    resolveAddress: deps.names.resolveAddress,
    openMember(tx, parent, handle, machine) {
      const slot = spawnSlot(tx, parent);
      if (!slot.ok) return slot;
      const sender = loadSession({ sql: tx.sql }, parent);
      if (sender === undefined) {
        return err({ code: "not_found", message: "session not found" });
      }
      const started = startMemberSession(tx, {
        id: tx.newId("ses"),
        handle,
        workspace: workspaceOf(sender),
        parent,
        machine,
      });
      return started.ok ? ok(targetOf(started.value)) : started;
    },
    archive(tx, session) {
      const row = loadSession(tx, session);
      if (row === undefined || row.lifecycle !== "open") return ok(false);
      if (deps.end === undefined) {
        return err({
          code: "unavailable",
          message: "sessions cannot end here",
        });
      }
      tx.sql.run(
        "update sessions set lifecycle = 'archived', state_seq = ? where id = ?",
        [nextSessionSeq(tx), row.id],
      );
      const ended = endSession(tx, deps.end, row, "archived");
      return ended.ok ? ok(true) : ended;
    },
    reopen(tx, session) {
      const row = loadSession({ sql: tx.sql }, session);
      if (row === undefined) {
        return err({ code: "not_found", message: "session not found" });
      }
      if (row.lifecycle === "open") return ok(undefined);
      if (workspaceArchived(workspaceOf(row))) {
        return err({
          code: "conflict",
          message: `the workspace of session ${session} is archived; it cannot be resumed`,
        });
      }
      tx.sql.run(
        "update sessions set lifecycle = 'open', state_seq = ? where id = ?",
        [nextSessionSeq(tx), session],
      );
      // 화면이 보관으로 접어 둔 session을 다시 연다(`revived`).
      deps.publish({
        session,
        type: "SessionStarted",
        at: tx.now(),
        payload: {
          agent: row.agent,
          workspace: workspaceOf(row),
          spawned_by: row.spawned_by as Id<"ses"> | null,
          revived: true,
        },
      });
      return ok(undefined);
    },
    membersOn(tx, machine) {
      return tx.sql
        .all(
          "select id from sessions where runs_on = ? and lifecycle = 'open' order by created_seq",
          [machine],
        )
        .map((row) => String(row["id"]) as Id<"ses">);
    },
    membersFrom(tx, machine) {
      return tx.sql
        .all(
          "select id from sessions where opened_by_machine = ? and spawned_by is not null and lifecycle = 'open' order by created_seq",
          [machine],
        )
        .map((row) => String(row["id"]) as Id<"ses">);
    },
    setWorkflowOrigin(tx, session, origin) {
      tx.sql.run("update sessions set workflow_origin = ? where id = ?", [
        JSON.stringify(origin),
        session,
      ]);
    },
    membersUnder(tx, parent) {
      return tx.sql
        .all(
          "select id from sessions where spawned_by = ? and runs_on is not null and lifecycle = 'open' order by created_seq",
          [parent],
        )
        .map((row) => String(row["id"]) as Id<"ses">);
    },
    open(tx, agent, opener, spawnedBy, options) {
      const member = options?.member;
      if (member !== undefined && loadSession({ sql: tx.sql }, member.id)) {
        return err({ code: "not_found", message: "that session id is taken" });
      }
      // 다른 컴퓨터가 연 팀원은 잎이다: 이 컴퓨터에 자식을 열지 못한다(팀 규칙과 상한은 연 기계가 센다).
      const parent =
        spawnedBy === null ? undefined : loadSession(tx, spawnedBy);
      if (
        parent !== undefined &&
        parent.opened_by_machine !== null &&
        parent.spawned_by !== null
      ) {
        return err({
          code: "conflict",
          message:
            "a team member opened from another computer does not spawn; do the work yourself or ask your parent",
        });
      }
      if (spawnedBy !== null && options?.unlimited !== true) {
        // writer Worker 안에서 설정 파일을 읽는다. 읽지 못하면 기본 상한이다.
        const slot = spawnSlot(tx, spawnedBy);
        if (!slot.ok) return slot;
      }
      // archived 앱은 agent에게 없는 앱이다. 사람과 program은 conflict로 닫힘을 안다.
      if (
        (opener.kind === "agent" ||
          opener.kind === "app" ||
          opener.kind === "remote") &&
        agent.workspace?.kind === "app" &&
        deps.apps.app(agent.workspace.id as Id<"app">)?.archived === true
      ) {
        return err({ code: "not_found", message: "app not found" });
      }
      // 다른 workspace의 session이 불러 열린 session은 부른 workspace를 남긴다.
      const sender =
        opener.kind === "agent"
          ? loadSession({ sql: tx.sql }, opener.session)
          : undefined;
      const from: Workspace | null =
        opener.kind === "app"
          ? { kind: "app", id: opener.app }
          : sender === undefined
            ? null
            : workspaceOf(sender);
      const agentInfo = deps.agents.agent(agent.agent);
      const effectiveOpen: SessionOpenMode =
        options?.open ??
        agentInfo?.open ??
        (isCodingBuiltin(agent.agent) ? "tab" : "background");
      const guiTab =
        effectiveOpen === "tab" &&
        agent.workspace?.kind === "project" &&
        isHarnessRuntime(agentInfo?.runtime);
      // spawn에서 명시적 worktreeId가 없으면 같은 project일 때 부모 session의 worktree를 물려받는다.
      const inheritedWorktreeId =
        options?.worktreeId !== undefined
          ? options.worktreeId
          : spawnedBy !== null &&
              parent !== undefined &&
              parent.worktree_id !== null &&
              agent.workspace?.kind === "project" &&
              parent.workspace_kind === "project" &&
              parent.workspace_id === agent.workspace.id
            ? (parent.worktree_id as Id<"wkt">)
            : undefined;
      const started = startSession(tx, deps, {
        id: member?.id ?? tx.newId("ses"),
        agent: agent.agent,
        workspace: agent.workspace,
        calledFrom:
          from !== null &&
          (agent.workspace === null ||
            agent.workspace.kind !== from.kind ||
            agent.workspace.id !== from.id)
            ? from
            : null,
        spawnedBy: member?.parent ?? spawnedBy,
        // 앱이 불러 열린 session은 그 앱이 끝낼 수 있다.
        openedByApp: opener.kind === "app" ? opener.app : null,
        // project의 harness agent가 `open: "tab"`이면 GUI 터미널 탭 팀원으로 연다(내장 coding agent는 기본 tab, custom harness는 기본 background).
        ...(guiTab ? { tab: true as const } : {}),
        // 다른 컴퓨터의 mail이 연 session은 다른 컴퓨터로 보내지 못한다. 부른 workspace는 이 기계의 것이 아니라 남기지 않는다.
        openedByMachine: opener.kind === "remote" ? opener.machine : null,
        skipAllowed: options?.skipAllowed,
        ...(options?.permissionMode === undefined
          ? {}
          : { permissionMode: options.permissionMode }),
        ...(options?.workflowOrigin === undefined
          ? {}
          : { workflowOrigin: options.workflowOrigin }),
        ...(inheritedWorktreeId === undefined
          ? {}
          : { worktreeId: inheritedWorktreeId }),
      });
      return started.ok ? ok(targetOf(started.value)) : started;
    },
    defaultOpen(agent) {
      return (
        deps.agents.agent(agent)?.open ??
        (isCodingBuiltin(agent) ? "tab" : "background")
      );
    },
    appIdOf(app) {
      const found = deps.apps.appByName(app);
      return found.ok ? ok(found.value.id) : found;
    },
    app(id) {
      const info = deps.apps.app(id as Id<"app">);
      return info === null
        ? null
        : { slug: info.name, archived: info.archived };
    },
    accepts(agent) {
      const info = deps.agents.agent(agent);
      const card =
        info === null ? null : deps.agents.cardOf(info.handle, info.workspace);
      return card === null
        ? null
        : {
            name: card.name,
            input: card.modality.input,
          };
    },
    listAround(session) {
      const me = loadSession({ sql: deps.sql() }, session);
      if (me === undefined) return [];
      // 부모, 자식, 같은 부모의 형제는 보관된 것도 싣는다(죽은 session으로 보인다). 부모가 같은 root는 열린 것만 싣는다.
      const rows = deps.sql().all(
        `select ${SESSION_COLUMNS},
           (select max(coalesce(t.finished_at, t.started_at)) from turns t
            where t.session = sessions.id) as last_active_at
         from sessions
         where id != ? and (
           id is ? or spawned_by = ?
           or (? is not null and spawned_by = ?)
           or (? is null and spawned_by is null and lifecycle = 'open'))
         order by created_seq`,
        [
          session,
          me.spawned_by,
          session,
          me.spawned_by,
          me.spawned_by,
          me.spawned_by,
        ],
      );
      return rows.map((raw) => describedOf(raw));
    },
    listOpen() {
      // 마지막 활동은 session 목록 read와 같은 기준이다(마지막 turn이 끝난, 없으면 시작한 시각).
      const rows = deps.sql().all(
        `select ${SESSION_COLUMNS},
           (select max(coalesce(t.finished_at, t.started_at)) from turns t
            where t.session = sessions.id) as last_active_at
         from sessions where lifecycle = 'open' order by created_seq`,
        [],
      );
      return rows.map((raw) => describedOf(raw));
    },
  };
}
