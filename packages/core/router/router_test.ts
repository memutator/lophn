import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";
import { type ErrorCode, err, ok } from "../../base/mod.ts";
import type { Id } from "../../protocol/base/ids.ts";
import { a2aAskAnswer } from "../../protocol/lophn-agent/a2a.ts";
import type { AgentCard } from "../../protocol/lophn-agent/agent-definitions.ts";
import {
  type CallPolicy,
  DEFAULT_CALL_POLICY,
} from "../../protocol/lophn-agent/call-policy.ts";
import type { AgentCallRow } from "../../protocol/lophn-agent/calls.ts";
import { textBlocks } from "../../protocol/lophn-agent/content-block.ts";
import {
  type AgentAtWorkspace,
  lophnIdOf,
} from "../../protocol/lophn-agent/workspaces.ts";
import type {
  AuthenticatedContext,
  Sql,
  Tx,
} from "../../protocol/server/mod.ts";
import type {
  FolderAppRecordCopy,
  FolderAppsDeps,
  FolderAppsHost,
} from "../folder/apps/deps.ts";
import { pickRecord, takeIn } from "../folder/apps/take-in.ts";
import { defineTool } from "../lophn-agent/tools/define.ts";
import type { ToolContext } from "../lophn-agent/tools/tool-context.ts";
import { carriesReason, executeToolCall } from "../lophn-agent/tools/work.ts";
import { createA2aLists } from "../remote/a2a-lists.ts";
import { type MailEntryDeps, mailHandler } from "../remote/mail-entry.ts";
import { STATE_CHANGED_TOPIC } from "../storage/ledger/after-commit.ts";
import { installRouterEnvironment } from "./environment.ts";
import {
  AGENT_CALL_SETTLED_TOPIC,
  APP_CALL_SETTLED_TOPIC,
  ASK_ANSWERED_TOPIC,
  ASK_ENDED_TOPIC,
} from "./model.ts";
import type {
  CallStore,
  RoutedInput,
  SessionDirectory,
  TargetSession,
} from "./ports.ts";
import { remoteWorkspaceOf } from "./remote-reach.ts";
import { createRouter } from "./router.ts";

// port 대역으로 Router의 결정만 본다. 닫힌 session, 늦은 답, 같은 dedup이 깨지면 곤란하다.

const SENDER = "ses_sender";
const RECEIVER = "ses_receiver";
const lophn = { agent: lophnIdOf(null), workspace: null } as const;

function target(
  session: string,
  accepting: boolean,
  agent: AgentAtWorkspace = lophn,
  spawned_by: string | null = null,
): TargetSession {
  return {
    session: session as TargetSession["session"],
    transport: "lophn",
    agent,
    accepting,
    open: true,
    workspace_archived: false,
    spawned_by: spawned_by as TargetSession["spawned_by"],
    opened_by_machine: null,
    // 사람이 연 root다(사람이 보이지 않는 부모). 형제는 같은 부모의 root다.
    virtual_parent: spawned_by === null ? { kind: "person" } : null,
    editor: null,
    runs_on: null,
  };
}

// SENDER가 연 자식이다. 부모가 준 일이라 결과가 돌아온다.
const child = (accepting = true) => target(RECEIVER, accepting, lophn, SENDER);

function setup(
  sessions: Record<string, TargetSession>,
  accepts: SessionDirectory["accepts"] = () => null,
  policy: CallPolicy = DEFAULT_CALL_POLICY,
) {
  let counter = 0;
  const tx = {
    now: () => "2026-10-16T00:00:00.000Z",
    newId: (prefix: string) => `${prefix}_${++counter}`,
  } as unknown as Tx;
  const rows = new Map<string, AgentCallRow>();
  const delivered: { to: string; input: RoutedInput }[] = [];
  const cancelled: boolean[] = [];
  const announced: { topic: string; data: unknown }[] = [];
  let opened = 0;
  const openedBy: (string | null)[] = [];
  const openedAt: AgentAtWorkspace[] = [];
  const openedOptions: Array<Parameters<SessionDirectory["open"]>[4]> = [];
  const store: CallStore = {
    insert: (_tx, record) => {
      rows.set(record.call, record);
      return ok(undefined);
    },
    byDedup: (_tx, sender, dedup) =>
      [...rows.values()].find(
        (row) =>
          row.from.kind === "agent" &&
          sender.kind === "agent" &&
          row.from.session === sender.session &&
          row.dedup === dedup,
      ) ?? null,
    read: (_tx, call) => rows.get(call) ?? null,
    memberCall: () => null,
    move: (_tx, call, to, reason, result) => {
      const row = rows.get(call)!;
      const moved = {
        ...row,
        state: to,
        fail_reason: reason,
        result: result ?? null,
      };
      rows.set(call, moved);
      return ok(moved);
    },
    consumed: () => true,
    markConsumed: () => ok(undefined),
    setDelivery: () => ok(undefined),
    lost: () => [],
    takenResults: (_tx, session) =>
      [...rows.values()].filter(
        (row) =>
          row.state === "accepted" &&
          row.reply === "result" &&
          row.ask === null &&
          row.receiver_session === session,
      ),
    // 이 대역에는 도는 turn이 없다: 받은 result call은 모두 쥐고 있는 것이다.
    heldResults: () =>
      [...rows.values()].filter(
        (row) =>
          row.state === "accepted" &&
          row.reply === "result" &&
          row.ask === null,
      ),
    openReceivedBy: (_tx, session) =>
      [...rows.values()].filter(
        (row) => row.state === "accepted" && row.receiver_session === session,
      ),
    openAsksSentBy: (_tx, session) =>
      [...rows.values()].filter(
        (row) =>
          row.state === "accepted" &&
          row.ask !== null &&
          row.from.kind === "agent" &&
          row.from.session === session,
      ),
    openSentFromRemote: () => [],
  };
  const directory: SessionDirectory = {
    find: (session) => sessions[session] ?? null,
    resolveAddress: () => ok(sessions[RECEIVER]?.agent ?? lophn),
    archive: () => ok(false),
    listAround: () => ({ listed: [], omitted: 0 }),
    reopen: (_tx, session) => {
      const dead = sessions[session];
      if (dead !== undefined) {
        sessions[session] = { ...dead, accepting: true, open: true };
      }
      return ok(undefined);
    },
    membersOn: () => [],
    membersFrom: () => [],
    membersUnder: () => [],
    setWorkflowOrigin: () => {},
    openMember: () => err({ code: "forbidden", message: "not in this test" }),
    open: (_tx, agent, _opener, spawnedBy, options) => {
      opened += 1;
      openedAt.push(agent);
      openedBy.push(spawnedBy);
      openedOptions.push(options);
      return ok(sessions[RECEIVER]!);
    },
    app: (id) => ({ slug: id.replace("app_", ""), archived: false }),
    accepts,
    projectOfIdentity: () => null,
    identityOfProject: () => ok("pri_test"),
    appIdOf: () => ok("app_x"),
  };
  const router = createRouter({
    directory,
    store,
    outbox: {} as never,
    seen: {} as never,
    self: () => "mch_self",
    steps: {} as never,
    callPolicy: () => policy,
    announce: (_tx, topic, data) => announced.push({ topic, data }),
    transport: {
      deliver: (_tx, to, input) => {
        delivered.push({ to: to.session, input });
        return ok(undefined);
      },
      cancel: (_tx, _to, _call, unattended) => {
        cancelled.push(unattended);
        return ok(undefined);
      },
      withdraw: () => ok(undefined),
    },
  });
  return {
    tx,
    router,
    rows,
    delivered,
    cancelled,
    announced,
    opened: () => opened,
    openedBy,
    openedAt,
    openedOptions,
  };
}

