import assert from "node:assert/strict";
import { test } from "node:test";
import { cryptoRandom, manualClock, ok } from "../../../base/mod.ts";
import { agentConditions } from "../../agent-workspaces/credentials.ts";
import { CredentialRegistry } from "../../server/identity/registry.ts";
import { createAgentCredentialLink } from "./agent-credentials.ts";
import type { AgentCredentialIssuer } from "./credentials.ts";

const SESSION = "ses_01hzzzzzzzzzzzzzzzzzzzzz01";
const TURN = "trn_01hzzzzzzzzzzzzzzzzzzzzz01";
const MSG = "msg_01hzzzzzzzzzzzzzzzzzzzzz01";
const PROJECT = "prj_01hzzzzzzzzzzzzzzzzzzzzz01";

function makeLink(
  allowedOps: readonly string[],
  issuer?: AgentCredentialIssuer,
) {
  const issued: unknown[] = [];
  const ended: string[] = [];
  const link = createAgentCredentialLink({
    issuer: issuer ?? {
      issue: async (input) => {
        issued.push(input);
        return ok({ token: "tok_1", credential_ref: "cred_1" });
      },
      endBy: (_key, value) => {
        ended.push(value);
        return 1;
      },
    },
    machine: async (path) => {
      const common = { as_of_seq: "1", next_cursor: null };
      if (path === "/turns/read") {
        return ok({
          turn: {
            id: TURN,
            session: SESSION,
            input_message: MSG,
            state: "running",
            basis: "a".repeat(64),
            started_at: "2026-11-25T00:00:00.000Z",
            limits: { stall_ms: 300_000 },
            mode: "attended",
            elapsed: { active_ms: 0, stall_ms: 0, checkpoint_at: null },
            finished_at: null,
            outcome: null,
            result: null,
            failure: null,
            state_seq: "1",
          },
          ...common,
        });
      }
      if (path === "/sessions/read") {
        return ok({
          session: {
            id: SESSION,
            agent: "lophn_home",
            workspace: { kind: "project", id: PROJECT },
            title: null,
            lifecycle: "open",
            forked_from: null,
            model_selection: null,
            compaction: null,
            permission_mode: "workspace",
            called_from: null,
            spawned_by: null,
            opened_by_app: null,
            harness: null,
            credentials: [],
            harness_account: null,
            state_seq: "1",
          },
          ...common,
        });
      }
      throw new Error(`unexpected path: ${path}`);
    },
    process: "agent-runtime",
    operationsFor: () => allowedOps,
    conditionsFor: agentConditions,
  });
  return { link, issued, ended };
}

// workspace 상한 밖 operation 요청은 undefined로 묵묵히 버리지 않고 forbidden 거부 프레임을 돌려준다.
test("agent credential 요청에 workspace 상한 밖 operation이 있으면 forbidden 거부 프레임을 돌려준다", async () => {
  const { link, issued } = makeLink(["ReadSession", "ListFiles"]);

  const denied = await link.onMessage({
    type: "agent_credential_request",
    request_id: "req_1",
    session: SESSION,
    turn: TURN,
    operations: ["ReadSession", "DeleteApp", "UpdateSettings"],
  });

  assert.deepStrictEqual(denied, {
    type: "agent_credential_response",
    request_id: "req_1",
    ok: false,
    error: {
      code: "forbidden",
      message:
        "operations not permitted in project workspace: DeleteApp, UpdateSettings",
      operations: ["DeleteApp", "UpdateSettings"],
    },
  });
  assert.equal(issued.length, 0);

  // 상한 안 operation만 요청하면 정상 발급한다.
  const granted = await link.onMessage({
    type: "agent_credential_request",
    request_id: "req_2",
    session: SESSION,
    turn: TURN,
    operations: ["ReadSession"],
  });
  assert.deepStrictEqual(granted, {
    type: "agent_credential_response",
    request_id: "req_2",
    credential: "tok_1",
    credential_ref: "cred_1",
  });
  assert.equal(issued.length, 1);
});

// 0.23.280 회귀: harness 자격에서 turn을 빼며 같이 쓰는 workspace 조건에서 turn이 빠져, lophn agent의 turn 자격이 인증 경계에서
// 거절됐다. 실제 registry로 발급해 lophn agent 자격이 turn에 묶여 발급되고 turn으로 끝나는지 본다.
test("lophn agent의 turn credential은 실제 registry에서 turn에 묶여 발급된다", async () => {
  const registry = new CredentialRegistry({
    epoch: "epoch",
    random: cryptoRandom,
    clock: manualClock(Date.parse("2026-11-25T00:00:00Z")),
    operations: [{ name: "ReadSession", actors: ["agent"], kind: "read" }],
  });
  const { link } = makeLink(["ReadSession"], {
    issue: async (input) => registry.issue(input),
    endBy: (condition, value) => registry.endBy(condition, value),
  });

  const granted = await link.onMessage({
    type: "agent_credential_request",
    request_id: "req_1",
    session: SESSION,
    turn: TURN,
    operations: ["ReadSession"],
  });

  assert.ok(granted !== undefined && "credential" in granted);
  assert.equal(registry.endBy("turn", TURN), 1);
});

// 인증 경계가 거절하면 그 code와 사유를 바로 돌려준다(응답 없이 두면 runtime이 기한까지 기다린 뒤 원인 없는 실패를 낸다).
test("registry가 거절한 agent credential 요청은 그 code로 거부 프레임을 돌려준다", async () => {
  const { link } = makeLink(["ReadSession"], {
    issue: async () => ({
      ok: false,
      error: {
        code: "invalid_input",
        message: "invalid credential scope or kind",
      },
    }),
    endBy: () => 0,
  });

  const denied = await link.onMessage({
    type: "agent_credential_request",
    request_id: "req_1",
    session: SESSION,
    turn: TURN,
    operations: ["ReadSession"],
  });

  assert.deepStrictEqual(denied, {
    type: "agent_credential_response",
    request_id: "req_1",
    ok: false,
    error: {
      code: "invalid_input",
      message: "invalid credential scope or kind",
    },
  });
});
