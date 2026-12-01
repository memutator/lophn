// 삭제 확인 창이 읽는 `impact.read`의 gallery 답. 앱과 agent는 지워지는 줄(immediate)만 있고 의존하는 곳(declared)은 없다.
// 계정은 workflow 하나가 이름으로 가리키는 모양이라 [Delete & clean up now]와 [Delete only]가 같이 보인다.
import { impactRead } from "../../../../packages/protocol/lophn-agent/follow-ups.ts";
import type { CoreSource } from "../../../../packages/shell/renderer/desktop/connection/connection.ts";

const IMMEDIATE = {
  project: ["3 sessions", "1 agent", "2 workflows"],
  app: ["App data and 2 releases", "3 sessions", "2 memory entries"],
  agent: [
    "Agent definition and memory (@analyst)",
    "2 sessions",
    "3 memory entries",
  ],
  provider_account: [
    "Saved sign-in or key",
    "2 sessions using this account stay and stop at the next turn",
  ],
  harness_account: [
    "Account folder",
    "1 session using this account stays and stops at the next turn",
  ],
} as const;

const ACCOUNT_WORKFLOW = {
  kind: "workflow_account",
  workspace: { kind: "project", id: "prj_01h455vb4pex5v6nkc6gd5fd11" },
  workspace_name: "Shop",
  label: "deploy",
  detail: "steps.*.credential",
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
      if (!(target.kind in IMMEDIATE)) return source.call(input);
      const kind = target.kind as keyof typeof IMMEDIATE;
      const account = kind === "provider_account" || kind === "harness_account";
      return Promise.resolve({
        ok: true,
        value: {
          target_label: kind,
          immediate: IMMEDIATE[kind],
          impact: {
            declared: account ? [ACCOUNT_WORKFLOW] : [],
            mentioned: [],
          },
        },
      });
    },
  };
}
