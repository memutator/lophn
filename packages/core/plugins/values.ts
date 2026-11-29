import type { Clock } from "../../base/mod.ts";
import {
  PLUGIN_VALUE_MAX_BYTES,
  PLUGIN_VALUES_PER_OWNER,
  type PluginValue,
  pluginValueBytes,
  type ValueOwner,
  type ValuePlace,
  type ValueTarget,
} from "../../protocol/plugins/mod.ts";

// 값만 내는 자리의 값이다(메모리 표). 저장하지 않는다: plugin이 멈추거나 꺼지면 그 주인의 값은 지운다.
// 값의 부품 검사는 하지 않는다. 소비하는 쪽이 a2ui 검사기와 `VALUE_PLACE_PARTS`로 한다.
export type PluginValues = {
  // surface가 null이면 그 값을 지운다. 넘는 값은 거절하고 이유 글을 돌려준다(없으면 null).
  set(
    owner: ValueOwner,
    contribution: string,
    place: ValuePlace,
    target: ValueTarget,
    surface: unknown,
  ): string | null;
  list(place?: ValuePlace): PluginValue[];
  // 그 주인의 값을 모두 지운다.
  clear(owner: ValueOwner): void;
};

const ownerKey = (owner: ValueOwner) =>
  owner.kind === "plugin" ? `plugin:${owner.plugin}` : `app:${owner.app}`;

export function createPluginValues(deps: {
  clock: Clock;
  // `StateChanged plugin_values`다.
  publish: () => void;
}): PluginValues {
  const table = new Map<string, PluginValue>();
  const keyOf = (
    owner: ValueOwner,
    contribution: string,
    place: ValuePlace,
    target: ValueTarget,
  ) => JSON.stringify([ownerKey(owner), contribution, place, target?.session]);
  const countOf = (owner: ValueOwner) => {
    const key = ownerKey(owner);
    let count = 0;
    for (const value of table.values()) {
      if (ownerKey(value.owner) === key) count += 1;
    }
    return count;
  };

  return {
    set(owner, contribution, place, target, surface) {
      const key = keyOf(owner, contribution, place, target);
      if (surface === null) {
        if (table.delete(key)) deps.publish();
        return null;
      }
      if (pluginValueBytes(surface) > PLUGIN_VALUE_MAX_BYTES) {
        return `a value is at most ${PLUGIN_VALUE_MAX_BYTES} bytes`;
      }
      if (!table.has(key) && countOf(owner) >= PLUGIN_VALUES_PER_OWNER) {
        return `an owner has at most ${PLUGIN_VALUES_PER_OWNER} values`;
      }
      table.set(key, {
        owner,
        contribution,
        place,
        target,
        surface,
        at: deps.clock.now(),
      });
      deps.publish();
      return null;
    },
    list(place) {
      return [...table.values()].filter(
        (value) => place === undefined || value.place === place,
      );
    },
    clear(owner) {
      const key = ownerKey(owner);
      let cleared = false;
      for (const [id, value] of table) {
        if (ownerKey(value.owner) === key) {
          table.delete(id);
          cleared = true;
        }
      }
      if (cleared) deps.publish();
    },
  };
}
