import { join } from "node:path";
import { createIdSource, err, ok, type Result } from "../../../../base/mod.ts";
import type { Id } from "../../../../protocol/base/ids.ts";
import { publishStateChanged } from "../../../../protocol/events/changes.ts";
import { workspaceSessionRead } from "../../../../protocol/lophn-agent/agent-sessions.ts";
import { sendMessage } from "../../../../protocol/lophn-agent/inputs.ts";
import { editQueuedMessage } from "../../../../protocol/lophn-agent/messages.ts";
import {
  nativeWindowInvoke,
  nativeWindowList,
  nativeWindowObserve,
  nativeWindowShare,
  nativeWindowStatus,
  nativeWindowUnshare,
} from "../../../../protocol/lophn-agent/native-windows.ts";
import { turnRead } from "../../../../protocol/lophn-agent/turn-reads.ts";
import type {
  ExecutionContext,
  PermissionMode,
  TurnMode,
} from "../../../../protocol/lophn-agent/turn-values.ts";
import type {
  AgentId,
  Workspace,
} from "../../../../protocol/lophn-agent/workspaces.ts";
import type {
  AuthenticatedContext,
  Sql,
} from "../../../../protocol/server/mod.ts";
import {
  createNativeWindowManager,
  createWindowsNativeBackend,
  type NativeWindowManager,
  type SessionEligibility,
} from "../../../lophn-agent/native-windows/mod.ts";
import { STEER_ACCEPTED_TOPIC } from "../../../lophn-agent/session/message-commands.ts";
import { messageRemoveQueued } from "../../../lophn-agent/session/mod.ts";
import { loadSession } from "../../../lophn-agent/session/model.ts";
import { ledgerSnapshot } from "../../../lophn-agent/session/rewind/files.ts";
import type { MemoryHandler } from "../../../server/mod.ts";
import type { Writer } from "../../../storage/ledger/mod.ts";
import { isDevicePrincipal } from "./app-principal.ts";
import { createProductRedactor, type WiringFactory } from "./context.ts";

// core 내부 machine 자격. native_windows가 session·turn 메타를 읽을 때만 쓴다.
const PRINCIPAL = "machine:native-windows";

const MACHINE_CONTEXT: AuthenticatedContext = {
  principal: PRINCIPAL,
  actor: "machine",
  scope: {
    operations: [workspaceSessionRead.name, turnRead.name],
    targets: {},
  },
  conditions: {},
  credential_ref: PRINCIPAL,
};

type TurnMeta = {
  readonly session: string;
  readonly state: string;
  readonly mode: TurnMode;
  readonly input_message: string;
};

type SessionMeta = {
  readonly agent: AgentId;
  readonly workspace: Workspace | null;
  readonly lifecycle: string;
  readonly permission_mode: PermissionMode;
  readonly spawned_by: string | null;
  readonly opened_by_app: string | null;
  readonly harness: unknown;
};

export type MessageLedgerRow = {
  readonly from_kind: string;
  readonly delivery: string;
  readonly body: string;
  readonly created_seq: number;
};

export function checkLedgerSessionLocality(
  row: Result<{ readonly runs_on: string | null } | undefined>,
): Result<SessionEligibility> {
  if (!row.ok) {
    return err({
      code: "unavailable",
      message: "Unable to verify session locality from ledger.",
    });
  }
  if (row.value === undefined) {
    return ok({
      eligible: false,
      code: "not_found",
      message: "Session record not found in ledger.",
    });
  }
  if (row.value.runs_on !== null) {
    return ok({
      eligible: false,
      code: "forbidden",
      message: "remote sessions cannot share local native windows",
    });
  }
  return ok({ eligible: true });
}

