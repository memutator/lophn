import assert from "node:assert/strict";
import { test } from "node:test";
import { cryptoRandom, manualClock, ok } from "../../../../base/mod.ts";
import { a2aAskAnswer as callReply } from "../../../../protocol/lophn-agent/a2a.ts";
import { ROUTES } from "../../../../protocol/registry.ts";
import { harnessOperations } from "../../../agent-workspaces/credentials.ts";
import {
  CredentialRegistry,
  type OperationPolicy,
} from "../../../server/identity/mod.ts";
import { WORKSPACE_MEMORY_ROUTES } from "../../../server/mod.ts";
import { TEAMS, WIRINGS } from "../assembly.ts";
import { assemble } from "../registration.ts";
import type { WiringContext } from "./context.ts";
import { createHarnessCredentials } from "./harness-credential.ts";

// harness는 사람 token이 아니라 그 session·turn의 agent 자격으로 `lophn`을 부른다. 깨지면 harness 하나가 다른 session을
// 대신해 답하거나, turn이 끝난 뒤에도 자격이 살아 있거나, 사람의 자격으로 답하게 된다.
const id = (prefix: string, n: number) =>
  `${prefix}_${String(n).padStart(26, "0")}`;
const SESSION = id("ses", 1);
const TURN = id("trn", 1);
const PROJECT = id("prj", 1);
const APP = id("app", 1);

// core가 기동 때 모으는 operation 상한과 같은 것이다: 실제 wiring 목록과 조립된 route로 만든다. 상한을 손으로 적으면
// 발급 목록과 같이 틀려도 test가 모른다.
async function assembledOperations(): Promise<OperationPolicy[]> {
  const wirings = WIRINGS.map((make) => make());
  const environment = Object.assign(
    {},
    ...wirings.map((wiring) =>
      wiring.environment?.({ root: { path: "/tmp" } } as never),
    ),
  );
  const assembled = assemble(TEAMS, environment);
  assert.ok(assembled.ok);
  const ctx = {
    allRoutes: [
      ...ROUTES,
      ...WORKSPACE_MEMORY_ROUTES,
      ...assembled.value.routes,
    ],
  } as unknown as WiringContext;
  const policies: OperationPolicy[] = [];
  for (const wiring of wirings) {
    policies.push(...((await wiring.operations?.(ctx)) ?? []));
  }
  return policies;
}

async function setup() {
  const registry = new CredentialRegistry({
    epoch: "epoch",
    random: cryptoRandom,
    clock: manualClock(Date.parse("2026-11-04T00:00:00Z")),
    operations: await assembledOperations(),
  });
  const credentials = createHarnessCredentials({
    registry,
    record: () => Promise.resolve(ok(undefined)),
  });
  return { registry, credentials };
}

async function agentContext(
  { registry, credentials }: Awaited<ReturnType<typeof setup>>,
  session = SESSION,
  turn = TURN,
) {
  const token = await credentials.issue({ session, turn, workspace: null });
  assert.ok(token.ok);
  const authenticated = await registry.authenticate(token.value);
  assert.ok(authenticated.ok);
  return authenticated.value;
}

// 발급 목록(`harnessOperations`)이 상한에 다 있어야 `lophn` 명령이 발급된다. `ListMemory`처럼 상한에 빠진 route가 있으면
// 모든 workspace에서 CLI connect가 실패한다.
test("harness turn 자격은 실제 wiring의 상한으로 home·project·app 모두 발급된다", async () => {
  const kit = await setup();
  for (const workspace of [
    null,
    { kind: "project", id: PROJECT },
    { kind: "app", id: APP },
  ] as const) {
    const issued = await kit.credentials.issue({
      session: SESSION,
      turn: TURN,
      workspace,
    });
    assert.ok(
      issued.ok,
      `${workspace?.kind ?? "home"} 자격 발급 실패: ${issued.ok ? "" : issued.error.message}`,
    );
  }
});

test("a harness turn credential answers only its own session and stops at turn end", async () => {
  const kit = await setup();
  const ctx = await agentContext(kit);
  assert.ok(harnessOperations("home").includes(callReply.name));
  assert.ok(
    kit.registry.authorize(ctx, callReply.name, {
      session: SESSION,
      turn: TURN,
    }).ok,
  );
  // 다른 session의 입력, lophn tool의 route(file), 다른 turn에는 닿지 않는다.
  assert.equal(
    kit.registry.authorize(ctx, callReply.name, {
      session: id("ses", 2),
      turn: TURN,
    }).ok,
    false,
  );
  assert.equal(
    kit.registry.authorize(ctx, "file.write", { session: SESSION, turn: TURN })
      .ok,
    false,
  );
  assert.equal(
    kit.registry.authorize(ctx, callReply.name, {
      session: SESSION,
      turn: id("trn", 2),
    }).ok,
    false,
  );
  kit.credentials.end(TURN);
  assert.equal(
    kit.registry.authorize(ctx, callReply.name, {
      session: SESSION,
      turn: TURN,
    }).ok,
    false,
  );
});

test("a user credential cannot reply to a call", async () => {
  const { registry } = await setup();
  const issued = registry.issue({
    actor: "user",
    principal: "user",
    scope: { operations: [callReply.name], targets: {} },
    conditions: { process: "shell" },
  });
  assert.equal(issued.ok, false);
});
