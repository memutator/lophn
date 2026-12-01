import { createIdSource, ok, type Result } from "../../../../base/mod.ts";
import type { Id } from "../../../../protocol/base/ids.ts";
import {
  messageBody,
  receivedMessageList,
  receivedMessageRead,
  textBlocks,
  turnBody,
  turnRead,
} from "../../../../protocol/lophn-agent/mod.ts";
import type {
  AuthenticatedContext,
  Output,
  Sql,
} from "../../../../protocol/server/mod.ts";
import { hasUnstartedSessionMessages } from "../../../lophn-agent/session/message-commands.ts";
import { ledgerSnapshot } from "../../../lophn-agent/session/rewind/files.ts";
import { countActiveWaits } from "../../../lophn-agent/waits/mod.ts";
import {
  callsAutoReply,
  countOpenOutgoingCalls,
  openResultCallsTakenBy,
  workflowOf,
} from "../../../router/mod.ts";
import type { WiringFactory } from "./context.ts";
import { turnAnswer } from "./turn-answer.ts";

// session의 turn이 끝나면 마지막 응답 글을 그 turn이 받은 일(result call)의 결과로 부모에게 보내는 core 안 machine 자격이다. 기동 때 ledger에 기록한다.
const TURN_RESULT_PRINCIPAL = "machine:turn-result";
const TURN_RESULT_CONTEXT: AuthenticatedContext = {
  principal: TURN_RESULT_PRINCIPAL,
  actor: "machine",
  scope: {
    operations: [
      turnRead.name,
      turnBody.name,
      receivedMessageRead.name,
      receivedMessageList.name,
      messageBody.name,
      callsAutoReply.name,
    ],
    targets: {},
  },
  conditions: {},
  credential_ref: TURN_RESULT_PRINCIPAL,
};

type ReadSql = Pick<Sql, "get" | "all">;

const route = (r: { resource: string; method: string }) =>
  `${r.resource}/${r.method}`;

type TurnInfo = {
  session: string;
  input_message: string;
  unattended: boolean;
};

// 결정만 담는다. 읽기와 보내기는 port이고 wiring이 끼운다.
export type TurnResultPorts = {
  turn(turn: string): Promise<Result<TurnInfo>>;
  // turn 입력이 call이면 그 call, 아니면 null.
  inputCallOf(message: string): Promise<Result<string | null>>;
  // 그 session이 가져가 일하고 아직 결과를 돌려주지 않은 call(오래된 것부터). ask는 질문이나 승인이라 `ask`로 표시한다.
  // parent는 그 일을 준 session(같은 컴퓨터의 agent)이고 다른 컴퓨터나 앱이 보냈으면 null이다.
  // hold는 사람과 말하는 workflow task(attended)가 아직 `lophn result`를 부르지 않은 것이다: turn마다 끝나지 않고 그 session이 결과를 내겠다고 할 때까지 열려 있다.
  taken(
    session: string,
  ): Promise<
    Result<
      { call: string; ask: boolean; parent: string | null; hold?: boolean }[]
    >
  >;
  // 그 session이 보낸, 아직 결과를 받지 못한 일 수와 걸어 둔 기다림 수(자식이나 일을 기다리는 중).
  waiting(session: string): Promise<Result<number>>;
  // 이 session이 받았는데 아직 turn이 가져가지 않은 입력이 있는지(자식의 결과, 사람 메시지 등).
  queued(session: string): Promise<Result<boolean>>;
  // lophn runtime의 turn이면 true. 그 runtime의 부모는 ask에 `ask answer`로 직접 답한다.
  explicitAnswer(turn: string): Promise<Result<boolean>>;
  // 그 turn의 마지막 agent 메시지 글. 없거나 비면 null.
  answer(session: string, turn: string): Promise<Result<string | null>>;
  // also: 같은 부모가 준 다른 call. 입력은 `call` 하나로만 가고 이것들은 같은 글로 닫힌다.
  reply(input: {
    session: string;
    call: string;
    also?: readonly string[];
    text: string;
    unattended: boolean;
  }): Promise<Result<void>>;
};

// 일을 받은 turn이 마지막 글 없이 끝났을 때 부모에게 가는 고정 글이다.
export const EMPTY_RESULT_TEXT =
  "The session ended its turn without a final message.";