const base = {
  from: { kind: "agent", session: SENDER },
  reply: "result",
  body: textBlocks("do it"),
  refs: [],
  reply_to: null,
  kind: "call",
  delivery: "next_turn",
} as const;

test("a message to a dead session is a conflict and delivers nothing; one that is not reachable is forbidden alive or dead", () => {
  const { tx, router, delivered } = setup({
    [SENDER]: target(SENDER, true),
    [RECEIVER]: child(false),
    ses_dead_cousin: target("ses_dead_cousin", false, lophn, RECEIVER),
  });
  const dead = router.route(tx, {
    ...base,
    to: { session: RECEIVER },
    dedup: "tool-1",
  });
  assert.ok(!dead.ok);
  assert.deepStrictEqual(dead.error.code, "conflict");
  assert.match(
    dead.error.message,
    /is not alive; resume it if it is your child, or spawn a new one/,
  );
  // 닿지 못하면 그 session이 죽었는지도 알리지 않는다.
  const cousin = router.route(tx, {
    ...base,
    to: { session: "ses_dead_cousin" },
    dedup: "tool-2",
  });
  assert.ok(!cousin.ok);
  assert.deepStrictEqual(cousin.error.code, "forbidden");
  assert.deepStrictEqual(delivered, []);
});

test("a late result to an ended call returns closed and sends nothing", () => {
  const { tx, router, rows, delivered } = setup({
    [SENDER]: target(SENDER, true),
    [RECEIVER]: child(),
  });
  const routed = router.route(tx, {
    ...base,
    to: { session: RECEIVER },
    dedup: "tool-1",
  });
  assert.ok(routed.ok && routed.value.call !== null);
  rows.set(routed.value.call, {
    ...rows.get(routed.value.call)!,
    state: "cancelled",
  });
  delivered.length = 0;
  const late = router.reply(
    tx,
    { session: RECEIVER },
    {
      call: routed.value.call,
      body: textBlocks("done"),
      refs: [],
      auto: true,
    },
  );
  assert.deepStrictEqual(late, ok({ delivered: false, closed: true }));
  assert.deepStrictEqual(delivered, []);
});

test("the same dedup makes one call and one session", () => {
  const { tx, router, rows, delivered, opened } = setup({
    [SENDER]: target(SENDER, true),
    [RECEIVER]: target(RECEIVER, true),
  });
  const send = () =>
    router.route(tx, {
      ...base,
      to: { agent: "lophn" },
      dedup: "tool-1",
      spawn: true,
    });
  const first = send();
  const second = send();
  assert.ok(first.ok && second.ok);
  assert.deepStrictEqual(second.value.call, first.value.call);
  assert.deepStrictEqual(rows.size, 1);
  assert.deepStrictEqual(opened(), 1);
  assert.deepStrictEqual(delivered.length, 1);
});

// 권한 경계다. workflow가 보낸 call은 unattended 표시를 싣고 받는 session 하나에만 닿고 program이 보낸 행이 남는다.
test("workflow call은 unattended 표시를 싣고 받는 session 하나에만 닿으며 program 행을 만든다", () => {
  const workflow = { instance: "wfi_1" as never, task: "review#1" };
  for (const to of [{ session: RECEIVER }, { agent: "lophn" }] as const) {
    const { tx, router, rows, delivered } = setup({
      [SENDER]: target(SENDER, true),
      [RECEIVER]: target(RECEIVER, true),
    });
    const routed = router.route(tx, {
      from: { kind: "program" },
      to,
      reply: "result",
      body: textBlocks("do the step"),
      refs: [],
      reply_to: null,
      dedup: null,
      kind: "call",
      delivery: "next_turn",
      workflow,
      unattended: true,
    });
    assert.ok(routed.ok);
    assert.deepStrictEqual(delivered.length, 1);
    const sent = delivered[0]!;
    assert.deepStrictEqual(sent.to, RECEIVER);
    assert.deepStrictEqual(sent.input.unattended, true);
    assert.deepStrictEqual(sent.input.kind, "call");
    assert.deepStrictEqual(sent.input.workflow, workflow);
    assert.deepStrictEqual(sent.input.from, { kind: "program" });
    assert.deepStrictEqual(rows.size, 1);
    assert.deepStrictEqual([...rows.values()][0]!.from, { kind: "program" });
    assert.deepStrictEqual([...rows.values()][0]!.reply, "result");
  }
});

// 권한 경계다. unattended는 call 봉투를 따라 가고, attended 사슬로 새면 사람 없이 도는 turn이 묻는 길을 연다.
test("attended turn이 보낸 call은 attended로 열린다. unattended가 attended 사슬로 새지 않는다", () => {
  for (const mark of [false, true]) {
    const open = () => {
      const world = setup({
        [SENDER]: target(SENDER, true),
        [RECEIVER]: child(),
      });
      const routed = world.router.route(world.tx, {
        ...base,
        to: { session: RECEIVER },
        dedup: "tool-1",
        unattended: mark,
      });
      assert.ok(routed.ok && routed.value.call !== null);
      const call = routed.value.call;
      // 받는 쪽 입력과 행이 call의 표시를 싣는다.
      assert.deepStrictEqual(world.delivered.at(-1)!.to, RECEIVER);
      assert.deepStrictEqual(world.delivered.at(-1)!.input.unattended, mark);
      assert.deepStrictEqual(world.rows.get(call)!.unattended, mark);
      world.delivered.length = 0;
      return { ...world, call };
    };

    // 답은 call 행이 아니라 답한 turn의 표시를 따른다.
    for (const replyMark of [undefined, true]) {
      const { tx, router, delivered, call } = open();
      const sent = router.reply(
        tx,
        { session: RECEIVER },
        {
          call,
          body: textBlocks("done"),
          refs: [],
          unattended: replyMark,
          auto: true,
        },
      );
      assert.ok(sent.ok && sent.value.delivered);
      assert.deepStrictEqual(delivered.at(-1)!.to, SENDER);
      assert.deepStrictEqual(
        delivered.at(-1)!.input.unattended,
        replyMark === true,
      );
    }

    // 받는 session이 끝나면 보낸 쪽에 가는 늦은 실패는 call의 표시를 따른다.
    {
      const { tx, router, delivered } = open();
      assert.ok(router.failReceivedBy(tx, RECEIVER).ok);
      assert.deepStrictEqual(delivered.at(-1)!.to, SENDER);
      assert.deepStrictEqual(
        delivered.at(-1)!.input.outcome?.reason,
        "receiver_ended",
      );
      assert.deepStrictEqual(delivered.at(-1)!.input.unattended, mark);
    }

    // 보낸 쪽의 취소 알림도 그렇다.
    {
      const { tx, router, cancelled, call } = open();
      const done = router.cancel(
        tx,
        { kind: "agent", session: SENDER },
        {
          call: call as never,
        },
      );
      assert.ok(done.ok);
      assert.deepStrictEqual(cancelled, [mark]);
    }
  }
});