// turn 종료와 미반영 steer 이월이 같은 transaction에서 일어나므로 한 snapshot에서 함께 읽는다.
export function verifyLedgerTurnRequest(
  sql: Pick<Sql, "get">,
  session: string,
  turn: string,
  expectedMessage: string,
  expectedBodyHash: string,
): Result<void> {
  const row = sql.get(
    `select t.session, t.input_message, t.state, t.mode, m.from_kind, m.delivery, m.body, m.created_seq, m.turn,
       exists(select 1 from messages x where x.session=t.session and x.id!=t.input_message
          and x.from_kind!='agent' and x.shell=0
          and (x.turn=t.id or (x.turn is null and x.steer_turn=t.id))) as extra_steer
     from turns t left join messages m on m.id=t.input_message and m.session=t.session
     where t.id=?`,
    [turn],
  );
  if (!row)
    return err({
      code: "unavailable",
      message: "Unable to confirm active turn.",
    });
  if (
    row.session !== session ||
    row.state !== "running" ||
    row.mode !== "attended" ||
    row.input_message !== expectedMessage
  ) {
    return err({
      code: "forbidden",
      message: "The turn no longer matches the shared request.",
    });
  }
  if (row.turn == null || row.body == null || row.extra_steer == null) {
    return err({
      code: "unavailable",
      message: "Unable to confirm the original shared request.",
    });
  }
  if (row.turn !== turn)
    return err({
      code: "forbidden",
      message: "The message belongs to another turn.",
    });
  const checked = checkLedgerShareMessage(
    ok({
      from_kind: String(row.from_kind),
      delivery: String(row.delivery),
      body: String(row.body),
      created_seq: Number(row.created_seq),
    }),
    expectedBodyHash,
    Number(row.extra_steer),
  );
  return checked.ok ? ok(undefined) : checked;
}

// agent status 조회 중 비동기 ledger 검증 사이에 공유가 해제되거나 다른 binding으로 바뀌면 fail closed로 null을 반환한다.
export async function resolveAgentWindowStatus<
  TShare extends { readonly share_id: string },
>(deps: {
  readonly session: string;
  readonly turn: string;
  readonly activeTurnBinding: (
    session: string,
    turn: string,
  ) => {
    readonly share: TShare;
    readonly message: string;
    readonly bodyHash: string | null;
  } | null;
  readonly verifyActiveTurnRequest: (
    session: string,
    turn: string,
    expectedMessage: string,
    expectedBodyHash: string,
  ) => Promise<Result<void>>;
  readonly unshare: (session: string) => void;
}): Promise<TShare | null> {
  const binding = deps.activeTurnBinding(deps.session, deps.turn);
  if (binding === null || binding.bodyHash === null) {
    return null;
  }
  const intact = await deps.verifyActiveTurnRequest(
    deps.session,
    deps.turn,
    binding.message,
    binding.bodyHash,
  );
  const latest = deps.activeTurnBinding(deps.session, deps.turn);
  const sameBinding =
    latest !== null &&
    latest.share.share_id === binding.share.share_id &&
    latest.message === binding.message &&
    latest.bodyHash === binding.bodyHash;
  if (!intact.ok) {
    if (sameBinding && intact.error.code === "forbidden") {
      deps.unshare(deps.session);
    }
    return null;
  }
  if (!sameBinding) {
    return null;
  }
  return latest.share;
}

// 반드시 로컬 writer가 확정한 비어 있지 않은 불변 본문 해시(expectedBodyHash)와 일치해야 한다.
// 기존 ledger row만으로 보충하지 않으며, 확인 누락·본문 불일치·steer 개입·ledger 조회 실패는 모두 fail closed다.
export function checkLedgerShareMessage(
  row: Result<MessageLedgerRow | undefined>,
  expectedBodyHash: string,
  extraSteerCount = 0,
): Result<{ body_hash: string }> {
  if (expectedBodyHash.trim() === "") {
    return err({
      code: "forbidden",
      message:
        "Window sharing was not confirmed by a local next-turn message send.",
    });
  }
  if (!row.ok) {
    return err({
      code: "unavailable",
      message: "Unable to verify shared message integrity from ledger.",
    });
  }
  if (row.value === undefined) {
    return err({
      code: "unavailable",
      message: "The shared message record was not found.",
    });
  }
  if (row.value.from_kind !== "human" || row.value.delivery !== "next_turn") {
    return err({
      code: "forbidden",
      message:
        "Native window sharing is only permitted for a local next-turn user message.",
    });
  }
  if (typeof row.value.body !== "string" || row.value.body === "") {
    return err({
      code: "unavailable",
      message: "Unable to verify shared message content hash.",
    });
  }
  if (row.value.body !== expectedBodyHash) {
    return err({
      code: "forbidden",
      message:
        "The queued message content changed after window sharing was staged.",
    });
  }
  if (extraSteerCount > 0) {
    return err({
      code: "forbidden",
      message:
        "A new steer input arrived during this turn, revoking the original window share.",
    });
  }
  return ok({ body_hash: row.value.body });
}

