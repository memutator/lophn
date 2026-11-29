import { ok } from "../../../../base/mod.ts";
import {
  type CallPolicy,
  DEFAULT_CALL_POLICY,
  mayReachWorkspace,
} from "../../../../protocol/lophn-agent/call-policy.ts";
import {
  LOPHN_EVENTS,
  type LophnEventName,
  type LophnEvents,
  lophnEventScope,
} from "../../../../protocol/events/lophn.ts";
import { callPolicySetting } from "../../../config/setting-declarations.ts";
import {
  LOPHN_EVENT_TOPIC,
  withAfterCommit,
} from "../../../storage/ledger/mod.ts";
import type { WiringFactory } from "./context.ts";

// 밖에 내는 `lophn` event를 앱 event 전달에 낸다: commit된 command가 쌓은 `LOPHN_EVENT_TOPIC`을 받아 내고,
// route 밖(Bus의 agent event, host link, presence 등)에서 내는 곳에 port `ctx.lophnEvents`를 준다.
export const lophnEventsWiring: WiringFactory = () => ({
  name: "lophn-events",
  build(ctx) {
    const policy = (): CallPolicy =>
      ctx.settings.get(callPolicySetting) ?? DEFAULT_CALL_POLICY;
    const warn = (event: string, fields: Record<string, unknown>) =>
      ctx.telemetry.logger.warn({
        component: "lophn-events",
        event,
        fields,
      });

    const events: LophnEvents = {
      publish(event, payload) {
        // 듣는 쪽이 없으면 내지도 기록하지도 않는다.
        if (!ctx.eventDelivery.hasSubscribers("lophn")) return;
        const spec = LOPHN_EVENTS[event];
        // 한 앱에만 가는 event는 내는 곳이 그 앱을 audience로 정해 직접 낸다.
        if (spec.to === "app") return;
        if (!spec.payload.safeParse(payload).success) {
          warn("lophn_event_invalid", { event });
          return;
        }
        const scope = lophnEventScope(event, payload);
        void ctx.eventDelivery
          .publish({
            publisher: "lophn",
            release: null,
            source: "lophn",
            event,
            payload,
            chain: [],
            parent: null,
            audience: (app) =>
              mayReachWorkspace(policy(), { kind: "app", id: app }, scope),
          })
          .then((published) => {
            if (!published.ok) {
              warn("lophn_event_publish_failed", {
                event,
                code: published.error.code,
              });
            }
          });
      },
    };
    ctx.provide("lophnEvents", events);

    return ok({
      writer: (inner) =>
        withAfterCommit(
          inner,
          (actions) => {
            for (const action of actions) {
              if (action.topic !== LOPHN_EVENT_TOPIC) continue;
              const data = action.data as {
                event: LophnEventName;
                payload: never;
              };
              events.publish(data.event, data.payload);
            }
          },
          ctx.telemetry.logger,
        ),
    });
  },
});
