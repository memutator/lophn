import { writeLastTurn } from "../run-loop/commands.ts";
import { err, ok, type Result } from "../../../base/mod.ts";
import type { Id } from "../../../protocol/base/ids.ts";
import {
  adoptHarnessSession,
  linkHarnessSession,
  noteHarnessSession,
  noteHarnessTurnEnd,
  renameHarnessSession,
  textBlocks,
} from "../../../protocol/lophn-agent/mod.ts";
import type {
  CommandDefinition,
  Input,
  Tx,
} from "../../../protocol/server/mod.ts";
import type { InputTransport, RoutedInput } from "../../router/ports.ts";
import {
  adoptRecord,
  appendHarnessId,
  applyCard,
  currentHarnessId,
  HOME_PROJECT,
  overflowOf,
  pinCardName,
  touchCard,
} from "../../agent-sessions/mod.ts";
import { objectGraph } from "../../object-graph/ports.ts";
import { afterCommit } from "../../storage/ledger/after-commit.ts";
import { endSession } from "../workspaces/lifecycle.ts";
import type { EndDeps } from "../workspaces/ports.ts";
import { QUEUE_WITHDRAW_TOPIC } from "../run-loop/topics.ts";
import { reject, requireMachine, sessionNotFound } from "./guards.ts";
import { type AgentSessionRow, loadSession, nextSessionSeq } from "./model.ts";

// runtime이 harness(third-party CLI)인 agent의 session을 core가 다루는 부분이다. 실행은 터미널 GUI 탭(`in_tab = 1`)이나
// 터미널 없는 background 실행(`in_tab = 0`)이 하고 core는 queue, turn 기록, harness의 session id를 맡는다(`protocol/lophn-agent/harness-host.ts`).

// harness session의 queue는 run-loop의 것과 따로다(host가 가져간다). commit 뒤 main thread가 넣는다.
export const HARNESS_QUEUE_PUT_TOPIC = "harness_queue.put";

export function createHarnessInputTransport(deps: {
  // `message`가 null인 입력(call·reply·reaction·notice)을 받는 session 기록에 쓴다.
  record(tx: Tx, session: Id<"ses">, input: RoutedInput): Result<Id<"msg">>;
}): InputTransport {
  function put(tx: Tx, session: Id<"ses">, input: RoutedInput): Result<void> {
    let message = input.message;
    if (message === null) {
      const written = deps.record(tx, session, input);
      if (!written.ok) return written;
      message = written.value;
    }
    tx.port(afterCommit).push(HARNESS_QUEUE_PUT_TOPIC, {
      session,
      input: { ...input, message },
      at: tx.now(),
    });
    return ok(undefined);
  }

  return {
    deliver(tx, target, input) {
      if (target.transport !== "harness") {
        return err({ code: "invalid_input", message: "not a harness session" });
      }
      return put(tx, target.session, input);
    },
    cancel(tx, target, call, unattended) {
      if (target === null || target.transport !== "harness") {
        return ok(undefined);
      }
      return put(tx, target.session, {
        kind: "notice",
        from: { kind: "program" },
        call,
        reply_to: call,
        body: textBlocks(""),
        refs: [],
        delivery: "next_turn",
        message: null,
        reply: null,
        outcome: null,
        event: null,
        notice: "call_cancelled",
        unattended,
      });
    },
    withdraw(tx, target, call) {
      if (target.transport !== "harness") return ok(undefined);
      tx.port(afterCommit).push(QUEUE_WITHDRAW_TOPIC, {
        session: target.session,
        call,
      });
      return ok(undefined);
    },
  };
}

// fork한 harness session이 harness 쪽 session을 아직 갖지 않았으면 원본의 harness session에서 갈라 시작할 수 있다.
// harness의 기록은 원본의 끝까지라, fork 지점이 지금 원본의 마지막 메시지이고 harness가 같을 때만 그 id다.
export function forkedHarnessSession(
  lookup: Parameters<typeof loadSession>[0],
  row: AgentSessionRow,
): string | null {
  if (
    row.forked_from_session === null ||
    currentHarnessId(lookup.sql, row.id) !== null
  ) {
    return null;
  }
  const source = loadSession(lookup, row.forked_from_session);
  const sourceId =
    source === undefined ? null : currentHarnessId(lookup.sql, source.id);
  if (
    source === undefined ||
    sourceId === null ||
    source.harness !== row.harness
  ) {
    return null;
  }
  const last = lookup.sql.get(
    "select max(created_seq) as seq from messages where session = ?",
    [source.id],
  );
  return last !== undefined &&
    last["seq"] !== null &&
    String(last["seq"]) === row.forked_from_through_seq
    ? sourceId
    : null;
}

// host route는 runtime이 harness인 session만 고친다. 그 판정 하나다.
export function harnessOf(
  row: AgentSessionRow | undefined,
): Result<
  AgentSessionRow & { harness: NonNullable<AgentSessionRow["harness"]> }
> {
  if (row === undefined) return sessionNotFound();
  if (row.harness === null) {
    return reject("forbidden", "not a harness session");
  }
  return ok(
    row as AgentSessionRow & {
      harness: NonNullable<AgentSessionRow["harness"]>;
    },
  );
}

const nowMs = (tx: Tx) => Date.parse(tx.now());

// 사람이 Recent에서 지운(보관한) 대화를 다시 이어 썼다: 기록을 다시 연다. 팀에 속한 기록은 팀 상한 검사가 있어 여기서 되살리지 않는다.
export function reviveRecord(tx: Tx, row: AgentSessionRow): Result<void> {
  if (row.lifecycle !== "archived" || row.spawned_by !== null) {
    return ok(undefined);
  }
  tx.sql.run(
    "update sessions set lifecycle = 'open', state_seq = ? where id = ?",
    [nextSessionSeq(tx), row.id],
  );
  return tx.port(objectGraph).restore({ kind: "session", id: row.id });
}

