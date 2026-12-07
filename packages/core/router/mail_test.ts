import assert from "node:assert/strict";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, before, test } from "node:test";
import {
  err,
  type Logger,
  manualClock,
  ok,
  type Result,
} from "../../base/mod.ts";
import type { Id } from "../../protocol/base/ids.ts";
import type {
  CallFailReason,
  CallReply,
  RemoteAddress,
} from "../../protocol/lophn-agent/calls.ts";
import {
  blocksText,
  textBlocks,
} from "../../protocol/lophn-agent/content-block.ts";
import {
  type Mail,
  type MailApplied,
  mailSchema,
} from "../../protocol/lophn-agent/mail.ts";
import {
  isLophn,
  type Workspace,
  workspaceOfLophn,
} from "../../protocol/lophn-agent/workspaces.ts";
import type { SchemaStep, Sql, Tx } from "../../protocol/server/mod.ts";
import type { Participant } from "../../protocol/workflows/mod.ts";
import { createWorkspaceNameRules } from "../agent-workspaces/workspace/session-directory.ts";
import type { AgentDirectory } from "../lophn-agent/agents/directory.ts";
import { interruptRunningTurns } from "../lophn-agent/run-loop/interrupt.ts";
import type { CallSignals } from "../lophn-agent/run-loop/ports.ts";
import { SESSION_OBJECTS } from "../lophn-agent/session/objects.ts";
import { createSessionDirectory } from "../lophn-agent/workspaces/directory.ts";
import { UNWIRED_END_DEPS } from "../lophn-agent/workspaces/unwired.ts";
import { TEAMS, WIRINGS } from "../main/daemon/assembly.ts";
import { assemble } from "../main/daemon/registration.ts";
import { createTurnResult } from "../main/daemon/wiring/turn-result.ts";
import { objectGraph } from "../object-graph/ports.ts";
import { createObjectRegistry } from "../object-graph/registry.ts";
import { createObjectGraphTx } from "../object-graph/remove.ts";
import { createMailInbox, type MailEntryDeps } from "../remote/mail-entry.ts";
import { applyMigrations } from "../storage/migration/mod.ts";
import { createWorkflowCommands } from "../workflows/commands.ts";
import { parseDeclaration } from "../workflows/declaration.ts";
import { planHandoff } from "../workflows/plan.ts";
import type { WorkflowRemote } from "../workflows/ports.ts";
import {
  remoteHandOf,
  remoteStepFailed,
  remoteStepsOf,
} from "../workflows/remote.ts";
import { checkResultNext } from "../workflows/result-check.ts";
import { createWorkflowService } from "../workflows/service.ts";
import { loadInstance, loadLines, loadTasks } from "../workflows/store.ts";
import { callsMailApply, callsMailRefuse } from "./commands.ts";
import {
  createMailOutbox,
  createMailSeen,
  pendingMails,
} from "./mail-store.ts";
import {
  ASK_ANSWERED_TOPIC,
  ASK_ENDED_TOPIC,
  LEFT_ROSTER_TEXT,
  TAKEN_RESTART_TEXTS,
  WORKFLOW_CALL_SETTLED_TOPIC,
  type WorkflowCallSettledNotice,
} from "./model.ts";
import { ROUTER_OBJECTS } from "./objects.ts";
import type { RoutedInput } from "./ports.ts";
import { createRouter } from "./router.ts";
import {
  createCallStore,
  memberDeliveryOf,
  openResultCallsTakenBy,
} from "./store.ts";

// 실제 ledger schema, store, session directory로 두 기계의 Router 사이에 mail을 오가게 한다. 같은 mail이 두 번 돌거나, 켤 때 정산이
// 다른 기계로 보낸 call을 잃은 것으로 닫거나, private workspace와 사람이 연 session에 다른 컴퓨터가 끼어들면 곤란하다.

const A = "mch_0aaaaaaaaaaaaaaaaaaaaaaaaa";
const B = "mch_0bbbbbbbbbbbbbbbbbbbbbbbbb";
const C = "mch_0ccccccccccccccccccccccccc";
const PROJECT = "prj_00000000000000000000000001";
const IDENTITY = "pri_00000000000000000000000001";
const REVIEWER = "agt_00000000000000000000000001";
// workflow 참가자의 on이 푸는 명단.
const ROSTER = { laptop: A, windows: B, third: C } as const;
const MACHINE = { actor: "machine" } as never;
const SILENT: Logger = {
  log: () => {},
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
  flush: () => Promise.resolve(),
};
// 정의가 skip인 agent.
const SKIPPER = "agt_00000000000000000000000002";

function allSteps(): SchemaStep[] {
  const wirings = WIRINGS.map((make) => make());
  const assembled = assemble(TEAMS, {});
  assert.ok(assembled.ok);
  return [
    ...wirings.flatMap((wiring) => wiring.schemaSteps ?? []),
    ...assembled.value.schemaSteps,
    ...wirings.flatMap((wiring) => wiring.schemaStepsAfterTeams ?? []),
  ];
}

let root = "";
let ledger = "";
before(async () => {
  root = await mkdtemp(join(tmpdir(), "mail-"));
  ledger = join(root, "base.db");
  const migrated = await applyMigrations(ledger, allSteps(), {
    clock: manualClock(Date.UTC(2026, 0, 1)),
  });
  assert.ok(migrated.ok, JSON.stringify(migrated));
});
after(async () => {
  await rm(root, { recursive: true });
});

const agents: AgentDirectory = {
  agent: (id) =>
    id === REVIEWER || id === SKIPPER
      ? {
          id,
          handle: id === REVIEWER ? "reviewer" : "skipper",
          name: "Reviewer",
          workspace: null,
          ...(id === SKIPPER ? { permissionMode: "full" as const } : {}),
          runtime: "lophn",
          defined: true,
          deployedSkills: [],
          browserProfile: null,
        }
      : isLophn(id)
        ? {
            id,
            handle: "lophn",
            name: "lophn",
            workspace: workspaceOfLophn(id),
            runtime: "lophn",
            defined: true,
            deployedSkills: [],
            browserProfile: null,
          }
        : null,
  agents: () => [agents.agent(REVIEWER)!, agents.agent(SKIPPER)!],
  cardOf: () => null,
};

// Router가 session을 스스로 끝내는 길도 그래프를 지난다.
const REGISTRY = createObjectRegistry([SESSION_OBJECTS, ROUTER_OBJECTS]);
if (!REGISTRY.ok) throw new Error(REGISTRY.error.message);
const sessionGraph = REGISTRY.value;

let machines = 0;

// 한 기계: 빈 ledger 하나, 실제 store·directory·outbox와 받은 입력을 적는 transport.
async function machine(self: string) {
  const index = ++machines;
  const path = join(root, `${index}.db`);
  await copyFile(ledger, path);
  const db = new DatabaseSync(path);
  const sql: Sql = {
    run: (query, params) => db.prepare(query).run(...params),
    get: (query, params) => db.prepare(query).get(...params) as never,
    all: (query, params) => db.prepare(query).all(...params) as never,
  };
  let counter = 0;
  const tx = {
    sql,
    now: () => "2026-11-21T00:00:00.000Z",
    // workflow command가 commit 뒤 낼 `lophn` event를 싣는 port다. 이 test는 보지 않는다.
    port: (key: unknown) =>
      key === objectGraph
        ? createObjectGraphTx(tx, sessionGraph)
        : { push: () => {}, state: () => "active" },
    // mail은 id 모양을 schema로 검사한다.
    newId: (prefix: string) =>
      `${prefix}_0${String(index * 1_000_000 + ++counter).padStart(25, "0")}`,
  } as unknown as Tx;
  const projects = {
    project: (id: string) =>
      id === PROJECT ? ({ id, archived: false } as never) : null,
    projectByName: (name: string) =>
      name === PROJECT ? ({ id: PROJECT, archived: false } as never) : null,
  };
  const apps = {
    app: () => null,
    appByName: () =>
      ({ ok: false, error: { code: "not_found", message: "no app" } }) as never,
  };
  const delivered: { session: string; input: RoutedInput }[] = [];
  // commit 뒤 할 일(ask 짝 풀기 등). main thread가 받는 것을 그대로 적는다.
  const announced: { topic: string; data: unknown }[] = [];
  // 받은 session에 간 취소 알림(가져간 call)과 queue에서 거둔 입력(아직 가져가지 않은 call).
  const cancelled: { session: string; call: string }[] = [];
  const withdrawn: { session: string; call: string }[] = [];
  // session을 끝내면(archive) 받은 열린 call을 이 Router가 닫는다(core의 session 끝내기와 같다).
  const directory = {
    ...createSessionDirectory({
      graph: { state: (ref) => (ref.id === PROJECT ? "active" : "missing") },
      projects,
      apps,
      agents,
      names: createWorkspaceNameRules({ projects, apps, agents }),
      publish: () => {},
      sql: () => sql,
      end: {
        ...UNWIRED_END_DEPS,
        effects: {
          ...UNWIRED_END_DEPS.effects,
          failReceivedCalls: (tx, session) =>
            router.failReceivedBy(tx, session),
        },
      },
    }),
    projectOfIdentity: (identity: string) =>
      identity === IDENTITY ? (PROJECT as Id<"prj">) : null,
    identityOfProject: () => ok(IDENTITY as Id<"pri">),
  };
  const router = createRouter({
    directory,
    transport: {
      deliver: (_tx, target, input) => {
        delivered.push({ session: target.session, input });
        return ok(undefined);
      },
      cancel: (_tx, target, call) => {
        if (target !== null) cancelled.push({ session: target.session, call });
        return ok(undefined);
      },
      withdraw: (_tx, target, call) => {
        withdrawn.push({ session: target.session, call });
        return ok(undefined);
      },
    },
    store: createCallStore(),
    outbox: createMailOutbox(),
    seen: createMailSeen(),
    self: () => self,
    announce: (_tx, topic, data) => {
      announced.push({ topic, data });
    },
    steps: {
      failed: (tx, call, reason) =>
        remoteStepFailed(tx, call, reason, () => {}),
      changed: () => {},
    },
    checkNext: (tx, input) =>
      checkResultNext(tx.sql, {
        instance: input.workflow.instance,
        task: input.workflow.task,
        session: input.session,
        next: input.next,
      }),
  });
  // workflow: 실제 command와 service. 명단은 ROSTER다.
  const commands = createWorkflowCommands(() => ok(router));
  const remote: WorkflowRemote = {
    computer(ref) {
      const machine = ROSTER[ref as keyof typeof ROSTER];
      if (machine === undefined || machine === self) {
        return err({ code: "not_found", message: `no computer ${ref}` });
      }
      return ok({ machine: machine as Id<"mch">, computer: ref });
    },
    workspace: (name) =>
      ok(
        name !== undefined && "home" in name
          ? { home: true }
          : { project: IDENTITY },
      ),
    handOf(call) {
      const hand = remoteHandOf(sql, call);
      return ok(
        hand === null
          ? null
          : { instance: hand.instance as Id<"wfi">, step: hand.step },
      );
    },
  };
  const read = (id: string) => {
    const instance = loadInstance(sql, id);
    const lines = loadLines(sql, id, { after: 0, limit: null });
    assert.ok(instance.ok && instance.value !== null && lines.ok);
    return {
      instance: instance.value,
      last_reports: {},
      lines: lines.value,
      tasks: (() => {
        const tasks = loadTasks(sql, id);
        assert.ok(tasks.ok);
        return tasks.value;
      })(),
      remote_steps: remoteStepsOf(sql, id),
    };
  };
  // project "shop"의 workflows 폴더. test가 선언 글(workflow.yaml)을 넣는다.
  const declarations = new Map<string, string>();
  const workflows = createWorkflowService({
    files: {
      list: async () =>
        ok(
          [...declarations].map(([name, declaration]) => ({
            name,
            declaration,
            flow: false,
            artifacts: { static: false, instance: false },
          })),
        ),
    },
    projects: {
      resolve: async () => ok({ id: PROJECT as Id<"prj">, name: "shop" }),
      nameOf: async () => ok("shop"),
    },
    turns: { stopSession: async () => ok(undefined) } as never,
    flows: { stop: async () => ok(undefined) } as never,
    remote,
    ids: { newId: (prefix: never) => tx.newId(prefix) } as never,
    logger: SILENT,
    store: {
      create: async (input) =>
        commands.create.handle(tx, MACHINE, input, {}) as never,
      apply: async (input, compare) =>
        commands.apply.handle(tx, MACHINE, input, compare) as never,
      read: async (id) =>
        (loadInstance(sql, id) as { value: unknown }).value === null
          ? err({ code: "not_found", message: "workflow instance not found" })
          : (ok(read(id)) as never),
      running: async () => ok([]),
    },
  });
  // mail 입구(link·폴더가 같이 쓴다). 명령은 Router를 같은 tx에서 바로 부른다.
  const inbox = createMailInbox({
    command: async (route: { name: string }, input: never) => {
      const given = input as {
        mail: Mail;
        origin: { machine: string; computer: string };
        skip_allowed: boolean;
        via: "link" | "folder";
        reason: CallFailReason;
      };
      if (route.name === callsMailApply.name) {
        return router.applyMail(tx, {
          mail: given.mail,
          origin: given.origin,
          skipAllowed: given.skip_allowed,
          via: given.via,
        });
      }
      assert.equal(route.name, callsMailRefuse.name);
      const refused = router.refuseMail(tx, given);
      return refused.ok ? ok({}) : refused;
    },
    computers: () =>
      Object.entries(ROSTER).map(([name, machine]) => ({
        machine,
        device: `dev_0${machine.slice(5)}`,
        name,
        self: machine === self,
      })),
    self: () => self as Id<"mch">,
    granted: () => false,
    sql,
    received: () => undefined,
    stepReport: (
      mail: Extract<Mail, { kind: "reply" }>,
      origin: { machine: string; computer: string },
    ) => workflows.remoteReport(mail, origin),
  } as unknown as MailEntryDeps);
  // review는 이 컴퓨터의 reviewer, build는 windows 컴퓨터의 reviewer다.
  const start = (participants: Record<string, Participant>) => {
    const id = tx.newId("wfi");
    const steps = [
      {
        name: "build",
        by: "builder",
        with: null,
        prompt: "Build it.",
        in: "",
        out: "",
        next: ["review"],
      },
      {
        name: "review",
        by: "lead",
        with: null,
        prompt: "Review it.",
        in: "",
        out: "",
        next: ["end"],
      },
      // windows에 넘기려 하면 글이 mail 상한을 넘는 step.
      {
        name: "huge",
        by: "builder",
        with: null,
        prompt: "x".repeat(70 * 1024),
        in: "",
        out: "",
        next: ["end"],
      },
    ];
    const created = commands.create.handle(
      tx,
      MACHINE,
      {
        id,
        project: PROJECT,
        workflow: "ship",
        input: "go",
        participants,
        steps,
        started_by: { kind: "user" },
        handoff: planHandoff({
          instance: { id, project: PROJECT, steps },
          task: "build#1",
          step: "build",
          assignee: {
            role: "builder",
            participant: participants["builder"] as { agent: string },
            human: false,
            override: false,
          },
          cause: "start",
          session: null,
          received: "go",
          same: null,
          remote,
        }),
      },
      {},
    );
    assert.ok(created.ok, JSON.stringify(created));
    return { id, handed: created.value.handed };
  };
  const lines = (id: string) => read(id).lines;
  const count = (table: string) =>
    Number(db.prepare(`select count(*) as n from ${table}`).get()?.["n"]);
  const call = (id: string) =>
    db
      .prepare(
        "select state, fail_reason, delivery, receiver_session from agent_calls where call = ?",
      )
      .get(id);
  // 사람이나 이 기계의 agent가 여는 session.
  const openSession = (agent: string, workspace: Workspace | null = null) => {
    const opened = createSessionDirectory({
      graph: { state: (ref) => (ref.id === PROJECT ? "active" : "missing") },
      projects,
      apps,
      agents,
      names: createWorkspaceNameRules({ projects, apps, agents }),
      publish: () => {},
      sql: () => sql,
    }).open(tx, { agent, workspace }, { kind: "human" }, null);
    assert.ok(opened.ok);
    return opened.value.session;
  };
  return {
    self,
    db,
    sql,
    tx,
    router,
    directory,
    delivered,
    announced,
    cancelled,
    withdrawn,
    count,
    call,
    openSession,
    workflows,
    declarations,
    commands,
    inbox,
    start,
    lines,
    read,
  };
}

