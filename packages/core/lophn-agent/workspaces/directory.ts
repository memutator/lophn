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
import { objectGraph } from "../../object-graph/ports.ts";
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
  // 지금 transaction의 sql이다. Router가 한 tx 안에서 부르는 find와 listAround가 읽는다.
  sql(): Pick<Sql, "get" | "all">;
  // session을 끝낼 때의 영향(archive). 읽기만 하는 directory는 없다.
  end?: EndDeps;
};

// 사람이 연 root 형제를 session list가 싣는 수. 사람은 root를 수백 개 열어 둘 수 있다.
const ROOT_SIBLINGS_LISTED = 30;

// Router가 쓰는 SessionDirectory를 구현한다. session 행이 곧 받는 곳이다. project 정체는 projects module의 것이라 wiring이 더한다.
export function createSessionDirectory(
  deps: SessionDirectoryDeps,
): Omit<SessionDirectory, "projectOfIdentity" | "identityOfProject"> {
  // 없는 workspace는 보관한 workspace와 같이 새 입력을 받지 못한다.
  function workspaceArchived(workspace: Workspace | null): boolean {
    if (workspace === null) return false;
    return deps.graph.state(workspace) !== "active";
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

  // root의 보이지 않는 부모. 열 때 정해 바뀌지 않는 `opener`만 읽는다: 사람이 연 root는 사람, workflow engine이 연 root는 그 instance,
  // 그 밖(앱, 다른 컴퓨터의 mail, job, run, agent)이 연 root는 부모가 없다.
  function virtualParentOf(row: AgentSessionRow): VirtualParent | null {
    if (row.spawned_by !== null) return null;
    if (row.opener === "person") return { kind: "person" };
    if (row.opener === "workflow") {
      const instance = instanceOf(row);
      return instance === null ? null : { kind: "workflow", instance };
    }
    return null;
  }

  function instanceOf(row: AgentSessionRow): string | null {
    if (row.workflow_origin === null) return null;
    try {
      const origin = workflowOriginSchema.safeParse(
        JSON.parse(row.workflow_origin),
      );
      return origin.success ? origin.data.instance : null;
    } catch {
      return null;
    }
  }

  // 일회성 workflow의 작성자(`editor_session`)는 그 instance가 연 root의 부모다.
  function editorOf(row: AgentSessionRow): Id<"ses"> | null {
    if (row.spawned_by !== null || row.opener !== "workflow") return null;
    const instance = instanceOf(row);
    if (instance === null) return null;
    try {
      const found = deps
        .sql()
        .get("select editor_session from workflow_instances where id = ?", [
          instance,
        ]);
      const editor = found?.["editor_session"];
      return typeof editor === "string" ? (editor as Id<"ses">) : null;
    } catch {
      // workflow 표가 없는 ledger(부분 schema)는 작성자가 없다.
      return null;
    }
  }

  function targetOf(row: AgentSessionRow): TargetSession {
    return {
      session: row.id as Id<"ses">,
      transport: row.harness === null ? "lophn" : "harness",
      ...(row.harness_launch === null
        ? {}
        : { harnessChoice: row.harness_launch.key }),
      agent: { agent: row.agent, workspace: workspaceOf(row) },
      // 다른 컴퓨터에서 도는 팀원은 이 기계의 queue로 받지 않는다.
      accepting:
        row.runs_on === null &&
        acceptsInput(row, workspaceArchived(workspaceOf(row))),
      open: row.lifecycle === "open",
      workspace_archived: workspaceArchived(workspaceOf(row)),
      spawned_by: row.spawned_by as Id<"ses"> | null,
      virtual_parent: virtualParentOf(row),
      editor: editorOf(row),
      opened_by_machine: row.opened_by_machine as Id<"mch"> | null,
      remote_origin: row.remote_origin as Id<"mch"> | null,
      runs_on: row.runs_on as Id<"mch"> | null,
      held: row.dispatch_held,
    };
  }

  // 목록의 session 수십 개가 agent 몇 개를 나눠 쓴다. agent 정의 file은 한 목록에서 agent마다 한 번만 읽는다:
  // 느린 VPS에서 행마다 정의를 다시 읽고 검사하면 read가 기한(2초)을 넘겨 reader가 격리됐다.
  function describedOf(
    raw: Parameters<typeof sessionRowOf>[0],
    names: Map<string, { handle: string; name: string }>,
  ) {
    const row = sessionRowOf(raw);
    let described = names.get(row.agent);
    if (described === undefined) {
      described = deps.names.describe(row.agent);
      names.set(row.agent, described);
    }
    return { ...targetOf(row), ...described, title: row.title };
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
      if (!ended.ok) return ended;
      // Router가 스스로 끝내는 길(다른 컴퓨터에서 끝낸 team member, 실패한 spawn)도 `ArchiveSession` command와 같이 그래프를 지난다.
      const archived = tx
        .port(objectGraph)
        .archive({ kind: "session", id: row.id });
      return archived.ok ? ok(true) : archived;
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
      // 다시 열어도 팀 상한 안이어야 한다(자식을 끝내고 새로 열고 끝난 것을 되살리는 길로 상한을 넘지 못한다).
      if (row.spawned_by !== null) {
        const slot = spawnSlot(tx, row.spawned_by as Id<"ses">);
        if (!slot.ok) return slot;
      }
      tx.sql.run(
        "update sessions set lifecycle = 'open', state_seq = ? where id = ?",
        [nextSessionSeq(tx), session],
      );
      const restored = tx
        .port(objectGraph)
        .restore({ kind: "session", id: session });
      if (!restored.ok) return restored;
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
        deps.graph.state(agent.workspace) === "archived"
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
        // mail이 연 session(또는 그 자손)이 이 컴퓨터에서 spawn하거나 새로 연 session은 `remote_origin`으로 제한을 이어받는다.
        // `opened_by_machine`은 직접 mail이 연 session에만 남겨 원격 팀원(`opened_by_machine && spawned_by`) 판정과 겹치지 않는다.
        remoteOrigin:
          opener.kind === "remote"
            ? null
            : (sender?.remote_origin ??
              sender?.opened_by_machine ??
              parent?.remote_origin ??
              parent?.opened_by_machine ??
              null),
        // 열 때 정해 바뀌지 않는다. workflow engine의 step이 연 session은 workflow, agent의 spawn과 call은 agent다.
        opener:
          options?.workflowOrigin != null
            ? "workflow"
            : opener.kind === "app"
              ? "app"
              : opener.kind === "remote"
                ? "machine"
                : opener.kind === "agent"
                  ? "agent"
                  : "person",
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
        ...(options?.credential === undefined
          ? {}
          : { credential: options.credential }),
        ...(options?.harnessAccount === undefined
          ? {}
          : { harnessAccount: options.harnessAccount }),
        ...(options?.harnessChoice === undefined
          ? {}
          : { harnessChoice: options.harnessChoice }),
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
      if (me === undefined) return { listed: [], omitted: 0 };
      // 마지막 활동은 session 목록 read와 같은 기준이다(마지막 turn이 끝난, 없으면 시작한 시각).
      const select = `select ${SESSION_COLUMNS},
        (select max(coalesce(t.finished_at, t.started_at)) from turns t
         where t.session = sessions.id) as last_active_at
        from sessions`;
      const found = new Map<string, Parameters<typeof describedOf>[0]>();
      const add = (where: string, params: (string | null)[]) => {
        try {
          for (const raw of deps.sql().all(`${select} ${where}`, params)) {
            found.set(String(raw["id"]), raw);
          }
        } catch {
          // 그 표(workflow_instances)가 없는 ledger(부분 schema)는 그 관계가 없다.
        }
      };
      // 부모, 자식, 같은 부모의 형제는 보관된 것도 싣는다(죽은 session으로 보인다).
      add(
        `where id != ? and (id is ? or spawned_by = ? or (? is not null and spawned_by = ?))`,
        [session, me.spawned_by, session, me.spawned_by, me.spawned_by],
      );
      // 일회성 workflow의 작성자와 그가 쓴 instance가 연 root는 부모와 자식이다.
      const editor = editorOf(me);
      if (editor !== null) add("where id = ?", [editor]);
      add(
        `where spawned_by is null and opener = 'workflow'
           and json_extract(workflow_origin, '$.instance') in
             (select id from workflow_instances where editor_session = ?)`,
        [session],
      );
      // 같은 보이지 않는 부모의 root는 열린 것만, 사람이 연 root는 가장 최근에 일한 30개까지 싣는다. 나머지는 개수만 알리고 ID로 말할 수 있다.
      let omitted = 0;
      const parent = virtualParentOf(me);
      if (parent !== null) {
        const same =
          parent.kind === "person"
            ? { where: "opener = 'person'", params: [] as string[] }
            : {
                where:
                  "opener = 'workflow' and json_extract(workflow_origin, '$.instance') = ?",
                params: [parent.instance],
              };
        const base = `spawned_by is null and lifecycle = 'open' and id != ? and ${same.where}`;
        const total = Number(
          deps
            .sql()
            .get(`select count(*) as n from sessions where ${base}`, [
              session,
              ...same.params,
            ])?.["n"] ?? 0,
        );
        const before = found.size;
        add(
          `where ${base}
           order by (last_active_at is null), last_active_at desc, created_seq desc limit ${ROOT_SIBLINGS_LISTED}`,
          [session, ...same.params],
        );
        omitted = Math.max(0, total - (found.size - before));
      }
      const names = new Map<string, { handle: string; name: string }>();
      return {
        listed: [...found.values()]
          .toSorted(
            (a, b) => Number(a["created_seq"]) - Number(b["created_seq"]),
          )
          .map((raw) => describedOf(raw, names)),
        omitted,
      };
    },
  };
}
