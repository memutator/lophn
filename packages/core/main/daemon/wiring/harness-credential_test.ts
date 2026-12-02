import assert from "node:assert/strict";
import { test } from "node:test";
import { cryptoRandom, manualClock, ok } from "../../../../base/mod.ts";
import { COMMANDS, commandsForCaller } from "../../../../cli/commands/mod.ts";
import { ROUTES } from "../../../../protocol/registry.ts";
import { WORKSPACE_KINDS } from "../../../../protocol/lophn-agent/mod.ts";
import {
  harnessRoutes,
  workspaceOperations,
} from "../../../agent-workspaces/credentials.ts";
import { FILE_HOOKS } from "../../../agent-workspaces/hooks.ts";
import { agentTools } from "../../agent-tools.ts";
import type { OperationPolicy } from "../../../server/identity/model.ts";
import { CredentialRegistry } from "../../../server/identity/registry.ts";
import { WORKSPACE_MEMORY_ROUTES } from "../../../server/workspace.ts";
import { assemble } from "../registration.ts";
import { TEAMS, WIRINGS } from "../assembly.ts";
import type { WiringContext } from "./context.ts";
import { createHarnessCredentials } from "./harness-credential.ts";

// harness의 권한은 route 선언과 turn 조건이 정한다. 깨지면 harness 호출이 전부 막히거나(새 명령이 상한에 없다), 사람만 부를 명령을
// harness가 부르거나, turn 밖에서 turn 명령이 사람 몫으로 떨어진다.
const id = (prefix: string, n: number) =>
  `${prefix}_${String(n).padStart(26, "0")}`;
const SESSION = id("ses", 1);
const PROJECT = id("prj", 1);
const APP = id("app", 1);
const NOW = Date.parse("2026-12-02T00:00:00Z");

// 사람만 부르는 route다. 명령 표에 있어도 harness는 부를 수 없다는 뜻이라 여기에 이유와 함께 적는다. 목록에 없는 route가 agent를 허락하지
// 않으면 이 test가 실패한다.
// - WorktreesAdopt(`lophn worktree adopt`): 사람이 만들지 않은 폴더를 worktree로 들여와 agent가 그 폴더에서 일하게 한다. 어느 폴더를 쓸지는 사람이 정한다.
const PERSON_ONLY: readonly string[] = ["WorktreesAdopt"];

// core 기동과 같은 조립이다: 모든 wiring의 environment로 team을 조립하고, 모든 wiring의 operation 정책을 모은다. 상한을 손으로 적으면
// 발급 목록과 같이 틀려도 test가 모른다.
async function realOperations(): Promise<OperationPolicy[]> {
  const wirings = WIRINGS.map((make) => make());
  const environment = Object.assign(
    {},
    ...wirings.map((wiring) =>
      wiring.environment?.({ root: { path: "/tmp" } } as never),
    ),
  );
  const assembled = assemble(TEAMS, environment);
  if (!assembled.ok) throw new Error("assemble failed");
  const ctx = {
    allRoutes: [
      ...ROUTES,
      ...WORKSPACE_MEMORY_ROUTES,
      ...assembled.value.routes,
      ...COMMANDS.flatMap((command) => command.routes),
    ],
  } as unknown as WiringContext;
  const policies: OperationPolicy[] = [];
  for (const wiring of wirings) {
    policies.push(...((await wiring.operations?.(ctx)) ?? []));
  }
  return policies;
}

async function realRegistry(): Promise<{
  registry: CredentialRegistry;
  operations: OperationPolicy[];
}> {
  const operations = await realOperations();
  const registry = new CredentialRegistry({
    epoch: "epoch",
    random: cryptoRandom,
    clock: manualClock(NOW),
    operations,
  });
  return { registry, operations };
}

async function setup() {
  const { registry, operations } = await realRegistry();
  const credentials = createHarnessCredentials({
    registry,
    record: () => Promise.resolve(ok(undefined)),
  });
  return { registry, operations, credentials };
}