type Machine = Awaited<ReturnType<typeof machine>>;

function send(
  from: Machine,
  session: string,
  peer: string,
  address: RemoteAddress,
  dedup: string,
  reply: CallReply = "result",
) {
  const sent = from.router.sendRemote(from.tx, {
    session,
    dedup,
    peer: { machine: peer, computer: "peer" },
    address,
    reply,
    body: textBlocks("review the branch"),
    unattended: false,
    // agent가 다른 컴퓨터에 session을 여는 길은 spawn 하나다.
    ...("agent" in address && !("session" in address) ? { spawn: true } : {}),
  });
  assert.ok(sent.ok, JSON.stringify(sent));
  return sent.value.call;
}

// from의 outbox에서 to로 가는 mail을 모두 to에 적용하고 from에 ack를 적는다.
function carry(from: Machine, to: Machine, skipAllowed = false) {
  const mails = pendingMails(from.sql, to.self as never);
  for (const mail of mails) {
    const applied = to.router.applyMail(to.tx, {
      mail,
      origin: { machine: from.self, computer: "from" },
      skipAllowed,
      via: "link",
    });
    assert.ok(applied.ok, JSON.stringify(applied));
    const acked = from.router.mailSent(from.tx, {
      mail: mail.id,
      result: { kind: "acked", applied: applied.value },
    });
    assert.ok(acked.ok);
  }
  return mails;
}

// mail 입구(remote/mail-entry.ts의 applyFrom)처럼 건넨다: workflow step의 report는 workflows가, 그 밖은 Router가 받고, 적용하지
// 못한 mail은 본 것으로 적고(call이면 실패 mail을 낸다) ack한다.
async function deliver(
  from: Machine,
  to: Machine,
  mails = pendingMails(from.sql, to.self as never),
) {
  const results: Result<MailApplied>[] = [];
  for (const mail of mails) {
    const applied = await to.inbox.apply({
      mail,
      origin: from.self as Id<"mch">,
      via: "link",
    });
    results.push(applied);
    assert.ok(
      from.router.mailSent(from.tx, {
        mail: mail.id,
        result: {
          kind: "acked",
          applied: applied.ok
            ? applied.value
            : { delivery: null, reason: null, session: null },
        },
      }).ok,
    );
  }
  return results;
}

test("같은 mail id를 두 번 적용해도 session 하나, 받은 입력 하나, call 행 하나다", async () => {
  const a = await machine(A);
  const b = await machine(B);
  const sender = a.openSession("lophn_home");
  send(a, sender, B, { agent: "reviewer", workspace: { home: true } }, "t1");
  const [mail] = pendingMails(a.sql, B as never);
  assert.ok(mail !== undefined);
  const apply = (one: Mail) =>
    b.router.applyMail(b.tx, {
      mail: one,
      origin: { machine: A, computer: "laptop" },
      skipAllowed: false,
      via: "link",
    });
  const first = apply(mail);
  const second = apply(mail);
  assert.ok(first.ok && second.ok);
  assert.equal(first.value.delivery, "running");
  assert.deepStrictEqual(second.value, first.value);
  assert.equal(b.count("sessions"), 1);
  assert.equal(b.delivered.length, 1);
  assert.equal(b.count("agent_calls"), 1);
  // 받은 session은 그 기계의 mail이 연 것으로 남는다.
  assert.equal(
    b.db.prepare("select opened_by_machine from sessions").get()?.[
      "opened_by_machine"
    ],
    A,
  );
});

// 켤 때 queue는 받은 session 기록에서 되돌아온다. 다른 컴퓨터에서 받아 아직 가져가지 않은 call도 그 기록에 있어 닫지 않는다.
test("켤 때 정산은 다른 컴퓨터로 보낸 call도, 다른 컴퓨터에서 받아 가져가지 않은 call도 닫지 않는다", async () => {
  const a = await machine(A);
  const b = await machine(B);
  const sender = a.openSession("lophn_home");
  const call = send(
    a,
    sender,
    B,
    { agent: "reviewer", workspace: { home: true } },
    "t1",
  );
  carry(a, b);
  assert.equal(a.call(call)?.["delivery"], "running");

  const kept = a.router.failLostOnStart(a.tx, true);
  assert.ok(kept.ok);
  assert.equal(kept.value, 0);
  assert.equal(a.call(call)?.["state"], "accepted");

  const received = b.router.failLostOnStart(b.tx, true);
  assert.ok(received.ok);
  assert.equal(received.value, 0);
  assert.equal(b.call(call)?.["state"], "accepted");
  assert.deepStrictEqual(carry(b, a), []);
});

test("다른 컴퓨터의 call mail은 사람이 연 session을 주소로 써도 그 session에 입력을 넣지 못하고(not_found), 그 기계의 mail이 연 session에는 이어서 들어간다", async () => {
  const a = await machine(A);
  const b = await machine(B);
  const c = await machine(C);
  const person = b.openSession(REVIEWER);
  const sender = a.openSession("lophn_home");

  const intrude = send(a, sender, B, { session: person }, "t1");
  carry(a, b);
  assert.equal(b.delivered.length, 0);
  assert.equal(a.call(intrude)?.["fail_reason"], "not_found");

  send(a, sender, B, { agent: "reviewer", workspace: { home: true } }, "t2");
  carry(a, b);
  const opened = b.delivered[0]!.session;
  assert.notEqual(opened, person);
  assert.equal(b.count("sessions"), 2);

  const follow = send(a, sender, B, { session: opened }, "t3");
  carry(a, b);
  assert.equal(b.delivered.length, 2);
  assert.equal(b.delivered[1]!.session, opened);
  assert.equal(a.call(follow)?.["delivery"], "running");

  // 셋째 기계의 mail도 A의 mail이 연 session에 끼어들지 못한다.
  const other = c.openSession("lophn_home");
  const third = send(c, other, B, { session: opened }, "t4");
  carry(c, b);
  assert.equal(b.delivered.length, 2);
  assert.equal(c.call(third)?.["fail_reason"], "not_found");
});

// 셋째 기계가 다른 두 기계 사이의 call에 쓴 mail. id 모양은 schema가 검사한다.
function forged(
  kind: "reply" | "cancel" | "state",
  call: string,
  from: string,
  to: string,
  id: string,
): Mail {
  const common = {
    id: `mal_0${id.padStart(25, "0")}`,
    call,
    from: { machine: from, agent: "lophn_home", session: null, name: "x" },
    to_machine: to,
    seq: 1,
    sent_at: "2026-11-21T00:00:00.000Z",
    expires_at: "2026-11-28T00:00:00.000Z",
  };
  return kind === "reply"
    ? {
        kind,
        ...common,
        body: textBlocks("not yours"),
        outcome: { state: "done", reason: null },
        unattended: false,
      }
    : kind === "cancel"
      ? { kind, ...common }
      : { kind, ...common, delivery: "held", session: null };
}

function applyFrom(to: Machine, mail: Mail, origin: string) {
  return to.router.applyMail(to.tx, {
    mail,
    origin: { machine: origin, computer: "c" },
    skipAllowed: false,
    via: "link",
  });
}

test("셋째 기계의 reply·cancel·state는 다른 두 기계 사이의 call을 바꾸지 못하고, 보낸 기계나 받는 기계가 틀린 mail은 forbidden이다", async () => {
  const a = await machine(A);
  const b = await machine(B);
  const sender = a.openSession("lophn_home");
  const call = send(
    a,
    sender,
    B,
    { agent: "reviewer", workspace: { home: true } },
    "t1",
  );
  carry(a, b);
  const before = { a: { ...a.call(call) }, b: { ...b.call(call) } };
  let n = 0;
  for (const kind of ["reply", "cancel", "state"] as const) {
    assert.ok(applyFrom(b, forged(kind, call, C, B, String(++n)), C).ok);
    assert.ok(applyFrom(a, forged(kind, call, C, A, String(++n)), C).ok);
  }
  assert.deepStrictEqual({ ...a.call(call) }, before.a);
  assert.deepStrictEqual({ ...b.call(call) }, before.b);
  assert.equal(b.delivered.length, 1);
  assert.equal(a.delivered.length, 0);

  const claimed = applyFrom(b, forged("cancel", call, C, B, "90"), A);
  assert.ok(!claimed.ok && claimed.error.code === "forbidden");
  const elsewhere = applyFrom(b, forged("cancel", call, A, C, "91"), A);
  assert.ok(!elsewhere.ok && elsewhere.error.code === "forbidden");
});

// 권한 경계다. 다른 컴퓨터의 agent가 이 기계에 session을 여는 길은 spawn 하나다(이름 주소만 쓴 call mail은 받는 쪽도 거절한다).
test("a call mail from an agent that names an agent without spawn opens nothing on the receiving machine", async () => {
  const a = await machine(A);
  const b = await machine(B);
  const sender = a.openSession("lophn_home");
  const sent = a.router.sendRemote(a.tx, {
    session: sender,
    dedup: "named",
    peer: { machine: B, computer: "peer" },
    address: { agent: "reviewer", workspace: { home: true } },
    reply: "result",
    body: textBlocks("do it"),
    unattended: false,
  });
  assert.ok(sent.ok);
  const [mail] = pendingMails(a.sql, B as never);
  const applied = b.router.applyMail(b.tx, {
    mail: mail!,
    origin: { machine: A, computer: "from" },
    skipAllowed: false,
    via: "link",
  });
  assert.ok(!applied.ok && applied.error.code === "invalid_input");
  assert.equal(b.count("sessions"), 0);
  assert.equal(b.count("agent_calls"), 0);
});

test("팀원이 아닌 mail이 연 session은 어느 컴퓨터로도 새 call을 보내지 못하고, 받은 call에는 답한다", async () => {
  const a = await machine(A);
  const b = await machine(B);
  send(
    a,
    a.openSession("lophn_home"),
    B,
    {
      agent: "reviewer",
      workspace: { home: true },
    },
    "t1",
  );
  carry(a, b);
  const opened = b.delivered[0]!.session;
  const rows = b.count("agent_calls");
  const sendOn = (session: string, peer: string) =>
    b.router.sendRemote(b.tx, {
      session,
      dedup: `${session}${peer}`,
      peer: { machine: peer, computer: "peer" },
      address: { agent: "reviewer", workspace: { home: true } },
      reply: "none",
      body: textBlocks("pass it on"),
      unattended: false,
    });
  // 팀원이 아닌 mail이 연 session은 연 컴퓨터로도 새 call을 보내지 못한다(A와 B 사이를 오가며 session을 여는 고리). 받은 call의 답은
  // 보내기가 아니라 그대로 간다.
  const sent = sendOn(opened, C);
  assert.ok(!sent.ok && sent.error.code === "forbidden");
  assert.equal(b.count("mail_outbox"), 0);
  assert.equal(b.count("agent_calls"), rows);
  assert.ok(
    b.router.reply(
      b.tx,
      { session: opened as Id<"ses"> },
      {
        call: b.delivered[0]!.input.call!,
        body: textBlocks("done"),
        refs: [],
        auto: true,
      },
    ).ok,
  );
  assert.equal(pendingMails(b.sql, A as never)[0]?.kind, "reply");
});