// command writer 앞단에서 새 로컬 next_turn 전송만 확인·고정하고,
// 원격 전송·재생(replayed)·활성 turn steer·대기 메시지 편집·제거 시 공유를 즉시 무효화한다.
export function wrapNativeWindowWriter(
  inner: Writer,
  deps: {
    readonly service: Pick<
      NativeWindowManager,
      | "status"
      | "confirmLocalNextTurnSend"
      | "onMessageMutated"
      | "onMessageRemoved"
      | "onTurnSteered"
    >;
    readonly readMessageRow: (
      session: string,
      message: string,
    ) => Result<MessageLedgerRow | undefined>;
  },
): Writer {
  return {
    ...inner,
    async command(who, envelope) {
      const input = envelope.input as Record<string, unknown> | undefined;
      const isObjectInput =
        input !== undefined && typeof input === "object" && input !== null;
      const done = await inner.command(who, envelope);
      if (!done.ok) return done;
      if (!isObjectInput) return done;

      if (envelope.command === editQueuedMessage.name) {
        const session = input["session"];
        const message = input["message"];
        if (typeof session === "string" && typeof message === "string") {
          deps.service.onMessageMutated(session, message);
        }
        return done;
      }

      if (envelope.command === messageRemoveQueued.name) {
        const session = input["session"];
        const message = input["message"];
        if (typeof session === "string" && typeof message === "string") {
          deps.service.onMessageRemoved(session, message);
        }
        return done;
      }

      if (envelope.command === sendMessage.name) {
        const session = input["session"];
        const message = input["id"];
        const delivery = input["delivery"];
        if (typeof session === "string") {
          if (
            delivery === "steer" &&
            typeof message === "string" &&
            !done.value.replayed
          ) {
            // commit 후 응답을 받기 전에 다른 turn이 시작됐을 수 있다.
            for (const action of done.value.after_commit ?? []) {
              if (action.topic !== STEER_ACCEPTED_TOPIC || !action.data)
                continue;
              const accepted = action.data as {
                session: string;
                message: string;
                turn: string;
              };
              const share = deps.service.status(session);
              if (
                accepted.session === session &&
                accepted.message === message &&
                typeof accepted.turn === "string" &&
                share?.state === "active" &&
                share.turn === accepted.turn
              ) {
                deps.service.onTurnSteered(session, message, accepted.turn);
              }
            }
          }
          if (typeof message === "string") {
            const staged = deps.service.status(session);
            if (
              staged !== null &&
              staged.state === "pending_turn" &&
              staged.message === message
            ) {
              if (
                done.value.replayed ||
                who.actor !== "user" ||
                isDevicePrincipal(who) ||
                delivery !== "next_turn"
              ) {
                deps.service.onMessageMutated(session, message);
                return done;
              }
              const row = deps.readMessageRow(session, message);
              if (
                !row.ok ||
                row.value === undefined ||
                row.value.from_kind !== "human" ||
                row.value.delivery !== "next_turn" ||
                row.value.body.trim() === ""
              ) {
                deps.service.onMessageMutated(session, message);
              } else {
                deps.service.confirmLocalNextTurnSend(
                  session,
                  message,
                  row.value.body,
                );
              }
            }
          }
        }
      }

      return done;
    },
  };
}

function localUserOnly(who: AuthenticatedContext): Result<void> {
  if (who.actor !== "user") {
    return err({
      code: "forbidden",
      message: "only the local desktop user may manage shared native windows",
    });
  }
  if (isDevicePrincipal(who)) {
    return err({
      code: "forbidden",
      message:
        "remote devices cannot list, share, or control local native windows",
    });
  }
  return ok(undefined);
}