test("a call the receiving agent cannot take is rejected and leaves no call row, no new session, no input", () => {
  const textOnly = () => ({
    name: "writer",
    input: ["text"] as const,
  });
  const { tx, router, rows, delivered, opened } = setup(
    { [SENDER]: target(SENDER, true), [RECEIVER]: target(RECEIVER, true) },
    textOnly,
  );
  const image = router.route(tx, {
    ...base,
    to: { agent: "writer" },
    spawn: true,
    body: [{ type: "image", mimeType: "image/png", blob: "0".repeat(64) }],
    dedup: "tool-1",
  } as never);
  assert.ok(!image.ok);
  assert.deepStrictEqual(image.error.code, "invalid_input");
  assert.deepStrictEqual([...rows.keys()], []);
  assert.deepStrictEqual(delivered, []);
  // 새 session은 directory.open이 tx 안에서 연다. 거절은 err로 tx를 되돌려 그 session도 사라진다.
  assert.ok(opened() > 0);
  // 사람 메시지는 검사하지 않는다.
  const human = router.route(tx, {
    ...base,
    from: { kind: "human" },
    to: { agent: "writer" },
    spawn: true,
    body: [{ type: "image", mimeType: "image/png", blob: "0".repeat(64) }],
    dedup: null,
  } as never);
  assert.ok(human.ok);
});

// 주소 경계다. handle lophn에 workspace를 주면 그 workspace의 lophn에, 빼면 부른 쪽 workspace의 lophn에 session이 열린다.
test("spawn of lophn opens the lophn of the named workspace or of the caller's, and an agent opens no session by name without spawn", () => {
  const here = {
    kind: "project",
    id: "prj_00000000000000000000000001",
  } as const;
  const there = { kind: "app", id: "app_00000000000000000000000001" } as const;
  const sessions = {
    [SENDER]: target(SENDER, true, { agent: lophnIdOf(here), workspace: here }),
    [RECEIVER]: target(RECEIVER, true),
  };
  const unnamed = setup(sessions);
  assert.ok(
    unnamed.router.route(unnamed.tx, {
      ...base,
      to: { agent: "lophn" },
      dedup: "tool-1",
      spawn: true,
    }).ok,
  );
  assert.deepStrictEqual(unnamed.openedAt, [
    { agent: lophnIdOf(here), workspace: here },
  ]);
  // 이름 있는 workspace는 directory.resolveAddress가 푼 그대로 간다.
  const named = setup({
    ...sessions,
    [RECEIVER]: target(RECEIVER, true, {
      agent: lophnIdOf(there),
      workspace: there,
    }),
  });
  assert.ok(
    named.router.route(named.tx, {
      ...base,
      to: { agent: "lophn", workspace: { app: "calendar" } },
      dedup: "tool-1",
      spawn: true,
    }).ok,
  );
  assert.deepStrictEqual(named.openedAt, [
    { agent: lophnIdOf(there), workspace: there },
  ]);
  // spawn이 아닌 agent의 말은 이름으로 보내지 못한다. Router가 거절하고 session도 열지 않는다.
  const byName = unnamed.router.route(unnamed.tx, {
    ...base,
    to: { agent: "lophn" },
    dedup: "tool-2",
  });
  assert.ok(!byName.ok && byName.error.code === "invalid_input");
  assert.deepStrictEqual(unnamed.openedAt.length, 1);
});

// 닿는 범위. 부모 ses_p 밑에 SENDER와 형제 ses_b가 있고 ses_b 밑에 ses_c가 있다. ses_x는 사람이 연 다른 root다.
const team = () => ({
  ses_p: target("ses_p", true),
  [SENDER]: target(SENDER, true, lophn, "ses_p"),
  ses_b: target("ses_b", true, lophn, "ses_p"),
  ses_c: target("ses_c", true, lophn, "ses_b"),
  ses_x: target("ses_x", true),
});

// 권한 경계다. 부모, 자식, 형제만 닿는다. 손자, 사촌, 관계 없는 root는 forbidden이고 결과는 보낸 쪽이 받는 쪽의 부모일 때만 돌아온다.
test("an agent reaches its parent, children and siblings only; a result comes back only from a child", () => {
  const world = setup(team());
  const call = (from: string, to: string) =>
    world.router.route(world.tx, {
      ...base,
      from: { kind: "agent", session: from },
      to: { session: to },
      dedup: `${from}-${to}`,
    });
  const replyOf = (call: string | null) => world.rows.get(call!)!.reply;
  const toParent = call(SENDER, "ses_p");
  assert.ok(toParent.ok);
  assert.deepStrictEqual(replyOf(toParent.value.call), "none");
  const toSibling = call(SENDER, "ses_b");
  assert.ok(toSibling.ok);
  assert.deepStrictEqual(replyOf(toSibling.value.call), "none");
  const toChild = call("ses_p", SENDER);
  assert.ok(toChild.ok);
  assert.deepStrictEqual(replyOf(toChild.value.call), "result");
  // 보낸 쪽이 `result`를 골라도 관계가 정한다.
  assert.ok(call("ses_c", "ses_b").ok);
  for (const [from, to] of [
    // 손자, 사촌(ses_c와 SENDER), 관계 없는 root
    ["ses_p", "ses_c"],
    ["ses_c", SENDER],
    [SENDER, SENDER],
    [SENDER, "ses_c"],
    ["ses_c", "ses_p"],
    [SENDER, "ses_x"],
    ["ses_x", SENDER],
  ]) {
    const refused = call(from, to);
    assert.ok(
      !refused.ok && refused.error.code === "forbidden",
      `${from}>${to}`,
    );
  }
});