test("mail이 연 session은 허락이 없으면 묻는 session이고 허락이 있으면 agent의 skip을 따른다", async () => {
  const a = await machine(A);
  const b = await machine(B);
  const sender = a.openSession("lophn_home");
  const to = { agent: "skipper", workspace: { home: true as const } };
  send(a, sender, B, to, "t1");
  carry(a, b, false);
  send(a, sender, B, to, "t2");
  carry(a, b, true);
  assert.deepStrictEqual(
    b.db
      .prepare("select permission_mode from sessions order by created_seq")
      .all()
      .map((row) => row["permission_mode"]),
    ["workspace", "full"],
  );
});

test("mail 본문은 글 block만, byte 상한과 block 수 상한 안에서 받는다", async () => {
  const a = await machine(A);
  send(
    a,
    a.openSession("lophn_home"),
    B,
    {
      agent: "reviewer",
      workspace: { home: true },
    },
    "t1",
  );
  const [mail] = pendingMails(a.sql, B as never);
  assert.ok(mail?.kind === "call");
  const withBody = (body: unknown) =>
    mailSchema.safeParse({ ...mail, body }).success;
  assert.ok(withBody(textBlocks("ok")));
  assert.ok(
    !withBody([{ type: "image", mimeType: "image/png", blob: "a".repeat(64) }]),
  );
  assert.ok(!withBody(textBlocks("a".repeat(64 * 1024 + 1))));
  assert.ok(!withBody(Array.from({ length: 65 }, () => textBlocks("a")[0])));
});

test("drain이 call mail을 읽은 뒤 취소해도 cancel mail이 가서 받는 기계가 call을 끝낸다", async () => {
  const a = await machine(A);
  const b = await machine(B);
  const sender = a.openSession("lophn_home");
  const call = send(
    a,
    sender,
    B,
    {
      agent: "reviewer",
      workspace: { home: true },
    },
    "t1",
  );
  const [read] = pendingMails(a.sql, B as never);
  assert.ok(read !== undefined);
  const cancelled = a.router.cancel(a.tx, { kind: "human" }, { call });
  assert.ok(cancelled.ok && cancelled.value.state === "cancelled");
  assert.deepStrictEqual(
    pendingMails(a.sql, B as never).map((mail) => mail.kind),
    ["cancel"],
  );
  // 끝난 행은 배달 중인 상태를 남기지 않는다.
  assert.equal(a.call(call)?.["delivery"], null);
  assert.ok(applyFrom(b, read, A).ok);
  carry(a, b);
  assert.equal(b.call(call)?.["state"], "cancelled");
});

test("폴더 길로 cancel이 call보다 먼저 닿으면 그 call은 돌지 않고, 셋째 기계의 cancel은 call을 막지 못한다", async () => {
  const a = await machine(A);
  const b = await machine(B);
  const sender = a.openSession("lophn_home");
  const to = { agent: "reviewer", workspace: { home: true as const } };
  const call = send(a, sender, B, to, "t1");
  const [first] = pendingMails(a.sql, B as never);
  assert.ok(first !== undefined);
  assert.ok(a.router.cancel(a.tx, { kind: "human" }, { call }).ok);
  const [cancel] = pendingMails(a.sql, B as never);
  assert.ok(cancel?.kind === "cancel");
  assert.ok(applyFrom(b, cancel, A).ok);
  const late = applyFrom(b, first, A);
  assert.deepStrictEqual(late.ok && late.value, {
    delivery: "failed",
    reason: "closed",
    session: null,
  });
  assert.equal(b.count("sessions"), 0);
  assert.equal(b.delivered.length, 0);

  const next = send(a, sender, B, to, "t2");
  const [mail] = pendingMails(a.sql, B as never).filter(
    (one) => one.call === next,
  );
  assert.ok(mail !== undefined);
  assert.ok(applyFrom(b, forged("cancel", next, C, B, "1"), C).ok);
  const ran = applyFrom(b, mail, A);
  assert.ok(ran.ok && ran.value.delivery === "running");
  assert.equal(b.delivered.length, 1);
});

// 받는 turn이 call을 가져간 뒤 끝나지 못한 것을 흉내 낸다: 받은 message와 도는 turn을 쓰고, 재시작처럼 turn을 interrupted로 닫는다.
// workflow면 받은 message가 다른 컴퓨터에서 온 workflow call(보낸 쪽 remote, call id, 답 칸 result, workflow 칸)이다.
function interruptAfterTake(
  m: Machine,
  session: string,
  call: string,
  workflow?: { instance: string; task: string },
) {
  const n = m.count("messages") + 1;
  const message = `msg_0${String(n).padStart(25, "0")}`;
  m.db
    .prepare(
      `insert into messages (id, session, from_kind, from_ref, call, reply, workflow_instance, workflow_task, body, created_seq, created_at, state_seq)
       values (?, ?, ?, ?, ?, 'result', ?, ?, ?, ?, 't', ?)`,
    )
    .run(
      message,
      session,
      workflow === undefined ? "agent" : "remote",
      workflow === undefined ? "x" : "{}",
      call,
      workflow?.instance ?? null,
      workflow?.task ?? null,
      "a".repeat(64),
      1000 + n,
      1000 + n,
    );
  m.db
    .prepare(
      `insert into turns (id, session, input_message, state, basis, started_at, limits, mode, state_seq)
       values (?, ?, ?, 'running', 'b', 't', '{}', 'attended', 1)`,
    )
    .run(`trn_0${String(n).padStart(25, "0")}`, session, message);
  const signals = {
    consumed: (tx: Tx, id: Id<"cal">) => m.router.markConsumed(tx, id),
    abandoned: (tx: Tx, input: Parameters<CallSignals["abandoned"]>[1]) =>
      m.router.abandoned(tx, input),
  };
  assert.ok(signals.consumed(m.tx, call as Id<"cal">).ok);
  const done = interruptRunningTurns(m.tx, undefined, "restarted", undefined, {
    signals,
    notify: true,
  });
  assert.ok(done.ok);
}

test("다른 컴퓨터에서 받은 result call을 가져간 turn이 재시작으로 끝나면 실패 mail이 가고 보낸 기계의 행이 failed로 닫혀 보낸 session이 알림을 받는다", async () => {
  const a = await machine(A);
  const b = await machine(B);
  const sender = a.openSession("lophn_home");
  const call = send(
    a,
    sender,
    B,
    {
      agent: "reviewer",
      workspace: { home: true },
    },
    "t1",
  );
  carry(a, b);
  interruptAfterTake(b, b.delivered[0]!.session, call);
  assert.equal(b.call(call)?.["fail_reason"], "lophn_restarted");
  const [failure] = carry(b, a);
  assert.deepStrictEqual(failure?.kind === "reply" && failure.outcome, {
    state: "failed",
    reason: "lophn_restarted",
  });
  assert.deepStrictEqual(
    { ...a.call(call) },
    {
      state: "failed",
      fail_reason: "lophn_restarted",
      delivery: null,
      // 받은 session은 spawn이 연 자리다.
      receiver_session: a.call(call)?.["receiver_session"],
    },
  );
  assert.equal(typeof a.call(call)?.["receiver_session"], "string");
  assert.equal(a.delivered.at(-1)?.session, sender);
  assert.equal(a.delivered.at(-1)?.input.outcome?.reason, "lophn_restarted");
  // 가져가 일하던 call이라 "가져가기 전에" 글이 아니다.
  assert.equal(
    blocksText(a.delivered.at(-1)!.input.body),
    TAKEN_RESTART_TEXTS.remote,
  );
});

test("한 컴퓨터 안의 result call도 가져간 turn이 재시작으로 끝나면 보낸 session에 lophn_restarted로 돌아가고, 답한 call은 그대로다", async () => {
  const a = await machine(A);
  const sender = a.openSession("lophn_home");
  // 결과가 돌아오는 call은 보낸 쪽이 받는 쪽의 부모일 때다.
  const child = a.directory.open(
    a.tx,
    { agent: REVIEWER, workspace: null },
    { kind: "agent", session: sender as Id<"ses"> },
    sender as Id<"ses">,
  );
  assert.ok(child.ok);
  const receiver = child.value.session;
  const local = (dedup: string) => {
    const routed = a.router.route(a.tx, {
      from: { kind: "agent", session: sender as Id<"ses"> },
      to: { session: receiver },
      reply: "result",
      body: textBlocks("review"),
      refs: [],
      reply_to: null,
      dedup,
      kind: "call",
      delivery: "next_turn",
      unattended: false,
    });
    assert.ok(routed.ok && routed.value.call !== null);
    return routed.value.call;
  };
  const open = local("t1");
  interruptAfterTake(a, receiver, open);
  assert.equal(a.call(open)?.["fail_reason"], "lophn_restarted");
  assert.equal(a.delivered.at(-1)?.session, sender);
  assert.equal(a.delivered.at(-1)?.input.outcome?.reason, "lophn_restarted");
  assert.equal(
    blocksText(a.delivered.at(-1)!.input.body),
    TAKEN_RESTART_TEXTS.local,
  );

  const answered = local("t2");
  assert.ok(
    a.router.reply(
      a.tx,
      { session: receiver },
      { call: answered, body: textBlocks("done"), refs: [], auto: true },
    ).ok,
  );
  const seen = a.delivered.length;
  interruptAfterTake(a, receiver, answered);
  assert.equal(a.call(answered)?.["state"], "done");
  assert.equal(a.delivered.length, seen);
});

test("받은 기계에서 답한 result call은 그 turn이 재시작으로 끝나도 실패 mail을 내지 않는다", async () => {
  const a = await machine(A);
  const b = await machine(B);
  const sender = a.openSession("lophn_home");
  const call = send(
    a,
    sender,
    B,
    {
      agent: "reviewer",
      workspace: { home: true },
    },
    "t1",
  );
  carry(a, b);
  const receiver = b.delivered[0]!.session;
  assert.ok(
    b.router.reply(
      b.tx,
      { session: receiver },
      { call, body: textBlocks("done"), refs: [], auto: true },
    ).ok,
  );
  interruptAfterTake(b, receiver, call);
  const mails = carry(b, a);
  assert.deepStrictEqual(
    mails.map((mail) => mail.kind === "reply" && mail.outcome?.state),
    ["done"],
  );
  assert.equal(a.call(call)?.["state"], "done");
  assert.equal(a.call(call)?.["delivery"], null);
});

test("이미 있는 call id로 온 call mail은 session을 열지 않고 failed(not_found)로 답한다", async () => {
  const a = await machine(A);
  const b = await machine(B);
  const c = await machine(C);
  const call = send(
    a,
    a.openSession("lophn_home"),
    B,
    {
      agent: "reviewer",
      workspace: { home: true },
    },
    "t1",
  );
  carry(a, b);
  send(
    c,
    c.openSession("lophn_home"),
    B,
    {
      agent: "reviewer",
      workspace: { home: true },
    },
    "t2",
  );
  const [mail] = pendingMails(c.sql, B as never);
  assert.ok(mail !== undefined);
  const reused = applyFrom(b, { ...mail, call }, C);
  assert.deepStrictEqual(reused.ok && reused.value, {
    delivery: "failed",
    reason: "not_found",
    session: null,
  });
  assert.equal(b.count("sessions"), 1);
});

// workflow 참가자: build는 windows 컴퓨터의 reviewer, review는 이 컴퓨터의 reviewer다.
const REMOTE_BUILD: Record<string, Participant> = {
  builder: { agent: "reviewer", workspace: { home: true }, on: "windows" },
  lead: { agent: "reviewer", workspace: { home: true } },
};

const linesOf = (m: Machine, id: string, kind: string) =>
  m.lines(id).filter((line) => line.kind === kind);

// 받은 기계에서 session이 그 workflow call을 가져가 일하고 결과를 낸다: `lophn result`가 다음 step을 적고 turn 끝에 마지막 글이 결과로 간다.
function finishStep(
  m: Machine,
  session: string,
  call: string,
  text: string,
  next?: string,
) {
  assert.ok(m.router.markConsumed(m.tx, call as Id<"cal">).ok);
  if (next !== undefined) {
    const noted = m.router.setResult(m.tx, { session }, { call, next: [next] });
    assert.ok(noted.ok, JSON.stringify(noted));
  }
  return m.router.reply(
    m.tx,
    { session: session as Id<"ses"> },
    { call: call as Id<"cal">, body: textBlocks(text), refs: [], auto: true },
  );
}

