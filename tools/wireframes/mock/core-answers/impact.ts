// 삭제 확인 창이 읽는 `impact.read`의 gallery 답. 앱과 agent는 지워지는 줄(immediate)만 있고 의존하는 곳(declared)은 없다.
import { impactRead } from "../../../../packages/protocol/lophn-agent/follow-ups.ts";
import type { CoreSource } from "../../../../packages/shell/renderer/desktop/connection/connection.ts";

const IMMEDIATE = {
  app: ["App data and 2 releases", "3 sessions", "2 memory entries"],
  agent: [
    "Agent definition and memory (@analyst)",
    "2 sessions",
    "3 memory entries",
  ],
} as const;

export function withImpact(source: CoreSource): CoreSource {
  return {
    ...source,
    call(input) {
      if (
        input.kind !== impactRead.kind ||
        input.resource !== impactRead.resource ||
        input.method !== impactRead.method
      ) {
        return source.call(input);
      }
      const target = input.body as { kind: string };
      if (target.kind !== "app" && target.kind !== "agent") {
        return source.call(input);
      }
      return Promise.resolve({
        ok: true,
        value: {
          target_label: target.kind,
          immediate: IMMEDIATE[target.kind],
          impact: { declared: [], mentioned: [] },
        },
      });
    },
  };
}
