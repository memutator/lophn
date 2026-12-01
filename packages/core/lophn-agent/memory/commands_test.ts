import assert from "node:assert/strict";
import { test } from "node:test";
import { OBJECT_DECLARATIONS } from "../../main/daemon/object-declarations.ts";
import { MEMORY_MAX_BYTES } from "../../../protocol/lophn-agent/tool-lists.ts";
import { createMemoryCommands, memoryCommands } from "./commands.ts";
import { entriesOf } from "./store.ts";
import {
  AGT,
  AGT_B,
  APP,
  PRJ,
  seedSession,
  setupLedger,
} from "./test-ledger.ts";

// agent의 memory 쓰기가 자기 범위를 넘으면 다른 workspace나 agent의 글을 잃거나 오염시킨다. 범위는 부른 session의 agent만이 정한다.
test("agent는 자기 범위의 항목만 더하고 고치고 지우며 범위 합이 8 KiB를 넘는 쓰기는 거절된다", () => {
  const { db, tx, ctxOf } = setupLedger(OBJECT_DECLARATIONS);
  db.exec(
    `insert into projects (id) values ('${PRJ}'); insert into apps (id) values ('${APP}'); insert into agents (id) values ('${AGT}'), ('${AGT_B}');`,
  );
  const home = seedSession(db, 1, "lophn_home");
  const project = seedSession(db, 2, `lophn_${PRJ}`);
  const custom = seedSession(db, 3, AGT);
  const otherCustom = seedSession(db, 4, AGT_B);
  const coding = seedSession(db, 5, "unknown_agent");
  const as = (session: string) => ctxOf(`agent:${session}`);
  const add = (session: string, call: string, text: string) =>
    memoryCommands.add.handle(
      tx,
      as(session) as never,
      {
        text,
        tool_call: call as never,
      },
      {} as never,
    );

  const global = add(home.session, home.tool_call, "the person works nights");
  const workspace = add(project.session, project.tool_call, "ship on fridays");
  const own = add(custom.session, custom.tool_call, "prefers short answers");
  assert.ok(global.ok && workspace.ok && own.ok);
  assert.deepEqual(global.ok && global.value.entry.scope, { kind: "global" });
  assert.deepEqual(workspace.ok && workspace.value.entry.scope, {
    kind: "workspace",
    workspace: { kind: "project", id: PRJ },
  });
  assert.deepEqual(own.ok && own.value.entry.scope, {
    kind: "agent",
    agent: AGT,
  });

  const touch = (session: string, call: string, entry: string) => [
    memoryCommands.update.handle(
      tx,
      as(session) as never,
      {
        entry: entry as never,
        text: "changed",
        tool_call: call as never,
      },
      {} as never,
    ),
    memoryCommands.remove.handle(
      tx,
      as(session) as never,
      {
        entry: entry as never,
        tool_call: call as never,
      },
      {} as never,
    ),
  ];
  const theirs = {
    global: global.ok ? global.value.entry.id : "",
    workspace: workspace.ok ? workspace.value.entry.id : "",
    own: own.ok ? own.value.entry.id : "",
  };
  // 사람이 만든 agent는 global·workspace memory와 다른 agent의 항목에, project lophn은 global과 다른 workspace의 항목에 닿지 못한다.
  const denied = [
    ...touch(custom.session, custom.tool_call, theirs.global),
    ...touch(custom.session, custom.tool_call, theirs.workspace),
    ...touch(otherCustom.session, otherCustom.tool_call, theirs.own),
    ...touch(project.session, project.tool_call, theirs.global),
    ...touch(project.session, project.tool_call, theirs.own),
    ...touch(home.session, home.tool_call, theirs.workspace),
  ];
  for (const result of denied) {
    assert.ok(!result.ok && result.error.code === "forbidden");
  }
  // 자기 항목은 고치고 지운다. 도는 turn의 tool call이 아니거나 범위를 직접 고르면 거절된다.
  const edited = touch(project.session, project.tool_call, theirs.workspace);
  assert.ok(edited[0]!.ok && edited[1]!.ok);
  const wrongCall = add(project.session, custom.tool_call, "x");
  assert.ok(!wrongCall.ok && wrongCall.error.code === "invalid_input");
  const chosen = memoryCommands.add.handle(
    tx,
    as(project.session) as never,
    {
      scope: { kind: "global" },
      text: "x",
      tool_call: project.tool_call as never,
    },
    {} as never,
  );
  assert.ok(!chosen.ok && chosen.error.code === "invalid_input");
  const noMemory = add(coding.session, coding.tool_call, "x");
  assert.ok(!noMemory.ok && noMemory.error.code === "forbidden");

  // 8 KiB를 넘는 쓰기는 지금 크기와 함께 거절되고 항목은 그대로다.
  const chunk = "a".repeat(MEMORY_MAX_BYTES - 40);
  const filled = add(custom.session, custom.tool_call, chunk);
  assert.ok(filled.ok);
  const over = add(custom.session, custom.tool_call, "b".repeat(100));
  assert.ok(!over.ok && over.error.code === "invalid_input");
  assert.match(over.ok ? "" : over.error.message, /bytes now/);
  const grown = memoryCommands.update.handle(
    tx,
    as(custom.session) as never,
    {
      entry: (filled.ok ? filled.value.entry.id : "") as never,
      text: "a".repeat(MEMORY_MAX_BYTES + 1),
      tool_call: custom.tool_call as never,
    },
    {} as never,
  );
  assert.ok(!grown.ok && grown.error.code === "invalid_input");
  assert.equal(
    entriesOf(tx.sql, { kind: "agent", agent: AGT as never })
      .map((entry) => entry.text.length)
      .join(),
    `${"prefers short answers".length},${chunk.length}`,
  );
  // 글 안의 id는 있는 object여야 한다.
  const missing = add(
    custom.session,
    custom.tool_call,
    `see app_0ccccccccccccccccccccccccc`,
  );
  assert.ok(!missing.ok && missing.error.code === "invalid_input");
});