test("다른 컴퓨터로 넘긴 step은 그 컴퓨터의 workflow call이 되고, 받은 session의 결과만 시작한 컴퓨터에서 한 번 적용되어 다음 step을 넘긴다", async () => {
  const a = await machine(A);
  const b = await machine(B);
  const c = await machine(C);
  const { id, handed } = a.start(REMOTE_BUILD);
  assert.ok(handed?.outcome === "handed" && handed.receiver === null);
  await deliver(a, b);
  const [got] = b.delivered;
  assert.equal(got?.input.kind, "call");
  assert.equal(got.input.reply, "result");
  assert.deepStrictEqual(got.input.workflow, { instance: id, task: "build" });
  assert.equal(got.input.from.kind, "remote");
  assert.equal(a.read(id).remote_steps[0]?.delivery, "running");
  const call = got.input.call!;
  assert.ok(b.router.markConsumed(b.tx, call as Id<"cal">).ok);

  // 그 call을 받지 않은 session은 결과를 적지도 보내지도 못한다.
  const other = b.openSession("lophn_home");
  const stranger = b.router.setResult(
    b.tx,
    { session: other },
    { next: ["review"] },
  );
  assert.ok(!stranger.ok && stranger.error.code === "invalid_input");
  const notMine = b.router.reply(
    b.tx,
    { session: other as Id<"ses"> },
    { call: call as Id<"cal">, body: textBlocks("done"), refs: [], auto: true },
  );
  assert.ok(!notMine.ok && notMine.error.code === "forbidden");
  assert.equal(pendingMails(b.sql, A as never).length, 0);
  // 다른 컴퓨터의 workflow는 다음 step을 하나만 받는다.
  const two = b.router.setResult(
    b.tx,
    { session: got.session },
    { next: ["review", "land"] },
  );
  assert.ok(!two.ok && two.error.code === "invalid_input");

  const finished = finishStep(b, got.session, call, "built", "review");
  assert.ok(finished.ok, JSON.stringify(finished));
  const again = b.router.reply(
    b.tx,
    { session: got.session as Id<"ses"> },
    {
      call: call as Id<"cal">,
      body: textBlocks("again"),
      refs: [],
      auto: true,
    },
  );
  assert.ok(again.ok && again.value.closed);

  const mails = pendingMails(b.sql, A as never);
  assert.equal(mails.length, 1);
  assert.ok(mails[0]?.kind === "reply");
  assert.deepStrictEqual(mails[0].report, { next: "review", session: "new" });
  assert.deepStrictEqual(mails[0].outcome, { state: "done", reason: null });
  // 셋째 컴퓨터가 같은 결과를 흉내 내도 아무것도 바뀌지 않는다.
  const forged = {
    ...mails[0]!,
    id: `mal_0${"9".repeat(25)}`,
    from: { ...mails[0]!.from, machine: C },
  };
  await deliver(c, a, [forged]);
  assert.equal(linesOf(a, id, "report").length, 0);

  const [first] = await deliver(b, a, mails);
  assert.ok(first?.ok, JSON.stringify(first));
  await deliver(b, a, mails);
  const reports = linesOf(a, id, "report");
  assert.equal(reports.length, 1);
  assert.deepStrictEqual(reports[0]!.by, {
    kind: "remote",
    machine: B,
    computer: "windows",
    name: mails[0]!.from.name,
  });
  // 다음 step(review)은 이 컴퓨터의 session으로 넘어갔다.
  const handedLines = linesOf(a, id, "handed");
  assert.equal(handedLines.length, 2);
  assert.ok(
    handedLines[1]?.kind === "handed" &&
      handedLines[1].step === "review" &&
      handedLines[1].receiver !== null,
  );
  assert.equal(a.read(id).remote_steps[0]?.state, "done");
});

test("다른 컴퓨터로 넘긴 step이 결과 없이 끝나면(그 컴퓨터에서 취소, 이 컴퓨터에서 취소) 시작한 컴퓨터에 읽을 수 있는 줄이 남는다", async () => {
  const a = await machine(A);
  const b = await machine(B);
  const ending = async (end: (call: string, session: string) => void) => {
    const { id } = a.start(REMOTE_BUILD);
    await deliver(a, b);
    const got = b.delivered.at(-1)!;
    end(got.input.call!, got.session);
    await deliver(b, a);
    const lines = linesOf(a, id, "not_handed");
    assert.equal(lines.length, 1);
    return lines[0]?.kind === "not_handed" ? lines[0].message : "";
  };
  // 그 컴퓨터의 사람이 받은 step call을 취소했다.
  assert.match(
    await ending((call) => {
      assert.ok(b.router.cancel(b.tx, { kind: "human" }, { call }).ok);
    }),
    /closed on windows without a report/,
  );
  // 이 컴퓨터의 사람이 그 step call을 id로 취소했다.
  const { id } = a.start(REMOTE_BUILD);
  const [sent] = a.read(id).remote_steps;
  assert.ok(a.router.cancel(a.tx, { kind: "human" }, { call: sent!.call }).ok);
  const cancelled = linesOf(a, id, "not_handed");
  assert.ok(
    cancelled.length === 1 &&
      cancelled[0]?.kind === "not_handed" &&
      /cancelled on this computer/.test(cancelled[0].message),
  );
});

test("다른 컴퓨터가 가져간 step의 turn이 결과 없이 끝나면 실패 mail 하나가 가서 시작한 컴퓨터의 step이 닫히고, 결과로 닫힌 step은 mail이 더 없다", async () => {
  const a = await machine(A);
  const b = await machine(B);
  const { id } = a.start(REMOTE_BUILD);
  await deliver(a, b);
  const got = b.delivered.at(-1)!;
  const call = got.input.call!;
  interruptAfterTake(b, got.session, call, { instance: id, task: "build" });
  // 같은 turn을 다시 닫는 길(켤 때 정산이 또 돈다)은 둘째 mail을 내지 않는다.
  assert.ok(
    interruptRunningTurns(b.tx, undefined, "restarted", undefined, {
      signals: {
        consumed: (tx, one) => b.router.markConsumed(tx, one),
        abandoned: (tx, input) => b.router.abandoned(tx, input),
      },
      notify: true,
    }).ok,
  );
  const mails = pendingMails(b.sql, A as never);
  assert.equal(mails.length, 1);
  const [mail] = mails;
  assert.ok(mail?.kind === "reply");
  assert.deepStrictEqual(
    { outcome: mail.outcome, report: mail.report },
    {
      outcome: { state: "failed", reason: "lophn_restarted" },
      report: undefined,
    },
  );
  assert.equal(b.call(call)?.["state"], "failed");
  await deliver(b, a);
  const [line] = linesOf(a, id, "not_handed");
  assert.ok(line?.kind === "not_handed");
  assert.match(line.message, /restarted before the step was taken/);
  assert.equal(a.read(id).remote_steps[0]?.state, "failed");

  // 결과(next)로 닫힌 step은 그 뒤 turn이 끊겨도 mail이 더 없다.
  const second = a.start(REMOTE_BUILD);
  await deliver(a, b);
  const took = b.delivered.at(-1)!;
  assert.ok(
    finishStep(b, took.session, took.input.call!, "built", "review").ok,
  );
  await deliver(b, a);
  interruptAfterTake(b, took.session, took.input.call!, {
    instance: second.id,
    task: "build",
  });
  assert.equal(pendingMails(b.sql, A as never).length, 0);
});

test("다른 컴퓨터의 결과는 다음 step을 넘기지 못해도 report 줄과 not_handed 줄로 남는다", async () => {
  const a = await machine(A);
  const b = await machine(B);
  const { id } = a.start(REMOTE_BUILD);
  await deliver(a, b);
  const got = b.delivered[0]!;
  const reported = finishStep(b, got.session, got.input.call!, "built", "huge");
  assert.ok(reported.ok);
  const [applied] = await deliver(b, a);
  assert.ok(applied?.ok, JSON.stringify(applied));
  assert.equal(linesOf(a, id, "report").length, 1);
  const notHanded = linesOf(a, id, "not_handed");
  assert.ok(
    notHanded.length === 1 &&
      notHanded[0]?.kind === "not_handed" &&
      notHanded[0].step === "huge" &&
      /cannot go to another computer/.test(notHanded[0].message),
  );
  assert.equal(a.read(id).remote_steps[0]?.state, "done");
});

const LOCAL_BUILD: Record<string, Participant> = {
  builder: { agent: "reviewer", workspace: { home: true } },
  lead: { agent: "reviewer", workspace: { home: true } },
};

// router(call 행, `lophn result`) → turn-result(마지막 글) → workflows(task 끝내기, 다음 task 시작)를 한 번 잇는다. 마지막 걸음은 wiring이 알림을 받아 하는 일이다.
test("workflow step을 받은 session이 `lophn result --next` 뒤 turn을 끝내면 그 task가 끝나고 다음 task가 시작하며, 없는 step은 그 자리에서 거절되어 아무것도 더하지 않는다", async () => {
  const a = await machine(A);
  const { id } = a.start(LOCAL_BUILD);
  const got = a.delivered.at(-1)!;
  assert.deepStrictEqual(got.input.workflow, { instance: id, task: "build#1" });
  assert.deepStrictEqual(got.input.from, { kind: "program" });
  assert.equal(got.input.reply, "result");
  const call = got.input.call!;
  assert.ok(a.router.markConsumed(a.tx, call as Id<"cal">).ok);
  const tasksBefore = a.read(id).tasks.length;

  // 없는 step은 그 자리에서 invalid_input이고 아무 task도 더하지 않으며 call에도 아무것도 적지 않는다.
  const bad = a.router.setResult(
    a.tx,
    { session: got.session },
    { next: ["nope"] },
  );
  assert.ok(!bad.ok && bad.error.code === "invalid_input");
  assert.equal(a.read(id).tasks.length, tasksBefore);
  const meta = a.db
    .prepare("select result_meta from agent_calls where call = ?")
    .get(call);
  assert.equal(meta?.["result_meta"], null);

  // --session은 --next와 함께만 받는다.
  const lone = a.router.setResult(
    a.tx,
    { session: got.session },
    { session: "same" },
  );
  assert.ok(!lone.ok && lone.error.code === "invalid_input");
  const noted = a.router.setResult(
    a.tx,
    { session: got.session },
    { next: ["review"], refs: ["out.md"], session: "same" },
  );
  assert.ok(noted.ok, JSON.stringify(noted));
  assert.deepStrictEqual(noted.value.next, [
    { task: "review#1", step: "review", outcome: "started", waiting_for: [] },
  ]);
  // 아직 아무것도 시작하지 않았다: 결과는 turn이 끝날 때 나간다.
  assert.equal(a.read(id).tasks.length, tasksBefore);

  // turn이 끝나면 turn-result가 마지막 글을 그 call의 결과로 보낸다.
  const turnEnded = createTurnResult({
    turn: () =>
      Promise.resolve(
        ok({ session: got.session, input_message: "msg_1", unattended: true }),
      ),
    inputCallOf: () => Promise.resolve(ok(call)),
    taken: () =>
      Promise.resolve(
        ok(
          openResultCallsTakenBy(a, got.session as Id<"ses">).map((row) => ({
            call: row.call as string,
            ask: row.ask !== null,
            parent: null,
          })),
        ),
      ),
    waiting: () => Promise.resolve(ok(0)),
    queued: () => Promise.resolve(ok(false)),
    explicitAnswer: () => Promise.resolve(ok(false)),
    answer: () => Promise.resolve(ok("built it")),
    reply: (input) => {
      const sent = a.router.reply(
        a.tx,
        { session: input.session as Id<"ses"> },
        {
          call: input.call as Id<"cal">,
          body: textBlocks(input.text),
          refs: [],
          auto: true,
        },
      );
      return Promise.resolve(sent.ok ? ok(undefined) : sent);
    },
  });
  assert.ok(
    (await turnEnded({ turn: "trn_1", outcome: { kind: "completed" } })).ok,
  );
  const notice = a.announced.find(
    (one) => one.topic === WORKFLOW_CALL_SETTLED_TOPIC,
  )?.data as WorkflowCallSettledNotice;
  assert.ok(notice !== undefined);
  assert.deepStrictEqual(
    {
      task: notice.task,
      text: notice.text,
      next: notice.next,
      refs: notice.refs,
      choice: notice.choice,
      state: notice.state,
    },
    {
      task: "build#1",
      text: "built it",
      next: ["review"],
      refs: ["out.md"],
      choice: "same",
      state: "done",
    },
  );

  // workflows wiring이 알림을 받아 service.report를 부른다.
  const reported = await a.workflows.report(
    {
      instance: notice.instance,
      task: notice.task,
      text: notice.text,
      ...(notice.next === undefined ? {} : { next: notice.next }),
      ...(notice.choice === undefined ? {} : { session: notice.choice }),
      ...(notice.refs === undefined ? {} : { refs: notice.refs }),
    },
    { kind: "agent", session: got.session as Id<"ses"> },
  );
  assert.ok(reported.ok, JSON.stringify(reported));
  const tasks = a.read(id).tasks;
  assert.equal(tasks.find((t) => t.key === "build#1")?.state, "completed");
  assert.equal(tasks.find((t) => t.key === "review#1")?.state, "started");
  assert.equal(a.delivered.at(-1)!.input.workflow?.task, "review#1");
  // 같은 call은 다시 결과를 내지 않는다.
  assert.equal(a.call(call)?.["state"], "done");
});

// 올린 뒤나 다시 켠 뒤에도 쉬던 task를 맡은 session의 turn 끝 결과가 그 task를 끝낸다: 켤 때 정산이 닫은 call 행을 workflows가 다시 만든다.
test("켤 때 정산이 call 행을 닫아도 그 session이 아직 하는 task는 행을 다시 만들면 turn 끝 결과로 끝난다", async () => {
  const a = await machine(A);
  const { id } = a.start(LOCAL_BUILD);
  const got = a.delivered.at(-1)!;
  const old = got.input.call!;
  assert.ok(a.router.markConsumed(a.tx, old as Id<"cal">).ok);
  const recovered = a.router.failLostOnStart(a.tx, false);
  assert.ok(recovered.ok);
  assert.equal(a.call(old)?.["state"], "failed");

  const workflow = { instance: id as Id<"wfi">, task: "build#1" };
  const adopted = a.router.adoptWorkflowCall(a.tx, {
    session: got.session,
    workflow,
    unattended: true,
  });
  assert.ok(adopted.ok, JSON.stringify(adopted));
  assert.notEqual(adopted.value.call, old);
  const again = a.router.adoptWorkflowCall(a.tx, {
    session: got.session,
    workflow,
    unattended: true,
  });
  assert.ok(again.ok && again.value.call === adopted.value.call);

  a.announced.length = 0;
  const replied = a.router.reply(
    a.tx,
    { session: got.session as Id<"ses"> },
    {
      call: adopted.value.call as Id<"cal">,
      body: textBlocks("finished after the restart"),
      refs: [],
      auto: true,
    },
  );
  assert.ok(replied.ok, JSON.stringify(replied));
  const notice = a.announced.find(
    (one) => one.topic === WORKFLOW_CALL_SETTLED_TOPIC,
  )?.data as WorkflowCallSettledNotice;
  assert.deepStrictEqual(
    {
      instance: notice.instance,
      task: notice.task,
      state: notice.state,
      text: notice.text,
    },
    {
      instance: id,
      task: "build#1",
      state: "done",
      text: "finished after the restart",
    },
  );
  const reported = await a.workflows.report(
    {
      instance: notice.instance,
      task: notice.task,
      text: notice.text,
      next: ["end"],
    },
    { kind: "agent", session: got.session as Id<"ses"> },
  );
  assert.ok(reported.ok, JSON.stringify(reported));
  assert.equal(
    a.read(id).tasks.find((t) => t.key === "build#1")?.state,
    "completed",
  );
});

