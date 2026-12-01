// ACP: snapshot route(`AcpSnapshot`)와 첫 메시지 전 meta(`AcpDraft`), 갱신 event(`AcpUpdated`). 기록을 읽어 상태를 만드는 일은 `acp-build.ts`이고,
// 여기서는 Bus의 agent event를 ACP 갱신으로 바꿔 내고(`acpUpdatesOf`), 항목이 대화에 들 때 session 순번을
// 저장하며(`AllocateAcpItems`), rewind가 끝나면 숨긴 구간을 낸다. event를 하나씩 차례로 처리해 갱신 순서가 event 순서다.
// 화면의 대화 조작은 `AcpSend` 하나로 받아 지금 route로 보낸다(`acp-send.ts`).
// 터미널 탭(`terminal`)의 GUI 화면은 ledger에 없다. snapshot과 입력은 core의 GUI handle(`ctx.terminalAgents`)이 맡는다. 기록(`session`)은
// 늘 ledger다.
import { holdSessionInputs } from "../../../../protocol/lophn-agent/turns.ts";
import process from "node:process";
import { createIdSource, err, ok, type Result } from "../../../../base/mod.ts";
import {
  type AcpSendInput,
  type AcpUpdate,
  acpCoreApprovalChoices,
  acpDraft,
  acpItemsAllocate,
  acpSend,
  acpSnapshot,
} from "../../../../protocol/acp/mod.ts";
import { agentCallRead } from "../../../../protocol/lophn-agent/calls.ts";
import {
  changeSessionCredential,
  workspaceSessionRead,
} from "../../../../protocol/lophn-agent/agent-sessions.ts";
import { agentRead } from "../../../../protocol/lophn-agent/agent-definitions.ts";
import {
  editQueuedMessage,
  messageBody,
  moveQueuedMessage,
  receivedMessageList,
} from "../../../../protocol/lophn-agent/mod.ts";
import { sendMessage } from "../../../../protocol/lophn-agent/inputs.ts";
import {
  modelCatalogRead,
  removeUserModelInfo,
  saveUserModelInfo,
  shownModelsRead,
} from "../../../../protocol/lophn-agent/models.ts";
import { providerList } from "../../../../protocol/lophn-agent/providers.ts";
import { rewindList } from "../../../../protocol/lophn-agent/reverts.ts";
import { sessionRewind } from "../../../../protocol/lophn-agent/session-rewinds.ts";
import { sessionStatusRead } from "../../../../protocol/lophn-agent/session-status.ts";
import {
  changeSessionMode,
  changeSessionModel,
  renameSession,
  setSessionAiTitle,
} from "../../../../protocol/lophn-agent/sessions.ts";
import { DEFAULT_PERMISSION_MODE } from "../../../../protocol/lophn-agent/turn-values.ts";
import { defaultModeSetting } from "../../../approvals/mod.ts";
import {
  toolCallList,
  toolCallRead,
} from "../../../../protocol/lophn-agent/tool-calls.ts";
import {
  turnBody,
  turnList,
} from "../../../../protocol/lophn-agent/turn-reads.ts";
import type { Id } from "../../../../protocol/base/ids.ts";
import type { AgentEvent, BusEvent } from "../../../../protocol/events/mod.ts";
import type { AuthenticatedContext } from "../../../../protocol/server/mod.ts";
import type { TurnRequest } from "../../../../protocol/approvals/mod.ts";
import {
  type LedgerConnection,
  openConnection,
} from "../../../storage/ledger/mod.ts";
import {
  type AcpAlloc,
  type AcpCaptured,
  type AcpEnv,
  type AcpLive,
  type AcpStoredItem,
  acpUpdatesFor,
  buildAcpState,
  readDraftMeta,
  readSessionMeta,
  redactDeep,
  sessionChangeOf,
} from "./acp-build.ts";
import { runCommand } from "../../../lophn-agent/tools/shell/run.ts";
import { shellEnvironment } from "../../../lophn-agent/tools/shell/env.ts";
import { nodeShimFolder } from "../../../supervision/security/node-shims.ts";
import { workspaceBaseOf } from "../workspace-folders-glue.ts";
import { checkCodingInputScope, createAcpSend } from "./acp-send.ts";
import { isDevicePrincipal } from "./app-principal.ts";
import { createProductRedactor, type WiringFactory } from "./context.ts";