// 기록을 보관한다. `ArchiveSession`과 같은 영향이다(도는 turn 닫기, 받은 call 닫기, 그래프 보관).
function archiveRecord(
  tx: Tx,
  end: EndDeps,
  row: AgentSessionRow,
): Result<void> {
  tx.sql.run(
    "update sessions set lifecycle = 'archived', state_seq = ? where id = ?",
    [nextSessionSeq(tx), row.id],
  );
  const ended = endSession(tx, end, row, "archived");
  if (!ended.ok) return ended;
  return tx.port(objectGraph).archive({ kind: "session", id: row.id });
}

// harness session id의 사슬과 카드(`agent-sessions` module이 주인이다)를 쓰는 machine command다. 모든 route는 runtime이 harness인
// session이 아니면 `forbidden`이다.
export function createHarnessCommands(deps: { end: EndDeps }): {
  link: CommandDefinition<typeof linkHarnessSession>;
  adopt: CommandDefinition<typeof adoptHarnessSession>;
  noteCard: CommandDefinition<typeof noteHarnessSession>;
  noteTurnEnd: CommandDefinition<typeof noteHarnessTurnEnd>;
  renameCard: CommandDefinition<typeof renameHarnessSession>;
} {
  const stateOf = (tx: Tx, session: string) =>
    String(loadSession(tx, session)?.state_seq ?? "0");
  return {
    link: {
      route: linkHarnessSession,
      handle(tx, ctx, input: Input<typeof linkHarnessSession>) {
        const machine = requireMachine(ctx);
        if (!machine.ok) return machine;
        const found = harnessOf(loadSession(tx, input.session));
        if (!found.ok) return found;
        const linked = appendHarnessId(tx.sql, {
          session: input.session,
          harness_id: input.harness_id,
          origin: input.origin,
          at: nowMs(tx),
        });
        if (!linked.ok) return linked;
        if (!linked.value.changed)
          return ok({ state_seq: found.value.state_seq });
        const seq = nextSessionSeq(tx);
        tx.sql.run("update sessions set state_seq = ? where id = ?", [
          seq,
          input.session,
        ]);
        return ok({ state_seq: String(seq) });
      },
    },
    adopt: {
      route: adoptHarnessSession,
      handle(tx, ctx, input: Input<typeof adoptHarnessSession>) {
        const machine = requireMachine(ctx);
        if (!machine.ok) return machine;
        const adopted = adoptRecord(
          tx.sql,
          {
            harness: input.harness,
            harness_id: input.harness_id,
            project: input.project,
            worktree_id: input.worktree_id,
            account: input.account,
            at: input.at,
            title: input.title,
            name: input.name,
            cwd: input.cwd,
            folder_ref: input.folder_ref,
          },
          () => tx.newId("ses"),
        );
        const id = adopted.id;
        if (!adopted.created) {
          const row = loadSession(tx, id);
          if (row !== undefined) {
            const revived = reviveRecord(tx, row);
            if (!revived.ok) return revived;
          }
        }
        const trimmed = trimRecent(tx, deps.end, input.project, id);
        if (!trimmed.ok) return trimmed;
        return ok({
          id: id as Id<"ses">,
          created: adopted.created,
          state_seq: stateOf(tx, id),
        });
      },
    },
    noteCard: {
      route: noteHarnessSession,
      handle(tx, ctx, input: Input<typeof noteHarnessSession>) {
        const machine = requireMachine(ctx);
        if (!machine.ok) return machine;
        const found = harnessOf(loadSession(tx, input.session));
        if (!found.ok) return found;
        if (input.card === undefined) {
          touchCard(tx.sql, input.session, input.at);
        } else {
          applyCard(tx.sql, input.session, { at: input.at, ...input.card });
          const project = found.value.project ?? HOME_PROJECT;
          const trimmed = trimRecent(tx, deps.end, project, input.session);
          if (!trimmed.ok) return trimmed;
        }
        return ok({ state_seq: stateOf(tx, input.session) });
      },
    },
    noteTurnEnd: {
      route: noteHarnessTurnEnd,
      handle(tx, ctx, input: Input<typeof noteHarnessTurnEnd>) {
        const machine = requireMachine(ctx);
        if (!machine.ok) return machine;
        const found = harnessOf(loadSession(tx, input.session));
        if (!found.ok) return found;
        writeLastTurn(tx, input.session, {
          turn: null,
          outcome: input.outcome,
          at: tx.now(),
          failure: input.outcome === "failed" ? input.failure : null,
        });
        return ok({ state_seq: found.value.state_seq });
      },
    },
    renameCard: {
      route: renameHarnessSession,
      handle(tx, ctx, input: Input<typeof renameHarnessSession>) {
        const machine = requireMachine(ctx);
        if (!machine.ok) return machine;
        const found = harnessOf(loadSession(tx, input.session));
        if (!found.ok) return found;
        pinCardName(tx.sql, input.session, input.name);
        return ok({ state_seq: found.value.state_seq });
      },
    },
  };
}

// Recent가 project마다 넘치면 팀·call에 걸리지 않은 오래된 기록을 보관한다. 방금 쓴 기록은 두고 본다.
function trimRecent(
  tx: Tx,
  end: EndDeps,
  project: string,
  keep: string,
): Result<void> {
  for (const id of overflowOf(tx.sql, project)) {
    if (id === keep) continue;
    const row = loadSession(tx, id);
    if (row === undefined) continue;
    const archived = archiveRecord(tx, end, row);
    if (!archived.ok) return archived;
  }
  return ok(undefined);
}
