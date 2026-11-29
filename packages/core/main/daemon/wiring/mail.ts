// 기계 사이 mail의 main thread 쪽이다: agent가 부르는 보내는 입구(`a2a/spawn_remote`), 다른 컴퓨터가 부르는 받는 입구(`a2a/mail`),
// 늦게 닿은 mail의 대기 목록(`mail/holds`, `mail/decide_hold`), outbox를 link로 내보내고 만료를 닫는 drain. 쓰기는 core 안 machine 자격으로 `calls/mail-*`를 접은 writer로 부른다(본문 준비는 router wiring의 층).
// 읽기는 같은 ledger를 읽는 main thread 연결로 한다(app-calls와 같다). 명단과 link는 remote wiring이 늦게 내므로 부를 때 읽는다.
import { err, ok, type Result } from "../../../../base/mod.ts";
import type { Id } from "../../../../protocol/base/ids.ts";
import {
  DEFAULT_CALL_POLICY,
  isPrivate,
} from "../../../../protocol/lophn-agent/call-policy.ts";
import { textBlocks } from "../../../../protocol/lophn-agent/content-block.ts";
import {
  a2aMail,
  a2aSpawnRemote,
  mailDecideHold,
  mailHolds,
} from "../../../../protocol/lophn-agent/mail.ts";
import type { Workspace } from "../../../../protocol/lophn-agent/workspaces.ts";
import type { AuthenticatedContext } from "../../../../protocol/server/mod.ts";
import { callPolicySetting } from "../../../config/setting-declarations.ts";
import { redactBlocks } from "../../../lophn-agent/session/message-body.ts";
import {
  loadSession,
  memberMachines,
} from "../../../lophn-agent/session/model.ts";
import { projectNameByIdentity } from "../../../projects/lookups.ts";
import { requesterOf } from "../../../remote/call.ts";
import { createMailDrain, type MailDrain } from "../../../remote/mail-drain.ts";
import {
  createMailInbox,
  decideHoldHandler,
  holdsHandler,
  type MailEntryDeps,
  mailHandler,
  spawnRemoteHandler,
} from "../../../remote/mail-entry.ts";
import {
  CANCEL_TEXT,
  callsMailApply,
  callsMailDecide,
  callsMailRefuse,
  callsMailSend,
  callsMailSent,
  callsMailSweep,
  FAILURE_TEXTS,
  LEFT_ROSTER_TEXT,
  MAIL_QUEUED_TOPIC,
  outboxPeers,
  pendingMails,
  sentPeers,
} from "../../../router/mod.ts";
import {
  type LedgerConnection,
  openConnection,
  withAfterCommit,
} from "../../../storage/ledger/mod.ts";
import { createProductRedactor, type WiringFactory } from "./context.ts";
import { prepareBodies } from "./router.ts";

const MAIL_PRINCIPAL = "machine:mail";
const MAIL_CONTEXT: AuthenticatedContext = {
  principal: MAIL_PRINCIPAL,
  actor: "machine",
  scope: {
    operations: [
      callsMailSend.name,
      callsMailApply.name,
      callsMailRefuse.name,
      callsMailSent.name,
      callsMailDecide.name,
      callsMailSweep.name,
    ],
    targets: {},
  },
  conditions: {},
  credential_ref: MAIL_PRINCIPAL,
};