test("roots are siblings only under the same invisible parent: the person, or one workflow instance; app roots have none", () => {
  const root = (
    session: string,
    virtual: TargetSession["virtual_parent"],
  ): TargetSession => ({ ...target(session, true), virtual_parent: virtual });
  const wf = (instance: string) => ({ kind: "workflow", instance }) as const;
  const world = setup({
    a: root("a", { kind: "person" }),
    b: root("b", { kind: "person" }),
    w1: root("w1", wf("wfi_1")),
    w2: root("w2", wf("wfi_1")),
    w3: root("w3", wf("wfi_2")),
    app1: root("app1", null),
    app2: root("app2", null),
  });
  const reaches = (from: string, to: string) =>
    world.router.route(world.tx, {
      ...base,
      from: { kind: "agent", session: from },
      to: { session: to },
      dedup: `${from}-${to}`,
    }).ok;
  assert.ok(reaches("a", "b"));
  assert.ok(reaches("w1", "w2"));
  assert.ok(!reaches("w1", "w3"));
  assert.ok(!reaches("a", "w1"));
  assert.ok(!reaches("app1", "app2"));
  // 자기 자신에게는 보내지 못한다(형제 root여도).
  assert.ok(!reaches("a", "a"));
  assert.ok(!reaches("w1", "w1"));
  assert.ok(!reaches("a", "app1"));
});

// 권한 경계다. resume은 자기가 연 죽은 자식만 다시 연다. 사람이 보관한 대화(부모, 형제, 사람 root, workflow root)는 agent가 되살리지 못한다.
test("resume reopens only your own dead children; a dead parent, sibling or root is forbidden and an alive or remote child is refused", () => {
  const dead = (session: string, spawnedBy: string | null) => ({
    ...target(session, false, lophn, spawnedBy),
    open: false,
  });
  const workflowRoot = (session: string, alive: boolean) => ({
    ...target(session, alive, lophn, null),
    open: alive,
    virtual_parent: { kind: "workflow" as const, instance: "wfi_1" },
  });
  const world = setup({
    ...team(),
    [RECEIVER]: dead(RECEIVER, SENDER),
    ses_dead_cousin: dead("ses_dead_cousin", "ses_b"),
    ses_seat: {
      ...target("ses_seat", false, lophn, SENDER),
      open: true,
      runs_on: "mch_other" as never,
    },
    // 부모가 죽은 팀: 죽은 부모와 죽은 형제.
    ses_dp: dead("ses_dp", null),
    ses_kid: target("ses_kid", true, lophn, "ses_dp"),
    ses_dead_sib: dead("ses_dead_sib", "ses_dp"),
    // 사람이 연 root끼리와 workflow root끼리.
    ses_dead_root: { ...dead("ses_dead_root", null) },
    ses_w1: workflowRoot("ses_w1", true),
    ses_w2: workflowRoot("ses_w2", false),
  });
  const resume = (to: string, dedup: string, from = SENDER) =>
    world.router.route(world.tx, {
      ...base,
      from: { kind: "agent", session: from },
      to: { session: to },
      dedup,
      resume: true,
    });
  const forbidden = (routed: ReturnType<typeof resume>) => {
    assert.ok(!routed.ok && routed.error.code === "forbidden");
    assert.match(routed.error.message, /resume only your own children/);
  };
  // 부모가 자식을 되살리면 받은 입력이 가고 결과가 돌아오는 call이다.
  const own = resume(RECEIVER, "r1");
  assert.ok(own.ok && own.value.call !== null, JSON.stringify(own));
  assert.deepStrictEqual(world.rows.get(own.value.call!)!.reply, "result");
  assert.deepStrictEqual(world.delivered.at(-1)!.to, RECEIVER);
  // 같은 session이 이제 산 것이라 다시 resume하면 conflict다.
  const again = resume(RECEIVER, "r2");
  assert.ok(!again.ok && again.error.code === "conflict");
  assert.match(again.error.message, /is alive; message it/);
  // 죽은 부모, 죽은 형제, 사람이 연 다른 root, workflow의 다른 root는 닿아도 되살리지 못한다.
  forbidden(resume("ses_dp", "r3", "ses_kid"));
  forbidden(resume("ses_dead_sib", "r4", "ses_kid"));
  forbidden(resume("ses_dead_root", "r5", "ses_x"));
  forbidden(resume("ses_w2", "r6", "ses_w1"));
  assert.ok(world.delivered.every((one) => one.to === RECEIVER));
  // 닿지 못해도 forbidden이고 다시 열리지 않는다. 다른 컴퓨터의 자리와 없는 session은 따로 거절한다.
  const cousin = resume("ses_dead_cousin", "r7");
  assert.ok(!cousin.ok && cousin.error.code === "forbidden");
  const seat = resume("ses_seat", "r8");
  assert.ok(!seat.ok && seat.error.code === "invalid_input");
  const missing = resume("ses_nowhere", "r9");
  assert.ok(!missing.ok && missing.error.code === "not_found");
});

// 열려 있지만 workspace가 보관돼 입력을 받지 못하는 session은 죽은 것이 아니다: message도 resume도 workspace를 이유로 거절한다.
test("an open session whose workspace is archived is refused by message and resume for the workspace, not as dead or alive", () => {
  const world = setup({
    ...team(),
    [RECEIVER]: {
      ...target(RECEIVER, false, lophn, SENDER),
      workspace_archived: true,
    },
  });
  for (const resume of [false, true]) {
    const refused = world.router.route(world.tx, {
      ...base,
      to: { session: RECEIVER },
      dedup: `a-${resume}`,
      ...(resume ? { resume: true } : {}),
    });
    assert.ok(!refused.ok && refused.error.code === "conflict");
    assert.match(
      refused.error.message,
      /the workspace of session ses_receiver is archived/,
    );
  }
});

// 같은 부모가 준 일의 결과는 입력 하나로 간다. 다른 call은 같은 글로 닫히되 부모에게 다시 알리지 않는다.
test("a reply can close the same parent's other result calls with its one input", () => {
  const world = setup({ [SENDER]: target(SENDER, true), [RECEIVER]: child() });
  const give = (dedup: string) => {
    const routed = world.router.route(world.tx, {
      ...base,
      to: { session: RECEIVER },
      dedup,
    });
    assert.ok(routed.ok && routed.value.call !== null);
    return routed.value.call;
  };
  const first = give("k1");
  const second = give("k2");
  world.delivered.length = 0;
  const done = world.router.reply(
    world.tx,
    { session: RECEIVER },
    {
      call: first,
      also: [second],
      body: textBlocks("the one result"),
      refs: [],
      auto: true,
    },
  );
  assert.deepStrictEqual(done, ok({ delivered: true, closed: false }));
  assert.deepStrictEqual(
    [first, second].map((call) => world.rows.get(call)!.state),
    ["done", "done"],
  );
  assert.deepStrictEqual(world.delivered.length, 1);
});

