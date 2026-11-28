// 기다림(`lophn wake`, `lophn monitor`)의 team 등록 file. writer Worker가 import한다. 앱과 job은 다른 module의 것이라 여기서 port를 끼운다.
import type { Id } from "../../../../protocol/base/mod.ts";
import {
  DEFAULT_CALL_POLICY,
  mayReachWorkspace,
} from "../../../../protocol/lophn-agent/call-policy.ts";
import type { Sql } from "../../../../protocol/server/mod.ts";
import { callPolicyAt } from "../../../config/setting-declarations.ts";
import { dataRootOf } from "../../../lophn-agent/agents/store.ts";
import {
  type WaitPolicy,
  waitPolicyPort,
} from "../../../lophn-agent/waits/mod.ts";
import { workspaceDepsOf } from "../../../lophn-agent/workspaces/mod.ts";
import { defineTxPort } from "../../../storage/ledger/mod.ts";

type Query = Pick<Sql, "get" | "all">;

function waitPolicyOf(sql: Query): WaitPolicy {
  return {
    resolveSource(ref) {
      const found = workspaceDepsOf(sql).apps.appByName(ref);
      return found.ok
        ? { ok: true, value: { app: found.value.id, slug: found.value.name } }
        : found;
    },
    // job이 앱 event를 들을 때와 같은 판단이다(call 정책의 private과 workspace 쌍).
    reaches(from, app) {
      const root = dataRootOf(sql, undefined);
      const policy = root.ok ? callPolicyAt(root.value) : DEFAULT_CALL_POLICY;
      return mayReachWorkspace(
        policy,
        from as never,
        {
          kind: "app",
          id: app,
        } as never,
      );
    },
    job(id: Id<"job">) {
      const row = sql.get("select title from jobs where id = ?", [id]);
      return row === undefined ? null : { title: String(row["title"]) };
    },
  };
}

export function createCoreRegistration() {
  return {
    ports: [defineTxPort(waitPolicyPort, (tx) => waitPolicyOf(tx.sql))],
  };
}