// harness turn에는 tool call이 없다. 자격이 묶인 turn이 이 session의 도는 turn일 때만 쓰고, 쓴 항목은 session의 workspace memory에 남는다.
test("harness session은 tool call 없이 자기 turn에서 session의 workspace memory를 쓰고, 다른 session의 turn으로는 거절된다", () => {
  const { db, tx, ctxOf } = setupLedger(OBJECT_DECLARATIONS);
  db.exec(`insert into projects (id) values ('${PRJ}');`);
  const inProject = seedSession(db, 1, "coding_claude", 1, {
    kind: "project",
    id: PRJ,
  });
  const atHome = seedSession(db, 2, "coding_codex");
  const as = (session: string, turn: string | undefined) => ({
    ...ctxOf(`agent:${session}`),
    conditions: turn === undefined ? {} : { turn },
  });
  const write = (who: ReturnType<typeof as>, text: string) =>
    memoryCommands.add.handle(tx, who as never, { text }, {} as never);

  const added = write(as(inProject.session, inProject.turn), "use pnpm here");
  assert.ok(added.ok);
  assert.deepEqual(added.ok && added.value.entry.scope, {
    kind: "workspace",
    workspace: { kind: "project", id: PRJ },
  });
  assert.equal(added.ok && added.value.entry.session, inProject.session);
  // Home의 harness는 global memory를 쓴다.
  const global = write(as(atHome.session, atHome.turn), "works nights");
  assert.deepEqual(global.ok && global.value.entry.scope, { kind: "global" });

  // 사람이 탭에서 친 turn은 ledger turn 행 없이 자격만 있다: 행이 없으면 받는다.
  const typed = write(as(inProject.session, "trn_typed_by_person"), "typed");
  assert.ok(typed.ok);

  // 다른 session의 turn이나 turn 없는 자격은 거절되고, 항목은 그 범위 것만 고친다.
  for (const who of [
    as(inProject.session, atHome.turn),
    as(inProject.session, undefined),
  ]) {
    const denied = write(who, "x");
    assert.ok(!denied.ok && denied.error.code === "forbidden");
  }
  const entry = added.ok ? added.value.entry.id : "";
  const foreign = memoryCommands.remove.handle(
    tx,
    as(atHome.session, atHome.turn) as never,
    { entry } as never,
    {} as never,
  );
  assert.ok(!foreign.ok && foreign.error.code === "forbidden");
  const own = memoryCommands.remove.handle(
    tx,
    as(inProject.session, inProject.turn) as never,
    { entry } as never,
    {} as never,
  );
  assert.ok(own.ok);
});