// 쥐고 있던 일을 영영 못 닫는 일이 없어야 한다: 자식을 기다리며 결과를 쥔 session의 뒤 turn이 끝나지 못하거나 core가 다시 켜지면
// 쥔 call이 모두 닫혀 부모가 영영 기다리지 않는다.
test("a later turn that fails closes every result call the session holds, and a restart closes the held ones", () => {
  const sessions = { [SENDER]: target(SENDER, true), [RECEIVER]: child() };
  const world = setup(sessions);
  const give = (dedup: string) => {
    const routed = world.router.route(world.tx, {
      ...base,
      to: { session: RECEIVER },
      dedup,
    });
    assert.ok(routed.ok && routed.value.call !== null);
    return routed.value.call;
  };
  const first = give("k1");
  const second = give("k2");
  world.delivered.length = 0;
  // 입력이 call이 아닌 turn(자식의 결과를 받은 turn)이 실패해도 쥐고 있던 call이 모두 닫힌다.
  const done = world.router.abandoned(world.tx, {
    call: null,
    session: RECEIVER,
    ended: "failed",
    notify: true,
  });
  assert.ok(done.ok);
  for (const call of [first, second]) {
    assert.deepStrictEqual(world.rows.get(call)!.state, "failed");
    assert.deepStrictEqual(world.rows.get(call)!.fail_reason, "receiver_ended");
  }
  assert.deepStrictEqual(
    world.delivered.map((one) => one.to),
    [SENDER, SENDER],
  );

  const restarted = setup(sessions);
  const held = restarted.router.route(restarted.tx, {
    ...base,
    to: { session: RECEIVER },
    dedup: "k3",
  });
  assert.ok(held.ok && held.value.call !== null);
  const recovered = restarted.router.failLostOnStart(restarted.tx, true);
  assert.ok(recovered.ok && recovered.value === 1);
  assert.deepStrictEqual(
    restarted.rows.get(held.value.call)!.fail_reason,
    "lophn_restarted",
  );
});

// 권한 경계다. 답은 받은 session만, agent의 명령은 ask에만, ask도 닿는 곳(부모)에만 간다.
test("only the receiving session answers, an agent command answers only asks, and an ask reaches only what the sender can reach", () => {
  const world = setup(team());
  const sent = world.router.route(world.tx, {
    ...base,
    from: { kind: "agent", session: "ses_p" },
    to: { session: SENDER },
    dedup: "d1",
  });
  assert.ok(sent.ok && sent.value.call !== null);
  const answer = (from: string, auto: boolean) =>
    world.router.reply(
      world.tx,
      { session: from as never },
      {
        call: sent.value.call as never,
        body: textBlocks("x"),
        refs: [],
        ...(auto ? { auto: true } : {}),
      },
    );
  const stranger = answer("ses_b", true);
  assert.ok(!stranger.ok && stranger.error.code === "forbidden");
  const sender = answer("ses_p", true);
  assert.ok(!sender.ok && sender.error.code === "forbidden");
  // 받은 session이어도 agent의 명령은 결과를 보낼 수 없다(ask가 아니다).
  const byCommand = answer(SENDER, false);
  assert.ok(!byCommand.ok && byCommand.error.code === "conflict");
  const final = answer(SENDER, true);
  assert.ok(final.ok, JSON.stringify(final));
  // ask도 닿는 곳에만 간다.
  const toOutsider = world.router.route(world.tx, {
    ...base,
    to: { session: "ses_x" },
    dedup: null,
    ask: "question",
  });
  assert.ok(!toOutsider.ok && toOutsider.error.code === "forbidden");
});

test("spawn opens the new session as the sender's child and a human sender is not restricted", () => {
  const sessions = { ...team(), [RECEIVER]: child() };
  const spawned = setup(sessions);
  const routed = spawned.router.route(spawned.tx, {
    ...base,
    to: { agent: "lophn" },
    dedup: "tool-2",
    spawn: true,
  });
  assert.ok(routed.ok);
  assert.deepStrictEqual(spawned.openedBy, [SENDER]);
  assert.deepStrictEqual(spawned.rows.get(routed.value.call!)!.reply, "result");
  // spawn의 탭은 command가 relation과 같이 요청하므로 Router는 따로 알리지 않는다(탭이 둘 열리지 않게).
  assert.deepStrictEqual(spawned.announced, []);
  const human = setup(team());
  assert.ok(
    human.router.route(human.tx, {
      ...base,
      from: { kind: "human" },
      to: { session: "ses_c" },
      dedup: null,
    }).ok,
  );
});

// 팀 자식(SENDER)이 부모 ses_p에게 질문·승인 call을 연다.
function askCall(kind: "question" | "approval") {
  const world = setup(team());
  const opened = world.router.route(world.tx, {
    ...base,
    to: { session: "ses_p" },
    dedup: null,
    ask: kind,
  });
  assert.ok(opened.ok && opened.value.call !== null);
  world.delivered.length = 0;
  return { ...world, call: opened.value.call };
}

const parentReply = (
  world: ReturnType<typeof askCall>,
  decision?: "allow" | "reject",
  text = "ok",
) =>
  world.router.reply(
    world.tx,
    { session: "ses_p" as never },
    {
      call: world.call as never,
      body: textBlocks(text),
      refs: [],
      ...(decision === undefined ? {} : { decision }),
    },
  );

test("a parent's answer to an ask call closes it and goes to the pairing, never to the child's queue", () => {
  const approval = askCall("approval");
  const answered = parentReply(approval, "allow", "go ahead");
  assert.ok(answered.ok);
  assert.deepStrictEqual(answered.value, { delivered: false, closed: false });
  assert.deepStrictEqual(approval.delivered, []);
  assert.strictEqual(approval.rows.get(approval.call)!.state, "done");
  assert.deepStrictEqual(approval.announced, [
    {
      topic: ASK_ANSWERED_TOPIC,
      data: { call: approval.call, decision: "allow", text: "go ahead" },
    },
  ]);
  // 늦은 답은 closed다.
  const late = parentReply(approval, "reject");
  assert.ok(late.ok && late.value.closed);
  assert.strictEqual(approval.announced.length, 1);
});

test("an approval call needs a decision, no other call takes one, and always does not exist", () => {
  const approval = askCall("approval");
  const missing = parentReply(approval);
  assert.ok(!missing.ok && missing.error.code === "invalid_input");
  const question = askCall("question");
  const extra = parentReply(question, "allow");
  assert.ok(!extra.ok && extra.error.code === "invalid_input");
  assert.deepStrictEqual(question.announced, []);
  // 부모가 shell 규칙을 더하는 길은 schema에 없다.
  assert.ok(
    !a2aAskAnswer.input.safeParse({
      call: "cal_01h455vb4pex5v6nkc6gd5fd01",
      body: textBlocks("x"),
      decision: "always",
    }).success,
  );
});

test("when the parent ends, an ask call fails without telling the child's queue and the pairing is told", () => {
  const world = askCall("approval");
  const done = world.router.failReceivedBy(world.tx, "ses_p");
  assert.ok(done.ok);
  assert.strictEqual(world.rows.get(world.call)!.state, "failed");
  assert.deepStrictEqual(world.delivered, []);
  assert.deepStrictEqual(world.announced, [
    { topic: ASK_ENDED_TOPIC, data: { call: world.call } },
  ]);
});