// 어느 runtime이든 같은 규칙이다: 부모가 준 일을 가져간 turn이 끝나면 마지막 응답이 결과로 간다. 그 turn에서 자식에게 맡긴 일이 아직 돌아오지
// 않았으면 결과를 쥐고 있다가 자식의 결과를 다 받은 뒤 첫 turn의 끝에 보낸다(그 turn의 마지막 응답이 결과다). 멈추거나 실패한 turn은
// call을 그대로 둔다(멈춤과 실패는 router가 receiver_ended로 닫는다).
// 질문·승인(ask)을 받은 부모는 lophn runtime이면 `ask answer`로 직접 답하고, 다른 runtime은 마지막 응답이 답이다(승인은 거절).
export function createTurnResult(ports: TurnResultPorts) {
  return async function turnEnded(event: {
    turn: string;
    outcome: { kind: string };
  }): Promise<Result<void>> {
    if (event.outcome.kind !== "completed") return ok(undefined);
    const turn = await ports.turn(event.turn);
    if (!turn.ok) return turn;
    const taken = await ports.taken(turn.value.session);
    if (!taken.ok || taken.value.length === 0) {
      return taken.ok ? ok(undefined) : taken;
    }
    const input = await ports.inputCallOf(turn.value.input_message);
    if (!input.ok) return input;
    const explicit = await ports.explicitAnswer(event.turn);
    if (!explicit.ok) return explicit;
    const send = async (calls: readonly string[]): Promise<Result<void>> => {
      const text = await ports.answer(turn.value.session, event.turn);
      if (!text.ok) return text;
      // 마지막 응답이 비어도 결과는 돌아간다. lophn runtime에는 답 명령이 없어 열어 두면 부모가 영영 기다린다.
      // 같은 부모가 준 일이 여럿이면 부모에게는 결과 입력 하나만 간다(같은 글을 두 번 보면 부모가 사람에게 두 번 말한다).
      const byParent = new Map<string, string[]>();
      for (const call of calls) {
        const parent =
          taken.value.find((one) => one.call === call)?.parent ?? call;
        byParent.set(parent, [...(byParent.get(parent) ?? []), call]);
      }
      for (const group of byParent.values()) {
        const [call, ...also] = group as [string, ...string[]];
        const sent = await ports.reply({
          session: turn.value.session,
          call,
          ...(also.length === 0 ? {} : { also }),
          text: text.value ?? EMPTY_RESULT_TEXT,
          unattended: turn.value.unattended,
        });
        if (!sent.ok) return sent;
      }
      return ok(undefined);
    };
    // 이 turn이 받은 질문·승인은 다른 일과 따로 답한다(lophn runtime은 `ask answer`로 직접 답한다).
    const ask = taken.value.find(
      (one) => one.ask && !explicit.value && one.call === input.value,
    );
    if (ask !== undefined) return await send([ask.call]);
    // 가져가 아직 답하지 않은 일은 모두 이 turn의 마지막 글이 결과다. 자식에게 맡긴 일이 남았거나 이 session이 받을 입력이 쌓여
    // 있으면 쥐고 있다가 그것들이 끝난 뒤 첫 turn의 끝에 보낸다.
    const results = taken.value.filter((one) => !one.ask && one.hold !== true);
    if (results.length === 0) return ok(undefined);
    const waiting = await ports.waiting(turn.value.session);
    if (!waiting.ok) return waiting;
    if (waiting.value > 0) return ok(undefined);
    const queued = await ports.queued(turn.value.session);
    if (!queued.ok) return queued;
    if (queued.value) return ok(undefined);
    return await send(results.map((one) => one.call));
  };
}