// 항목 순번을 붙이고 기록을 읽는 core 안 machine 자격이다. 기동 때 ledger에 기록한다.
const ACP_PRINCIPAL = "machine:acp";
const ACP_CONTEXT: AuthenticatedContext = {
  principal: ACP_PRINCIPAL,
  actor: "machine",
  scope: {
    operations: [
      acpItemsAllocate.name,
      receivedMessageList.name,
      messageBody.name,
      turnList.name,
      turnBody.name,
      toolCallList.name,
      toolCallRead.name,
      workspaceSessionRead.name,
      agentRead.name,
      agentCallRead.name,
      rewindList.name,
      providerList.name,
      modelCatalogRead.name,
      shownModelsRead.name,
      sessionStatusRead.name,
    ],
    targets: {},
  },
  conditions: {},
  credential_ref: ACP_PRINCIPAL,
};

const key = (route: { resource: string; method: string }) =>
  `${route.resource}/${route.method}`;

// 갱신으로 바뀌는 event. 나머지는 ACP에 나가지 않는다.
const EVENT_TYPES = [
  "MessageReceived",
  "MessageSteered",
  "MessageRemoved",
  "SessionHoldChanged",
  "ShellRan",
  "TurnStarted",
  "TurnResumed",
  "TurnEnded",
  "CompactEnded",
  "ModelOutputStreamed",
  "MessageRecorded",
  "ToolCallStarted",
  "ToolCallEnded",
  "TurnRequestOpened",
  "TurnRequestClosed",
  "PermissionDenied",
  "QuestionAsked",
  "QuestionResolved",
] as const;

