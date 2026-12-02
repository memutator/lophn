import assert from "node:assert/strict";
import { test } from "node:test";
import { err, ok } from "../../base/mod.ts";
import type { AgentCallRow } from "../../protocol/lophn-agent/calls.ts";
import { textBlocks } from "../../protocol/lophn-agent/content-block.ts";
import type { CommandDefinition, Tx } from "../../protocol/server/mod.ts";
import { ROUTER_COMMANDS } from "./commands.ts";
import { installRouterEnvironment } from "./environment.ts";
import type { RoutedInput, TargetSession } from "./ports.ts";

// 권한 경계다. call과 답의 unattended 표시는 보낸 쪽 입력이 아니라 core가 credential의 turn mode에서 찍는다.
// 표시가 빠지면 사람 없이 도는 사슬이 attended로 새어 shell `ask`에 멈춘다.

const id = (prefix: string, n: number) =>
  `${prefix}_${String(n).padStart(26, "0")}`;
const SENDER = id("ses", 1);
const RECEIVER = id("ses", 2);
const MODES: Record<string, string> = {
  [id("trn", 1)]: "attended",
  [id("trn", 2)]: "unattended",
  [id("trn", 3)]: "skip",
};

function world() {
  let counter = 0;
  const rows = new Map<string, AgentCallRow>();
  const delivered: RoutedInput[] = [];
  const target = (session: string): TargetSession => ({
    session: session as TargetSession["session"],
    transport: "lophn",
    agent: { agent: "lophn_home", workspace: null },
    accepting: true,
    open: true,
    workspace_archived: false,
    spawned_by: null,
    opened_by_machine: null,
    virtual_parent: null,
    editor: null,
    runs_on: null,
    held: false,
  });
  installRouterEnvironment({
    unattendedTurn: (_view, turn) => MODES[turn] === "unattended",
    deps: () => ({
      announce: () => {},
      directory: {
        find: (session) => target(session),
        resolveAddress: () => ok({ agent: "lophn_home", workspace: null }),
        archive: () => ok(false),
        listAround: () => ({ listed: [], omitted: 0 }),
        reopen: () => ok(undefined),
        membersOn: () => [],
        membersFrom: () => [],
        membersUnder: () => [],
        setWorkflowOrigin: () => {},
        openMember: () =>
          err({ code: "forbidden", message: "not in this test" }),
        open: (_tx, _agent, _opener, spawnedBy) =>
          ok({ ...target(RECEIVER), spawned_by: spawnedBy }),
        app: () => null,
        accepts: () => null,
        projectOfIdentity: () => null,
        identityOfProject: () => ok("pri_test"),
        appIdOf: () => err({ code: "not_found", message: "app not found" }),
      },
      outbox: {} as never,
      seen: {} as never,
      self: () => "mch_self",
      steps: {} as never,
      transport: {
        deliver: (_tx, _to, input) => {
          delivered.push(input);
          return ok(undefined);
        },
        cancel: () => ok(undefined),
        withdraw: () => ok(undefined),
      },
      store: {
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
        move: (_tx, call, to, reason) => {
          const moved = { ...rows.get(call)!, state: to, fail_reason: reason };
          rows.set(call, moved);
          return ok(moved);
        },
        consumed: () => true,
        markConsumed: () => ok(undefined),
        setDelivery: () => ok(undefined),
        lost: () => [],
        takenResults: () => [],
        heldResults: () => [],
        openReceivedBy: () => [],
        openAsksSentBy: () => [],
        openSentFromRemote: () => [],
      },
    }),
  });
  const tx = {
    now: () => "2026-11-01T00:00:00.000Z",
    newId: (prefix: string) => id(prefix, 100 + ++counter),
    port: () => ({ principal: () => "agent" }),
  } as unknown as Tx;
  return { tx, rows, delivered };
}

function handle(method: string) {
  return ROUTER_COMMANDS.find(
    (command) => command.route.method === method,
  ) as unknown as CommandDefinition;
}