test("a custom or harness parent's automatic reply to an approval ask call closes it as a reject", () => {
  const world = askCall("approval");
  const done = world.router.reply(
    world.tx,
    { session: "ses_p" as never },
    {
      call: world.call as never,
      body: textBlocks("I looked at it"),
      refs: [],
      auto: true,
    },
  );
  assert.ok(done.ok);
  assert.strictEqual(world.rows.get(world.call)!.state, "done");
  assert.deepStrictEqual(world.announced, [
    {
      topic: ASK_ANSWERED_TOPIC,
      data: {
        call: world.call,
        decision: "reject",
        text: "I looked at it",
      },
    },
  ]);
});

// 앱이 보낸 call. 정책이 떼어 놓은 workspace로는 가지 않고, 받는 쪽의 답은 call 행에 글로 남아 그 앱에만 알려지고, 남의 call은 취소하지 못한다.
test("an app call obeys the workspace policy, its reply is stored on the row and settles for that app only", () => {
  const appWorkspace = { kind: "app", id: "app_notes" } as const;
  const away = target(RECEIVER, true, {
    agent: lophnIdOf(null),
    workspace: { kind: "project", id: "prj_other" },
  });
  const apart: CallPolicy = {
    ...DEFAULT_CALL_POLICY,
    workspaces: [
      {
        from: appWorkspace,
        to: { kind: "project", id: "prj_other" },
        allow: false,
      },
    ],
  };
  const refused = setup({ [RECEIVER]: away }, () => null, apart);
  const from = refused.router.appSender("app_notes");
  assert.ok(from.ok);
  const sent = refused.router.route(refused.tx, {
    ...base,
    from: from.value,
    to: { session: RECEIVER },
    dedup: null,
  });
  assert.ok(!sent.ok && sent.error.code === "forbidden");
  assert.equal(refused.rows.size, 0);
  assert.deepStrictEqual(refused.delivered, []);

  const open = setup({ [RECEIVER]: target(RECEIVER, true) });
  const sender = open.router.appSender("app_notes");
  assert.ok(sender.ok);
  const routed = open.router.route(open.tx, {
    ...base,
    from: sender.value,
    to: { session: RECEIVER },
    dedup: null,
  });
  assert.ok(routed.ok && routed.value.call !== null);
  const call = routed.value.call as Parameters<
    typeof open.router.reply
  >[2]["call"];
  assert.deepStrictEqual(open.rows.get(call)!.from, sender.value);
  const answered = open.router.reply(
    open.tx,
    { session: RECEIVER },
    { call, body: textBlocks("done"), refs: [], auto: true },
  );
  assert.deepStrictEqual(answered, ok({ delivered: true, closed: false }));
  assert.equal(open.rows.get(call)!.state, "done");
  assert.equal(open.rows.get(call)!.result, "done");
  assert.deepStrictEqual(open.announced, [
    {
      topic: APP_CALL_SETTLED_TOPIC,
      data: { app: "app_notes", call, state: "done", fail_reason: null },
    },
  ]);
  // 답은 받는 session 말고 어느 queue로도 가지 않는다(앱에는 queue가 없다).
  assert.equal(
    open.delivered.filter((one) => one.input.kind === "reply").length,
    0,
  );

  const other = open.router.appSender("app_other");
  assert.ok(other.ok);
  const second = open.router.route(open.tx, {
    ...base,
    from: sender.value,
    to: { session: RECEIVER },
    dedup: null,
  });
  assert.ok(second.ok && second.value.call !== null);
  const stolen = open.router.cancel(open.tx, other.value, {
    call: second.value.call as typeof call,
  });
  assert.ok(!stolen.ok && stolen.error.code === "forbidden");
});

test("an agent's outgoing non-ask call announces AGENT_CALL_SETTLED_TOPIC on reply, failure, and none-reply consume", () => {
  const world = setup({
    [SENDER]: target(SENDER, true),
    [RECEIVER]: child(),
    ses_sibling: target("ses_sibling", true),
  });
  const first = world.router.route(world.tx, {
    ...base,
    to: { session: RECEIVER },
    dedup: "d1",
  });
  assert.ok(first.ok && first.value.call !== null);
  const replyRes = world.router.reply(
    world.tx,
    { session: RECEIVER },
    {
      call: first.value.call as never,
      body: textBlocks("ok"),
      refs: [],
      auto: true,
    },
  );
  assert.ok(replyRes.ok);

  const second = world.router.route(world.tx, {
    ...base,
    to: { session: RECEIVER },
    dedup: "d2",
  });
  assert.ok(second.ok && second.value.call !== null);
  const failed = world.router.failReceivedBy(world.tx, RECEIVER);
  assert.ok(failed.ok);

  // 형제에게 보낸 말은 결과가 돌아오지 않아 받는 turn이 가져가면 끝난다.
  const third = world.router.route(world.tx, {
    ...base,
    to: { session: "ses_sibling" },
    dedup: "d3",
  });
  assert.ok(third.ok && third.value.call !== null);
  const consumed = world.router.markConsumed(world.tx, third.value.call);
  assert.ok(consumed.ok);

  assert.deepStrictEqual(world.announced, [
    {
      topic: AGENT_CALL_SETTLED_TOPIC,
      data: {
        session: SENDER,
        call: first.value.call,
        state: "done",
        fail_reason: null,
      },
    },
    {
      topic: AGENT_CALL_SETTLED_TOPIC,
      data: {
        session: SENDER,
        call: second.value.call,
        state: "failed",
        fail_reason: "receiver_ended",
      },
    },
    {
      topic: AGENT_CALL_SETTLED_TOPIC,
      data: {
        session: SENDER,
        call: third.value.call,
        state: "done",
        fail_reason: null,
      },
    },
  ]);
});