// 명령 표의 kind에 맞는 workspace 고정이다. home은 고정이 없다.
function workspaceOf(kind: string) {
  if (kind === "project") return { kind, id: PROJECT } as const;
  if (kind === "app") return { kind, id: APP } as const;
  return null;
}

async function issue(
  kit: Awaited<ReturnType<typeof setup>>,
  workspace = workspaceOf("project"),
) {
  const token = await kit.credentials.issue({ session: SESSION, workspace });
  assert.ok(token.ok, token.ok ? "" : token.error.message);
  const context = await kit.registry.authenticate(token.value);
  assert.ok(context.ok);
  return { token: token.value, context: context.value };
}

test("every command a harness sees in each workspace kind reaches only through agent-declared routes, and a person-only route is refused", async () => {
  const kit = await setup();
  const ceiling = new Set(
    kit.operations
      .filter((policy) => policy.actors.includes("agent"))
      .map((policy) => policy.name),
  );
  for (const kind of WORKSPACE_KINDS) {
    const scope = new Set(harnessRoutes(kind));
    for (const command of commandsForCaller(kind)) {
      for (const route of command.routes) {
        // 사람만 부르는 route는 선언이 agent를 빼고 scope에도 없다(상한에 있을 수 있다: native lophn tool 몫).
        if (PERSON_ONLY.includes(route.name)) {
          assert.equal(route.actors.includes("agent"), false, route.name);
          assert.equal(scope.has(route.name), false, route.name);
          continue;
        }
        assert.ok(
          route.actors.includes("agent"),
          `${command.name} needs ${route.name} to allow agent`,
        );
        assert.ok(scope.has(route.name), `${kind} scope lacks ${route.name}`);
        assert.ok(ceiling.has(route.name), `ceiling lacks ${route.name}`);
      }
    }
    // 그 kind의 harness 자격이 실제로 발급된다(scope가 상한 밖이면 여기서 실패한다).
    const issued = await kit.credentials.issue({
      session: SESSION,
      workspace: workspaceOf(kind),
    });
    assert.ok(issued.ok, `${kind}: ${issued.ok ? "" : issued.error.message}`);
    // 사람만 부르는 route는 harness 자격으로 닿지 않는다.
    const context = await kit.registry.authenticate(issued.value);
    assert.ok(context.ok);
    for (const name of PERSON_ONLY) {
      assert.equal(
        kit.registry.authorize(context.value, name, { session: SESSION }).ok,
        false,
        name,
      );
    }
  }
  // 빠진 native lophn agent의 상한도 같은 조립에서 나온다.
  for (const kind of WORKSPACE_KINDS) {
    for (const name of workspaceOperations(
      kind,
      agentTools({ file: FILE_HOOKS }),
    )) {
      assert.ok(ceiling.has(name), `native ${kind} lacks ceiling for ${name}`);
    }
  }
});

test("a harness credential from a place carries only its session: no turn condition or target, and it ends with the session", async () => {
  const kit = await setup();
  const { context, token } = await issue(kit);
  assert.equal(context.actor, `agent:${SESSION}`);
  assert.equal(context.conditions.session, SESSION);
  assert.equal(context.conditions.project, PROJECT);
  assert.equal(context.conditions.turn, undefined);
  assert.equal("turn" in context.scope.targets, false);
  assert.ok(
    kit.registry.authorize(context, "ListSkills", { session: SESSION }).ok,
  );
  assert.equal(
    kit.registry.authorize(context, "ListSkills", { session: id("ses", 2) }).ok,
    false,
  );
  kit.credentials.endSession(SESSION);
  assert.equal((await kit.registry.authenticate(token)).ok, false);
});

test("outside any turn a harness caller reaches its agent-declared commands", async () => {
  const kit = await setup();
  const { context } = await issue(kit);
  assert.ok(harnessRoutes("project").includes("ListSkills"));
  assert.ok(
    kit.registry.authorize(context, "ListSkills", { session: SESSION }).ok,
  );
});
