// session이 걸어 둔 기다림(`lophn wake`, `lophn monitor`)을 지켜보다가 일이 일어나면 그 session을 한 번 깨운다. 새 session은 열지 않는다.
// 걸린 기다림은 ledger에 있고 이 wiring은 그것을 따라 timer, event 구독, job run 살피기, 터미널 탭 지켜보기를 건다. 끝내는 것은 모두
// machine command `wait.deliver`이고 그 command가 session에 program 입력을 넣는다.
import { createIdSource, err, ok, type Result } from "../../../../base/mod.ts";
import type { Id } from "../../../../protocol/base/ids.ts";
import {
  isLophnEvent,
  lophnEventScope,
} from "../../../../protocol/events/lophn.ts";
import {
  DEFAULT_CALL_POLICY,
  mayReachWorkspace,
} from "../../../../protocol/lophn-agent/call-policy.ts";
import { terminalUseWait } from "../../../../protocol/lophn-agent/terminal-use.ts";
import {
  type Wait,
  waitCreate,
  waitDeliver,
  waitList,
} from "../../../../protocol/lophn-agent/waits.ts";
import type { Workspace } from "../../../../protocol/lophn-agent/workspaces.ts";
import type { MachineCandidate } from "../../../../protocol/machine/requester.ts";
import type {
  AuthenticatedContext,
  Sql,
} from "../../../../protocol/server/mod.ts";
import { callPolicySetting } from "../../../config/setting-declarations.ts";
import {
  loadSession,
  workspaceOf,
} from "../../../lophn-agent/session/model.ts";
import { ledgerSnapshot } from "../../../lophn-agent/session/rewind/files.ts";
import { activeWaits } from "../../../lophn-agent/waits/mod.ts";
import type { Writer } from "../../../storage/ledger/mod.ts";
import type { WiringFactory } from "./context.ts";

const WAITS_PRINCIPAL = "machine:waits";
const WAITS_CONTEXT: AuthenticatedContext = {
  principal: WAITS_PRINCIPAL,
  actor: "machine",
  scope: { operations: [waitDeliver.name, waitList.name], targets: {} },
  conditions: {},
  credential_ref: WAITS_PRINCIPAL,
};

// job run이 끝났는지 다시 보는 간격. job 기다림이 있을 때만 돈다.
const JOB_POLL_MS = 15_000;
// 터미널 기다림 한 번의 상한(terminal wait의 최대와 같다)과, 터미널이 아직 붙지 않았을 때 다시 해 볼 간격.
const TERMINAL_WAIT_MS = 25_000;
const TERMINAL_RETRY_MS = 5_000;
// 지난 기다림을 끝내지 못했을 때 다시 해 볼 간격.
const RETRY_MS = 1_000;
// 깨울 때 싣는 바깥 글의 상한.
const DATA_MAX = 4_000;

type ReadSql = Pick<Sql, "get" | "all">;

function tail(text: string): string {
  return text.length <= DATA_MAX ? text : `…${text.slice(-DATA_MAX)}`;
}

// 터미널 기다림 한 번의 부름. core가 아니라 기다림을 건 session의 자격으로 부른다: 터미널 쪽이 그 session이 연 탭인지를 본다.
export function terminalWatchCall(
  wait: Wait,
): [AuthenticatedContext, Record<string, unknown>] | null {
  if (wait.spec.kind !== "terminal") return null;
  const who = {
    principal: `agent:${wait.session}`,
    actor: `agent:${wait.session}`,
    scope: { operations: [terminalUseWait.name], targets: {} },
    conditions: { session: wait.session },
    credential_ref: WAITS_PRINCIPAL,
  } as AuthenticatedContext;
  return [
    who,
    {
      tab: wait.spec.tab,
      ...(wait.spec.match === null
        ? { exit: true }
        : { regex: wait.spec.match }),
      timeout_ms: TERMINAL_WAIT_MS,
    },
  ];
}

