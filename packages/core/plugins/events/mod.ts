import type { CallPolicy } from "../../../protocol/lophn-agent/call-policy.ts";
import { LISTENABLE_LOPHN_EVENTS } from "../../../protocol/events/lophn.ts";
import type { JsonValue } from "../../../protocol/base/json-values.ts";
import type { PluginBackends } from "../backends.ts";
import type { PluginHost } from "../host.ts";
import type { PluginFailures } from "../records.ts";
import {
  type DeliveredEvent,
  deliverable,
  type PluginSubscription,
  pluginSubscriptions,
  targets,
} from "./deliver.ts";

// 기계가 가진 plugin의 `subscription` 기여가 `lophn` event를 듣는 길이다. 앱 event와 같은 약속이다: 선언한 구독만, 한 번, 저장 없이.
// backend가 돌지 않으면 그 event는 버린다(놓친 것은 read로 맞춘다).
export function createPluginEvents(deps: {
  host: PluginHost;
  backends: Pick<PluginBackends, "send">;
  failures: Pick<PluginFailures, "record">;
  delivery: {
    addInternal(subscriber: {
      wantsSource(source: string): boolean;
      deliver(event: DeliveredEvent): void;
    }): () => void;
  };
  policy: () => CallPolicy;
  clock: { now(): string };
}): { stop(): void } {
  let table: PluginSubscription[] = [];
  // 틀린 구독의 실패는 (plugin, hash, 기여)마다 한 번만 적는다. 목록이 바뀔 때마다 다시 적으면 file이 같은 줄로 찬다.
  const reported = new Set<string>();

  function rebuild() {
    const next = pluginSubscriptions(deps.host.list());
    table = next.table;
    for (const line of next.invalid) {
      const key = `${line.plugin}\0${line.sha256}\0${line.contribution}`;
      if (reported.has(key)) continue;
      reported.add(key);
      void deps.failures
        .record({
          plugin: line.plugin,
          contribution: line.contribution,
          place: `event:${line.event}`,
          code: "declaration_invalid",
          message: `"${line.event}" is not an event a plugin can subscribe to. Listenable events: ${LISTENABLE_LOPHN_EVENTS.join(", ")}.`,
        })
        .catch(() => undefined);
    }
  }

  rebuild();
  const stopHost = deps.host.subscribe(rebuild);
  const stopDelivery = deps.delivery.addInternal({
    wantsSource: (source) => source === "lophn" && table.length > 0,
    deliver(event) {
      if (!deliverable(event, deps.policy())) return;
      const at = deps.clock.now();
      for (const line of targets(table, event.event)) {
        try {
          deps.backends.send(line.plugin, {
            type: "event",
            subscription: line.contribution,
            name: event.event,
            payload: event.payload as JsonValue,
            at,
          });
        } catch {
          // 한 backend가 던져도 다른 plugin의 전달을 막지 않는다.
        }
      }
    },
  });
  return {
    stop() {
      stopDelivery();
      stopHost();
    },
  };
}