test("다른 컴퓨터가 next 없이 낸 결과는 중간 step이면 call은 닫혀도 task를 stall로 두어 사람이 본다", async () => {
  const a = await machine(A);
  const b = await machine(B);
  const { id } = a.start(REMOTE_BUILD);
  await deliver(a, b);
  const got = b.delivered[0]!;
  assert.ok(finishStep(b, got.session, got.input.call!, "built").ok);
  const [applied] = await deliver(b, a);
  assert.ok(applied?.ok, JSON.stringify(applied));
  assert.equal(linesOf(a, id, "step_stalled").length, 1);
  assert.equal(
    a.read(id).tasks.find((t) => t.key === "build#1")?.state,
    "interrupted",
  );
  assert.equal(a.read(id).remote_steps[0]?.state, "done");
  assert.equal(linesOf(a, id, "handed").length, 1);
});

test("명단에서 빠진 컴퓨터로 보낸 call과 step은 만료를 기다리지 않고 곧바로 읽을 수 있는 실패로 닫힌다", async () => {
  const a = await machine(A);
  const sender = a.openSession("lophn_home");
  const to = { agent: "reviewer", workspace: { home: true as const } };
  // 아직 닿지 않음(pending), 받았는지 모름(unknown), 대기 목록(held).
  const pending = send(a, sender, B, to, "t1");
  const unknown = send(a, sender, B, to, "t2");
  const held = send(a, sender, B, to, "t3");
  const mails = pendingMails(a.sql, B as never);
  const mailOf = (call: string) => mails.find((mail) => mail.call === call)!;
  assert.ok(
    a.router.mailSent(a.tx, {
      mail: mailOf(unknown).id,
      result: { kind: "unknown" },
    }).ok,
  );
  assert.ok(
    a.router.mailSent(a.tx, {
      mail: mailOf(held).id,
      result: {
        kind: "acked",
        applied: { delivery: "held", reason: null, session: null },
      },
    }).ok,
  );
  const { id } = a.start(REMOTE_BUILD);
  // 명단에 남은 컴퓨터로 보낸 call은 그대로다.
  const kept = send(a, sender, C, to, "t4");

  const swept = a.router.sweepMail(a.tx, [B]);
  assert.ok(swept.ok, JSON.stringify(swept));
  for (const call of [pending, unknown, held]) {
    assert.equal(a.call(call)?.["state"], "failed");
  }
  assert.equal(a.call(kept)?.["state"], "accepted");
  assert.equal(pendingMails(a.sql, B as never).length, 0);
  const told = a.delivered.filter((each) => each.session === sender);
  assert.equal(told.length, 3);
  for (const each of told) {
    assert.equal(blocksText(each.input.body), LEFT_ROSTER_TEXT);
  }
  const notHanded = linesOf(a, id, "not_handed");
  assert.ok(
    notHanded.length === 1 &&
      notHanded[0]?.kind === "not_handed" &&
      /no longer one of the person's computers/.test(notHanded[0].message),
  );
});

// 사람이 쓴 선언 글을 file 읽기가 낸 그대로 시작한다: 참가자의 on이 선언에서 instance와 목록까지 간다.
const DECLARATION = (on: string) => `kind: agent
participants:
  here: { agent: reviewer, workspace: { home: true } }
  there: { agent: reviewer, workspace: { home: true }, on: ${on} }
steps:
  one:
    by: here
    prompt: Start it.
    next: [two]
  two:
    by: there
    prompt: Finish it there.
    next: [end]
`;

test("선언 file의 on이 instance와 목록까지 가서 다음 step이 그 컴퓨터로 넘어가고, 모르는 컴퓨터는 unknown_computer다", async () => {
  const a = await machine(A);
  a.declarations.set("ship", DECLARATION("windows"));
  const listed = await a.workflows.list({ project: "shop" }, null);
  assert.ok(listed.ok);
  assert.deepStrictEqual(listed.value.workflows[0]?.participants?.["there"], {
    agent: "reviewer",
    workspace: { home: true },
    on: "windows",
  });
  const started = await a.workflows.start(
    { workflow: "shop/ship", text: "go" },
    { kind: "user" },
  );
  assert.ok(started.ok, JSON.stringify(started));
  const id = started.value.instance.id;
  assert.equal(
    (started.value.instance.participants["there"] as { on?: string }).on,
    "windows",
  );
  const here = a.delivered.at(-1)!;
  assert.equal(here.input.workflow?.task, "one#1");
  const reported = await a.workflows.report(
    { instance: id, task: "one", text: "half done", next: ["two"] },
    { kind: "agent", session: here.session as Id<"ses"> },
  );
  assert.ok(reported.ok, JSON.stringify(reported));
  const toTwo = reported.value.tasks[0];
  assert.ok(
    toTwo?.outcome === "handed" && toTwo.receiver === null,
    JSON.stringify(reported.value.tasks),
  );
  const [step] = a.read(id).remote_steps;
  assert.equal(step?.step, "two");
  assert.equal(step?.machine, B);
  const [mail] = pendingMails(a.sql, B as never);
  assert.ok(mail?.kind === "call" && mail.step?.name === "two");

  // 사람이 쓴 이름이 명단에 없으면 그 이유로 남는다.
  a.declarations.set("ship", DECLARATION("nowhere"));
  const again = await a.workflows.start(
    { workflow: "shop/ship", text: "go", step: "two" },
    { kind: "user" },
  );
  assert.ok(again.ok, JSON.stringify(again));
  assert.ok(
    again.value.handed?.outcome === "not_handed" &&
      again.value.handed.reason === "unknown_computer",
    JSON.stringify(again.value.handed),
  );
});

test("사람 참가자의 on은 틀린 선언이다", () => {
  const parsed = parseDeclaration({
    name: "ship",
    declaration: `kind: agent
participants:
  me: { kind: human, on: windows }
steps:
  one:
    by: me
    prompt: Do it.
`,
    flow: false,
    artifacts: { static: false, instance: false },
  });
  assert.ok(!parsed.ok && parsed.problem.reason === "invalid_declaration");
});

test("늦게 닿은 step은 대기 목록에 서고, 그 컴퓨터의 사람이 건너뛰면 시작한 컴퓨터에 읽을 수 있는 줄이 남는다", async () => {
  const a = await machine(A);
  const b = await machine(B);
  const { id } = a.start(REMOTE_BUILD);
  const [mail] = pendingMails(a.sql, B as never);
  assert.ok(mail !== undefined);
  await deliver(a, b, [{ ...mail, sent_at: "2026-11-20T23:00:00.000Z" }]);
  assert.equal(b.delivered.length, 0);
  assert.equal(a.read(id).remote_steps[0]?.delivery, "held");
  const skipped = b.router.decideHold(b.tx, {
    origin: A,
    mail: mail.id,
    decision: "skip",
    skipAllowed: false,
  });
  assert.ok(skipped.ok);
  await deliver(b, a);
  const notHanded = linesOf(a, id, "not_handed");
  assert.equal(notHanded.length, 1);
  assert.ok(
    notHanded[0]?.kind === "not_handed" &&
      notHanded[0].reason === "remote_failed" &&
      /chose not to run this step/.test(notHanded[0].message),
  );
  assert.equal(a.read(id).remote_steps[0]?.fail_reason, "skipped");
});

test("멈춘 instance는 아직 가져가지 않은 다른 컴퓨터의 step을 거둬 그 컴퓨터에서 돌지 않는다", async () => {
  const a = await machine(A);
  const b = await machine(B);
  const { id } = a.start(REMOTE_BUILD);
  // drain이 call mail을 이미 읽었다.
  const read = pendingMails(a.sql, B as never);
  const stopped = a.commands.apply.handle(
    a.tx,
    MACHINE,
    {
      instance: id,
      change: { kind: "stop" },
      by: { kind: "user" },
    },
    { state_seq: a.read(id).instance.state_seq },
  );
  assert.ok(stopped.ok, JSON.stringify(stopped));
  assert.deepStrictEqual(
    pendingMails(a.sql, B as never).map((mail) => mail.kind),
    ["cancel"],
  );
  const [step] = a.read(id).remote_steps;
  assert.equal(step?.state, "cancelled");
  // 거둔 step은 stopped 줄이 말한다. 따로 not_handed 줄을 남기지 않는다.
  assert.equal(linesOf(a, id, "not_handed").length, 0);
  assert.equal(step?.delivery, null);
  await deliver(a, b);
  await deliver(a, b, read);
  assert.equal(b.delivered.length, 0);
  assert.equal(b.count("sessions"), 0);
});

const lifecycleOf = (on: Machine, session: string) =>
  on.db.prepare("select lifecycle from sessions where id = ?").get(session)?.[
    "lifecycle"
  ];

test("다른 컴퓨터의 팀원이 보낸 mail은 연 기계에서 그 팀원의 자리로 팀 규칙을 거치고, 팀원은 셋째 컴퓨터로 보내지 못한다", async () => {
  const a = await machine(A);
  const b = await machine(B);
  const root = a.openSession(REVIEWER);
  const outsider = a.openSession(REVIEWER);
  const spawned = spawnOn(a, root, B, "s1");
  assert.ok(spawned.ok && spawned.value.session !== null);
  const member = spawned.value.session;
  carry(a, b);
  const toA = (address: RemoteAddress, dedup: string, peer = A) =>
    b.router.sendRemote(b.tx, {
      session: member,
      dedup,
      peer: { machine: peer, computer: "laptop" },
      address,
      reply: "result",
      body: textBlocks("a question"),
      unattended: false,
    });
  const third = toA({ session: root }, "third", C);
  assert.ok(!third.ok && third.error.code === "forbidden");

  // 승인 ask는 연 기계의 부모에게 가고 부모의 결정이 돌아와 팀원의 queue가 아니라 짝으로 닫힌다.
  const asked = b.router.route(b.tx, {
    from: { kind: "agent", session: member as Id<"ses"> },
    to: { session: root },
    reply: "result",
    body: textBlocks("may I run the build?"),
    refs: [],
    reply_to: null,
    dedup: null,
    kind: "call",
    delivery: "next_turn",
    unattended: false,
    ask: "approval",
  });
  assert.ok(asked.ok && asked.value.call !== null, JSON.stringify(asked));
  carry(b, a);
  assert.equal(a.delivered.at(-1)?.session, root);
  const answer = (decision?: "allow") =>
    a.router.reply(
      a.tx,
      { session: root as Id<"ses"> },
      {
        call: asked.value.call! as Id<"cal">,
        body: textBlocks("go ahead"),
        refs: [],
        ...(decision === undefined ? {} : { decision }),
      },
    );
  const bare = answer();
  assert.ok(!bare.ok && bare.error.code === "invalid_input");
  assert.ok(answer("allow").ok);
  const heard = b.delivered.length;
  carry(a, b);
  assert.equal(b.call(asked.value.call!)?.["state"], "done");
  assert.equal(b.delivered.length, heard);
  const decided = (call: string) =>
    (
      b.announced.findLast(
        (each) =>
          each.topic === ASK_ANSWERED_TOPIC &&
          (each.data as { call: string }).call === call,
      )?.data as { decision: string | null } | undefined
    )?.decision;
  assert.equal(decided(asked.value.call!), "allow");
  // 거절도 그대로 그 컴퓨터의 짝에 닿는다.
  const again = b.router.route(b.tx, {
    from: { kind: "agent", session: member as Id<"ses"> },
    to: { session: root },
    reply: "result",
    body: textBlocks("may I push?"),
    refs: [],
    reply_to: null,
    dedup: null,
    kind: "call",
    delivery: "next_turn",
    unattended: false,
    ask: "approval",
  });
  assert.ok(again.ok && again.value.call !== null);
  carry(b, a);
  assert.ok(
    a.router.reply(
      a.tx,
      { session: root as Id<"ses"> },
      {
        call: again.value.call as Id<"cal">,
        body: textBlocks("no"),
        refs: [],
        decision: "reject",
      },
    ).ok,
  );
  carry(a, b);
  assert.equal(decided(again.value.call!), "reject");

  // 부모에게는 닿고, 팀 밖 session은 연 기계가 거절한다(받는 기계는 모른다).
  assert.ok(toA({ session: root }, "up").ok);
  assert.ok(toA({ session: outsider }, "out").ok);
  const [up, out] = pendingMails(b.sql, A as never);
  const apply = (mail: Mail) =>
    a.router.applyMail(a.tx, {
      mail,
      origin: { machine: B, computer: "windows" },
      skipAllowed: false,
      via: "link",
    });
  const reached = apply(up!);
  assert.ok(reached.ok && reached.value.delivery === "running");
  assert.equal(a.delivered.at(-1)?.session, root);
  const refused = apply(out!);
  assert.ok(!refused.ok && refused.error.code === "forbidden");
  assert.ok(!a.delivered.some((each) => each.session === outsider));
});

