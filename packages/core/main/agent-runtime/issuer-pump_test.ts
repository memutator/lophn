import assert from "node:assert/strict";
import { test } from "node:test";
import { err, manualClock, ok } from "../../../base/mod.ts";
import { RPC_JSON_MAX_BYTES, routePath } from "../../../protocol/base/mod.ts";
import {
  ISSUER_RESPONSE_BODY_MAX,
  issuerRequestDone,
  issuerRequestTake,
} from "../../../protocol/lophn-agent/mod.ts";
import { createIssuerRequests } from "../../lophn-agent/issuer-requests.ts";
import { readReportedRoster } from "../../lophn-agent/providers/reported-models.ts";
import { dispatchHttp } from "../../server/dispatch.ts";
import { RouteRegistry } from "../../server/routes.ts";
import { startIssuerPump } from "./issuer-pump.ts";

test("큰 Codex model 목록과 Fast를 relay로 읽고 상한을 넘는 응답은 버린다", async () => {
  const registry = new RouteRegistry([issuerRequestTake, issuerRequestDone]);
  const limits = {
    context_limit: 500_000,
    max_context_limit: 872_000,
    output_limit: null,
    service_tiers: [{ id: "priority", name: "Fast" }],
  };
  for (const [prompt, expected] of [
    ['"설명"\n'.repeat(60_000), { models: ["sol"], limits: { sol: limits } }],
    ["가".repeat(ISSUER_RESPONSE_BODY_MAX / 2), null],
  ] as const) {
    const issuer = createIssuerRequests({ newId: () => "issuer-request" });
    const stop = new AbortController();
    const roster = readReportedRoster(
      issuer.fetch,
      "https://example.test/models",
      "test-access",
    );
    await startIssuerPump({
      signal: stop.signal,
      wait: async () => stop.abort(),
      fetch: async () =>
        Response.json({
          models: [
            {
              slug: "sol",
              base_instructions: prompt,
              context_window: limits.context_limit,
              max_context_window: limits.max_context_limit,
              service_tiers: limits.service_tiers,
            },
          ],
        }),
      async call(path, body) {
        const entry = registry.lookup(path);
        if (entry === undefined) {
          return err({ code: "not_found", message: "route not found" });
        }
        const result = await dispatchHttp(
          new Request(`http://127.0.0.1${path}`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
          }),
          entry,
          {
            principal: "machine:agent-runtime",
            actor: "machine",
            scope: {
              operations: [issuerRequestTake.name, issuerRequestDone.name],
              targets: {},
            },
            conditions: {},
            credential_ref: "machine:agent-runtime",
          },
          {
            credentials: undefined as never,
            clock: manualClock(0),
            memory: issuer.handlers,
            bodyTimeoutMs: 1_000,
            jsonMaxBytes: RPC_JSON_MAX_BYTES,
          },
        );
        if (path === routePath(issuerRequestDone)) stop.abort();
        return result.status === 200 && "json" in result
          ? ok(result.json)
          : err({ code: "unavailable", message: "dispatch failed" });
      },
    });
    assert.deepEqual(await roster, expected);
  }
});
