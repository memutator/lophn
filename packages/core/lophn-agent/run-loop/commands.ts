import { isDispatchHeld, setDispatchHold } from "./hold.ts";
import type {
  SessionLastTurn,
  TurnFailure,
} from "../../../protocol/lophn-agent/turn-failure.ts";
import { pinsOf, pinsText } from "../session/credential-pin.ts";
import { createHash } from "node:crypto";
import { canonicalize, err, ok, type Result } from "../../../base/mod.ts";
import type { Id } from "../../../protocol/base/ids.ts";
import { parseActor } from "../../../protocol/base/mod.ts";
import type { AgentEvent } from "../../../protocol/events/mod.ts";
import {
  checkpointTurn,
  finishTurn,
  registerPreparedBlob,
  startTurn,
  holdSessionInputs,
  stopTurn,
  TURN_BLOB_PURPOSES,
} from "../../../protocol/lophn-agent/mod.ts";
import type {
  CommandDefinition,
  Input,
  RequestContext,
  Tx,
} from "../../../protocol/server/mod.ts";
import {
  type BlobFieldDefinition,
  defineBlobField,
} from "../../../protocol/storage/mod.ts";
import { createFileSettingsReader } from "../../config/mod.ts";
import { withEraseWindow } from "../../storage/ledger/mod.ts";
import { dataRootOf } from "../agents/store.ts";
import { type TurnLimits, turnLimitsOf } from "./limits.ts";
import { loadTurn, type TurnRow } from "./model.ts";
import type { CallSignals } from "./ports.ts";
import { type PublishAgentEvent, publishTurnEnded } from "./turn-events.ts";

// 등록 순서: 입력 검사 → 상태 재검사 → CAS 비교 → 쓰기. 짧은 transaction 하나다. 실패하면 이전 판
// 전체가 유지된다. finished 행은 trigger도 다시 못 바꾼다.

// turn 근거와 결과는 영구 참조다. 준비한 blob의 hash만 StartTurn·FinishTurn이 싣는다.
export const turnBodyFields: readonly BlobFieldDefinition[] = [
  defineBlobField({
    owner_kind: "turn",
    field: "basis",
    retention: { kind: "permanent" },
    general_read: false,
  }),
  // 고정한 resolved agent의 전체 값이다.
  defineBlobField({
    owner_kind: "turn",
    field: "resolved",
    retention: { kind: "permanent" },
    general_read: false,
  }),
  defineBlobField({
    owner_kind: "turn",
    field: "result",
    retention: { kind: "permanent" },
    general_read: false,
  }),
  // turn 안 이력이다. checkpoint마다 바뀌고 참조는 마지막 하나만 남는다.
  defineBlobField({
    owner_kind: "turn",
    field: "history",
    retention: { kind: "permanent" },
    general_read: false,
  }),
];

type TurnCommandDeps = {
  // StartTurn이 고정할 한도. 없으면 설정 파일에서 읽는다. 호출자가
  // 보낸 한도는 이 값과 같아야 하고 다르면 거절한다.
  turnLimits?: (tx: Tx) => Result<TurnLimits>;
  // turn이 시작하고 끝날 때 `TurnStarted`·`TurnEnded`를 Bus로 낸다. 없으면 버린다.
  publish?: PublishAgentEvent;
  // 시작한 입력이 Router의 call이면 그 call을 가져갔다고 알린다.
  calls?: CallSignals;
};

// 설정 파일(`<data root>/settings.json`)의 고른 값과 선언의 기본값으로 다음 turn의 한도를 정한다. data root를
// 알 수 없으면 한도를 알 수 없으므로 시작하지 않는다(안전하게 닫는다).
function settingsTurnLimits(tx: Tx): Result<TurnLimits> {
  const root = dataRootOf(tx.sql, undefined);
  if (!root.ok) return root;
  return turnLimitsOf(createFileSettingsReader(root.value));
}

type Code = "invalid_input" | "conflict" | "not_found" | "forbidden";

function reject(code: Code, message: string): Result<never> {
  return err({ code, message });
}

function requireMachine(ctx: RequestContext): Result<void> {
  return parseActor(ctx.actor)?.kind === "machine"
    ? ok(undefined)
    : reject("forbidden", "turn records are machine only");
}

function notFound(): Result<never> {
  return reject("not_found", "turn not found");
}