test("팀원의 spawn call이 그 컴퓨터에서 돌기 전에 실패하면 자리가 끝나고, 받은 turn이 답 없이 끝난 실패로는 끝나지 않는다", async () => {
  const a = await machine(A);
  const b = await machine(B);
  const root = a.openSession(REVIEWER);
  const refused = spawnOn(a, root, B, "s1");
  assert.ok(refused.ok && refused.value.session !== null);
  const [mail] = pendingMails(a.sql, B as never);
  assert.ok(
    a.router.mailSent(a.tx, {
      mail: mail!.id,
      result: {
        kind: "acked",
        applied: { delivery: "failed", reason: "not_found", session: null },
      },
    }).ok,
  );
  assert.equal(lifecycleOf(a, refused.value.session), "archived");

  const running = spawnOn(a, root, B, "s2");
  assert.ok(running.ok && running.value.session !== null);
  const member = running.value.session;
  carry(a, b);
  assert.ok(
    b.router.abandoned(b.tx, {
      call: running.value.call,
      session: member,
      ended: "failed",
      notify: true,
    }).ok,
  );
  carry(b, a);
  assert.deepStrictEqual(
    { ...a.call(running.value.call) },
    {
      state: "failed",
      fail_reason: "receiver_ended",
      delivery: null,
      receiver_session: member,
    },
  );
  assert.equal(lifecycleOf(a, member), "open");
});

test("연 기계에서 팀원의 자리는 그 컴퓨터에 닿지 않아도 닫히고, 닿으면 그 컴퓨터의 session도 닫히며, 그 컴퓨터에서 닫힌 session은 연 기계의 자리를 닫는다", async () => {
  const a = await machine(A);
  const b = await machine(B);
  const root = a.openSession(REVIEWER);
  const spawn = (dedup: string) => {
    const sent = spawnOn(a, root, B, dedup);
    assert.ok(sent.ok && sent.value.session !== null);
    return { member: sent.value.session, call: sent.value.call };
  };

  // 그 컴퓨터가 꺼져 있다: spawn mail이 아직 나가지 않았다.
  const off = spawn("s1");
  const closed = a.directory.archive(a.tx, off.member as Id<"ses">);
  assert.ok(closed.ok && closed.value);
  assert.equal(lifecycleOf(a, off.member), "archived");
  assert.equal(a.call(off.call)?.["fail_reason"], "receiver_ended");
  assert.ok(a.delivered.some((each) => each.session === root));
  const left = pendingMails(a.sql, B as never);
  assert.ok(
    left.length === 1 && left[0]?.kind === "cancel" && left[0].end === true,
  );
  const sessions = b.count("sessions");
  carry(a, b);
  assert.equal(b.count("sessions"), sessions);

  // 닿은 팀원의 자리를 닫으면 그 컴퓨터의 session도 닫힌다.
  const on = spawn("s2");
  carry(a, b);
  assert.ok(a.directory.archive(a.tx, on.member as Id<"ses">).ok);
  carry(a, b);
  assert.equal(lifecycleOf(b, on.member), "archived");

  // 그 컴퓨터에서 닫힌 팀원은 연 기계의 자리를 닫는다.
  const there = spawn("s3");
  carry(a, b);
  assert.ok(b.directory.archive(b.tx, there.member as Id<"ses">).ok);
  carry(b, a);
  assert.equal(lifecycleOf(a, there.member), "archived");
  assert.equal(a.call(there.call)?.["fail_reason"], "receiver_ended");
});

test("명단에서 빠진 컴퓨터에서 도는 팀원의 자리는 spawn call이 끝났어도 쓸기에서 닫히고 부모가 한 번 듣는다", async () => {
  const a = await machine(A);
  const b = await machine(B);
  const root = a.openSession(REVIEWER);
  const spawned = spawnOn(a, root, B, "s1");
  assert.ok(spawned.ok && spawned.value.session !== null);
  const member = spawned.value.session;
  carry(a, b);
  assert.ok(
    b.router.reply(
      b.tx,
      { session: member as Id<"ses"> },
      {
        call: spawned.value.call as Id<"cal">,
        body: textBlocks("built"),
        refs: [],
        auto: true,
      },
    ).ok,
  );
  carry(b, a);
  assert.equal(a.call(spawned.value.call)?.["state"], "done");
  const heard = a.delivered.length;
  const swept = a.router.sweepMail(a.tx, [B]);
  assert.ok(swept.ok, JSON.stringify(swept));
  assert.equal(lifecycleOf(a, member), "archived");
  const told = a.delivered.slice(heard).filter((each) => each.session === root);
  assert.equal(told.length, 1);
  assert.equal(blocksText(told[0]!.input.body), LEFT_ROSTER_TEXT);
  assert.equal(pendingMails(a.sql, B as never).length, 0);
});

// 사람의 ledger에는 agent_calls와 messages에 지난 call과 대화가 있다. 다시 짠 표에 옛 행이 칸마다 그대로 옮겨지고, 새 칸은 null이며,
// index·trigger와 messages의 FK 자식(checkpoints)이 그대로여야 한다.
// `spawn --on`: 보낸 기계가 팀원의 자리를 열고 그 id를 실은 call mail을 낸다.
function spawnOn(from: Machine, parent: string, peer: string, dedup: string) {
  return from.router.sendRemote(from.tx, {
    session: parent,
    dedup,
    peer: { machine: peer, computer: "windows" },
    address: { agent: "reviewer", workspace: { home: true } },
    reply: "result",
    body: textBlocks("build it there"),
    unattended: false,
    spawn: true,
  });
}

test("다른 컴퓨터에 연 팀원은 이 컴퓨터의 팀 상한과 깊이에 세이고, 받는 기계는 같은 id의 session을 그 부모의 팀원으로 연다", async () => {
  const a = await machine(A);
  const b = await machine(B);
  const root = a.openSession(REVIEWER);
  const first = spawnOn(a, root, B, "s1");
  assert.ok(first.ok && first.value.session !== null, JSON.stringify(first));
  const member = first.value.session;
  assert.deepStrictEqual(
    {
      ...a.db
        .prepare("select spawned_by, runs_on from sessions where id = ?")
        .get(member),
    },
    { spawned_by: root, runs_on: B },
  );
  carry(a, b);
  assert.deepStrictEqual(
    {
      ...b.db
        .prepare(
          "select spawned_by, opened_by_machine, runs_on from sessions where id = ?",
        )
        .get(member),
    },
    { spawned_by: root, opened_by_machine: A, runs_on: null },
  );
  assert.equal(b.delivered.at(-1)?.session, member);

  // 이 컴퓨터의 자식 하나와 다른 컴퓨터의 팀원 여섯을 더하면 상한(8)이고, 아홉째는 어느 쪽이든 conflict다.
  const local = a.router.route(a.tx, {
    from: { kind: "agent", session: root as Id<"ses"> },
    to: { agent: "reviewer" },
    reply: "result",
    body: textBlocks("help"),
    refs: [],
    reply_to: null,
    dedup: "local",
    kind: "call",
    delivery: "next_turn",
    unattended: false,
    spawn: true,
  });
  assert.ok(local.ok && local.value.session !== null);
  for (let n = 2; n <= 7; n++) assert.ok(spawnOn(a, root, B, `s${n}`).ok);
  const full = spawnOn(a, root, B, "s8");
  assert.ok(!full.ok && full.error.code === "conflict");
  assert.equal(
    a.count("sessions"),
    9,
    "a refused member leaves no session row",
  );
  // spawn call이 끝나도 자리가 열려 있는 동안은 한 자리다. 자리를 보관하면 자리가 빈다.
  assert.ok(
    b.router.reply(
      b.tx,
      { session: member as Id<"ses"> },
      {
        call: first.value.call as Id<"cal">,
        body: textBlocks("built"),
        refs: [],
        auto: true,
      },
    ).ok,
  );
  carry(b, a);
  assert.equal(a.call(first.value.call)?.["state"], "done");
  const stillFull = spawnOn(a, root, B, "s9");
  assert.ok(!stillFull.ok && stillFull.error.code === "conflict");
  assert.ok(a.directory.archive(a.tx, member as Id<"ses">).ok);
  assert.ok(spawnOn(a, root, B, "s10").ok);

  // 깊이: root(0) 밑 자식(1)이 연 팀원은 깊이 2라 되고, 팀원은 이 컴퓨터에 자식을 두지 못하는 잎이다.
  const other = await machine(A);
  const top = other.openSession(REVIEWER);
  const child = other.router.route(other.tx, {
    from: { kind: "agent", session: top as Id<"ses"> },
    to: { agent: "reviewer" },
    reply: "result",
    body: textBlocks("help"),
    refs: [],
    reply_to: null,
    dedup: "child",
    kind: "call",
    delivery: "next_turn",
    unattended: false,
    spawn: true,
  });
  assert.ok(child.ok && child.value.session !== null);
  const deep = spawnOn(other, child.value.session, B, "deep");
  assert.ok(deep.ok && deep.value.session !== null);
  const deeper = spawnOn(other, deep.value.session, B, "deeper");
  assert.ok(!deeper.ok);
});

test("늦게 닿은 spawn mail은 그 컴퓨터의 대기 목록에 서고 연 기계의 자리는 held이며, 사람이 시작하면 running, 건너뛰면 자리가 닫힌다", async () => {
  const a = await machine(A);
  const b = await machine(B);
  const root = a.openSession(REVIEWER);
  const late = async (dedup: string) => {
    const sent = spawnOn(a, root, B, dedup);
    assert.ok(sent.ok && sent.value.session !== null);
    const [mail] = pendingMails(a.sql, B as never);
    assert.ok(mail !== undefined);
    await deliver(a, b, [{ ...mail, sent_at: "2026-11-20T23:00:00.000Z" }]);
    assert.equal(
      memberDeliveryOf(a, sent.value.session as Id<"ses">)?.state,
      "held",
    );
    assert.equal(lifecycleOf(b, sent.value.session), undefined);
    return { mail: mail.id, member: sent.value.session };
  };
  const decide = (mail: string, decision: "run_now" | "skip") =>
    b.router.decideHold(b.tx, {
      origin: A,
      mail,
      decision,
      skipAllowed: false,
    });

  const started = await late("s1");
  assert.ok(decide(started.mail, "run_now").ok);
  await deliver(b, a);
  assert.equal(lifecycleOf(b, started.member), "open");
  assert.equal(lifecycleOf(a, started.member), "open");
  assert.equal(
    memberDeliveryOf(a, started.member as Id<"ses">)?.state,
    "running",
  );

  const skipped = await late("s2");
  assert.ok(decide(skipped.mail, "skip").ok);
  await deliver(b, a);
  assert.equal(lifecycleOf(a, skipped.member), "archived");
});

test("받는 기계는 명단 밖 컴퓨터의 spawn mail과 이미 있는 session id로 여는 spawn mail로 session을 열지 않는다", async () => {
  const a = await machine(A);
  const b = await machine(B);
  const root = a.openSession(REVIEWER);
  assert.ok(spawnOn(a, root, B, "s1").ok);
  const [mail] = pendingMails(a.sql, B as never);
  assert.ok(mail?.kind === "call" && mail.spawn !== undefined);
  const before = b.count("sessions");
  const D = "mch_0ddddddddddddddddddddddddd";
  const stranger = await b.inbox.apply({
    mail: { ...mail, from: { ...mail.from, machine: D } },
    origin: D as Id<"mch">,
    via: "link",
  });
  assert.ok(!stranger.ok && stranger.error.code === "forbidden");
  assert.equal(b.count("sessions"), before);

  const taken = b.openSession(REVIEWER);
  const reused = applyFrom(
    b,
    {
      ...mail,
      id: `mal_0${"7".repeat(25)}`,
      call: `cal_0${"7".repeat(25)}`,
      spawn: { session: taken },
    },
    A,
  );
  assert.ok(
    reused.ok && reused.value.delivery === "failed",
    JSON.stringify(reused),
  );
  assert.equal(b.count("sessions"), before + 1);
});

// 이 기계 agent의 call(route 입력). ask와 spawn은 extra로 준다.
function routeCall(
  m: Machine,
  from: string,
  to: Record<string, unknown>,
  extra: Record<string, unknown> = {},
) {
  return m.router.route(m.tx, {
    from: { kind: "agent", session: from as Id<"ses"> },
    to: to as never,
    reply: "result",
    body: textBlocks("please"),
    refs: [],
    reply_to: null,
    dedup: null,
    kind: "call",
    delivery: "next_turn",
    unattended: false,
    ...extra,
  });
}

// A의 새 root 밑에 B에서 도는 팀원을 열고 spawn mail을 B에 건넨다.
function memberOnB(a: Machine, b: Machine, dedup = "s1") {
  const root = a.openSession(REVIEWER);
  const spawned = spawnOn(a, root, B, dedup);
  assert.ok(spawned.ok && spawned.value.session !== null);
  carry(a, b);
  return { root, member: spawned.value.session, call: spawned.value.call };
}

// 만료(7일)가 지난 때. 그동안 나가지 못한 mail은 쓸기에서 사라진다.
const weekLater = (m: Machine) =>
  ({ ...m.tx, now: () => "2026-12-01T00:00:00.000Z" }) as Tx;

test("닫힌 팀원 자리는 팀원이 아니다: 부모의 call은 closed로 실패하고, 닫는 mail을 잃은 그 컴퓨터의 session이 보낸 mail은 거절되며 그 session을 닫는 mail이 다시 간다", async () => {
  const a = await machine(A);
  const b = await machine(B);
  const { root, member } = memberOnB(a, b);
  assert.ok(a.directory.archive(a.tx, member as Id<"ses">).ok);
  // 그 컴퓨터가 7일 넘게 꺼져 있어 cancel(`end`)이 만료로 사라졌다.
  assert.ok(a.router.sweepMail(weekLater(a), []).ok);
  assert.equal(pendingMails(a.sql, B as never).length, 0);

  const sent = routeCall(a, root, { session: member });
  assert.ok(!sent.ok && sent.error.code === "conflict", JSON.stringify(sent));
  assert.equal(pendingMails(a.sql, B as never).length, 0);

  // 그 컴퓨터의 session은 아직 열려 있고 부모에게 보낸다. 연 기계는 팀원으로 받지 않는다.
  assert.equal(lifecycleOf(b, member), "open");
  const up = routeCall(b, member, { session: root });
  assert.ok(up.ok && up.value.call !== null);
  const heard = a.delivered.length;
  carry(b, a);
  assert.equal(a.delivered.length, heard);
  assert.equal(b.call(up.value.call)?.["fail_reason"], "closed");
  carry(a, b);
  assert.equal(lifecycleOf(b, member), "archived");
});

