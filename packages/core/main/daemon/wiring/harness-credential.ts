import { ok, type Result } from "../../../../base/mod.ts";
import type { AuthenticatedContext } from "../../../../protocol/server/mod.ts";
import {
  agentConditions,
  harnessRoutes,
} from "../../../agent-workspaces/credentials.ts";
import type { CredentialRegistry } from "../../../server/identity/registry.ts";

// harness 자리에서 온 CLI에 주는 agent 자격이다(control connect가 부른다). 자격은 session 하나에 묶이고 turn에는 묶이지 않는다. turn이
// 필요한 명령은 그 session의 현재 turn을 core 상태에서 읽는다. session마다 자격 하나를 쓰고(connect마다 새로 내면 명령마다 기록이 는다),
// session이 끝나거나 자리가 풀리면 끝낸다. user token은 넘기지 않는다.
const HARNESS_PROCESS = "harness";

export type HarnessCredentials = {
  issue(input: {
    session: string;
    workspace: { kind: "project" | "app"; id: string } | null;
  }): Promise<Result<string>>;
  endSession(session: string): void;
};

export function createHarnessCredentials(deps: {
  registry: CredentialRegistry;
  // 발급한 자격은 core 메모리의 token과 ledger 기록 둘이 있어야 쓰인다.
  record: (context: AuthenticatedContext) => Promise<Result<void>>;
}): HarnessCredentials {
  const held = new Map<string, { token: string; ref: string }>();
  return {
    async issue({ session, workspace }) {
      const current = held.get(session);
      if (
        current !== undefined &&
        deps.registry.revalidate({ credential_ref: current.ref }).ok
      ) {
        return ok(current.token);
      }
      const issued = deps.registry.issue({
        actor: `agent:${session}`,
        principal: `agent:${session}`,
        scope: {
          operations: [...harnessRoutes(workspace?.kind ?? "home")],
          targets: { session },
        },
        conditions: agentConditions({
          session,
          process: HARNESS_PROCESS,
          workspace,
        }),
      });
      if (!issued.ok) return issued;
      const ref = issued.value.credential_ref;
      const context = deps.registry.revalidate({ credential_ref: ref });
      if (!context.ok) return context;
      const recorded = await deps.record(context.value);
      if (!recorded.ok) {
        deps.registry.end(ref);
        return recorded;
      }
      held.set(session, { token: issued.value.token, ref });
      return ok(issued.value.token);
    },
    endSession(session) {
      held.delete(session);
      deps.registry.endBy("session", session, "agent");
    },
  };
}