function ownTurn(
  who: AuthenticatedContext,
  input: { session: string; turn: string },
): Result<void> {
  return who.actor === `agent:${input.session}` &&
    who.conditions.session === input.session &&
    who.conditions.turn === input.turn
    ? ok(undefined)
    : err({
        code: "forbidden",
        message: "the credential belongs to another session or turn",
      });
}

function executionContextOf(
  spawnedBy: string | null,
  turnMode: TurnMode,
): ExecutionContext {
  if (spawnedBy !== null) return "team_child";
  return turnMode === "unattended" ? "unattended" : "attended";
}

export const nativeWindowsWiring: WiringFactory = () => {
  let manager: NativeWindowManager | undefined;
  let stopWatching: (() => void) | undefined;

  return {
    name: "native-windows",
    records: () => [MACHINE_CONTEXT],
    build(ctx) {
      const approvals = ctx.peek.approvals;
      if (approvals === undefined) {
        return err({
          code: "internal",
          message: "approvals wiring must precede native-windows wiring",
        });
      }
      const ids = createIdSource({ clock: ctx.clock, random: ctx.random });
      const redactor = createProductRedactor({
        get ready() {
          return ctx.peek.knownSecrets?.ready ?? false;
        },
        match: (text: string) => ctx.peek.knownSecrets?.match(text),
      });

      const readSession = async (
        session: string,
      ): Promise<Result<SessionMeta>> => {
        const read = await ctx.runtime.readers.read(
          workspaceSessionRead,
          MACHINE_CONTEXT,
          { session },
        );
        if (!read.ok) return read;
        return ok((read.value as { session: SessionMeta }).session);
      };

      const readTurn = async (turn: string): Promise<Result<TurnMeta>> => {
        const read = await ctx.runtime.readers.read(turnRead, MACHINE_CONTEXT, {
          turn,
        });
        if (!read.ok) return read;
        return ok((read.value as { turn: TurnMeta }).turn);
      };

      const readMessageRow = (
        session: string,
        message: string,
      ): Result<MessageLedgerRow | undefined> =>
        ledgerSnapshot(ctx.ledgerPath, (lookup) => {
          const row = lookup.sql.get(
            "select from_kind, delivery, body, created_seq from messages where id = ? and session = ?",
            [message, session],
          );
          if (row === undefined) return undefined;
          return {
            from_kind: String(row["from_kind"] ?? ""),
            delivery: String(row["delivery"] ?? ""),
            body: String(row["body"] ?? ""),
            created_seq: Number(row["created_seq"] ?? 0),
          };
        });

      const checkMessageIsNew = (
        session: string,
        message: string,
      ): Result<void> => {
        const existing = readMessageRow(session, message);
        if (!existing.ok) {
          return err({
            code: "unavailable",
            message: "Unable to verify message uniqueness from ledger.",
          });
        }
        if (existing.value !== undefined) {
          return err({
            code: "conflict",
            message:
              "Native window sharing must bind to a new next-turn message.",
          });
        }
        return ok(undefined);
      };

      const sessionEligibility = async (
        session: string,
      ): Promise<Result<SessionEligibility>> => {
        const meta = await readSession(session);
        if (!meta.ok) {
          return meta.error.code === "not_found"
            ? ok({
                eligible: false,
                code: "not_found",
                message: "session not found",
              })
            : meta;
        }
        const { lifecycle, harness, spawned_by, opened_by_app } = meta.value;
        if (lifecycle !== "open") {
          return ok({
            eligible: false,
            code: "forbidden",
            message: "closed or archived sessions cannot share native windows",
          });
        }
        if (harness !== null) {
          return ok({
            eligible: false,
            code: "forbidden",
            message:
              "external coding harness sessions cannot share native windows",
          });
        }
        if (spawned_by !== null) {
          return ok({
            eligible: false,
            code: "forbidden",
            message: "spawned team child sessions cannot share native windows",
          });
        }
        if (opened_by_app !== null) {
          return ok({
            eligible: false,
            code: "forbidden",
            message: "app-owned sessions cannot share native windows",
          });
        }
        const row = ledgerSnapshot(ctx.ledgerPath, (lookup) =>
          loadSession(lookup, session),
        );
        return checkLedgerSessionLocality(row);
      };

      const verifyActiveTurnRequest = async (
        session: string,
        turn: string,
        expectedMessage: string,
        expectedBodyHash: string,
      ): Promise<Result<void>> => {
        const live = ctx.sessionActivity.turnOf(session);
        if (live !== null && live !== turn)
          return err({
            code: "forbidden",
            message: "The active turn changed.",
          });
        const checked = ledgerSnapshot(ctx.ledgerPath, ({ sql }) =>
          verifyLedgerTurnRequest(
            sql,
            session,
            turn,
            expectedMessage,
            expectedBodyHash,
          ),
        );
        return checked.ok
          ? checked.value
          : err({
              code: "unavailable",
              message: "Unable to verify active turn request from ledger.",
            });
      };

      const backend = createWindowsNativeBackend({
        cacheDir: join(ctx.root.path, "cache", "native-windows"),
      });

      const service = createNativeWindowManager({
        backend,
        approvals,
        ids,
        redact: (text) =>
          redactor(
            { concern: "native-windows", revision: "1", scope: "conversation" },
            "text/plain",
            text,
          ),
        sessionEligibility,
        requireConfirmedSend: true,
        checkMessageIsNew,
        verifyActiveTurnRequest,
        onChanged: (session) => {
          publishStateChanged(ctx.bus, ctx.clock.now(), [
            { name: "sessions", id: session },
          ]);
        },
      });
      manager = service;
      const activeStatus = (session: string, turn: string) =>
        resolveAgentWindowStatus({
          session,
          turn,
          activeTurnBinding: service.activeTurnBinding,
          verifyActiveTurnRequest,
          unshare: service.unshare,
        });

      stopWatching = ctx.bus.subscribe(
        [
          {
            types: [
              "TurnStarted",
              "TurnEnded",
              "SessionEnded",
              "MessageRemoved",
              "MessageSteered",
            ],
          },
        ],
        {
          send(event) {
            if (!("session" in event)) return;
            if (event.type === "TurnStarted") {
              // 로컬 writer가 확정한 새 next_turn 전송과 불변 본문이 있을 때만 활성화한다(기존 ledger row 보충 금지).
              service.onTurnStarted(
                event.session,
                event.payload.turn as Id<"trn">,
                event.payload.input_message,
                "attended",
              );
              void activeStatus(event.session, event.payload.turn);
            } else if (event.type === "TurnEnded") {
              service.onTurnEnded(event.session, event.payload.turn);
            } else if (event.type === "SessionEnded") {
              service.onSessionEnded(event.session);
            } else if (event.type === "MessageRemoved") {
              service.onMessageRemoved(event.session, event.payload.message);
            } else if (event.type === "MessageSteered") {
              // commit 후 적용된 승격만 처리하고 이미 이월된 event는 무시한다.
              const pending = ctx.queue.pendingSteering(
                event.session as Id<"ses">,
              );
              if (
                pending.some((input) => input.message === event.payload.message)
              ) {
                service.onTurnSteered(event.session, event.payload.message);
              }
            }
          },
          close() {},
        },
      );

      const listHandler: MemoryHandler = async (who, body) => {
        const local = localUserOnly(who);
        if (!local.ok) return local;
        const parsed = nativeWindowList.input.safeParse(body ?? {});
        if (!parsed.success) {
          return err({
            code: "invalid_input",
            message: "invalid native window list input",
          });
        }
        return await service.list();
      };

      const shareHandler: MemoryHandler = async (who, body) => {
        const local = localUserOnly(who);
        if (!local.ok) return local;
        const parsed = nativeWindowShare.input.safeParse(body);
        if (!parsed.success) {
          return err({
            code: "invalid_input",
            message: "invalid native window share input",
          });
        }
        return await service.share({
          session: parsed.data.session as Id<"ses">,
          message: parsed.data.message as Id<"msg">,
          window_id: parsed.data.window_id,
        });
      };

      const unshareHandler: MemoryHandler = (who, body) => {
        const local = localUserOnly(who);
        if (!local.ok) return local;
        const parsed = nativeWindowUnshare.input.safeParse(body);
        if (!parsed.success) {
          return err({
            code: "invalid_input",
            message: "invalid native window unshare input",
          });
        }
        return ok(service.unshare(parsed.data.session));
      };

      const statusHandler: MemoryHandler = async (who, body) => {
        const parsed = nativeWindowStatus.input.safeParse(body);
        if (!parsed.success) {
          return err({
            code: "invalid_input",
            message: "invalid native window status input",
          });
        }
        if (who.actor === "user") {
          const local = localUserOnly(who);
          if (!local.ok) return local;
          return ok({ share: service.status(parsed.data.session) });
        }
        if (parsed.data.turn === undefined) {
          return err({
            code: "invalid_input",
            message: "turn is required for agent window status checks",
          });
        }
        const own = ownTurn(who, {
          session: parsed.data.session,
          turn: parsed.data.turn,
        });
        if (!own.ok) return own;
        const share = await activeStatus(parsed.data.session, parsed.data.turn);
        return ok({ share });
      };

      const observeHandler: MemoryHandler = async (who, body) => {
        const parsed = nativeWindowObserve.input.safeParse(body);
        if (!parsed.success) {
          return err({
            code: "invalid_input",
            message: "invalid native window observe input",
          });
        }
        const own = ownTurn(who, parsed.data);
        if (!own.ok) return own;
        const eligibility = await sessionEligibility(parsed.data.session);
        if (!eligibility.ok) return eligibility;
        if (!eligibility.value.eligible) {
          return err({
            code: "forbidden",
            message: eligibility.value.message,
          });
        }
        const turnMeta = await readTurn(parsed.data.turn);
        if (!turnMeta.ok) return turnMeta;
        if (
          turnMeta.value.session !== parsed.data.session ||
          turnMeta.value.state !== "running"
        ) {
          return err({
            code: "forbidden",
            message: "The turn is no longer running.",
          });
        }
        return await service.observe({
          session: parsed.data.session as Id<"ses">,
          turn: parsed.data.turn as Id<"trn">,
          turn_input_message: turnMeta.value.input_message,
          turn_mode: turnMeta.value.mode,
        });
      };

      const invokeHandler: MemoryHandler = async (who, body) => {
        const parsed = nativeWindowInvoke.input.safeParse(body);
        if (!parsed.success) {
          return err({
            code: "invalid_input",
            message: "invalid native window invoke input",
          });
        }
        const own = ownTurn(who, parsed.data);
        if (!own.ok) return own;
        const eligibility = await sessionEligibility(parsed.data.session);
        if (!eligibility.ok) return eligibility;
        if (!eligibility.value.eligible) {
          return err({
            code: "forbidden",
            message: eligibility.value.message,
          });
        }
        const sessionMeta = await readSession(parsed.data.session);
        if (!sessionMeta.ok) return sessionMeta;
        const turnMeta = await readTurn(parsed.data.turn);
        if (!turnMeta.ok) return turnMeta;
        if (
          turnMeta.value.session !== parsed.data.session ||
          turnMeta.value.state !== "running"
        ) {
          return err({
            code: "forbidden",
            message: "The turn is no longer running.",
          });
        }
        return await service.invoke(
          {
            session: parsed.data.session as Id<"ses">,
            turn: parsed.data.turn as Id<"trn">,
            tool_call: parsed.data.tool_call as Id<"tcl">,
            ref: parsed.data.ref,
          },
          {
            agent: sessionMeta.value.agent,
            workspace: sessionMeta.value.workspace,
            mode: sessionMeta.value.permission_mode,
            context: executionContextOf(
              sessionMeta.value.spawned_by,
              turnMeta.value.mode,
            ),
          },
        );
      };

      const key = (route: { resource: string; method: string }) =>
        `${route.resource}/${route.method}`;

      return ok({
        writer: (inner) =>
          wrapNativeWindowWriter(inner, { service, readMessageRow }),
        memory: [
          [key(nativeWindowList), listHandler],
          [key(nativeWindowShare), shareHandler],
          [key(nativeWindowUnshare), unshareHandler],
          [key(nativeWindowStatus), statusHandler],
          [key(nativeWindowObserve), observeHandler],
          [key(nativeWindowInvoke), invokeHandler],
        ],
      });
    },
    closeIntake() {
      stopWatching?.();
      manager?.dispose();
    },
  };
};