test("그 컴퓨터에서 닫힌 팀원의 끝남 알림을 잃어도, 자리로 보낸 call이 그 컴퓨터에서 closed나 not_found로 실패하면 자리가 닫힌다", async () => {
  const a = await machine(A);
  const b = await machine(B);
  const closed = memberOnB(a, b, "s1");
  assert.ok(b.directory.archive(b.tx, closed.member as Id<"ses">).ok);
  // 연 기계가 7일 넘게 꺼져 있어 state(`ended`)와 spawn call의 실패 mail이 만료로 사라졌다.
  assert.ok(b.router.sweepMail(weekLater(b), []).ok);
  assert.equal(pendingMails(b.sql, A as never).length, 0);
  const sent = routeCall(a, closed.root, { session: closed.member });
  assert.ok(sent.ok && sent.value.state === "accepted");
  carry(a, b);
  assert.equal(a.call(sent.value.call!)?.["fail_reason"], "closed");
  assert.equal(lifecycleOf(a, closed.member), "archived");

  // 그 컴퓨터에서 지워졌다.
  const gone = memberOnB(a, b, "s2");
  const asked = routeCall(a, gone.root, { session: gone.member });
  assert.ok(asked.ok && asked.value.call !== null);
  const [mail] = pendingMails(a.sql, B as never);
  assert.ok(
    a.router.mailSent(a.tx, {
      mail: mail!.id,
      result: {
        kind: "acked",
        applied: { delivery: "failed", reason: "not_found", session: null },
      },
    }).ok,
  );
  assert.equal(lifecycleOf(a, gone.member), "archived");
});

test("팀원을 연 session이 끝나면 그 밑에 다른 컴퓨터에 연 팀원도 끝나 자리가 비고 그 컴퓨터의 session도 닫힌다", async () => {
  const a = await machine(A);
  const b = await machine(B);
  const top = a.openSession(REVIEWER);
  const child = routeCall(a, top, { agent: "reviewer" }, { spawn: true });
  assert.ok(child.ok && child.value.session !== null);
  const spawned = spawnOn(a, child.value.session, B, "s1");
  assert.ok(spawned.ok && spawned.value.session !== null);
  const member = spawned.value.session;
  carry(a, b);
  assert.ok(a.directory.archive(a.tx, child.value.session as Id<"ses">).ok);
  assert.equal(lifecycleOf(a, member), "archived");
  carry(a, b);
  assert.equal(lifecycleOf(b, member), "archived");
});

test("팀원의 자리가 어느 쪽에서 끝나든 그 팀원의 열린 ask가 두 컴퓨터에서 닫히고 기다리던 짝은 거절로 풀린다", async () => {
  const a = await machine(A);
  const b = await machine(B);
  const ended = (m: Machine, call: string) =>
    m.announced.some(
      (each) =>
        each.topic === ASK_ENDED_TOPIC &&
        (each.data as { call: string }).call === call,
    );
  const askUp = (team: { root: string; member: string }) => {
    const asked = routeCall(
      b,
      team.member,
      { session: team.root },
      { ask: "approval" },
    );
    assert.ok(asked.ok && asked.value.call !== null);
    carry(b, a);
    assert.equal(a.call(asked.value.call)?.["state"], "accepted");
    return asked.value.call;
  };

  // 연 기계가 끝낸다.
  const here = memberOnB(a, b, "s1");
  const first = askUp(here);
  assert.ok(a.directory.archive(a.tx, here.member as Id<"ses">).ok);
  assert.equal(a.call(first)?.["state"], "cancelled");
  carry(a, b);
  assert.equal(lifecycleOf(b, here.member), "archived");
  assert.notEqual(b.call(first)?.["state"], "accepted");
  assert.ok(ended(b, first));

  // 도는 컴퓨터가 끝낸다.
  const there = memberOnB(a, b, "s2");
  const second = askUp(there);
  assert.ok(b.directory.archive(b.tx, there.member as Id<"ses">).ok);
  assert.equal(b.call(second)?.["state"], "cancelled");
  assert.ok(ended(b, second));
  carry(b, a);
  assert.equal(a.call(second)?.["state"], "cancelled");
  assert.equal(lifecycleOf(a, there.member), "archived");
});

test("연 기계가 다시 켜져도 부모가 가져간 다른 컴퓨터 팀원의 ask는 열려 있고, 팀원의 컴퓨터가 다시 켜지면 그 ask가 두 컴퓨터에서 닫힌다", async () => {
  const a = await machine(A);
  const b = await machine(B);
  const { root, member } = memberOnB(a, b);
  const asked = routeCall(b, member, { session: root }, { ask: "approval" });
  assert.ok(asked.ok && asked.value.call !== null);
  const call = asked.value.call;
  carry(b, a);
  assert.ok(a.router.markConsumed(a.tx, call as Id<"cal">).ok);
  assert.ok(a.router.failLostOnStart(a.tx, true).ok);
  assert.equal(a.call(call)?.["state"], "accepted");
  assert.equal(pendingMails(a.sql, B as never).length, 0);

  assert.ok(b.router.failLostOnStart(b.tx, true).ok);
  assert.equal(b.call(call)?.["fail_reason"], "lophn_restarted");
  carry(b, a);
  assert.equal(a.call(call)?.["state"], "cancelled");
});

test("다른 컴퓨터에 연 팀원의 id로 --on 보낸 call은 그 자리로 보내는 call이라 팀 규칙과 자리의 열림을 거친다", async () => {
  const a = await machine(A);
  const b = await machine(B);
  const { root, member } = memberOnB(a, b);
  // 다른 팀의 팀원은 팀 규칙(부모, 형제, 자기 밑)에 막힌다.
  const otherTeam = routeCall(
    a,
    a.openSession(REVIEWER),
    { agent: "reviewer" },
    { spawn: true },
  );
  assert.ok(otherTeam.ok && otherTeam.value.session !== null);
  const direct = (session: string, dedup: string) =>
    a.router.sendRemote(a.tx, {
      session,
      dedup,
      peer: { machine: B, computer: "windows" },
      address: { session: member },
      reply: "result",
      body: textBlocks("do this too"),
      unattended: false,
    });
  const out = direct(otherTeam.value.session, "o1");
  assert.ok(!out.ok && out.error.code === "forbidden", JSON.stringify(out));
  assert.equal(pendingMails(a.sql, B as never).length, 0);
  // 부모의 call은 자리로 보낸 call이라 자리가 끝나면 같이 닫힌다.
  const sent = direct(root, "r1");
  assert.ok(sent.ok && sent.value.state === "accepted");
  assert.equal(a.call(sent.value.call)?.["receiver_session"], member);
  assert.ok(a.directory.archive(a.tx, member as Id<"ses">).ok);
  assert.equal(a.call(sent.value.call)?.["fail_reason"], "receiver_ended");
  const after = direct(root, "r2");
  assert.ok(
    !after.ok && after.error.code === "conflict",
    JSON.stringify(after),
  );
});

test("팀원의 정체는 그 팀원이 도는 기계가 보낸 mail에만 붙는다: 셋째 기계가 팀원 id를 대도, 그 기계가 이 기계의 다른 session id를 대도 팀원이 아니다", async () => {
  const a = await machine(A);
  const b = await machine(B);
  const c = await machine(C);
  const { root, member } = memberOnB(a, b);
  const outsider = a.openSession(REVIEWER);
  const claim = (m: Machine, as: string, dedup: string) => {
    const mine = m.openSession(REVIEWER);
    assert.ok(
      m.router.sendRemote(m.tx, {
        session: mine,
        dedup,
        peer: { machine: A, computer: "laptop" },
        address: { session: root },
        reply: "result",
        body: textBlocks("let me in"),
        unattended: false,
      }).ok,
    );
    const [mail] = pendingMails(m.sql, A as never).slice(-1);
    return applyFrom(
      a,
      { ...mail!, from: { ...mail!.from, session: as } } as Mail,
      m.self,
    );
  };
  const heard = a.delivered.length;
  for (const applied of [claim(c, member, "c1"), claim(b, outsider, "b1")]) {
    assert.ok(
      applied.ok && applied.value.delivery === "failed",
      JSON.stringify(applied),
    );
  }
  assert.equal(a.delivered.length, heard);

  // 셋째 기계의 state(`ended`)는 자리를 닫지 못한다.
  const spawn = a.db
    .prepare("select call from agent_calls where remote_session = ?")
    .get(member)?.["call"];
  const forgedEnd = {
    ...forged("state", String(spawn), C, A, "77"),
    delivery: "ended",
    session: member,
  } as Mail;
  assert.ok(applyFrom(a, forgedEnd, C).ok);
  assert.equal(lifecycleOf(a, member), "open");
});

test("팀원은 잎이다: 그 컴퓨터에도 다른 컴퓨터에도 팀원을 열지 못하고, 팀원이 아닌 mail이 연 session도 다른 컴퓨터에 팀원을 열지 못한다", async () => {
  const a = await machine(A);
  const b = await machine(B);
  const { member } = memberOnB(a, b);
  const local = routeCall(b, member, { agent: "reviewer" }, { spawn: true });
  assert.ok(!local.ok && local.error.code === "conflict");
  for (const [peer, dedup] of [
    [A, "m-a"],
    [C, "m-c"],
  ] as const) {
    const remote = spawnOn(b, member, peer, dedup);
    assert.ok(!remote.ok && remote.error.code === "forbidden", dedup);
  }
  send(
    a,
    a.openSession(REVIEWER),
    B,
    { agent: "reviewer", workspace: { home: true } },
    "plain",
  );
  carry(a, b);
  const plain = b.delivered.at(-1)!.session;
  const fromPlain = spawnOn(b, plain, A, "y-a");
  assert.ok(!fromPlain.ok && fromPlain.error.code === "forbidden");
});

test("다른 컴퓨터에서 도는 팀원의 자리는 이 기계 agent의 call 말고는 받지 않는다(사람, 앱, program, 다른 컴퓨터)", async () => {
  const a = await machine(A);
  const b = await machine(B);
  const { member } = memberOnB(a, b);
  const other = memberOnB(a, b, "s2");
  const mails = pendingMails(a.sql, B as never).length;
  const to = (from: Record<string, unknown>, kind = "call") =>
    a.router.route(a.tx, {
      from: from as never,
      to: { session: member },
      reply: "result",
      body: textBlocks("hello"),
      refs: [],
      reply_to: null,
      dedup: null,
      kind: kind as never,
      delivery: "next_turn",
      unattended: false,
    });
  const human = to({ kind: "human" }, "message");
  assert.ok(!human.ok);
  for (const from of [
    { kind: "program" },
    { kind: "app", app: "app_00000000000000000000000001", slug: "notes" },
    {
      kind: "remote",
      machine: B,
      computer: "windows",
      agent: "reviewer",
      session: other.member,
      name: "reviewer",
    },
  ]) {
    const routed = to(from);
    assert.ok(
      routed.ok && routed.value.fail_reason === "closed",
      JSON.stringify(routed),
    );
  }
  assert.equal(pendingMails(a.sql, B as never).length, mails);
  assert.ok(!a.delivered.some((each) => each.session === member));
});

test("팀원으로 이어진 컴퓨터가 명단에서 빠지면(어느 쪽이 뺐든) 연 기계의 자리와 열린 call이 닫히고, 도는 기계에서는 그 기계가 연 팀원 session과 그 ask가 닫히며, 그 컴퓨터로 낼 mail이 남지 않는다", async () => {
  const a = await machine(A);
  const b = await machine(B);
  const { root, member, call } = memberOnB(a, b);
  const asked = routeCall(b, member, { session: root }, { ask: "approval" });
  assert.ok(asked.ok && asked.value.call !== null);
  carry(b, a);
  assert.equal(a.call(call)?.["state"], "accepted");

  // 연 기계: B가 A를 명단에서 빼 A가 옛 명단을 버렸다(쓸기가 B를 빠진 기계로 받는다).
  assert.ok(a.router.sweepMail(a.tx, [B]).ok);
  assert.equal(lifecycleOf(a, member), "archived");
  assert.equal(a.call(call)?.["state"], "failed");
  assert.equal(a.call(asked.value.call)?.["state"], "cancelled");
  assert.equal(pendingMails(a.sql, B as never).length, 0);

  // 도는 기계: 연 기계가 명단에서 빠졌다. 부모에게 다시 닿을 길이 없다.
  assert.ok(b.router.sweepMail(b.tx, [A]).ok);
  assert.equal(lifecycleOf(b, member), "archived");
  assert.notEqual(b.call(asked.value.call)?.["state"], "accepted");
  assert.ok(
    b.announced.some(
      (each) =>
        each.topic === ASK_ENDED_TOPIC &&
        (each.data as { call: string }).call === asked.value.call,
    ),
  );
  assert.equal(pendingMails(b.sql, A as never).length, 0);
});