export const turnResultWiring: WiringFactory = () => {
  let unsubscribe: (() => void) | undefined;
  return {
    name: "turn-result",
    records: () => [TURN_RESULT_CONTEXT],
    // 모든 wiring이 build한 뒤 구독한다. TurnEnded는 commit 뒤 Bus로 오므로 tx 밖이다.
    start(ctx) {
      const ids = createIdSource({ clock: ctx.clock, random: ctx.random });
      const read = async <T>(
        r: { resource: string; method: string },
        input: unknown,
      ): Promise<Result<T>> =>
        (await ctx.runtime.reads.get(route(r))!(
          TURN_RESULT_CONTEXT,
          input,
        )) as Result<T>;

      const snapshot = <T>(fn: (lookup: ReadSql) => T): Result<T> =>
        ledgerSnapshot(ctx.ledgerPath, (lookup) => fn(lookup.sql));
      const turnEnded = createTurnResult({
        async turn(turn) {
          const found = await read<Output<typeof turnRead>>(turnRead, { turn });
          if (!found.ok) return found;
          const t = found.value.turn;
          return ok({
            session: t.session,
            input_message: t.input_message,
            unattended: t.mode === "unattended",
          });
        },
        async inputCallOf(message) {
          const found = await read<Output<typeof receivedMessageRead>>(
            receivedMessageRead,
            { message },
          );
          if (!found.ok) return found;
          const m = found.value.message;
          return ok(m.call !== null && m.reply === "result" ? m.call : null);
        },
        taken(session) {
          const rows = snapshot((sql) =>
            openResultCallsTakenBy({ sql }, session as Id<"ses">).map(
              (row) => ({
                call: row.call as string,
                ask: row.ask !== null,
                parent: row.from.kind === "agent" ? row.from.session : null,
                hold:
                  !row.unattended &&
                  row.from.kind === "program" &&
                  workflowOf({ sql }, row.call).workflow !== null &&
                  workflowOf({ sql }, row.call).meta.ready !== true,
              }),
            ),
          );
          return Promise.resolve(rows);
        },
        queued(session) {
          return Promise.resolve(
            snapshot((sql) => hasUnstartedSessionMessages(sql, session)),
          );
        },
        // 자식에게 맡긴 일과 걸어 둔 기다림(`wake`, `monitor`)이 남았으면 아직 일하는 중이다.
        waiting(session) {
          return Promise.resolve(
            snapshot(
              (sql) =>
                countOpenOutgoingCalls({ sql }, session as Id<"ses">) +
                countActiveWaits(sql, session),
            ),
          );
        },
        // turn이 고정한 resolved agent의 runtime이다. 정의를 turn 도중 바꿔도 이 turn의 것을 본다. harness session의 turn은 resolved를
        // 고정하지 않는다.
        async explicitAnswer(turn) {
          const harness = snapshot(
            (sql) =>
              sql.get(
                `select 1 as found from turns t join sessions s on s.id = t.session
                 where t.id = ? and s.harness is not null`,
                [turn],
              ) !== undefined,
          );
          if (!harness.ok) return harness;
          if (harness.value) return ok(false);
          const found = await read<Output<typeof turnBody>>(turnBody, {
            kind: "turn_resolved",
            id: turn,
          });
          if (!found.ok) return found;
          return ok(
            (found.value.value as { runtime?: string }).runtime === "lophn",
          );
        },
        answer: (session, turn) => turnAnswer(read, session, turn),
        async reply(input) {
          // 접은 writer를 쓴다: 본문 redaction과 준비, queue 적용을 거친다. 날 writer는 그것을 건너뛰어 보낸 쪽 turn이 열리지 않는다.
          const done = await ctx.writer.command(TURN_RESULT_CONTEXT, {
            command: callsAutoReply.name,
            input: {
              session: input.session,
              call: input.call,
              ...(input.also === undefined ? {} : { also: input.also }),
              body: textBlocks(input.text),
              unattended: input.unattended,
            },
            idempotency_key: ids.newId("idk"),
            compare: {},
            prepared: [],
          });
          return done.ok ? ok(undefined) : done;
        },
      });

      unsubscribe = ctx.bus.subscribe([{ types: ["TurnEnded"] }], {
        send(event) {
          if (event.type !== "TurnEnded") return;
          void turnEnded(event.payload).then((done) => {
            if (done.ok) return;
            ctx.telemetry.logger.error({
              component: "turn-result",
              event: "reply_failed",
              fields: { code: done.error.code },
            });
          });
        },
        close() {},
      });
      return Promise.resolve(ok(undefined));
    },
    closeIntake() {
      unsubscribe?.();
      unsubscribe = undefined;
    },
  };
};
