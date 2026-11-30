import { z } from "zod";
import { ok } from "../../base/mod.ts";
import type { JsonObject } from "../../protocol/base/json-values.ts";
import { SLOTS } from "../../protocol/plugins/mod.ts";
import type { ReadHandler } from "../server/mod.ts";
import type { PluginReports } from "./reports.ts";

// `plugins/slots`: agent가 plugin을 쓰기 전에 읽는다. slot의 꼴과 component가 받는 props, 지금 어느 기여가 어느 상태로 서 있는지.
// `live`는 창들의 마지막 보고를 (slot, plugin, contribution)마다 하나로 모은다. 한 창이라도 fallback이면 fallback이다:
// agent가 알고 싶은 것은 "어디선가 넘어졌나"다. 창이 없으면 비어 있다.

type State = "on" | "fallback" | "off";
const WORST: Record<State, number> = { off: 0, on: 1, fallback: 2 };

// 방언 표시(`$schema`)는 모든 slot에 같아 agent가 읽을 것이 아니다.
function propsSchema(props: z.ZodType): JsonObject {
  const schema = z.toJSONSchema(props, {
    io: "output",
    unrepresentable: "any",
  }) as JsonObject;
  delete schema.$schema;
  return schema;
}

export function slotsHandler(reports: PluginReports): ReadHandler {
  return () => {
    const merged = new Map<
      string,
      { plugin: string; contribution: string; state: State }
    >();
    for (const r of reports.registrations()) {
      const id = `${r.slot}\0${r.plugin}\0${r.contribution}`;
      const seen = merged.get(id);
      if (seen === undefined || WORST[r.state] > WORST[seen.state]) {
        merged.set(id, {
          plugin: r.plugin,
          contribution: r.contribution,
          state: r.state,
        });
      }
    }
    const slots = Object.entries(SLOTS)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([name, def]) => ({
        name,
        form: def.form,
        place: def.place,
        owners: [...def.owners],
        // component가 받는 것은 host가 검사한 뒤의 값이다. 함수 같은 칸은 JSON Schema로 못 적어 `{}`로 둔다.
        props: propsSchema(def.props),
        live: [...merged.entries()]
          .filter(([id]) => id.startsWith(`${name}\0`))
          .map(([, one]) => one),
      }));
    return ok({ slots });
  };
}