// 끝나는 session의 ask(이 컴퓨터의 자식, 다른 컴퓨터의 팀원)가 부모의 queue에 아직 있으면 부모가 다음 turn에 닫힌 ask를 받는다.
test("끝난 자식과 끝난 팀원 자리의 ask는 부모가 아직 가져가지 않았으면 queue에서 거두고, 가져갔으면 취소 알림을 준다", async () => {
  const a = await machine(A);
  const b = await machine(B);
  const has = (list: { session: string; call: string }[], call: string) =>
    list.some((each) => each.call === call);
  const localAsk = () => {
    const parent = a.openSession(REVIEWER);
    const child = routeCall(a, parent, { agent: "reviewer" }, { spawn: true });
    assert.ok(child.ok && child.value.session !== null);
    const asked = routeCall(
      a,
      child.value.session,
      { session: parent },
      { ask: "question" },
    );
    assert.ok(asked.ok && asked.value.call !== null);
    return { session: child.value.session, call: asked.value.call };
  };
  const memberAsk = (dedup: string) => {
    const { root, member } = memberOnB(a, b, dedup);
    const asked = routeCall(b, member, { session: root }, { ask: "approval" });
    assert.ok(asked.ok && asked.value.call !== null);
    carry(b, a);
    return { session: member, call: asked.value.call };
  };
  for (const make of [localAsk, () => memberAsk("s1")]) {
    const unread = make();
    assert.ok(a.directory.archive(a.tx, unread.session as Id<"ses">).ok);
    assert.equal(a.call(unread.call)?.["state"], "cancelled");
    assert.ok(has(a.withdrawn, unread.call));
    assert.ok(!has(a.cancelled, unread.call));

    const taken = make === localAsk ? localAsk() : memberAsk("s2");
    assert.ok(a.router.markConsumed(a.tx, taken.call as Id<"cal">).ok);
    assert.ok(a.directory.archive(a.tx, taken.session as Id<"ses">).ok);
    assert.ok(has(a.cancelled, taken.call));
    assert.ok(!has(a.withdrawn, taken.call));
  }
});

test("다시 짠 agent_calls와 messages에 옛 행이 칸 그대로 옮겨진다", async () => {
  const steps = allSteps();
  const mine = steps.findIndex(
    (step) => step.id === "router.remote-sender.agent-calls",
  );
  assert.ok(mine > 0);
  const path = join(root, "old.db");
  const clock = manualClock(Date.UTC(2026, 0, 1));
  assert.ok((await applyMigrations(path, steps.slice(0, mine), { clock })).ok);

  const db = new DatabaseSync(path);
  db.exec(`insert into sessions (id, agent, created_seq, state_seq) values
    ('ses_a', 'lophn_home', 1, 1), ('ses_b', 'lophn_home', 2, 2)`);
  db.exec(`insert into messages (id, session, from_kind, from_ref, call, reply_to, refs, reply, event,
      fail_reason, delivery, unattended, step_instance, step_name, turn, body, created_seq, created_at, state_seq, shell, origin_app)
    values
    ('msg_1', 'ses_a', 'human', null, null, null, '[]', null, null, null, 'steer', 1, null, null, 'trn_1', '${"a".repeat(64)}', 1, 't1', 1, 0, 'app_x|notes'),
    ('msg_2', 'ses_b', 'agent', 'ses_a', 'cal_1', null, '[{"kind":"file","path":"a.md"}]', 'result', null, null, 'next_turn', 0, null, null, null, '${"b".repeat(64)}', 2, 't2', 3, 0, null),
    ('msg_3', 'ses_a', 'program', null, 'cal_1', 'cal_1', '[]', null, null, 'receiver_ended', 'next_turn', 0, null, null, null, '${"c".repeat(64)}', 3, 't3', 3, 0, null),
    ('msg_4', 'ses_b', 'app', 'app_x|notes', 'cal_2', null, '[]', 'none', null, null, 'next_turn', 0, null, null, null, '${"d".repeat(64)}', 4, 't4', 4, 0, null),
    ('msg_5', 'ses_b', 'program', null, null, null, '[]', null, null, null, 'next_turn', 0, 'wfi_1', 'review', null, '${"e".repeat(64)}', 5, 't5', 5, 0, null)`);
  db.exec(
    `insert into checkpoints (message, session) values ('msg_2', 'ses_b')`,
  );
  db.exec(`insert into agent_calls (call, from_session, "to", receiver_session, reply, state, fail_reason, dedup,
      consumed, unattended, created_at, state_at, ask, from_app, result)
    values
    ('cal_1', 'ses_a', '{"kind":"open_session","session":"ses_b"}', 'ses_b', 'result', 'failed', 'receiver_ended', 'tool_1', 1, 1, 'c1', 's1', 'question', null, null),
    ('cal_2', null, '{"kind":"open_session","session":"ses_b"}', 'ses_b', 'result', 'done', null, 'key', 1, 0, 'c2', 's2', null, 'app_x|notes', 'the answer'),
    ('cal_3', 'ses_b', '{"kind":"open_session","session":"ses_a"}', null, 'none', 'accepted', null, null, 0, 0, 'c3', 's3', null, null, null)`);
  const objects = (conn: DatabaseSync, name: string) =>
    conn
      .prepare(
        "select type, name, sql from sqlite_master where tbl_name = ? and type in ('index', 'trigger') and name not like 'sqlite_%' order by type, name",
      )
      .all(name)
      .map((row) => ({ ...row }));
  const shape = {
    messages: objects(db, "messages").map((row) => row["name"]),
    agent_calls: objects(db, "agent_calls").map((row) => row["name"]),
  };
  const rowsOf = (conn: DatabaseSync, table: string, key: string) =>
    conn
      .prepare(`select * from ${table} order by ${key}`)
      .all()
      .map((row) => ({ ...row }));
  const messages = rowsOf(db, "messages", "id");
  const calls = rowsOf(db, "agent_calls", "call");
  db.close();

  const migrated = await applyMigrations(path, steps, { clock });
  assert.ok(migrated.ok, JSON.stringify(migrated));
  const next = new DatabaseSync(path);
  next.exec("pragma foreign_keys=ON");
  // messages의 step 칸은 workflow call 칸으로 이름만 바뀐다(옛 step 행의 task는 그 step 이름이다).
  assert.deepStrictEqual(
    rowsOf(next, "messages", "id"),
    messages.map(({ step_instance, step_name, ...row }) => ({
      ...row,
      workflow_instance: step_instance,
      workflow_task: step_name,
    })),
  );
  assert.deepStrictEqual(
    rowsOf(next, "agent_calls", "call"),
    calls.map((row) => ({
      ...row,
      from_machine: null,
      delivery: null,
      remote_session: null,
      workflow_instance: null,
      workflow_task: null,
      result_meta: null,
      wait: 0,
      wait_result: null,
    })),
  );
  assert.deepStrictEqual(
    objects(next, "messages").map((row) => row["name"]),
    shape.messages,
  );
  assert.deepStrictEqual(
    objects(next, "agent_calls").map((row) => row["name"]),
    shape.agent_calls,
  );
  assert.equal(
    next.prepare("select count(*) as n from checkpoints").get()?.["n"],
    1,
  );
  assert.deepStrictEqual(next.prepare("pragma foreign_key_check").all(), []);
  assert.throws(() => next.exec("delete from messages where id = 'msg_2'"));
  // 끝난 call은 그대로 바뀌지 않는다.
  assert.throws(() =>
    next.exec(
      "update agent_calls set delivery = 'running' where call = 'cal_1'",
    ),
  );
  next.close();
});

test("mail이 연 session이 이 컴퓨터에서 spawn하거나 새로 연 session은 remote_origin을 이어받아 셋째 컴퓨터·앱 원격 call이 막히고 원격 팀원 판정과 겹치지 않는다", async () => {
  const { createCallerDirectory } = await import(
    "../lophn-agent/session/caller-directory.ts"
  );
  const { remoteReach } = await import("./remote-reach.ts");
  const { installRouterEnvironment } = await import("./environment.ts");
  const a = await machine(A);
  const b = await machine(B);
  // A의 workflow step mail이 B에 비-팀원 session(opened_by_machine=A, spawned_by=null)을 연다.
  const stepSent = a.router.sendStep(a.tx, {
    instance: "wfi_01hzzzzzzzzzzzzzzzzzzzzzz1",
    step: "review",
    task: "review#1",
    workflow: "ship",
    workspace: { kind: "project", id: PROJECT },
    peer: { machine: B, computer: "B" },
    address: { agent: "reviewer", workspace: { project: IDENTITY } },
    body: textBlocks("check it"),
  });
  assert.ok(stepSent.ok);
  const applied = carry(a, b);
  assert.equal(applied.length, 1);
  const s1 = String(
    b.db
      .prepare("select id from sessions where opened_by_machine = ?")
      .get(A)?.["id"],
  );
  assert.ok(s1.startsWith("ses_"), s1);

  // s1이 B에서 로컬 자식 s2를 spawn한다. s2는 원격 팀원이 아니라(opened_by_machine=null) remote_origin=A를 이어받는다.
  const child = routeCall(b, s1, { agent: "reviewer" }, { spawn: true });
  assert.ok(child.ok && child.value.session !== null, JSON.stringify(child));
  const s2 = child.value.session;
  const s2Row = b.db
    .prepare(
      "select spawned_by, opened_by_machine, remote_origin from sessions where id = ?",
    )
    .get(s2);
  assert.deepStrictEqual(
    { ...s2Row },
    {
      spawned_by: s1,
      opened_by_machine: null,
      remote_origin: A,
    },
  );

  // s2는 원격 팀원이 아니므로 B 안에서 또 손자 s3를 spawn할 수 있고, s3도 remote_origin=A를 이어받는다.
  const grand = routeCall(b, s2, { agent: "reviewer" }, { spawn: true });
  assert.ok(grand.ok && grand.value.session !== null, JSON.stringify(grand));
  const s3 = grand.value.session;
  assert.equal(
    b.db.prepare("select remote_origin from sessions where id = ?").get(s3)?.[
      "remote_origin"
    ],
    A,
  );
  // s2는 원격 팀원이 아니므로 A의 membersFrom에 들지 않는다.
  assert.deepStrictEqual(b.directory.membersFrom(b.tx, A as Id<"mch">), []);

  // s2와 s3는 어느 컴퓨터(A 포함, C 포함)로도 spawn --on이나 sendRemote를 하지 못한다.
  for (const ses of [s2, s3]) {
    for (const targetPeer of [A, C]) {
      const blockedSpawn = spawnOn(
        b,
        ses,
        targetPeer,
        `sp-${ses}-${targetPeer}`,
      );
      assert.ok(
        !blockedSpawn.ok && blockedSpawn.error.code === "forbidden",
        JSON.stringify(blockedSpawn),
      );
      const blockedSend = b.router.sendRemote(b.tx, {
        session: ses,
        dedup: `send-${ses}-${targetPeer}`,
        peer: { machine: targetPeer, computer: targetPeer },
        address: { agent: "reviewer", workspace: { project: IDENTITY } },
        reply: "result",
        body: textBlocks("forward"),
        unattended: false,
      });
      assert.ok(
        !blockedSend.ok && blockedSend.error.code === "forbidden",
        JSON.stringify(blockedSend),
      );
    }
  }

  // remoteReach도 s2(sending=false, sending=true 모두)를 forbidden으로 막는다.
  installRouterEnvironment({
    unattendedTurn: () => false,
    deps: () => ({
      directory: b.directory,
      transport: {} as never,
      store: {} as never,
      outbox: {} as never,
      seen: {} as never,
      self: () => B,
      steps: {} as never,
      announce: () => {},
    }),
  });
  for (const sending of [false, true]) {
    const reach = remoteReach(b.sql, s2 as Id<"ses">, sending);
    assert.ok(
      !reach.ok && reach.error.code === "forbidden",
      JSON.stringify(reach),
    );
  }

  // callerDirectory도 opened_by_machine(s1)과 remote_origin(s2) 모두 remote=true로 보고한다(로컬 session은 false).
  const local = b.openSession(REVIEWER);
  let seq = 900;
  for (const [ses, expected] of [
    [s1, true],
    [s2, true],
    [s3, true],
    [local, false],
  ] as const) {
    const trn = `trn_${ses.slice(4)}`;
    const tcl = `tcl_${ses.slice(4)}`;
    const msg = `msg_${ses.slice(4)}`;
    seq++;
    b.db
      .prepare(
        "insert into messages (id, session, from_kind, body, created_seq, created_at, state_seq) values (?, ?, 'human', ?, ?, '2026-11-01T00:00:00.000Z', ?)",
      )
      .run(msg, ses, "a".repeat(64), seq, seq);
    b.db
      .prepare(
        "insert into turns (id, session, input_message, state, basis, started_at, limits, mode, state_seq) values (?, ?, ?, 'running', '{}', '2026-11-01T00:00:00.000Z', '{}', 'attended', ?)",
      )
      .run(trn, ses, msg, seq);
    b.db
      .prepare(
        "insert into model_calls (id, turn, session, model_use, agent_hash, purpose, attempt_kind, attempt_order, provider, model_name, protocol, call_model, input, context_basis, state, state_seq, started_seq, started_at, usage, cost) values (?, ?, ?, 'judgment', ?, 'judgment', 'initial', 1, 'p', 'm', 'anthropic-messages', '{}', 'i', 'b', 'started', 0, 0, '2026-11-01T00:00:00.000Z', '{}', '{}')",
      )
      .run(`mcl_${ses.slice(4)}`, trn, ses, "a".repeat(64));
    b.db
      .prepare(
        "insert into tool_calls (id, turn, model_call, response_key, response_order, tool, definition_revision, effect, confirm, input, attempt, state, state_seq) values (?, ?, ?, 'k', 0, 'lophn', 'r', 'read', 0, '{}', 0, 'requested', 0)",
      )
      .run(tcl, trn, `mcl_${ses.slice(4)}`);
    const callers = createCallerDirectory(b.sql, () => false);
    const info = callers.agentToolCall(ses, trn, tcl);
    assert.ok(info.ok && info.value !== null);
    assert.equal(info.value.remote, expected, ses);
  }
  a.db.close();
  b.db.close();
});