// 글 안의 id와 사람이 고른 범위의 주인은 지금 있는 object여야 한다. 없는 것을 받으면 지워진 대상을 가리키는 항목이 생긴다.
test("글 안의 app·project·agent id와 사람이 고른 범위의 주인은 있어야 하고 없으면 거절된다", () => {
  const { db, tx, ctxOf } = setupLedger(OBJECT_DECLARATIONS);
  db.exec(
    `insert into projects (id) values ('${PRJ}'); insert into apps (id) values ('${APP}'); insert into agents (id) values ('${AGT}');`,
  );
  const gone = {
    app: "app_0ccccccccccccccccccccccccc",
    project: "prj_0ccccccccccccccccccccccccc",
    agent: "agt_0ccccccccccccccccccccccccc",
  };
  const person = (input: object) =>
    memoryCommands.add.handle(
      tx,
      ctxOf("user") as never,
      input as never,
      {} as never,
    );
  const global = { kind: "global" };
  for (const [id, text] of [
    [APP, "an app"],
    [PRJ, "a project"],
    [AGT, "an agent"],
  ] as const) {
    assert.ok(person({ scope: global, text: `see ${id} ${text}` }).ok, id);
  }
  for (const id of Object.values(gone)) {
    const missing = person({ scope: global, text: `see ${id}` });
    assert.ok(!missing.ok && missing.error.code === "invalid_input", id);
  }
  // 사람이 없는 project·app·agent 범위에 쓰면 not_found이고 있는 범위에는 쓴다.
  const scopes = [
    { kind: "workspace", workspace: { kind: "project", id: PRJ } },
    { kind: "workspace", workspace: { kind: "app", id: APP } },
    { kind: "agent", agent: AGT },
  ];
  for (const scope of scopes) assert.ok(person({ scope, text: "ok" }).ok);
  const noScopes = [
    { kind: "workspace", workspace: { kind: "project", id: gone.project } },
    { kind: "workspace", workspace: { kind: "app", id: gone.app } },
    { kind: "agent", agent: gone.agent },
  ];
  for (const scope of noScopes) {
    const denied = person({ scope, text: "x" });
    assert.ok(!denied.ok && denied.error.code === "not_found");
  }
});

// 정의 `memory_write`가 false인 agent의 session은 route에서도 거절된다(`lophn` tool 목록에서 빼는 것만으로는 CLI와 harness가 닿는다).
test("memory 쓰기가 꺼진 agent의 session은 쓰지 못하고 다른 agent는 쓴다", () => {
  const { db, tx, ctxOf } = setupLedger(OBJECT_DECLARATIONS);
  db.exec(`insert into agents (id) values ('${AGT}'), ('${AGT_B}')`);
  const off = seedSession(db, 1, AGT);
  const on = seedSession(db, 2, AGT_B);
  const commands = createMemoryCommands((_sql, agent) => agent !== AGT);
  const add = (run: { session: string; tool_call: string }) =>
    commands.add.handle(
      tx,
      ctxOf(`agent:${run.session}`) as never,
      { text: "a note", tool_call: run.tool_call as never },
      {} as never,
    );
  const refused = add(off);
  assert.ok(!refused.ok && refused.error.code === "forbidden");
  assert.ok(add(on).ok);
  assert.deepEqual(entriesOf(tx.sql, { kind: "agent", agent: AGT }).length, 0);
});
