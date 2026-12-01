import type { LophnEventName } from "../../../protocol/events/lophn.ts";
import {
  isLophnEvent,
  LISTENABLE_LOPHN_EVENTS,
} from "../../../protocol/events/lophn.ts";
import type { PluginEntry } from "../../../protocol/plugins/mod.ts";

// core의 event 전달(`EventToDeliver`)에서 여기가 읽는 칸만이다. plugin은 apps를 import하지 않는다.
export type DeliveredEvent = {
  publisher: string;
  source: string;
  event: string;
  payload: unknown;
  machine?: string;
};

export type PluginSubscription = {
  plugin: string;
  sha256: string | null;
  contribution: string;
  event: string;
};

export type SubscriptionTable = {
  // 받을 수 있는 이름을 구독한 것.
  table: PluginSubscription[];
  // 받을 수 없는 이름을 구독한 것. 그 기여만 실패로 남고 같은 plugin의 다른 구독은 선다.
  invalid: PluginSubscription[];
};

const listenable: ReadonlySet<string> = new Set(LISTENABLE_LOPHN_EVENTS);

export function pluginSubscriptions(
  entries: readonly PluginEntry[],
): SubscriptionTable {
  const result: SubscriptionTable = { table: [], invalid: [] };
  for (const entry of entries) {
    if (entry.state !== "on") continue;
    for (const one of entry.contributes) {
      if (one.kind !== "subscription") continue;
      const line = {
        plugin: entry.id,
        sha256: entry.sha256,
        contribution: one.id,
        event: one.event,
      };
      (listenable.has(one.event) ? result.table : result.invalid).push(line);
    }
  }
  return result;
}

export function deliverable(
  event: DeliveredEvent,
): event is DeliveredEvent & { event: LophnEventName } {
  return (
    event.publisher === "lophn" &&
    event.source === "lophn" &&
    event.machine === undefined &&
    isLophnEvent(event.event) &&
    listenable.has(event.event)
  );
}

export function targets(
  table: readonly PluginSubscription[],
  event: string,
): PluginSubscription[] {
  return table.filter((line) => line.event === event);
}