export const acpWiring: WiringFactory = () => {
  let connection: LedgerConnection | undefined;
  let unsubscribe: (() => void) | undefined;
  return {
    name: "acp",
    records: () => [ACP_CONTEXT],
    build(ctx) {
      const opened = openConnection(ctx.ledgerPath);
      if (!opened.ok) return opened;
      connection = opened.value;
      const { sql } = opened.value;
      const ids = createIdSource({ clock: ctx.clock, random: ctx.random });
      const redactor = createProductRedactor({
        get ready() {
          return ctx.peek.knownSecrets?.ready ?? false;
        },
        match: (text: string) => ctx.peek.knownSecrets?.match(text),
      });
      const env: AcpEnv = {
        async read<T>(
          route: { resource: string; method: string },
          input: unknown,
        ): Promise<Result<T>> {
          const handler = ctx.runtime.reads.get(key(route));
          if (handler === undefined) {
            return err({ code: "unavailable", message: "read not served" });
          }
          return (await handler(ACP_CONTEXT, input)) as Result<T>;
        },
        redact: (text) =>
          redactor(
            { concern: "acp", revision: "1", scope: "conversation" },
            "text/plain",
            text,
          ) ?? "",
      };

      const allocate = async (
        session: string,
        items: AcpAlloc[],
      ): Promise<Result<Map<string, number>>> => {
        const done = await ctx.writer.command(ACP_CONTEXT, {
          command: acpItemsAllocate.name,
          input: { session, items },
          idempotency_key: ids.newId("idk"),
          compare: {},
          prepared: [],
        });
        if (!done.ok) return done;
        const out = acpItemsAllocate.output.parse(done.value.result);
        return ok(new Map(out.items.map((one) => [one.id, one.seq])));
      };

      const storedOf = (session: string): AcpStoredItem[] =>
        sql
          .all(
            "select id, seq, kind, turn, at, data from acp_items where session = ? order by seq",
            [session],
          )
          .map((row) => ({
            id: String(row["id"]),
            seq: Number(row["seq"]),
            kind: String(row["kind"]) as AcpStoredItem["kind"],
            turn: row["turn"] === null ? null : String(row["turn"]),
            at: String(row["at"]),
            data: row["data"] === null ? null : String(row["data"]),
          }));

      // 승인 카드는 harness 물음과 부모가 푸는 요청(팀 자식)을 뺀 첫 요청이다. harness 물음은 터미널에서 답한다.
      const approvalOf = (session: string) => {
        for (const request of ctx.approvals.turnRequests(session)) {
          const subject = request.subject;
          if (subject.kind === "harness" || request.to_parent) continue;
          return {
            id: request.id,
            subject: redactDeep(env, subject),
            choices: acpCoreApprovalChoices(request),
            always_patterns: request.always_patterns,
            reason: request.reason === null ? null : env.redact(request.reason),
            outside_rewind: request.outside_rewind,
          };
        }
        return null;
      };

      const questionOf = (session: string) => {
        const asked = ctx.questionWaits
          .list(session)
          .find((one) => !one.to_parent);
        if (asked === undefined) return null;
        const read = ctx.questionWaits.read(session, asked.tool_call);
        return {
          group: asked.group,
          tool_call: asked.tool_call,
          questions: read.ok ? redactDeep(env, read.value.questions) : null,
        };
      };

      // `who`가 있으면 대화 밖 session 기능(`session`)까지 읽는다. 명령 목록이 사람 자격으로만 읽혀서다.
      const snapshot = async (
        session: string,
        who: AuthenticatedContext | null,
      ) => {
        const live: AcpLive = {
          steering: new Set(
            ctx.queue
              .pendingSteering(session as Id<"ses">)
              .flatMap((input) =>
                input.message === null ? [] : [input.message as string],
              ),
          ),
          held: ctx.queue.isHeld(session as Id<"ses">),
          // 쓰는 중인 글은 core live-turns가 redaction을 거쳐 낸 그대로다.
          writing: ctx.liveTurns.writing(session),
          elapsed: ctx.liveTurns.elapsed(session),
          approval: approvalOf(session),
          question: questionOf(session),
          session:
            who === null
              ? null
              : await readSessionMeta(env, session, async (route, input) => {
                  const handler = ctx.runtime.reads.get(key(route));
                  return handler === undefined
                    ? err({ code: "unavailable", message: "read not served" })
                    : ((await handler(who, input)) as Result<never>);
                }),
          stored: storedOf(session),
          allocate: (items) => allocate(session, items),
        };
        return buildAcpState(env, session, live);
      };

      // ---- 갱신

      const publishUpdates = (
        session: string,
        at: string,
        updates: readonly AcpUpdate[],
      ) => {
        for (const update of updates) {
          ctx.bus.publish({
            type: "AcpUpdated",
            session,
            subject: null,
            at,
            payload: { session, update },
          } as BusEvent);
        }
      };

      // 승인 요청의 내용(redaction을 거친 것). 닫힐 때 결과 항목으로 저장한다.
      const openRequests = new Map<string, TurnRequest["subject"]>();
      // 부모가 푸는 request·질문(팀 자식)은 카드가 아니라 ACP에 나가지 않는다. 닫힘 event를 거르려고 열 때 기억한다.
      const toParent = new Set<string>();

      const capture = (event: AgentEvent): AcpCaptured => ({
        // 줄에 선 입력: 도는 turn 뒤나 Esc로 보류된 동안 들어왔다(보낸 쪽은 가리지 않는다).
        queued:
          event.type === "MessageReceived" &&
          !event.payload.steer &&
          (ctx.queue.isRunning(event.session as Id<"ses">) ||
            ctx.queue.isHeld(event.session as Id<"ses">)),
        decision:
          event.type === "TurnRequestClosed"
            ? ctx.approvals
                .waitTurnDecision(event.payload.request)
                .then((outcome) =>
                  outcome.outcome === "allow"
                    ? { choice: outcome.scope, reason: null }
                    : outcome.outcome === "reject"
                      ? {
                          choice: null,
                          reason:
                            outcome.reason === null
                              ? null
                              : env.redact(outcome.reason),
                        }
                      : null,
                )
            : null,
        questions:
          event.type === "QuestionAsked"
            ? (() => {
                const read = ctx.questionWaits.read(
                  event.session,
                  event.payload.tool_call,
                );
                return read.ok ? read.value.questions : null;
              })()
            : null,
      });

      const publishSessionChange = async (
        session: string,
        changed: Parameters<typeof sessionChangeOf>[2],
      ) => {
        const update = await sessionChangeOf(env, session, changed);
        if (update !== null) {
          publishUpdates(session, ctx.clock.now(), [update]);
        }
      };

      // event는 하나씩 차례로 처리한다. 읽기를 기다리는 사이에 뒤 event가 앞서 나가지 않게 한다.
      let queue: Promise<void> = Promise.resolve();
      const enqueue = (work: () => Promise<void>) => {
        queue = queue.then(work).catch((cause: unknown) => {
          ctx.telemetry.logger.error({
            component: "acp",
            event: "acp_update_failed",
            fields: { message: String(cause) },
          });
        });
      };

      unsubscribe = ctx.bus.subscribe([{ types: [...EVENT_TYPES] }], {
        send: (event) => {
          if (!("session" in event)) return;
          const agent = event as AgentEvent;
          if (
            agent.type === "TurnRequestOpened" &&
            agent.payload.request.to_parent
          ) {
            toParent.add(agent.payload.request.id);
            return;
          }
          if (agent.type === "QuestionAsked" && agent.payload.to_parent) {
            toParent.add(agent.payload.group);
            return;
          }
          if (
            (agent.type === "TurnRequestClosed" &&
              toParent.delete(agent.payload.request)) ||
            (agent.type === "QuestionResolved" &&
              toParent.delete(agent.payload.group))
          ) {
            return;
          }
          const cap = capture(agent);
          enqueue(async () => {
            // 압축은 대화 항목이 없다. 사용량만 바뀐다.
            if (agent.type !== "CompactEnded") {
              publishUpdates(
                agent.session,
                agent.at,
                await acpUpdatesFor(
                  { env, allocate, openRequests },
                  agent,
                  cap,
                ),
              );
            }
            if (agent.type === "TurnEnded" || agent.type === "CompactEnded") {
              await publishSessionChange(agent.session, "usage");
            }
          });
        },
        close() {},
      });

      const hiddenAfterRewind = async (session: string) => {
        const built = await snapshot(session, null);
        if (!built.ok) return;
        publishUpdates(
          session,
          ctx.clock.now(),
          built.value.items.flatMap((item): AcpUpdate[] =>
            item.kind === "hidden" ? [{ type: "hidden_added", item }] : [],
          ),
        );
      };

      // 줄 선 메시지를 고치거나 옮기면 AgentEvent가 없다. coding session adapter와 같이 지금 줄을 지우고
      // 새 본문·순서대로 다시 넣어 다른 기기 화면도 바로 맞추게 한다.
      const publishQueued = async (session: string) => {
        const built = await snapshot(session, null);
        if (!built.ok || built.value.queued.length === 0) return;
        publishUpdates(session, ctx.clock.now(), [
          ...built.value.queued.map(
            (one): AcpUpdate => ({ type: "message_removed", message: one.id }),
          ),
          ...built.value.queued.map(
            (one): AcpUpdate => ({ type: "message_queued", queued: one }),
          ),
        ]);
      };

      // 조작은 부른 사람의 자격으로 지금 route에 보낸다. 여기 machine 자격을 쓰지 않는다.
      const send = createAcpSend({
        command: (who, envelope) => ctx.writer.command(who, envelope),
        read: async (who, route, input) => {
          const handler = ctx.runtime.reads.get(key(route));
          return handler === undefined
            ? err({ code: "unavailable", message: "read not served" })
            : await handler(who, input);
        },
        memory: async (who, route, input) => {
          const handler = ctx.runtime.memory.handlers.get(key(route));
          return handler === undefined
            ? err({ code: "unavailable", message: "route unavailable" })
            : await handler(who, input);
        },
        newId: (prefix) => ids.newId(prefix),
        mayLabel: (who, app) =>
          !isDevicePrincipal(who) ||
          ctx.appViews.hasLiveView(who.principal, app),
        shell: {
          folderOf: (session) =>
            workspaceBaseOf({ sql }, ctx.root.path, session),
          env: (session) =>
            shellEnvironment(
              process.env,
              nodeShimFolder(ctx.root.path),
              undefined,
              session,
            ),
          run: runCommand,
          nowMs: () => ctx.clock.nowMs(),
        },
      });

      return ok({
        memory: [
          [
            key(acpSend),
            async (who, body) => {
              const input = body as AcpSendInput;
              // 탭(`terminal`)의 GUI 화면은 handle이 대화를 쥔다(ledger에 없다). 기기 입력의 권한 범위를 먼저 보고 handle에 넘긴다.
              const coding = ctx.terminalAgents.coding;
              if ("terminal" in input) {
                if (!coding.has(input.terminal)) {
                  return err({
                    code: "not_found",
                    message: "no coding agent chat is open in that terminal",
                  });
                }
                const allowed = checkCodingInputScope(
                  who,
                  input,
                  (principal) =>
                    ctx.peek.deviceKind?.(principal) === "phone" ||
                    (ctx.peek.terminalInputGrant?.(principal) ?? false),
                );
                if (!allowed.ok) return allowed;
                // 보류는 탭이 쥔 기록의 것이다. 이어 하기는 handle에 넘기지 않고, 멈춤은 handle에 넘기기 전에 보류를 건다(줄에 선 입력이
                // 멈춘 turn 끝에 바로 새 turn을 열지 않는다).
                if (input.type === "resume" || input.type === "stop") {
                  const record = ctx.terminalAgents.recordOf(input.terminal);
                  if (record !== null) {
                    const held = await ctx.writer.command(who, {
                      command: holdSessionInputs.name,
                      input: { session: record, held: input.type === "stop" },
                      compare: {},
                      idempotency_key: crypto.randomUUID(),
                      prepared: [],
                    });
                    if (!held.ok) return held;
                  }
                  if (input.type === "resume") return ok({});
                }
                // core 줄의 입력(다른 agent·앱의 것, 기록으로 보낸 말)은 adapter가 모른다. core가 보내거나 뺀다.
                if (
                  input.type === "send_queued" ||
                  input.type === "remove_queued"
                ) {
                  const record = ctx.terminalAgents.recordOf(input.terminal);
                  const members = ctx.peek.harnessMembers;
                  if (
                    record !== null &&
                    members
                      ?.queuedInputs?.(record)
                      .some((one) => one.message === input.message) === true
                  ) {
                    const done =
                      input.type === "send_queued"
                        ? await members.sendQueuedNow?.(record, input.message)
                        : await members.removeQueued?.(
                            who,
                            record,
                            input.message,
                          );
                    if (done !== undefined && !done.ok) return done;
                    return ok({});
                  }
                }
                return coding.send(input);
              }
              return await send(who, input);
            },
          ],
        ],
        reads: (reads) =>
          reads
            .set(key(acpSnapshot), async (who, input) => {
              const parsed = acpSnapshot.input.safeParse(input);
              if (!parsed.success) {
                return err({ code: "invalid_input", message: "invalid input" });
              }
              if ("terminal" in parsed.data) {
                return (
                  ctx.terminalAgents.coding.snapshot(parsed.data.terminal) ??
                  err({
                    code: "not_found",
                    message: "no coding agent chat is open in that terminal",
                  })
                );
              }
              return await snapshot(parsed.data.session, who);
            })
            .set(key(acpDraft), async (who, input) => {
              const parsed = acpDraft.input.safeParse(input);
              if (!parsed.success) {
                return err({ code: "invalid_input", message: "invalid input" });
              }
              return ok(
                await readDraftMeta(
                  env,
                  parsed.data,
                  async (route, body) => {
                    const handler = ctx.runtime.reads.get(key(route));
                    return handler === undefined
                      ? err({ code: "unavailable", message: "read not served" })
                      : ((await handler(who, body)) as Result<never>);
                  },
                  ctx.peek.settings?.get(defaultModeSetting) ??
                    DEFAULT_PERMISSION_MODE,
                ),
              );
            }),
        // rewind가 숨긴 구간은 AgentEvent가 없어 적용이 끝난 뒤 여기서 낸다. 제목·model·mode는 어느 client가 바꿔도
        // 이 writer를 지나므로 바뀐 칸을 여기서 낸다. 첫 말은 자동 제목을 붙이므로 SendMessage 뒤에도 제목을 낸다.
        writer: (inner) => ({
          ...inner,
          async command(who, envelope) {
            const done = await inner.command(who, envelope);
            if (!done.ok) return done;
            if (
              envelope.command === saveUserModelInfo.name ||
              envelope.command === removeUserModelInfo.name
            ) {
              const changed = envelope.input as {
                provider_definition: string;
                model_name: string;
              };
              enqueue(async () => {
                const affected = sql.all(
                  `select distinct session from model_calls
                   where json_extract(call_model, '$.name') = ?
                     and json_extract(call_model, '$.provider') in
                       (select id from providers where definition_key = ?)`,
                  [changed.model_name, changed.provider_definition],
                );
                for (const row of affected) {
                  await publishSessionChange(String(row["session"]), "usage");
                }
              });
            }
            const session = (envelope.input as { session?: unknown }).session;
            if (typeof session !== "string") return done;
            switch (envelope.command) {
              case sessionRewind.name:
                enqueue(() => hiddenAfterRewind(session));
                break;
              case renameSession.name:
              case setSessionAiTitle.name:
              case sendMessage.name:
                enqueue(() => publishSessionChange(session, "title"));
                break;
              case changeSessionCredential.name:
                enqueue(async () => {
                  await publishSessionChange(session, "model");
                  await publishSessionChange(session, "usage");
                });
                break;
              case changeSessionModel.name:
                enqueue(() => publishSessionChange(session, "model"));
                break;
              case changeSessionMode.name:
                enqueue(() => publishSessionChange(session, "mode"));
                break;
              case editQueuedMessage.name:
              case moveQueuedMessage.name:
                enqueue(() => publishQueued(session));
                break;
            }
            return done;
          },
        }),
      });
    },
    closeIntake() {
      unsubscribe?.();
      unsubscribe = undefined;
    },
    closeWork() {
      connection?.close();
      connection = undefined;
    },
  };
};
