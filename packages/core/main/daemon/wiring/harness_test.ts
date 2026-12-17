// 한 CLI session을 process 둘이 쓰지 않게 하는 harness queue·hold 규칙과, 팀원 turn 자격의 범위다.
// 깨지면 background handle이 살아 있는데 TUI가 같은 CLI session을 열거나, 한 탭이 남의 session을 가져가거나,
// 자격이 그 session·project 밖에 닿는다. harness wiring을 임시 ledger file과 가짜 writer로 세운다(core를 띄우지 않는다).

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { cryptoRandom, manualClock, ok } from "../../../../base/mod.ts";
import type { Id } from "../../../../protocol/base/ids.ts";
import type { BusEvent } from "../../../../protocol/events/bus.ts";
import { a2aAskAnswer as callReply } from "../../../../protocol/lophn-agent/a2a.ts";
import { failHarnessMemberCall } from "../../../../protocol/lophn-agent/mod.ts";
import type { AuthenticatedContext } from "../../../../protocol/server/mod.ts";
import { createSessionActivities } from "../../../agent-sessions/activity.ts";
import { harnessRoutes } from "../../../agent-workspaces/credentials.ts";
import {
  COORDINATOR_AGENT_RUNTIMES_SCHEMA_STEP,
  COORDINATOR_RUNS_SCHEMA_STEP,
} from "../../../coordinator/schema.ts";
import type { HarnessHold } from "../../../host-queue/mod.ts";
import { HARNESS_QUEUE_PUT_TOPIC } from "../../../lophn-agent/session/mod.ts";
import { conversationHarnessTestSteps } from "../../../lophn-agent/session/test-steps.ts";
import { installWorkspaceEnvironment } from "../../../lophn-agent/workspaces/environment.ts";
import { UNWIRED_WORKSPACE_DEPS } from "../../../lophn-agent/workspaces/unwired.ts";
import { FAILURE_TEXTS } from "../../../router/mod.ts";
import { CredentialRegistry } from "../../../server/identity/registry.ts";
import type { HarnessMembers } from "../../../terminal-agents/member.ts";
import { harnessWiring } from "./harness.ts";
import { createCallBodyPreparer } from "./router.ts";

const id = (prefix: string, n: number) =>
  `${prefix}_${String(n).padStart(26, "0")}`;
const BACKGROUND = id("ses", 1);
const MEMBER = id("ses", 2);
const PROJECT_MEMBER = id("ses", 3);
const PROJECT_BACKGROUND = id("ses", 4);
const PROJECT = id("prj", 1);
const PERSON = {
  principal: "user",
  actor: "user",
  scope: { operations: [], targets: {} },
  conditions: { process: "shell" },
  credential_ref: "user",
} as unknown as AuthenticatedContext;

