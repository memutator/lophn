import { canonicalize, err, ok, type Result } from "../../../base/mod.ts";
import type { Id } from "../../../protocol/base/ids.ts";
import type { a2aSessionEnd } from "../../../protocol/lophn-agent/a2a.ts";
import type { CatalogEntry } from "../../../protocol/lophn-agent/mod.ts";
import {
  type adoptHarnessSession,
  archiveSession,
  CODING_BUILTINS,
  changeSessionCredential,
  changeSessionMode,
  changeSessionModel,
  type compactSession,
  deleteSession,
  failHarnessMemberCall,
  type failSessionCompact,
  type forkSession,
  type linkHarnessSession,
  type noteHarnessSession,
  type noteHarnessTurnEnd,
  openHarnessMember,
  type recordMessage,
  type recordShellMessage,
  type renameHarnessSession,
  renameSession,
  type requestSessionCompact,
  type sendMessage,
  setSessionAiTitle,
  workspaceSessionAppOpen,
  workspaceSessionOpen,
} from "../../../protocol/lophn-agent/mod.ts";
import type {
  CommandDefinition,
  Input,
  RequestContext,
  Tx,
} from "../../../protocol/server/mod.ts";
import { appendHarnessId, resolveHarnessId } from "../../agent-sessions/mod.ts";
import { objectGraph } from "../../object-graph/ports.ts";
import { launchOfAgent } from "../agents/directory.ts";
import { defaultIfUnset, showChosen } from "../models/store.ts";
import { endSession, startSession } from "../workspaces/lifecycle.ts";
import type { EndDeps, OpenDeps } from "../workspaces/ports.ts";
import { createCompactCommands } from "./compact.ts";
import {
  pinsOf,
  pinsText,
  resolveCredentialRef,
  sessionCredentialsOf,
} from "./credential-pin.ts";
import { createForkCommand } from "./fork.ts";
import {
  reject,
  requireMachine,
  requireUser,
  sessionNotFound,
} from "./guards.ts";
import { createHarnessCommands, reviveRecord } from "./harness.ts";
import {
  createMessageCommands,
  type SendMessageDeps,
} from "./message-commands.ts";
import {
  loadLocalSession,
  loadSession,
  modelSelectionOf,
  nextSessionSeq,
  type SessionRow,
  workspaceOf,
} from "./model.ts";
import { createSessionEnd } from "./session-end.ts";
import { checkSessionModel } from "./session-model.ts";
import { renameSessionTitle } from "./session-title.ts";

// 세션 command. 등록 순서와 transaction 규칙은 message-commands.ts와 같다.

type ConversationDeps = {
  // 사람 메시지를 같은 Tx에서 Router로 queue에 넣는다. 조립이 Router와 session 목록을 건다.
  send: SendMessageDeps;
  // model 선택 저장 검사가 보는 catalog. 화면이 읽는 catalog와 같은 바탕이다.
  catalog: (tx: Tx) => readonly CatalogEntry[];
  codexVersion?: string;
  // session을 열 때 agent 정의와 workspace를 확인하고 SessionStarted를 낸다. 그 tx의 sql로 읽는다.
  open: (tx: Tx) => OpenDeps;
  // archive와 지움이 묶는 영향.
  end: EndDeps;
  // GUI 탭 팀원이 답하지 못한 call 하나를 같은 Tx에서 닫는다(Router가 놓는다).
  failCall?: (tx: Tx, session: string, call: string) => Result<boolean>;
};

function openedOf(row: SessionRow) {
  return {
    id: row.id,
    lifecycle: "open" as const,
    workspace: workspaceOf(row),
    worktree_id: row.worktree_id as `wkt_${string}` | null,
    state_seq: row.state_seq,
  };
}