// ledger 위치. turn의 state_seq와 blob 참조의 기록 위치가 이 값이고 읽기의 as_of_seq와 같은 줄에 놓인다.
function ledgerHead(tx: Tx): number {
  const row = tx.sql.get(
    "select coalesce(max(seq), 0) as head from events",
    [],
  );
  return Math.max(1, row === undefined ? 1 : Number(row["head"]));
}

function sha256(value: unknown): string {
  return createHash("sha256").update(canonicalize(value), "utf8").digest("hex");
}

// turn이 끝나지 못했으면(실패, 멈춤, 재시작) 그 turn이 가져간 call을 Router에 알린다. 그 session이 가져가 결과를 쥐고 있던(자식을
// 기다리던) 다른 result call도 같이 닫힌다. 답 없이 끝난 result call이 보낸 쪽에서 끝없이 기다리지 않게 한다. 정상으로 끝난 turn의 call은 그대로다
// (다음 turn에서 답할 수 있다). turn은 한 번만 끝나므로 turn 하나에 알림도 하나다.
export function abandonTurnCall(
  tx: Tx,
  calls: CallSignals | undefined,
  turn: Pick<TurnRow, "session" | "input_message">,
  outcome: { kind: string; reason: string },
  notify: boolean,
  failure: TurnFailure | null = null,
): Result<void> {
  if (calls === undefined || outcome.kind === "completed") return ok(undefined);
  // 답(reply)도 call id를 싣는다. call 입력만 reply 칸이 있다.
  const message = tx.sql.get(
    `select call from messages where id = ? and call is not null and reply is not null`,
    [turn.input_message],
  );
  return calls.abandoned(tx, {
    call: message === undefined ? null : (String(message["call"]) as Id<"cal">),
    session: turn.session as Id<"ses">,
    ended:
      outcome.reason === "restarted"
        ? "restarted"
        : outcome.kind === "failed"
          ? "failed"
          : "stopped",
    notify,
    failure: outcome.kind === "failed" ? failure : null,
  });
}

// 끝내는 쓰기 하나. 정상 종료·멈춤이 같은 길로 끝난다. 실패의 원인과 session 기록의 마지막 종료 결과도 같은 쓰기에서 확정한다.
export function finishRow(
  tx: Tx,
  row: Pick<TurnRow, "id" | "session" | "state_seq">,
  outcome: { kind: string; reason: string },
  result: string,
  facts: string | null,
  stopKey: string | null,
  failure: TurnFailure | null = null,
): Result<{ seq: string; finished_at: string }> {
  const finishedAt = tx.now();
  const seq = Math.max(ledgerHead(tx), Number(row.state_seq));
  const cause =
    outcome.kind === "failed" && failure !== null
      ? JSON.stringify(failure)
      : null;
  tx.sql.run(
    `update turns set state = 'finished', finished_at = ?, outcome_kind = ?,
       outcome_reason = ?, result = ?, result_facts = ?, stop_request_key = ?,
       failure = ?, state_seq = ?
     where id = ?`,
    [
      finishedAt,
      outcome.kind,
      outcome.reason,
      result,
      facts,
      stopKey,
      cause,
      seq,
      row.id,
    ],
  );
  writeLastTurn(tx, row.session, {
    turn: row.id as Id<"trn">,
    outcome: outcome.kind as SessionLastTurn["outcome"],
    at: finishedAt,
    failure: cause === null ? null : failure,
  });
  return ok({ seq: String(seq), finished_at: finishedAt });
}

// session 기록의 마지막 종료 결과. ledger turn이 끝날 때와 사람이 탭에서 친 turn이 끝날 때(`RecordTurnEnd`) 쓴다.
export function writeLastTurn(
  tx: Tx,
  session: string,
  last: SessionLastTurn,
): void {
  tx.sql.run("update sessions set last_turn = ? where id = ?", [
    JSON.stringify(last),
    session,
  ]);
}

export function createHoldCommand(
  deps: Pick<TurnCommandDeps, "publish"> = {},
): CommandDefinition<typeof holdSessionInputs> {
  return {
    route: holdSessionInputs,
    handle(tx, ctx, input: Input<typeof holdSessionInputs>) {
      const kind = parseActor(ctx.actor)?.kind;
      if (kind !== "user" && kind !== "machine") {
        return reject("forbidden", "holding needs a user or machine");
      }
      if (
        tx.sql.get("select 1 as found from sessions where id = ?", [
          input.session,
        ]) === undefined
      ) {
        return notFound();
      }
      setDispatchHold(tx, deps.publish, input.session, input.held);
      return ok({ held: input.held });
    },
  };
}