async function setup() {
  const root = mkdtempSync(join(tmpdir(), "lophn-harness-wiring-"));
  const ledgerPath = join(root, "lophn.db");
  const db = new DatabaseSync(ledgerPath);
  for (const step of conversationHarnessTestSteps) db.exec(step.sql);
  db.exec(`
    insert into sessions (id, agent, harness, in_tab, project, workspace_kind, workspace_id, lifecycle, created_seq, state_seq)
      values ('${BACKGROUND}', 'coding_claude', 'claude-code', 0, null, null, null, 'open', 1, 1),
             ('${MEMBER}', 'coding_omp', 'omp', 1, null, null, null, 'open', 2, 2),
             ('${PROJECT_MEMBER}', 'coding_claude', 'claude-code', 1, '${PROJECT}', 'project', '${PROJECT}', 'open', 3, 3),
             ('${PROJECT_BACKGROUND}', 'coding_claude', 'claude-code', 0, '${PROJECT}', 'project', '${PROJECT}', 'open', 4, 4);
    insert into session_harness_ids (session, seq, harness, harness_id, origin, at)
      values ('${MEMBER}', 1, 'omp', 'cli-m', 'created', 0),
             ('${PROJECT_MEMBER}', 1, 'claude-code', 'cli-p', 'created', 0),
             ('${PROJECT_BACKGROUND}', 1, 'claude-code', 'cli-h', 'created', 0);
  `);
  db.close();

  const clock = manualClock(Date.parse("2026-11-21T00:00:00Z"));
  const registry = new CredentialRegistry({
    epoch: "epoch",
    random: cryptoRandom,
    clock,
    operations: [
      ...new Set([...harnessRoutes("home"), ...harnessRoutes("project")]),
    ].map((name) => ({
      name,
      actors: name === callReply.name ? callReply.actors : ["agent" as const],
      kind: "command" as const,
    })),
  });
  const commands: string[] = [];
  const inputs: { command: string; input: unknown }[] = [];
  const provided = new Map<string, unknown>();
  const archived: string[] = [];
  const aliveBackground = new Set<string>();
  const evicted: string[] = [];
  const command = async (
    _who: unknown,
    envelope: { command: string; input: { session?: string; id?: string } },
  ) => {
    commands.push(envelope.command);
    inputs.push({ command: envelope.command, input: envelope.input });
    if (envelope.command === "ArchiveSession") {
      archived.push(String(envelope.input.session));
    }
    return ok({
      replayed: false,
      after_commit: [],
      result:
        envelope.command === "OpenHarnessMember"
          ? { id: (envelope.input as { id?: string }).id }
          : undefined,
    });
  };
  const ctx = {
    clock,
    random: cryptoRandom,
    root: { path: root },
    registry,
    sessionActivity: createSessionActivities(),
    ledgerPath,
    peek: {
      terminalAgents: {
        background: {
          isAlive: (session: string) => aliveBackground.has(session),
          evict: (session: string) => {
            evicted.push(session);
            return aliveBackground.delete(session);
          },
        },
      },
    },
    runtime: {
      record: async () => ok(undefined),
      reads: new Map([
        [
          "messages/body",
          async () =>
            ok({
              content: {
                schema_version: 1,
                parts: [{ kind: "text", text: "do it" }],
              },
            }),
        ],
      ]),
    },
    writer: { command },
    settings: {
      get: (setting: { default?: unknown }) => setting.default,
    },
    provide: (name: string, value: unknown) => provided.set(name, value),
    bus: { publish: (_event: BusEvent) => {}, subscribe: () => () => {} },
    telemetry: { logger: { error() {}, warn() {}, info() {} } },
  };
  const built = await harnessWiring().build!(ctx as never);
  assert.ok(built.ok);
  const members = provided.get("harnessMembers") as HarnessMembers;
  const hold = provided.get("harnessHold") as HarnessHold;
  // commit 뒤 harness queue에 넣는 길(Router의 harness transport가 내는 afterCommit)로 입력을 넣는다.
  const writer = built.value.writer!({
    command: async () =>
      ok({ replayed: false, after_commit: queued.splice(0) }),
  } as never);
  const queued: { topic: string; data: unknown }[] = [];
  let messages = 0;
  const put = async (session: string) => {
    const message = id("msg", ++messages);
    queued.push({
      topic: HARNESS_QUEUE_PUT_TOPIC,
      data: {
        session,
        at: "2026-11-21T00:00:00.000Z",
        input: {
          kind: "call",
          from: { kind: "agent", session: id("ses", 9) },
          call: id("cal", messages),
          reply_to: null,
          body: [],
          refs: [],
          delivery: "next_turn",
          message,
          reply: "result",
          outcome: null,
          event: null,
          notice: null,
          step: null,
          unattended: false,
        },
      },
    });
    await writer.command(PERSON, {} as never);
    return message;
  };
  return {
    members,
    hold,
    registry,
    commands,
    inputs,
    archived,
    aliveBackground,
    evicted,
    put,
    ledgerPath,
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

test("background session next/start works, and hold.open conflicts and kicks eviction while a background handle is alive", async () => {
  const kit = await setup();
  try {
    installWorkspaceEnvironment({
      deps: () => ({
        ...UNWIRED_WORKSPACE_DEPS,
        graph: { state: () => "active" },
        projects: {
          project: (prj) => ({ id: prj, archived: false }) as never,
          projectByName: () => null,
        },
      }),
    });

    // background()는 in_tab=0만, describe()는 in_tab=1만 낸다.
    assert.equal(kit.members.background?.(MEMBER), null);
    assert.equal(kit.members.background?.(PROJECT_MEMBER), null);
    assert.equal(kit.members.background?.(BACKGROUND)?.harness, "claude-code");
    assert.equal(
      kit.members.background?.(PROJECT_BACKGROUND)?.cli_session,
      "cli-h",
    );

    // TUI hold는 GUI 탭 session을 거절하지만, GUI resume(`allowInTab: true`)은 project·Home GUI 탭 session을 허용하고 중복 열기를 막는다.
    const tabHold = kit.hold.open(PROJECT_MEMBER as Id<"ses">);
    assert.ok(!tabHold.ok && tabHold.error.code === "invalid_input");
    const guiResume = kit.hold.open(PROJECT_MEMBER as Id<"ses">, {
      allowInTab: true,
    });
    assert.ok(guiResume.ok);
    assert.equal(guiResume.value.external_session, "cli-p");
    const guiResumeTwice = kit.hold.open(PROJECT_MEMBER as Id<"ses">, {
      allowInTab: true,
    });
    assert.ok(!guiResumeTwice.ok && guiResumeTwice.error.code === "conflict");
    const homeGuiResume = kit.hold.open(MEMBER as Id<"ses">, {
      allowInTab: true,
    });
    assert.ok(homeGuiResume.ok);
    assert.equal(homeGuiResume.value.external_session, "cli-m");

    // background handle이 살아 있는 동안 TUI hold는 conflict를 내고 유휴 handle 정리를 요청한다.
    kit.aliveBackground.add(PROJECT_BACKGROUND);
    const blocked = kit.hold.open(PROJECT_BACKGROUND as Id<"ses">);
    assert.ok(!blocked.ok && blocked.error.code === "conflict");
    assert.deepEqual(kit.evicted, [PROJECT_BACKGROUND]);

    // evict가 handle을 닫은 뒤에는 hold가 열리고, hold 중에는 background next/start가 막힌다.
    const opened = kit.hold.open(PROJECT_BACKGROUND as Id<"ses">);
    assert.ok(opened.ok);
    assert.equal(opened.value.external_session, "cli-h");
    const heldMsg = await kit.put(PROJECT_BACKGROUND);
    assert.equal(await kit.members.next(PROJECT_BACKGROUND), null);
    const heldStart = await kit.members.start(PROJECT_BACKGROUND, heldMsg);
    assert.ok(!heldStart.ok && heldStart.error.code === "conflict");

    // hold가 없는 background session과 GUI member session은 모두 next/start가 된다.
    const bgMsg = await kit.put(BACKGROUND);
    assert.equal((await kit.members.next(BACKGROUND))?.message, bgMsg);
    assert.ok((await kit.members.start(BACKGROUND, bgMsg)).ok);

    const memberMsg = await kit.put(MEMBER);
    assert.equal((await kit.members.next(MEMBER))?.message, memberMsg);
    assert.ok((await kit.members.start(MEMBER, memberMsg)).ok);
  } finally {
    kit.cleanup();
  }
});

test("a member's agent credential is the session's, carries no turn, and ends with the session", async () => {
  const kit = await setup();
  try {
    const issued = await kit.members.agent(PROJECT_MEMBER);
    assert.ok(issued.ok);
    const context = await kit.registry.authenticate(issued.value);
    assert.ok(context.ok);
    assert.equal(context.value.actor, `agent:${PROJECT_MEMBER}`);
    assert.equal(context.value.conditions.session, PROJECT_MEMBER);
    assert.equal(context.value.conditions.project, PROJECT);
    assert.equal(context.value.conditions.turn, undefined);
    // 자격은 session 것이라 다른 session의 target은 거절된다.
    const turn = kit.members.personTurn(PROJECT_MEMBER);
    assert.ok(
      !kit.registry.authorize(context.value, callReply.name, {
        session: BACKGROUND,
        turn,
      }).ok,
    );
    // turn이 끝나도 자격은 남고, 같은 session이면 같은 자격을 준다.
    kit.members.end(turn);
    assert.ok((await kit.registry.authenticate(issued.value)).ok);
    const again = await kit.members.agent(PROJECT_MEMBER);
    assert.ok(again.ok && again.value === issued.value);
    // session이 끝나면 그 자격은 끝난다.
    kit.members.endSession(PROJECT_MEMBER);
    assert.equal((await kit.registry.authenticate(issued.value)).ok, false);
  } finally {
    kit.cleanup();
  }
});

// worktree에서 연 팀원(agent 프로필)은 그 worktree에 고정해 연다. 섞이면 원래 폴더 권한 범위로 worktree에서 일하고, 활성 turn 가드가
// 엉뚱한 checkout을 막거나 놓친다. 탭이 이미 있는 대화를 쥐는 규칙(폴더·worktree가 같아야 한다)은 `tab-records_test.ts`가 본다.
test("a profile member opened for a worktree is pinned to that worktree", async () => {
  const kit = await setup();
  try {
    const worktree = id("wkt", 1);
    const profile = await kit.members.openForAgent!({
      harness: "claude-code",
      project: PROJECT,
      agent: "agt_x",
      worktree_id: worktree,
    });
    assert.ok(profile.ok);
    assert.equal(
      (kit.inputs.at(-1)?.input as { worktree_id?: string }).worktree_id,
      worktree,
    );
  } finally {
    kit.cleanup();
  }
});

// core가 탭을 열 팀원은 GUI 탭 팀원뿐이고(background session으로 탭을 열지 않는다), 사람이 coding session을 지우면 그 팀원만 보관한다.
test("only a GUI member is described for opening a tab, and forgetting a coding session archives only its member, for a person only", async () => {
  const kit = await setup();
  try {
    installWorkspaceEnvironment({
      deps: () => ({
        ...UNWIRED_WORKSPACE_DEPS,
        graph: { state: () => "active" },
        projects: {
          project: (prj) => ({ id: prj, archived: false }) as never,
          projectByName: () => null,
        },
      }),
    });
    assert.equal(kit.members.describe(PROJECT_BACKGROUND), null);
    assert.equal(kit.members.describe(MEMBER), null, "no project to open in");
    assert.deepEqual(kit.members.describe(PROJECT_MEMBER), {
      project: PROJECT,
      harness: "claude-code",
      agent: "coding_claude",
      cli_session: "cli-p",
      team: false,
      harness_account: null,
      worktree_id: null,
    });
    const agent = {
      ...PERSON,
      actor: "agent:ses_1",
    } as unknown as AuthenticatedContext;
    const refused = await kit.members.forget(agent, {
      project: PROJECT,
      harness: "claude-code",
      cli_session: "cli-p",
    });
    assert.ok(!refused.ok && refused.error.code === "forbidden");
    const forgot = await kit.members.forget(PERSON, {
      project: PROJECT,
      harness: "claude-code",
      cli_session: "cli-p",
    });
    assert.deepEqual(forgot, ok(1));
    assert.deepEqual(kit.archived, [PROJECT_MEMBER]);
  } finally {
    kit.cleanup();
  }
});

test("describe routes a coordinator-spawned GUI member to its workflow desk, and FailHarnessMemberCall prepares its failure body", async () => {
  const kit = await setup();
  try {
    installWorkspaceEnvironment({
      deps: () => ({
        ...UNWIRED_WORKSPACE_DEPS,
        graph: { state: () => "active" },
        projects: {
          project: (prj) => ({ id: prj, archived: false }) as never,
          projectByName: () => null,
        },
      }),
    });
    const coordinator = id("ses", 10);
    const worker = id("ses", 11);
    const workflow = id("wfl", 1);
    const db = new DatabaseSync(kit.ledgerPath);
    db.exec(COORDINATOR_RUNS_SCHEMA_STEP.sql);
    db.exec(COORDINATOR_AGENT_RUNTIMES_SCHEMA_STEP.sql);
    db.exec(`
      insert into sessions (id, agent, harness, in_tab, project, workspace_kind, workspace_id, spawned_by, lifecycle, created_seq, state_seq)
        values ('${coordinator}', 'lophn', null, 0, '${PROJECT}', 'project', '${PROJECT}', null, 'open', 10, 10),
               ('${worker}', 'agt_worker', 'codex', 1, '${PROJECT}', 'project', '${PROJECT}', '${coordinator}', 'open', 11, 11);
      insert into coordinator_runs (session, project, workflow_id, workflow, inputs, agent_runtimes, started_at)
        values ('${coordinator}', '${PROJECT}', '${workflow}', 'wf', '{}', '{}', '2026-11-21T00:00:00Z');
    `);
    db.close();

    assert.equal(
      kit.members.describe(worker)?.desk,
      `${workflow}:${coordinator}`,
    );

    const prepared: string[] = [];
    const preparer = createCallBodyPreparer({
      relay: () => ({
        live: () => false,
        prepare: async (call) => {
          const text = await new Response(call.bytes).text();
          prepared.push(text);
          return ok({
            hash: call.expectedHash ?? "h",
            bytes: Buffer.byteLength(text),
          } as never);
        },
      }),
    });
    const checked = await preparer(PERSON, {
      command: failHarnessMemberCall.name,
      input: { session: worker, call: id("cal", 1) },
      idempotency_key: "idk_1",
      compare: {},
      prepared: [],
    });
    assert.ok(checked.ok);
    assert.ok(
      prepared.some((body) => body.includes(FAILURE_TEXTS.receiver_ended)),
    );
  } finally {
    kit.cleanup();
  }
});