test("remoteWorkspaceOf resolves a missing local app slug from target folder_records or passes the raw slug through", () => {
  const SELF = "mch_00000000000000000000000001" as Id<"mch">;
  const TARGET = "mch_00000000000000000000000002" as Id<"mch">;
  const OTHER = "mch_00000000000000000000000003" as Id<"mch">;
  const APP_MASUP = "app_00000000000000000000000001" as Id<"app">;
  const APP_OTHER = "app_00000000000000000000000002" as Id<"app">;

  installRouterEnvironment({
    deps: () =>
      ({
        self: () => SELF,
        directory: {
          appIdOf: (ref: string) =>
            ref === "local-only"
              ? ok("app_00000000000000000000000099" as Id<"app">)
              : err({ code: "not_found", message: "app not found" }),
        } as SessionDirectory,
      }) as never,
    unattendedTurn: () => false,
  });

  const sqlWithRecords: Pick<Sql, "get" | "all"> = {
    get: () => undefined,
    all: () => [
      {
        origin: TARGET,
        kind: "app",
        key: APP_MASUP,
        record: JSON.stringify({
          app: APP_MASUP,
          slug: "masup",
          updated_at: "2026-11-26T00:00:00.000Z",
        }),
        destination: "computers",
        read_at: "2026-11-26T00:00:00.000Z",
        forgotten_at: null,
      },
      {
        origin: OTHER,
        kind: "app",
        key: APP_OTHER,
        record: JSON.stringify({
          app: APP_OTHER,
          slug: "only-on-other",
          updated_at: "2026-11-26T00:00:00.000Z",
        }),
        destination: "computers",
        read_at: "2026-11-26T00:00:00.000Z",
        forgotten_at: null,
      },
    ],
  };

  // 로컬에 있는 앱은 기존처럼 app_ ID로 푼다.
  assert.deepStrictEqual(
    remoteWorkspaceOf(
      sqlWithRecords,
      { app: "local-only" },
      "lophn",
      null,
      false,
      TARGET,
    ),
    ok({ app: "app_00000000000000000000000099" }),
  );
  // 로컬에 없어도 대상 기계의 folder_records에 있으면 그 app_ ID로 푼다.
  assert.deepStrictEqual(
    remoteWorkspaceOf(
      sqlWithRecords,
      { app: "masup" },
      "lophn",
      null,
      false,
      TARGET,
    ),
    ok({ app: APP_MASUP }),
  );
  // 다른 기계의 기록은 대상 기계와 다르면 섞어 쓰지 않고 원문 slug를 그대로 실어 보낸다.
  assert.deepStrictEqual(
    remoteWorkspaceOf(
      sqlWithRecords,
      { app: "only-on-other" },
      "lophn",
      null,
      false,
      TARGET,
    ),
    ok({ app: "only-on-other" }),
  );
  // folder_records에 아예 없거나 표가 없어도 not_found로 죽지 않고 원문 slug를 보낸다.
  assert.deepStrictEqual(
    remoteWorkspaceOf(
      {
        get: () => undefined,
        all: () => {
          throw new Error("no such table: folder_records");
        },
      },
      { app: "brand-new" },
      "lophn",
      null,
      false,
      TARGET,
    ),
    ok({ app: "brand-new" }),
  );
});

test("receiving a2a/agents and a2a/mail resolve app slugs and offline a2a listing reports offline clearly", async () => {
  const ORIGIN = "mch_00000000000000000000000010" as Id<"mch">;
  const SELF = "mch_00000000000000000000000011" as Id<"mch">;
  const APP_NOTES = "app_00000000000000000000000010" as Id<"app">;
  const APP_PRIVATE = "app_00000000000000000000000011" as Id<"app">;

  const card: AgentCard = {
    handle: "lophn",
    name: "Lophn",
    workspace: null,
    runtime: "lophn",
    modality: { input: ["text"], output: ["text"] },
    replies: ["none", "result"],
    diff: { plus: [], minus: [] },
    notes: [],
  };
  const seenWorkspaces: unknown[] = [];
  const lists = createA2aLists({
    policy: () => ({
      ...DEFAULT_CALL_POLICY,
      private: [{ kind: "app", id: APP_PRIVATE }],
    }),
    computers: () => [
      { machine: ORIGIN, device: "dev_pc", name: "MainHome", self: false },
      { machine: SELF, device: "dev_self", name: "Window", self: true },
    ],
    resolve: () =>
      ok({ machine: ORIGIN, device: "dev_pc", name: "MainHome", self: false }),
    call: async () =>
      err({ code: "unavailable", message: "peer disconnected" }),
    project: () => null,
    projectByIdentity: () => null,
    app: (ref) => {
      if (ref === APP_NOTES || ref === "notes") {
        return { id: APP_NOTES, name: "notes", archived: false };
      }
      if (ref === APP_PRIVATE || ref === "secret") {
        return { id: APP_PRIVATE, name: "secret", archived: false };
      }
      return null;
    },
    cards: async (workspace) => {
      seenWorkspaces.push(workspace);
      return ok([card]);
    },
    sender: () =>
      ok({ workspace: null, agent: lophnIdOf(null), name: "Lophn" }),
    remoteWorkspace: () => ok({ app: "notes" }),
  });

  const peerCtx = {
    principal: "device:dev_pc",
    actor: "user",
    scope: { operations: [], targets: {} },
    conditions: { process: "remote" },
    credential_ref: "cred_pc",
  } as AuthenticatedContext;

  const bySlug = await lists.agents(peerCtx, { workspace: { app: "notes" } });
  assert.ok(bySlug.ok && bySlug.value.found);
  assert.deepStrictEqual(seenWorkspaces, [{ kind: "app", id: APP_NOTES }]);

  // private 앱은 slug로 물어도 없는 것과 똑같이 숨긴다.
  const privBySlug = await lists.agents(peerCtx, {
    workspace: { app: "secret" },
  });
  assert.deepStrictEqual(privBySlug, ok({ found: false, cards: [] }));

  // 대상 컴퓨터가 offline이면 unavailable 코드와 함께 offline/unreachable 원인을 분명히 알린다.
  const agentCtx = {
    principal: "agent",
    actor: "agent:ses_00000000000000000000000001",
    scope: { operations: [], targets: {} },
    conditions: { session: "ses_00000000000000000000000001" },
    credential_ref: "cred_agent",
  } as AuthenticatedContext;
  const offline = await lists.machineAgents(agentCtx, {
    machine: "MainHome",
  });
  assert.ok(!offline.ok);
  assert.equal(offline.error.code, "unavailable");
  assert.match(offline.error.message, /is offline or unreachable/i);

  // a2a/mail 받는 쪽도 `{ app: slug }`를 로컬 앱 id로 풀어 callsMailApply에 넘긴다.
  installRouterEnvironment({
    deps: () =>
      ({
        self: () => SELF,
        directory: {
          appIdOf: (ref: string) =>
            ref === "notes"
              ? ok(APP_NOTES)
              : err({ code: "not_found", message: "app not found" }),
        } as SessionDirectory,
      }) as never,
    unattendedTurn: () => false,
  });
  const appliedMails: unknown[] = [];
  const handleMail = mailHandler({
    command: async (_route, input) => {
      appliedMails.push(input);
      return ok({ delivery: "running", reason: null, session: null });
    },
    sql: { get: () => undefined, all: () => [] },
    policy: () => DEFAULT_CALL_POLICY,
    computers: () => [
      { machine: ORIGIN, device: "dev_pc", name: "MainHome", self: false },
    ],
    resolve: () =>
      ok({ machine: ORIGIN, device: "dev_pc", name: "MainHome", self: false }),
    self: () => SELF,
    redact: (blocks) => [...blocks],
    projectName: () => null,
    kind: () => "computer",
    granted: () => false,
    requesterOf: () => ({
      kind: "agent",
      agent: "lophn_home",
      session: null,
      name: "Lophn",
    }),
    prepare: async () => ok(undefined),
    now: () => "2026-11-26T00:00:00.000Z",
    received: () => undefined,
    stepReport: async () => ok(null),
  } satisfies MailEntryDeps);

  const mailRes = await handleMail(peerCtx, {
    mail: {
      kind: "call",
      id: "mal_00000000000000000000000001",
      call: "cal_00000000000000000000000001",
      from: {
        machine: ORIGIN,
        agent: "lophn_home",
        session: null,
        name: "Lophn",
      },
      to_machine: SELF,
      seq: 1,
      sent_at: "2026-11-26T00:00:00.000Z",
      expires_at: "2026-12-03T00:00:00.000Z",
      address: { agent: "lophn", workspace: { app: "notes" } },
      reply: "none",
      body: textBlocks("hi"),
      unattended: false,
    },
  });
  assert.ok(mailRes.ok, JSON.stringify(mailRes));
  assert.equal(appliedMails.length, 1);
  assert.deepStrictEqual(
    (appliedMails[0] as { mail: { address: { workspace: unknown } } }).mail
      .address.workspace,
    { app: APP_NOTES },
  );
});