export const mailWiring: WiringFactory = () => {
  let connection: LedgerConnection | undefined;
  let drain: MailDrain | undefined;
  let sweep: (() => Promise<Result<unknown>>) | undefined;
  let unsubscribe: (() => void) | undefined;
  return {
    name: "mail",
    records: () => [MAIL_CONTEXT],
    build(ctx) {
      const opened = openConnection(ctx.ledgerPath);
      if (!opened.ok) return opened;
      connection = opened.value;
      const { sql } = opened.value;
      const command = async (route: { name: string }, input: unknown) => {
        const done = await ctx.writer.command(MAIL_CONTEXT, {
          command: route.name,
          input,
          idempotency_key: crypto.randomUUID(),
          compare: {},
          prepared: [],
        });
        return done.ok ? ok(done.value.result) : done;
      };
      const deps: MailEntryDeps = {
        command,
        sql,
        policy: () =>
          ctx.settings.get(callPolicySetting) ?? DEFAULT_CALL_POLICY,
        projectName: (identity) =>
          projectNameByIdentity(sql, identity, (project) =>
            isPrivate(deps.policy(), {
              kind: "project",
              id: project as Id<"prj">,
            }),
          ),
        computers: () => ctx.machineLinks.computers(),
        resolve: (ref) => ctx.machineLinks.resolve(ref),
        self: () => ctx.machine.id,
        redact: (blocks) =>
          redactBlocks(createProductRedactor(ctx.peek.knownSecrets), blocks),
        kind: (principal) => ctx.deviceKind(principal),
        granted: (machine) => ctx.computerGranted(machine),
        requesterOf,
        async prepare(bodies) {
          const relay = ctx.peek.bodyPrepare;
          if (relay === undefined) {
            return err({
              code: "unavailable",
              message: "blob preparation is not available",
            });
          }
          return await prepareBodies(relay, MAIL_CONTEXT, bodies);
        },
        now: () => ctx.clock.now(),
        // workspace는 받은 session의 것이다(session이 없으면 null, Home도 null).
        received(event) {
          const row =
            event.session === null
              ? undefined
              : loadSession({ sql }, event.session);
          ctx.lophnEvents.publish("mail.received", {
            ...event,
            workspace:
              row?.workspace_kind != null && row.workspace_id !== null
                ? ({
                    kind: row.workspace_kind,
                    id: row.workspace_id,
                  } as Workspace)
                : null,
          });
        },
        // workflows wiring이 놓는다(부를 때 읽는다).
        stepReport: (mail, origin) =>
          ctx.workflowService.remoteReport(mail, origin),
      };
      ctx.provide("mailInbox", createMailInbox(deps));
      // 만료된 mail과 명단에서 빠진 기계로 보낸 call을 닫는다. 닫히는 call은 보낸 session에 실패 알림이 간다. 그 글을 먼저 준비한다.
      const sweeping = async () => {
        const prepared = await deps.prepare([
          textBlocks(FAILURE_TEXTS.expired),
          textBlocks(LEFT_ROSTER_TEXT),
          // 끝나는 팀원의 자리로 보낸 다른 열린 call의 알림이다.
          textBlocks(FAILURE_TEXTS.receiver_ended),
          // 끝나는 팀원(자리와 그 컴퓨터가 연 session)이 보낸 call의 취소 알림이다.
          textBlocks(CANCEL_TEXT),
        ]);
        if (!prepared.ok) return prepared;
        // 명단에 더 없는 기계다: 이 컴퓨터가 뺐거나, 그 기계가 이 컴퓨터를 빼 이 컴퓨터가 옛 명단을 버렸다(명단을 아직 읽지 못한 때는
        // 아무것도 빠지지 않는다). 그 기계와 팀원으로 이어진 곳(이 기계가 그 기계에 연 자리, 그 기계가 이 기계에 연 팀원 session)도 닫는다.
        const removed = [
          ...new Set<Id<"mch">>([
            ...sentPeers(sql),
            ...(memberMachines({ sql }) as Id<"mch">[]),
          ]),
        ].filter((peer) => ctx.peek.computerGone?.(peer) ?? false);
        return await command(callsMailSweep, { removed });
      };
      sweep = sweeping;
      const draining = createMailDrain({
        peers: () => outboxPeers(sql),
        pending: (peer) => pendingMails(sql, peer),
        // 그 기계의 컴퓨터 항목이 둘이면 먼저 나온 것이다(나르기와 같다).
        connected(peer) {
          const links = ctx.machineLinks;
          const linked = links
            .list()
            .some(
              (each) => each.machine === peer && each.status === "connected",
            );
          if (!linked) return null;
          return (
            links
              .computers()
              .find((each) => each.machine === peer && !each.self)?.device ??
            null
          );
        },
        call: (device, call, by) => ctx.machineLinks.call(device, call, by),
        record: (mail, result) => command(callsMailSent, { mail, result }),
        sweep: sweeping,
        every(ms, fn) {
          const timer = setInterval(() => void fn(), ms);
          timer.unref();
          return () => clearInterval(timer);
        },
        warn: (event, fields) =>
          ctx.telemetry.logger.warn({ component: "mail", event, fields }),
      });
      drain = draining;
      return ok({
        memory: [
          [
            `${a2aSpawnRemote.resource}/${a2aSpawnRemote.method}`,
            spawnRemoteHandler(deps),
          ],
          [`${a2aMail.resource}/${a2aMail.method}`, mailHandler(deps)],
          [`${mailHolds.resource}/${mailHolds.method}`, holdsHandler(deps)],
          [
            `${mailDecideHold.resource}/${mailDecideHold.method}`,
            decideHoldHandler(deps),
          ],
        ],
        writer: (inner) =>
          withAfterCommit(
            inner,
            (actions) => {
              for (const action of actions) {
                if (action.topic === MAIL_QUEUED_TOPIC) {
                  void draining.wake((action.data as { peer: Id<"mch"> }).peer);
                }
              }
            },
            ctx.telemetry.logger,
          ),
      });
    },
    async afterReady(ctx) {
      if (drain === undefined) return;
      const draining = drain;
      const sweeping = sweep;
      // link가 붙거나 끊기면 remote_devices가 바뀐다. 명단에서 컴퓨터가 빠져도 바뀌므로 그 기계로 보낸 call을 바로 닫는다.
      unsubscribe = ctx.bus.subscribe([{ types: ["StateChanged"] }], {
        send(event) {
          const changes = (event.payload as { changes: { name: string }[] })
            .changes;
          if (changes.some((change) => change.name === "remote_devices")) {
            void sweeping?.();
            void draining.wakeAll();
          }
        },
        close: () => undefined,
      });
      draining.start();
    },
    closeIntake() {
      unsubscribe?.();
      unsubscribe = undefined;
      drain?.stop();
    },
    closeWork() {
      connection?.close();
      connection = undefined;
    },
  };
};