export function createTurnCommands(deps: TurnCommandDeps = {}): {
  start: CommandDefinition<typeof startTurn>;
  checkpoint: CommandDefinition<typeof checkpointTurn>;
  finish: CommandDefinition<typeof finishTurn>;
  stop: CommandDefinition<typeof stopTurn>;
} {
  return {
    start: {
      route: startTurn,
      handle(tx, ctx, input: Input<typeof startTurn>) {
        const machine = requireMachine(ctx);
        if (!machine.ok) return machine;
        // 같은 id의 재전달은 이전 결과다.
        const existing = loadTurn(tx, input.id);
        if (existing !== undefined) {
          if (
            existing.session !== input.session ||
            existing.input_message !== input.input_message
          ) {
            return reject("conflict", "turn id already used for other input");
          }
          return ok({
            id: existing.id,
            state: "running" as const,
            state_seq: existing.state_seq,
            started_at: existing.started_at,
            basis: existing.basis,
          });
        }
        const message = tx.sql.get(
          "select session, turn, call from messages where id = ?",
          [input.input_message],
        );
        if (message === undefined) {
          return reject("not_found", "input message not found");
        }
        if (String(message["session"]) !== input.session) {
          return reject("invalid_input", "the message is of another session");
        }
        if (message["turn"] !== null) {
          return reject("conflict", "the input message already started a turn");
        }
        // 한도는 현재 설정이 정한다. machine이 보낸 값을 그대로 받지 않는다.
        const limits = (deps.turnLimits ?? settingsTurnLimits)(tx);
        if (!limits.ok) {
          return err({
            code: "unavailable",
            message: "turn limits cannot be resolved",
          });
        }
        if (canonicalize(limits.value) !== canonicalize(input.limits)) {
          return reject(
            "invalid_input",
            "limits do not match the current turn limit settings",
          );
        }
        // 사람이 멈춘 session은 사람이 다시 열 때까지 turn을 열지 않는다. Stop 전에 입력을 집은 전달도 여기서 걸린다.
        if (isDispatchHeld(tx, input.session)) {
          return reject("conflict", "the session is held after a stop");
        }
        // 진행 중인 turn은 session마다 하나다.
        if (
          tx.sql.get(
            "select id from turns where session = ? and state = 'running'",
            [input.session],
          ) !== undefined
        ) {
          return reject("conflict", "the session already has a running turn");
        }
        // 지정 없이 시작한 session은 첫 turn이 쓴 credential(그때의 active)로 고정한다. 그 뒤 active가 바뀌어도 그대로다.
        if (input.credential !== undefined) {
          const row = tx.sql.get(
            "select credentials from sessions where id = ?",
            [input.session],
          );
          const pins = pinsOf(
            row?.["credentials"] === null || row === undefined
              ? null
              : String(row["credentials"]),
          );
          const pinned = pins[input.credential.provider];
          if (pinned === undefined) {
            pins[input.credential.provider] = {
              credential: input.credential.credential,
              source: "default_snapshot",
            };
            tx.sql.run("update sessions set credentials = ? where id = ?", [
              pinsText(pins),
              input.session,
            ]);
          } else if (pinned.credential !== input.credential.credential) {
            return reject(
              "conflict",
              "the session is pinned to another credential",
            );
          }
        }
        const startedAt = tx.now();
        const seq = ledgerHead(tx);
        if (input.basis_size !== undefined) {
          const registered = registerPreparedBlob(tx, ctx, {
            owner_kind: "turn",
            owner_key: input.id,
            field: "basis",
            hash: input.basis,
            size: input.basis_size,
            purpose: TURN_BLOB_PURPOSES.turn_basis,
            seq: String(seq),
          });
          if (!registered.ok) return registered;
        }
        if (input.resolved !== undefined && input.resolved_size !== undefined) {
          const registered = registerPreparedBlob(tx, ctx, {
            owner_kind: "turn",
            owner_key: input.id,
            field: "resolved",
            hash: input.resolved,
            size: input.resolved_size,
            purpose: TURN_BLOB_PURPOSES.turn_resolved,
            seq: String(seq),
          });
          if (!registered.ok) return registered;
        }
        tx.sql.run(
          `insert into turns (id, session, input_message, state, basis,
             started_at, limits, mode, state_seq)
           values (?, ?, ?, 'running', ?, ?, ?, ?, ?)`,
          [
            input.id,
            input.session,
            input.input_message,
            input.basis,
            startedAt,
            JSON.stringify(input.limits),
            input.mode,
            seq,
          ],
        );
        tx.sql.run("update messages set turn = ? where id = ?", [
          input.id,
          input.input_message,
        ]);
        // turn 밖에서 돈 `!` 명령의 기록은 입력이 아니라 이 turn이 함께 가져가 model이 본다.
        tx.sql.run(
          "update messages set turn = ? where session = ? and shell = 1 and turn is null",
          [input.id, input.session],
        );
        // call 입력을 가져갔음을 Router에 알린다. 재시작 때 잃어버린 call을 가리는 근거다.
        if (message["call"] !== null && deps.calls !== undefined) {
          const consumed = deps.calls.consumed(
            tx,
            String(message["call"]) as Id<"cal">,
          );
          if (!consumed.ok) return consumed;
        }
        deps.publish?.(tx, {
          session: input.session,
          type: "TurnStarted",
          at: startedAt,
          payload: { turn: input.id, input_message: input.input_message },
        } as AgentEvent);
        return ok({
          id: input.id,
          state: "running" as const,
          state_seq: String(seq),
          started_at: startedAt,
          basis: input.basis,
        });
      },
    },
    checkpoint: {
      route: checkpointTurn,
      handle(tx, ctx, input: Input<typeof checkpointTurn>, compare) {
        const machine = requireMachine(ctx);
        if (!machine.ok) return machine;
        const row = loadTurn(tx, input.turn);
        if (row === undefined) return notFound();
        // 사람이 멈춘 turn은 마지막 tool round의 이력만 받는다. Stop이 turn 행을 먼저 끝내므로 loop가 그 뒤에 남긴다.
        const stopped =
          row.state === "finished" &&
          row.outcome_kind === "interrupted" &&
          row.outcome_reason === "user_stopped";
        if (row.state !== "running" && !stopped) {
          return reject("conflict", "only a running turn takes a checkpoint");
        }
        if (row.state_seq !== compare.state_seq) {
          return reject("conflict", "turn state changed");
        }
        if (stopped) {
          if (input.history === undefined || input.history_size === undefined) {
            return reject("invalid_input", "a stopped turn takes only history");
          }
          // 다음 turn이 이미 옛 이력을 읽었다.
          const later = tx.sql.get(
            `select id from turns where session = ?
               and rowid > (select rowid from turns where id = ?)`,
            [row.session, row.id],
          );
          if (later !== undefined) {
            return reject("conflict", "a later turn already started");
          }
        } else {
          if (input.elapsed.active_ms < row.elapsed_active_ms) {
            return reject("invalid_input", "active time cannot decrease");
          }
          const previous = row.elapsed_checkpoint_at;
          const at = input.elapsed.checkpoint_at;
          if (previous !== null && (at === null || at < previous)) {
            return reject("invalid_input", "checkpoint time cannot go back");
          }
          tx.sql.run(
            `update turns set elapsed_active_ms = ?, elapsed_stall_ms = ?,
               elapsed_checkpoint_at = ? where id = ?`,
            [input.elapsed.active_ms, input.elapsed.stall_ms, at, row.id],
          );
        }
        if (input.history !== undefined && input.history_size !== undefined) {
          const current = tx.sql.get(
            `select hash from blob_refs
              where owner_kind = 'turn' and owner_key = ? and field = 'history'`,
            [row.id],
          );
          if (current?.["hash"] !== input.history) {
            withEraseWindow(tx.sql, ["blob_refs"], () =>
              tx.sql.run(
                `delete from blob_refs
                  where owner_kind = 'turn' and owner_key = ? and field = 'history'`,
                [row.id],
              ),
            );
            const registered = registerPreparedBlob(tx, ctx, {
              owner_kind: "turn",
              owner_key: row.id,
              field: "history",
              hash: input.history,
              size: input.history_size,
              purpose: TURN_BLOB_PURPOSES.turn_history,
              seq: String(ledgerHead(tx)),
            });
            if (!registered.ok) return registered;
          }
        }
        return ok({
          id: row.id,
          state: row.state,
          state_seq: row.state_seq,
          elapsed: stopped
            ? {
                active_ms: row.elapsed_active_ms,
                stall_ms: row.elapsed_stall_ms,
                checkpoint_at: row.elapsed_checkpoint_at,
              }
            : input.elapsed,
        });
      },
    },
    finish: {
      route: finishTurn,
      handle(tx, ctx, input: Input<typeof finishTurn>, compare) {
        const machine = requireMachine(ctx);
        if (!machine.ok) return machine;
        const row = loadTurn(tx, input.turn);
        if (row === undefined) return notFound();
        // 끝난 turn의 늦은 결과는 결과를 덮지 못한다.
        if (row.state === "finished") {
          return reject("conflict", "the turn result is already final");
        }
        if (row.state_seq !== compare.state_seq) {
          return reject("conflict", "turn state changed");
        }
        const { outcome } = input;
        if (outcome.kind === "interrupted") {
          return reject("invalid_input", "interrupts go through StopTurn");
        }
        const failure = input.failure ?? null;
        const done = finishRow(
          tx,
          row,
          outcome,
          input.result,
          null,
          null,
          failure,
        );
        if (!done.ok) return done;
        const abandoned = abandonTurnCall(
          tx,
          deps.calls,
          row,
          outcome,
          true,
          failure,
        );
        if (!abandoned.ok) return abandoned;
        publishTurnEnded(tx, deps.publish, row, outcome, failure);
        if (input.result_size !== undefined) {
          const registered = registerPreparedBlob(tx, ctx, {
            owner_kind: "turn",
            owner_key: row.id,
            field: "result",
            hash: input.result,
            size: input.result_size,
            purpose: TURN_BLOB_PURPOSES.turn_result,
            seq: done.value.seq,
          });
          if (!registered.ok) return registered;
        }
        return ok({
          id: row.id,
          state: "finished" as const,
          state_seq: done.value.seq,
          outcome,
          result: input.result,
          finished_at: done.value.finished_at,
        });
      },
    },
    stop: {
      route: stopTurn,
      handle(tx, ctx, input: Input<typeof stopTurn>, compare) {
        const kind = parseActor(ctx.actor)?.kind;
        if (kind !== "user" && kind !== "machine") {
          return reject("forbidden", "stopping needs a user or machine");
        }
        const row = loadTurn(tx, input.turn);
        if (row === undefined) return notFound();
        // 끝난 turn은 기존 결과를 돌려준다. 멈춤이 결과를 바꾸지 않는다.
        if (row.state === "finished") {
          return ok({
            id: row.id,
            state: "finished" as const,
            state_seq: row.state_seq,
            outcome: {
              kind: row.outcome_kind,
              reason: row.outcome_reason,
            } as never,
            result: row.result as string,
            finished_at: row.finished_at as string,
            replayed: true,
          });
        }
        if (row.state_seq !== compare.state_seq) {
          return reject("conflict", "turn state changed");
        }
        const outcome = { kind: "interrupted", reason: input.reason };
        // 모델이 쓴 본문이 없으므로 machine이 확정한 사실만 결과로 정리한다.
        const facts = { turn: row.id, session: row.session, outcome };
        const result = sha256(facts);
        const done = finishRow(
          tx,
          row,
          outcome,
          result,
          canonicalize(facts),
          input.request_key,
        );
        if (!done.ok) return done;
        const abandoned = abandonTurnCall(tx, deps.calls, row, outcome, true);
        if (!abandoned.ok) return abandoned;
        publishTurnEnded(tx, deps.publish, row, outcome as never);
        // 사람이 멈췄다. 줄에 선 입력과 뒤에 오는 자동 입력이 session을 다시 깨우지 않게 보류한다.
        if (input.reason === "user_stopped") {
          setDispatchHold(tx, deps.publish, row.session, true);
        }
        return ok({
          id: row.id,
          state: "finished" as const,
          state_seq: done.value.seq,
          outcome: outcome as never,
          result,
          finished_at: done.value.finished_at,
          replayed: false,
        });
      },
    },
  };
}