export function createConversationCommands(deps: ConversationDeps): {
  open: CommandDefinition<typeof workspaceSessionOpen>;
  appOpen: CommandDefinition<typeof workspaceSessionAppOpen>;
  memberOpen: CommandDefinition<typeof openHarnessMember>;
  memberFail: CommandDefinition<typeof failHarnessMemberCall>;
  rename: CommandDefinition<typeof renameSession>;
  aiTitle: CommandDefinition<typeof setSessionAiTitle>;
  archive: CommandDefinition<typeof archiveSession>;
  delete: CommandDefinition<typeof deleteSession>;
  changeModel: CommandDefinition<typeof changeSessionModel>;
  changeCredential: CommandDefinition<typeof changeSessionCredential>;
  changeMode: CommandDefinition<typeof changeSessionMode>;
  fork: CommandDefinition<typeof forkSession>;
  requestCompact: CommandDefinition<typeof requestSessionCompact>;
  compact: CommandDefinition<typeof compactSession>;
  failCompact: CommandDefinition<typeof failSessionCompact>;
  send: CommandDefinition<typeof sendMessage>;
  record: CommandDefinition<typeof recordMessage>;
  shell: CommandDefinition<typeof recordShellMessage>;
  link: CommandDefinition<typeof linkHarnessSession>;
  adopt: CommandDefinition<typeof adoptHarnessSession>;
  noteCard: CommandDefinition<typeof noteHarnessSession>;
  noteTurnEnd: CommandDefinition<typeof noteHarnessTurnEnd>;
  renameCard: CommandDefinition<typeof renameHarnessSession>;
  sessionEnd: CommandDefinition<typeof a2aSessionEnd>;
} {
  return {
    ...createMessageCommands(deps.send),
    ...createHarnessCommands({ end: deps.end }),
    sessionEnd: createSessionEnd(deps.end),
    fork: createForkCommand(deps.open),
    ...createCompactCommands(),
    open: {
      route: workspaceSessionOpen,
      handle(
        tx,
        ctx: RequestContext,
        input: Input<typeof workspaceSessionOpen>,
      ) {
        const user = requireUser(ctx);
        if (!user.ok) return user;
        const existing = loadSession(tx, input.id);
        if (existing !== undefined) {
          const same =
            existing.agent === input.agent &&
            existing.worktree_id === (input.worktree_id ?? null) &&
            canonicalize(workspaceOf(existing)) ===
              canonicalize(input.workspace);
          if (!same) return reject("conflict", "session id already used");
          if (existing.lifecycle !== "open") {
            return reject("conflict", "session changed since it was opened");
          }
          return ok(openedOf(existing));
        }
        const started = startSession(tx, deps.open(tx), {
          id: input.id,
          agent: input.agent,
          workspace: input.workspace,
          worktreeId: input.worktree_id ?? null,
          ...(input.credential === undefined
            ? {}
            : { credential: input.credential }),
          ...(input.harness_account === undefined
            ? {}
            : { harnessAccount: input.harness_account }),
          // 사람의 화면이 아니라 run(`lophn agent run`, job의 run)이 연 session은 부모가 없어 형제도 없다.
          ...(ctx.principal === "machine:runs"
            ? { opener: "run" as const }
            : {}),
          ...(input.title !== undefined
            ? {
                inherit: {
                  title: input.title,
                  model_selection: null,
                  forked_from: null,
                },
              }
            : {}),
        });
        return started.ok ? ok(openedOf(started.value)) : started;
      },
    },
    appOpen: {
      route: workspaceSessionAppOpen,
      handle(
        tx,
        ctx: RequestContext,
        input: Input<typeof workspaceSessionAppOpen>,
      ) {
        const machine = requireMachine(ctx);
        if (!machine.ok) return machine;
        const existing = loadSession(tx, input.id);
        if (existing !== undefined) {
          const same =
            existing.agent === input.agent &&
            existing.opened_by_app === input.app &&
            canonicalize(workspaceOf(existing)) ===
              canonicalize(input.workspace);
          if (!same) return reject("conflict", "session id already used");
          if (existing.lifecycle !== "open") {
            return reject("conflict", "session changed since it was opened");
          }
          return ok(openedOf(existing));
        }
        const started = startSession(tx, deps.open(tx), {
          id: input.id,
          agent: input.agent,
          workspace: input.workspace,
          openedByApp: input.app,
          opener: "app",
        });
        return started.ok ? ok(openedOf(started.value)) : started;
      },
    },
    // GUI 탭의 팀원 session. agent를 주지 않으면 그 harness의 내장 coding agent로 그 탭의 project에 연다.
    memberOpen: {
      route: openHarnessMember,
      handle(tx, ctx: RequestContext, input: Input<typeof openHarnessMember>) {
        const machine = requireMachine(ctx);
        if (!machine.ok) return machine;
        // 그 CLI session의 기록이 이미 있으면(다른 길이 먼저 들여왔거나 사람이 지운 대화를 이어 쓴다) 새로 열지 않고 그 기록이다.
        const known =
          input.external_session_id === null
            ? null
            : resolveHarnessId(
                tx.sql,
                input.harness,
                input.external_session_id,
              );
        if (known !== null) {
          const row = loadSession(tx, known);
          if (row === undefined) return sessionNotFound();
          // background로 도는 harness agent의 session은 탭이 쥔 팀원이 아니다.
          if (!row.in_tab) {
            return reject("conflict", "that conversation is not a tab member");
          }
          // 다른 checkout(worktree)의 기록을 이 탭의 팀원으로 잇지 않는다: 권한 범위와 활성 turn 가드가 그 checkout을 본다.
          if (
            row.project !== input.project ||
            row.worktree_id !== (input.worktree_id ?? null)
          ) {
            return reject(
              "conflict",
              "that conversation belongs to another folder or worktree",
            );
          }
          const revived = reviveRecord(tx, row);
          if (!revived.ok) return revived;
          return ok({
            id: known as Id<"ses">,
            state_seq: loadSession(tx, known)!.state_seq,
          });
        }
        if (loadSession(tx, input.id) !== undefined) {
          return reject("conflict", "session id already used");
        }
        const openDeps = deps.open(tx);
        let agentId: string;
        if (input.agent !== undefined) {
          const definition = openDeps.agents.agent(input.agent);
          if (definition === null) {
            return reject("not_found", "agent not found");
          }
          if (launchOfAgent(definition)?.harness !== input.harness) {
            return reject(
              "invalid_input",
              "agent runtime does not match harness",
            );
          }
          agentId = input.agent;
        } else {
          const builtin = CODING_BUILTINS.find(
            (one) => one.runtime === input.harness,
          );
          if (builtin === undefined) {
            return reject("invalid_input", "not a harness runtime");
          }
          agentId = builtin.id;
        }
        const started = startSession(tx, openDeps, {
          id: input.id,
          agent: agentId,
          workspace: { kind: "project", id: input.project },
          worktreeId: input.worktree_id ?? null,
          tab: true,
          ...(input.harness_account === undefined
            ? {}
            : { harnessAccount: input.harness_account }),
        });
        if (!started.ok) return started;
        if (input.external_session_id === null) {
          return ok({ id: input.id, state_seq: started.value.state_seq });
        }
        const linked = appendHarnessId(tx.sql, {
          session: input.id,
          harness_id: input.external_session_id,
          origin: "created",
          at: Date.parse(tx.now()),
        });
        if (!linked.ok) return linked;
        const seq = nextSessionSeq(tx);
        tx.sql.run("update sessions set state_seq = ? where id = ?", [
          seq,
          input.id,
        ]);
        return ok({ id: input.id, state_seq: String(seq) });
      },
    },
    // harness session의 turn이 받은 result call에 답하지 못하고 끝났다. 보낸 쪽에 receiver_ended로 돌려준다.
    memberFail: {
      route: failHarnessMemberCall,
      handle(
        tx,
        ctx: RequestContext,
        input: Input<typeof failHarnessMemberCall>,
      ) {
        const machine = requireMachine(ctx);
        if (!machine.ok) return machine;
        const row = loadSession(tx, input.session);
        if (row === undefined) return sessionNotFound();
        if (row.harness === null) {
          return reject("forbidden", "not a harness session");
        }
        if (deps.failCall === undefined) {
          return reject("unavailable", "the router is not wired");
        }
        const failed = deps.failCall(tx, input.session, input.call);
        return failed.ok ? ok({ failed: failed.value }) : failed;
      },
    },
    rename: {
      route: renameSession,
      handle(tx, ctx, input: Input<typeof renameSession>, compare) {
        const user = requireUser(ctx);
        if (!user.ok) return user;
        const session = loadLocalSession(tx, input.session);
        if (session === undefined) return sessionNotFound();
        const title = renameSessionTitle(input.title);
        if (!title.ok) return title;
        // 같은 제목이면 이전 결과다. archive한 session도 이름을 바꾼다.
        if (session.title === title.value) {
          return ok({
            id: session.id,
            title: title.value,
            state_seq: session.state_seq,
          });
        }
        if (session.state_seq !== compare.state_seq) {
          return reject("conflict", "session changed");
        }
        const seq = nextSessionSeq(tx);
        tx.sql.run(
          "update sessions set title = ?, state_seq = ? where id = ?",
          [title.value, seq, session.id],
        );
        return ok({
          id: session.id,
          title: title.value,
          state_seq: String(seq),
        });
      },
    },
    aiTitle: {
      route: setSessionAiTitle,
      handle(tx, ctx, input: Input<typeof setSessionAiTitle>) {
        const machine = requireMachine(ctx);
        if (!machine.ok) return machine;
        const session = loadSession(tx, input.session);
        if (session === undefined) return sessionNotFound();
        const title = input.title.trim();
        if (session.title !== input.expected || session.title === title) {
          return ok({
            id: session.id,
            title: session.title,
            changed: false,
            state_seq: session.state_seq,
          });
        }
        const seq = nextSessionSeq(tx);
        tx.sql.run(
          "update sessions set title = ?, state_seq = ? where id = ?",
          [title, seq, session.id],
        );
        return ok({
          id: session.id,
          title,
          changed: true,
          state_seq: String(seq),
        });
      },
    },
    archive: {
      route: archiveSession,
      handle(tx, ctx, input: Input<typeof archiveSession>, compare) {
        const user = requireUser(ctx);
        if (!user.ok) return user;
        const row = loadSession(tx, input.session);
        if (row === undefined) return sessionNotFound();
        // 이미 archive했으면 이전 결과다. 낡은 seq의 재전송도 같은 결과를 받는다.
        if (row.lifecycle === "archived") {
          return ok({
            id: row.id,
            archived: true as const,
            state_seq: row.state_seq,
          });
        }
        if (row.state_seq !== compare.state_seq) {
          return reject("conflict", "session changed");
        }
        // 도는 turn이 있으면 멈추라는 확인(`stop_turn: true`) 없이는 보관하지 않는다. 다른 기기가 방금 시작한 turn이 말없이 멈추지 않게 한다.
        if (
          input.stop_turn !== true &&
          tx.sql.get(
            "select 1 as found from turns where session = ? and state = 'running' limit 1",
            [row.id],
          ) !== undefined
        ) {
          return err({
            code: "conflict",
            message: "a turn is running",
            details: { reason: "turn_running" },
          });
        }
        const seq = nextSessionSeq(tx);
        tx.sql.run(
          "update sessions set lifecycle = 'archived', state_seq = ? where id = ?",
          [seq, row.id],
        );
        const ended = endSession(tx, deps.end, row, "archived");
        if (!ended.ok) return ended;
        const archived = tx
          .port(objectGraph)
          .archive({ kind: "session", id: row.id });
        if (!archived.ok) return archived;
        return ok({
          id: row.id,
          archived: true as const,
          state_seq: String(seq),
        });
      },
    },
    delete: {
      route: deleteSession,
      // 긴 대화는 메시지·turn·model call 기록이 1000행을 넘는다. 사람만 부른다.
      unboundedRows: true,
      handle(tx, ctx, input: Input<typeof deleteSession>, compare) {
        const user = requireUser(ctx);
        if (!user.ok) return user;
        const session = loadSession(tx, input.session);
        if (session === undefined) return sessionNotFound();
        if (session.state_seq !== compare.state_seq) {
          return reject("conflict", "session changed");
        }
        // 끝내기부터 session 행까지는 그래프가 한 순서로 지운다. 도는 turn은 interrupted로 닫고 진행한다.
        const removed = tx
          .port(objectGraph)
          .remove({ kind: "session", id: session.id });
        if (!removed.ok) return removed;
        return ok({ id: session.id, deleted_at: tx.now() });
      },
    },
    changeModel: {
      route: changeSessionModel,
      handle(tx, ctx, input: Input<typeof changeSessionModel>, compare) {
        const user = requireUser(ctx);
        if (!user.ok) return user;
        const session = loadLocalSession(tx, input.session);
        if (session === undefined) return sessionNotFound();
        if (session.lifecycle !== "open") {
          return reject("conflict", "the session is archived");
        }
        const before = modelSelectionOf(session);
        // 같은 선택이면 이전 결과다.
        if (canonicalize(before) === canonicalize(input.model)) {
          return ok({
            id: session.id,
            model_selection: before,
            state_seq: session.state_seq,
          });
        }
        // null은 agent 기본값으로 돌아가는 것이라 검사할 선택이 없다.
        if (input.model !== null) {
          const checked = checkSessionModel(
            tx,
            deps.catalog(tx),
            input.model,
            pinsOf(session.credentials)[input.model.provider]?.credential,
            deps.codexVersion,
          );
          if (!checked.ok) return checked;
        }
        if (session.state_seq !== compare.state_seq) {
          return reject("conflict", "session changed");
        }
        const seq = nextSessionSeq(tx);
        tx.sql.run(
          "update sessions set model_selection = ?, state_seq = ? where id = ?",
          [
            input.model === null ? null : canonicalize(input.model),
            seq,
            session.id,
          ],
        );
        // 사람이 고른 model은 picker에 보이고, 전역 기본이 비어 있으면 첫 선택이 기본이 된다.
        if (input.model !== null) {
          showChosen(tx.sql, input.model);
          defaultIfUnset(tx.sql, input.model);
        }
        return ok({
          id: session.id,
          model_selection: input.model,
          state_seq: String(seq),
        });
      },
    },
    // turn 준비가 고정한 계정으로 끝까지 실행되도록 도는 turn이 없는 때만 바꾼다.
    changeCredential: {
      route: changeSessionCredential,
      handle(tx, ctx, input: Input<typeof changeSessionCredential>, compare) {
        const user = requireUser(ctx);
        if (!user.ok) return user;
        const session = loadLocalSession(tx, input.session);
        if (session === undefined) return sessionNotFound();
        if (session.harness !== null) {
          return reject(
            "invalid_input",
            "a coding agent session uses a harness account",
          );
        }
        if (session.lifecycle !== "open") {
          return reject("conflict", "the session is archived");
        }
        if (
          tx.sql.get(
            "select 1 as found from turns where session = ? and state = 'running'",
            [session.id],
          ) !== undefined
        ) {
          return reject("conflict", "the session has a running turn");
        }
        const pinned = resolveCredentialRef(tx.sql, input.credential);
        if (!pinned.ok) return pinned;
        if (session.state_seq !== compare.state_seq) {
          return reject("conflict", "session changed");
        }
        const pins = pinsOf(session.credentials);
        pins[pinned.value.provider] = {
          credential: pinned.value.credential,
          source: "explicit",
        };
        const text = pinsText(pins);
        const seq = nextSessionSeq(tx);
        tx.sql.run(
          "update sessions set credentials = ?, state_seq = ? where id = ?",
          [text, seq, session.id],
        );
        return ok({
          id: session.id as never,
          credentials: sessionCredentialsOf(text),
          state_seq: String(seq),
        });
      },
    },
    // 권한 단계 변경. 사람(로컬·원격 기기 모두)만 바꾸며, 바꾸면 다음 tool 호출부터 바로 닿는다.
    changeMode: {
      route: changeSessionMode,
      handle(tx, ctx, input: Input<typeof changeSessionMode>, compare) {
        const user = requireUser(ctx);
        if (!user.ok) return user;
        const session = loadSession(tx, input.session);
        if (session === undefined) return sessionNotFound();
        if (session.lifecycle !== "open") {
          return reject("conflict", "the session is archived");
        }
        if (session.permission_mode === input.mode) {
          return ok({
            id: session.id,
            permission_mode: session.permission_mode,
            state_seq: session.state_seq,
          });
        }
        if (session.state_seq !== compare.state_seq) {
          return reject("conflict", "session changed");
        }
        const seq = nextSessionSeq(tx);
        tx.sql.run(
          "update sessions set permission_mode = ?, state_seq = ? where id = ?",
          [input.mode, seq, session.id],
        );
        return ok({
          id: session.id,
          permission_mode: input.mode,
          state_seq: String(seq),
        });
      },
    },
  };
}