test("takeIn matches remote app.json by slug and rejects ambiguous slugs across distinct remote apps", async () => {
  const SELF = "mch_00000000000000000000000020" as Id<"mch">;
  const PEER_A = "mch_00000000000000000000000021" as Id<"mch">;
  const PEER_B = "mch_00000000000000000000000022" as Id<"mch">;
  const APP_A = "app_00000000000000000000000021" as Id<"app">;
  const APP_B = "app_00000000000000000000000022" as Id<"app">;
  const COMMIT = "a".repeat(40);

  const makeCopy = (
    origin: Id<"mch">,
    app: Id<"app">,
    slug: string,
  ): FolderAppRecordCopy => ({
    origin,
    destination: "computers",
    record: {
      format: 1,
      machine: origin,
      app,
      slug,
      name: slug,
      description: "",
      sync_to: null,
      active_release: {
        code_commit: COMMIT,
        data_schema: 1,
        created_at: "2026-11-26T00:00:00.000Z",
      },
      data: { head: 0, snapshot: null },
      source: { head: 1 },
      read: {},
      settled: null,
      horizon: null,
      revision: 1,
      updated_at: "2026-11-26T00:00:00.000Z",
    },
  });

  const single = [makeCopy(PEER_A, APP_A, "masup")];
  assert.equal(pickRecord(single, "masup")?.record.app, APP_A);

  const host = {
    app: (id: Id<"app">) =>
      ok(
        id === APP_A
          ? {
              slug: "masup",
              source_path: "/tmp/masup",
              revision: "1",
              code_commit: COMMIT,
            }
          : null,
      ),
    releaseWithCommit: () => ok("rel_00000000000000000000000001" as Id<"rel">),
  } as unknown as FolderAppsHost;

  const taken = await takeIn(
    {
      machine: () => SELF,
      records: () => single,
    } as unknown as FolderAppsDeps,
    host,
    { app: "masup" },
  );
  assert.ok(taken.ok, JSON.stringify(taken));
  assert.equal(taken.value.app, APP_A);
  assert.equal(taken.value.installed, "existing");

  // 서로 다른 앱 둘이 같은 slug를 쓰면 id나 --from을 요구한다.
  const ambiguous = await takeIn(
    {
      machine: () => SELF,
      records: () => [
        makeCopy(PEER_A, APP_A, "shared"),
        makeCopy(PEER_B, APP_B, "shared"),
      ],
    } as unknown as FolderAppsDeps,
    host,
    { app: "shared" },
  );
  assert.ok(!ambiguous.ok);
  assert.equal(ambiguous.error.code, "invalid_input");
  assert.match(ambiguous.error.message, /--from/);
});

test("carriesReason keeps detailed reasons for cross-computer/a2a commands while keeping file.read masked", async () => {
  for (const name of [
    "spawn",
    "message",
    "session.list",
    "agent.list",
    "send",
  ]) {
    for (const code of ["not_found", "unavailable", "conflict"]) {
      assert.equal(carriesReason(name, code), true, `${name} ${code}`);
    }
  }
  assert.equal(carriesReason("file.read", "not_found"), false);
  assert.equal(carriesReason("file.read", "unavailable"), false);

  const failing = (name: string, code: ErrorCode, message: string) =>
    defineTool({
      name,
      description: "fail",
      effect: "read",
      input: z.strictObject({}),
      routes: [],
      handler: () => Promise.resolve(err({ code, message })),
    });
  const ctx = {
    listed: [
      failing("spawn", "not_found", "no project demo on this computer"),
      failing(
        "session.list",
        "unavailable",
        "MainHome is offline or unreachable right now",
      ),
      failing("message", "not_found", "agent not found"),
      failing(
        "agent.list",
        "unavailable",
        "MainHome is offline or unreachable",
      ),
      failing("send", "not_found", "no such computer"),
      failing("file.read", "not_found", "secret path"),
    ],
  } as unknown as ToolContext;

  const summaryOf = async (wireName: string) =>
    (await executeToolCall(ctx, wireName, {})).result.summary;

  assert.equal(
    await summaryOf("spawn"),
    "tool target is not available: no project demo on this computer",
  );
  assert.equal(
    await summaryOf("session_list"),
    "tool is unavailable: MainHome is offline or unreachable right now",
  );
  assert.equal(
    await summaryOf("message"),
    "tool target is not available: agent not found",
  );
  assert.equal(
    await summaryOf("agent_list"),
    "tool is unavailable: MainHome is offline or unreachable",
  );
  assert.equal(
    await summaryOf("send"),
    "tool target is not available: no such computer",
  );
  assert.equal(await summaryOf("file_read"), "tool target is not available");
});

test("workflow step routing passes workflowOrigin on open and emits StateChanged for sessions", () => {
  const { tx, router, announced, openedOptions } = setup({
    [RECEIVER]: target(RECEIVER, true),
  });
  const origin = {
    project: "prj_00000000000000000000000001" as Id<"prj">,
    workflow: "feature-cleanroom",
    instance: "wfi_00000000000000000000000001" as Id<"wfi">,
    step: "design",
  };
  const routed = router.route(tx, {
    from: { kind: "program" },
    to: { agent: "lophn" },
    reply: "result",
    body: textBlocks("design step"),
    refs: [],
    reply_to: null,
    dedup: null,
    kind: "call",
    delivery: "next_turn",
    workflow: { instance: origin.instance, task: "design#1" },
    workflowOrigin: origin,
    open: "tab",
    unattended: false,
  });
  assert.ok(routed.ok);
  assert.deepStrictEqual(openedOptions[0]?.workflowOrigin, origin);
  assert.ok(
    announced.some(
      (one) =>
        one.topic === STATE_CHANGED_TOPIC &&
        Array.isArray(one.data) &&
        one.data.some(
          (change: { name?: string; id?: string | null }) =>
            change.name === "sessions" && change.id === RECEIVER,
        ),
    ),
  );
});