// `wait.create`의 `spec.machine`을 저장 전에 `mch_`로 푼다. 명단은 main thread에만 있다(job의 trigger와 같다).
export function withWaitMachine(
  inner: Writer,
  resolve: (ref: string) => Result<MachineCandidate> | undefined,
): Writer {
  return {
    ...inner,
    async command(ctx, envelope) {
      const spec =
        envelope.command === waitCreate.name
          ? (envelope.input as { spec?: { kind?: unknown; machine?: unknown } })
              .spec
          : undefined;
      if (spec?.kind !== "event" || typeof spec.machine !== "string") {
        return inner.command(ctx, envelope);
      }
      const found = resolve(spec.machine);
      if (found === undefined) {
        return err({
          code: "unavailable",
          message: "other computers are not available yet",
        });
      }
      if (!found.ok) return found;
      if (found.value.self) {
        return err({
          code: "invalid_input",
          message: "that is this computer; leave --on out",
        });
      }
      return inner.command(ctx, {
        ...envelope,
        input: {
          ...(envelope.input as object),
          spec: { ...spec, machine: found.value.machine },
        },
      });
    },
  };
}

export const waitsWiring: WiringFactory = () => {
  let stop: (() => void) | undefined;
  return {
    name: "waits",
    records: () => [WAITS_CONTEXT],
    build(ctx) {
      return ok({
        writer: (inner) =>
          withWaitMachine(inner, (ref) => ctx.peek.machineLinks?.resolve(ref)),
      });
    },
    // 모든 wiring이 build한 뒤 건다. 깨우는 입력은 접은 writer로 넣어야 commit 뒤 queue에 들어간다.
    start(ctx) {
      const ids = createIdSource({ clock: ctx.clock, random: ctx.random });
      const snapshot = <T>(fn: (sql: ReadSql) => T): Result<T> =>
        ledgerSnapshot(ctx.ledgerPath, (lookup) => fn(lookup.sql));
      const now = () => ctx.clock.now();
      const nowMs = () => Date.parse(ctx.clock.now());

      let active: Wait[] = [];
      let closed = false;
      let dueTimer: ReturnType<typeof setTimeout> | undefined;
      let jobTimer: ReturnType<typeof setInterval> | undefined;
      // 지켜보는 중인 터미널 기다림(같은 것을 두 번 걸지 않는다).
      const watching = new Set<string>();

      const deliver = async (
        wait: Wait,
        end: "fired" | "expired" | "stopped" | null,
        text: string,
        data?: string,
        quiet?: boolean,
      ) => {
        const done = await ctx.writer.command(WAITS_CONTEXT, {
          command: waitDeliver.name,
          input: {
            wait: wait.id,
            end,
            text,
            ...(data === undefined ? {} : { data: tail(data) }),
            ...(quiet === true ? { quiet: true } : {}),
          },
          idempotency_key: ids.newId("idk"),
          compare: {},
          prepared: [],
        });
        if (!done.ok) {
          ctx.telemetry.logger.warn({
            component: "waits",
            event: "deliver_failed",
            fields: { wait: wait.id, code: done.error.code },
          });
        }
      };

      const policy = () =>
        ctx.settings.get(callPolicySetting) ?? DEFAULT_CALL_POLICY;
      const sessionWorkspace = (session: string): Workspace | null => {
        const found = snapshot((sql) => {
          const row = loadSession({ sql }, session as Id<"ses">);
          return row === undefined ? null : workspaceOf(row);
        });
        return found.ok ? found.value : null;
      };

      const reload = () => {
        const loaded = snapshot((sql) => activeWaits(sql));
        if (!loaded.ok) return;
        active = loaded.value;
        schedule();
        watchTerminals();
        jobTimer ??= setInterval(checkJobs, JOB_POLL_MS);
        if (!active.some((one) => one.spec.kind === "job") && jobTimer) {
          clearInterval(jobTimer);
          jobTimer = undefined;
        }
      };

      // 가장 이른 due_at에 timer 하나를 건다. timer는 그때 깨우고 그 밖은 그때 풀린다.
      const schedule = () => {
        if (dueTimer !== undefined) clearTimeout(dueTimer);
        dueTimer = undefined;
        if (closed || active.length === 0) return;
        const next = Math.min(...active.map((one) => Date.parse(one.due_at)));
        // 이미 지난 것을 끝내지 못했으면(쓰기 실패) 바로 다시 돌지 않고 1초 뒤에 해 본다.
        const delay = Math.max(
          next <= nowMs() ? RETRY_MS : 0,
          Math.min(next - nowMs(), 2 ** 31 - 1),
        );
        dueTimer = setTimeout(() => void fireDue(), delay);
      };

      const fireDue = async () => {
        const at = nowMs();
        for (const wait of active.filter(
          (one) => Date.parse(one.due_at) <= at,
        )) {
          if (wait.spec.kind === "timer") {
            await deliver(
              wait,
              "fired",
              `It is ${now()}: the time you set with \`lophn wake\` has come.`,
            );
          } else {
            await deliver(
              wait,
              "expired",
              `Your wait for ${wait.label} ended at ${wait.due_at}: nothing happened before then.`,
            );
          }
        }
        reload();
      };

      // job 기다림은 기다림을 건 뒤 끝난 그 job의 첫 run에 깨운다.
      const checkJobs = () => {
        for (const wait of active) {
          if (wait.spec.kind !== "job") continue;
          const job = wait.spec.job;
          const run = snapshot((sql) =>
            sql.get(
              `select id, state, reason, ended_at from job_runs
               where job = ? and ended_at is not null and ended_at >= ?
               order by ended_at limit 1`,
              [job, wait.created_at],
            ),
          );
          if (!run.ok || run.value === undefined) continue;
          const row = run.value;
          const reason =
            row["reason"] === null ? "" : ` (${String(row["reason"])})`;
          void deliver(
            wait,
            "fired",
            `${wait.label[0]?.toUpperCase() ?? ""}${wait.label.slice(1)} ended: ${String(row["state"])}${reason} at ${String(row["ended_at"])}. Read it with \`lophn job list\`.`,
          ).then(reload);
        }
      };

      // 터미널 기다림마다 그 session의 자격으로 terminal wait을 되풀이한다. 그 session이 연 탭만 지켜볼 수 있다(터미널 쪽이 주인을 본다).
      const watchTerminals = () => {
        for (const wait of active) {
          if (wait.spec.kind !== "terminal" || watching.has(wait.id)) continue;
          watching.add(wait.id);
          void watchTerminal(wait).finally(() => watching.delete(wait.id));
        }
      };
      const watchTerminal = async (wait: Wait) => {
        if (wait.spec.kind !== "terminal") return;
        const handler = ctx.runtime.memory.handlers.get(
          `${terminalUseWait.resource}/${terminalUseWait.method}`,
        );
        if (handler === undefined) return;
        const spec = wait.spec;
        while (!closed && active.some((one) => one.id === wait.id)) {
          const call = terminalWatchCall(wait);
          if (call === null) return;
          const result = (await handler(...call)) as Result<{
            reason: string;
            snapshot: { screen: string; exit_code: number | null };
          }>;
          if (closed || !active.some((one) => one.id === wait.id)) return;
          if (!result.ok) {
            if (result.error.code === "unavailable") {
              await new Promise((done) => setTimeout(done, TERMINAL_RETRY_MS));
              continue;
            }
            await deliver(
              wait,
              "stopped",
              `Your wait for ${wait.label} stopped: ${result.error.message}`,
            );
            reload();
            return;
          }
          if (result.value.reason === "timeout") continue;
          const exited =
            result.value.snapshot.exit_code === null
              ? ""
              : ` (exit code ${String(result.value.snapshot.exit_code)})`;
          await deliver(
            wait,
            "fired",
            result.value.reason === "matched"
              ? `Terminal tab ${spec.tab} showed /${spec.match ?? ""}/. Its screen:`
              : `The process in terminal tab ${spec.tab} exited${exited}. Its screen:`,
            result.value.snapshot.screen,
          );
          reload();
          return;
        }
      };

      // 앱 event와 core event. 이 session의 workspace가 그 event를 볼 수 있을 때만 깨운다(job이 듣는 규칙과 같다).
      const offEvents = ctx.eventDelivery.addInternal({
        wantsSource: (source) =>
          source === "lophn" &&
          active.some(
            (one) => one.spec.kind === "event" && one.spec.app === null,
          ),
        deliver(event) {
          const app = event.publisher === "lophn" ? null : event.publisher;
          const machine = event.machine ?? null;
          for (const wait of active) {
            const spec = wait.spec;
            if (
              spec.kind !== "event" ||
              spec.app !== app ||
              spec.event !== event.event ||
              spec.machine !== machine
            ) {
              continue;
            }
            if (app === null) {
              if (!isLophnEvent(event.event)) continue;
              const line = event.payload as { session?: string } | null;
              // 자기 session의 일로는 깨우지 않는다(자기 turn이 자기를 깨우는 고리).
              if (line?.session === wait.session) continue;
              if (
                !mayReachWorkspace(
                  policy(),
                  sessionWorkspace(wait.session) as never,
                  lophnEventScope(event.event, event.payload) as never,
                )
              ) {
                continue;
              }
            }
            active = active.filter((one) => one.id !== wait.id);
            void deliver(
              wait,
              "fired",
              `The ${wait.label} happened.`,
              JSON.stringify(event.payload ?? null),
            ).then(reload);
          }
        },
      });

      const offBus = ctx.bus.subscribe(
        [{ types: ["StateChanged", "SessionEnded"] }],
        {
          send(event) {
            if (event.type === "SessionEnded") {
              const session = (event as { session?: string }).session;
              for (const wait of active.filter(
                (one) => one.session === session,
              )) {
                void deliver(
                  wait,
                  "stopped",
                  "The session ended.",
                  undefined,
                  true,
                );
              }
              return;
            }
            if (event.type !== "StateChanged") return;
            const changes = (event.payload as { changes: { name: string }[] })
              .changes;
            if (changes.some((one) => one.name === "session_waits")) reload();
            if (changes.some((one) => one.name === "jobs")) checkJobs();
          },
          close() {},
        },
      );

      // 켤 때: 지난 timer는 바로 깨우고, 지난 기다림은 풀고, 남은 event·job·터미널 기다림은 꺼져 있던 동안을 못 봤다고 한 번 알린다.
      const boot = async () => {
        const loaded = snapshot((sql) => activeWaits(sql));
        if (!loaded.ok) return;
        active = loaded.value;
        const at = nowMs();
        for (const wait of active) {
          if (Date.parse(wait.due_at) <= at) continue;
          if (wait.spec.kind === "timer") continue;
          await deliver(
            wait,
            null,
            `lophn restarted at ${now()}. Anything that happened while it was off was not seen. Your wait for ${wait.label} is still on; check the state yourself if it matters.`,
          );
        }
        await fireDue();
      };
      void boot();

      stop = () => {
        closed = true;
        offEvents();
        offBus();
        if (dueTimer !== undefined) clearTimeout(dueTimer);
        if (jobTimer !== undefined) clearInterval(jobTimer);
      };
      return Promise.resolve(ok(undefined));
    },
    closeIntake() {
      stop?.();
      stop = undefined;
    },
  };
};

// 다른 컴퓨터의 event를 기다리는 session이 있는 컴퓨터들. remote 구독이 이 컴퓨터들에 core 구독자를 건다.
export function waitMachines(ledgerPath: string): Result<Id<"mch">[]> {
  return ledgerSnapshot(ledgerPath, (lookup) =>
    lookup.sql
      .all(
        `select distinct json_extract(spec, '$.machine') as machine from session_waits
         where state = 'active' and kind = 'event' and json_extract(spec, '$.machine') is not null`,
        [],
      )
      .map((row) => String(row["machine"]) as Id<"mch">),
  );
}