test("spawn stamps unattended from the turn the caller's session is running, on the input and the call row", () => {
  for (const [turn, mode] of Object.entries(MODES)) {
    const { tx, rows, delivered } = world();
    const spawned = handle("spawn").handle(
      Object.assign(tx, {
        port: () => ({ principal: () => "agent", push: () => {} }),
        // 그 session이 지금 도는 ledger turn이다(harness 자격에는 turn이 없다).
        sql: { get: () => ({ id: turn }) },
      }),
      { actor: `agent:${SENDER}` } as never,
      {
        agent: "lophn",
        body: textBlocks("do it"),
        dedup: "tool-1",
      },
      {},
    );
    assert.ok(spawned.ok, JSON.stringify(spawned));
    const call = (spawned.value as { call: string }).call;
    assert.deepStrictEqual(
      [delivered.at(-1)!.unattended, rows.get(call)!.unattended],
      [mode === "unattended", mode === "unattended"],
    );
    // 맡긴 일의 결과는 돌아온다(보낸 쪽이 받는 쪽의 부모다).
    assert.deepStrictEqual(rows.get(call)!.reply, "result");
  }
});

test("resume pushes TEAM_SPAWNED_TOPIC after commit so the revived child reopens its tab", () => {
  const { tx, rows } = world();
  const pushed: { topic: string; data: unknown }[] = [];
  const child = id("ses", 2);
  const parent = id("ses", 1);
  // world()의 directory.find를 덮어 보관된 자식으로 만든다.
  const prevEnv = installRouterEnvironment;
  void prevEnv;
  const archivedChild: TargetSession = {
    session: child as TargetSession["session"],
    transport: "lophn",
    agent: { agent: "lophn_home", workspace: null },
    accepting: false,
    open: false,
    workspace_archived: false,
    spawned_by: parent as TargetSession["spawned_by"],
    opened_by_machine: null,
    virtual_parent: null,
    editor: null,
    runs_on: null,
    held: false,
  };
  const openParent: TargetSession = {
    ...archivedChild,
    session: parent as TargetSession["session"],
    accepting: true,
    open: true,
    spawned_by: null,
  };
  let reopened = false;
  installRouterEnvironment({
    unattendedTurn: () => false,
    deps: () => ({
      announce: () => {},
      directory: {
        find: (session) => {
          if (session === parent) return openParent;
          if (session === child) {
            return reopened
              ? { ...archivedChild, accepting: true, open: true }
              : archivedChild;
          }
          return null;
        },
        resolveAddress: () => ok({ agent: "lophn_home", workspace: null }),
        archive: () => ok(false),
        listAround: () => ({ listed: [], omitted: 0 }),
        reopen: () => {
          reopened = true;
          return ok(undefined);
        },
        membersOn: () => [],
        membersFrom: () => [],
        membersUnder: () => [],
        setWorkflowOrigin: () => {},
        openMember: () =>
          err({ code: "forbidden", message: "not in this test" }),
        open: () => err({ code: "forbidden", message: "not in this test" }),
        app: () => null,
        accepts: () => null,
        projectOfIdentity: () => null,
        identityOfProject: () => ok("pri_test"),
        appIdOf: () => err({ code: "not_found", message: "app not found" }),
      },
      outbox: {} as never,
      seen: {} as never,
      self: () => "mch_self",
      steps: {} as never,
      transport: {
        deliver: () => ok(undefined),
        cancel: () => ok(undefined),
        withdraw: () => ok(undefined),
      },
      store: {
        insert: (_tx, record) => {
          rows.set(record.call, record);
          return ok(undefined);
        },
        byDedup: () => null,
        read: (_tx, call) => rows.get(call) ?? null,
        memberCall: () => null,
        move: (_tx, call, to, reason) =>
          ok({ ...rows.get(call)!, state: to, fail_reason: reason }),
        consumed: () => true,
        markConsumed: () => ok(undefined),
        setDelivery: () => ok(undefined),
        lost: () => [],
        takenResults: () => [],
        heldResults: () => [],
        openReceivedBy: () => [],
        openAsksSentBy: () => [],
        openSentFromRemote: () => [],
      },
    }),
  });
  const resumed = handle("resume").handle(
    Object.assign(tx, {
      port: () => ({
        principal: () => "agent",
        push: (topic: string, data: unknown) => {
          pushed.push({ topic, data });
        },
      }),
      sql: { get: () => undefined },
    }),
    { actor: `agent:${parent}` } as never,
    { session: child, body: textBlocks("continue"), dedup: "resume-1" },
    {},
  );
  assert.ok(resumed.ok, JSON.stringify(resumed));
  assert.deepStrictEqual(pushed, [
    {
      topic: "router.team-spawned",
      data: { parent, child, relation: "peer" },
    },
  ]);
});
