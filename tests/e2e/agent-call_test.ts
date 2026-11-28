// 세 질문
// - contract: boundary `router`(spawn·message의 왕복, 닿는 범위는 부모·자식·형제뿐이다, 죽은 session은 conflict, 받은 일의 결과는 받은 session의 turn이
//   끝날 때 부모에게 저절로 돌아간다, 늦은 실패는 보낸 쪽에 한 번만 돌아간다, 재시작에 사라지지 않는다), `agent-sessions`(받는 session의 끝이 call을 닫는다),
//   `agent-tools`(`lophn spawn|message|session list|session end`).
// - 현실적 회귀: 자식의 마지막 응답이 부모의 새 입력이 되지 못하는 것(lophn runtime 포함), 부모에게 보낸 message에 자동 답이 붙어 보낸 쪽이 쓸데없이 다시
//   깨는 것, 조카에게 닿는 것, 죽은 session에 보낸 message가 session을 다시 열거나 accepted로 남는 것, 부모가 닫혔는데 자식의 결과가 닫힌 session을 다시
//   여는 것, 재시작에 일하던 call이 말없이 사라지는 것, 사람 message보다 call이 먼저 turn이 되는 것.
// - 왜 지금 test로 못 잡나: router_test는 Router와 가짜 저장소만 보고 turn-result_test는 가짜 port만 본다. 두 session의 model turn이 서로 얽히는 왕복과
//   재시작 복구는 process를 건너야 하고, fake는 줄(lane) 없이는 session 둘이 동시에 부를 때 순서가 갈린다.
//
// 행의 fake 대답이 3개를 넘는다(README 정한 것 11의 예외): 보내는 session A와 받는 session B가 각자 turn을 돌고 서로의 입력을 기다려야 하는 flow라 한 행이
// 4~5개가 된다. 대신 단계와 단정 상한은 지킨다. 줄은 요청의 tool 목록으로 가른다(home은 `app create`, project는 file_write(`app create`·`release prepare` 없이)).
// 한 줄에 session 둘이 동시에 요청하는 행은 두지 않는다(대답 순서가 갈린다).
//
// 같은 tool call id를 두 번 넣어도 core는 tool call마다 새 tcl id를 만들고 Router의 dedup 키는 그 tcl id라서 retry 흉내가 안 된다. dedup 규칙은
// router_test.ts가 지킨다. 끝난 session에 보낸 message와 archive·지움이 받은 call을 닫는 것은 session_test.ts가 본다.
//
// core는 file 전체에서 하나다. 앞 행의 session을 이어 쓰는 행은 그렇게 쓴다고 적는다. 재시작 행은 core를 바꾸므로 마지막이다.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { test } from "node:test";
import {
  type AgentId,
  agentCallRead,
  archiveSession,
  lophnIdOf,
  receivedMessageList,
  type Workspace,
  workspaceSessionList,
  workspaceSessionRead,
} from "../../packages/protocol/lophn-agent/mod.ts";
import {
  connectFakeProvider,
  decide,
  openLophnSession,
  openProject,
  say,
  settle,
  turnsOf,
  until,
  waitPermission,
  waitTurnEnd,
} from "../support/core/human.ts";
import { bootCore, type Core, createRun } from "../support/core/mod.ts";
import { shellAsk } from "../support/core/shell-ask.ts";
import {
  lophnCall,
  lophnCommands,
  lophnReply,
} from "../support/fake-server/lophn.ts";
import {
  type FakeServer,
  type JournalEntry,
  type Lane,
  type Reply,
  type Step,
  startFakeServer,
} from "../support/fake-server/mod.ts";
import { lastToolResult, toolNames } from "../support/fake-server/probe.ts";

// workspace 종류 둘은 부를 수 있는 명령과 native tool로 가른다.
const HOME: Lane = {
  name: "home",
  match: (r) => lophnCommands(r).includes("app create"),
};
const PROJECT: Lane = {
  name: "project",
  match: (r) =>
    toolNames(r).includes("file_write") &&
    !lophnCommands(r).includes("app create") &&
    !lophnCommands(r).includes("release prepare"),
};

const text = (value: string): Step => ({
  reply: { kind: "text", text: value },
});

const tool = (id: string, line: string, input?: unknown): Step => ({
  reply: lophnReply(id, line, input),
});

// 요청의 입력에 적힌 보낸 agent session(`<lophn-call from="agent:ses_...">`, `<lophn-reply ... from="agent:ses_...">`)이다. 다음 turn의
// history에는 앞 turn의 tool 결과가 없고 이 글만 부모·자식의 id를 알려 준다.
function senderOf(request: JournalEntry): string {
  const found = JSON.stringify(request.body).match(
    /agent:(ses_[0-9a-hjkmnp-tv-z]{26})/,
  );
  if (found === null) throw new Error("요청에 보낸 agent session이 없다");
  return found[1];
}

// 요청에 있는 보낸 session으로 tool을 부른다.
function toSender(
  id: string,
  line: string,
  input: (sender: string) => unknown,
): Step {
  return {
    reply: (request): Reply => ({
      kind: "tool",
      calls: [lophnCall(id, line, input(senderOf(request)))],
    }),
  };
}

// tool_result 글은 JSON이다. 성공은 content에 내용이 있고, 실패는 status가 failure이고 code가 있다.
type Outcome = {
  status: string;
  code?: string;
  content: Record<string, unknown> | null;
};
function outcomeOf(request: JournalEntry, id: string): Outcome {
  const raw = lastToolResult(request, id);
  assert.ok(raw !== undefined, `요청에 ${id}의 tool_result가 없다`);
  return JSON.parse(raw) as Outcome;
}

const lane = (fake: FakeServer, name: string) =>
  fake.journal().filter((entry) => entry.lane === name);

function assertNoMismatch(fake: FakeServer) {
  assert.deepStrictEqual(
    fake
      .journal()
      .filter((entry) => entry.mismatch !== null)
      .map((entry) => `#${entry.n} ${entry.lane}: ${entry.mismatch}`),
    [],
  );
}

async function sessionIds(
  core: Core,
  agent: AgentId,
  workspace: Workspace | null,
): Promise<string[]> {
  const { sessions } = await core.call(workspaceSessionList, {
    agent,
    workspace,
  });
  return sessions.map((session) => session.id);
}

// known에 없던 session이 열릴 때까지 기다려 그 id를 돌려준다.
async function opened(
  core: Core,
  agent: AgentId,
  workspace: Workspace | null,
  known: string[],
): Promise<string> {
  return await until("새 session이 열림", async () =>
    (await sessionIds(core, agent, workspace)).find(
      (id) => !known.includes(id),
    ),
  );
}

async function messagesOf(core: Core, session: string) {
  return (await core.call(receivedMessageList, { session })).messages;
}

// 받은 session이 agent에게서 받은 첫 call message에서 call id를 읽는다.
async function callOf(core: Core, receiver: string): Promise<string> {
  return await until(
    "받은 call이 기록됨",
    async () =>
      (await messagesOf(core, receiver)).find(
        (m) => m.call !== null && m.from.kind === "agent",
      )?.call ?? undefined,
  );
}

async function callRecord(core: Core, call: string) {
  return (await core.call(agentCallRead, { call })).call;
}

async function archive(core: Core, session: string): Promise<void> {
  const { session: current } = await core.call(workspaceSessionRead, {
    session,
  });
  await core.call(
    archiveSession,
    { session },
    {
      state_seq: current.state_seq,
    },
  );
}

const repliesTo = async (core: Core, session: string, call: string) =>
  (await messagesOf(core, session)).filter((m) => m.reply_to === call);

test("E2E agent 사이 spawn·message는 자식의 결과가 부모에게 저절로 돌아오고 닿는 범위를 지키며, 재시작해도 보낸 쪽이 실패를 한 번 받는다", async (t) => {
  const run = await createRun();
  const fake = await startFakeServer();
  let core: Core | undefined;
  try {
    core = await bootCore(run);
    await connectFakeProvider(core, fake);
    const folder = `${run.work}/proj`;
    await mkdir(folder);
    const { project } = await openProject(core, folder);
    // 받는 쪽은 그 project workspace의 lophn이다.
    const atProject: Workspace = { kind: "project", id: project };
    const lophnAtProject = lophnIdOf(atProject);
    const spawnProject = { agent: "lophn", workspace: { project: "proj" } };
    const c = core;
    // 실패하면 어느 요청이 어느 줄로 갔고 무엇이 어긋났는지 같이 보인다.
    const step = (name: string, body: () => Promise<void>) =>
      t.test(name, async () => {
        try {
          await body();
        } catch (error) {
          const journal = fake
            .journal()
            .map((e) => `#${e.n} ${e.lane} ${e.mismatch ?? ""}`)
            .join("; ");
          throw new Error(
            `${
              error instanceof Error ? error.message : error
            }\nfake: ${journal}`,
            { cause: error },
          );
        }
      });

    // 첫 행이 만들고 뒤 행이 이어 쓴다: 부모 a(Home lophn)와 그 자식 child(project lophn).
    let a = "";
    let child = "";
    // reach 행이 만든 a의 형제(project lophn). session-end 행이 이어 쓴다.
    let peer = "";

    await step(
      "spawn-result: 부모가 연 자식의 마지막 응답이 부모의 새 입력으로 저절로 돌아오고, 자식에게 다시 보낸 message도 같다",
      async () => {
        fake.reset();
        fake.script(
          [
            tool("c1", "spawn", { ...spawnProject, body: "ping" }),
            text("sent"),
            // 자식의 결과가 오면 같은 자식에게 한 번 더 맡긴다.
            toSender("c2", "message", (sender) => ({
              session: sender,
              body: "again",
            })),
            text("asked again"),
            text("got both"),
          ],
          HOME,
        );
        fake.script([text("pong"), text("pong2")], PROJECT);
        const known = await sessionIds(c, lophnAtProject, atProject);
        a = await openLophnSession(c);
        await say(c, a, "ask the project. LOPHN-ONLY-MARK");
        child = await opened(c, lophnAtProject, atProject, known);
        await waitTurnEnd(c, child, 1);
        await waitTurnEnd(c, a, 2);
        assertNoMismatch(fake);

        const toA = lane(fake, "home");
        const toB = lane(fake, "project");
        // fake: spawn의 tool 결과는 session과 call이고 message의 결과는 accepted다. 둘 다 결과는 답이 아니다.
        const spawned = outcomeOf(toA[1], "c1").content as {
          session: string;
          call: string;
        };
        assert.deepStrictEqual(spawned.session, child);
        const messaged = outcomeOf(toA[3], "c2").content as { call: string };
        assert.deepStrictEqual(outcomeOf(toA[3], "c2").content, {
          call: messaged.call,
          state: "accepted",
          fail_reason: null,
        });
        // ledger: 자식 session은 하나만 열렸고 부모가 연 자식이다. 두 call 모두 자식의 응답으로 done이 됐다.
        assert.deepStrictEqual(
          (await sessionIds(c, lophnAtProject, atProject)).length,
          known.length + 1,
        );
        assert.deepStrictEqual(
          (await c.call(workspaceSessionRead, { session: child })).session
            .spawned_by,
          a,
        );
        for (const call of [spawned.call, messaged.call]) {
          const record = await callRecord(c, call);
          assert.deepStrictEqual(
            [record.state, record.reply],
            ["done", "result"],
          );
          assert.deepStrictEqual((await repliesTo(c, a, call)).length, 1);
        }
        // spawn으로 시작한 session도 제목이 있다(맡긴 글, 고정 글은 뺀다).
        const listed = await c.call(workspaceSessionList, {
          agent: lophnAtProject,
          workspace: atProject,
        });
        assert.deepStrictEqual(
          listed.sessions.find((session) => session.id === child)?.title,
          "ping",
        );
        // fake: 대화 원문이 아니라 body만 넘어가고, 자식은 일을 받았다는 고정 글과 결과가 저절로 돌아간다는 글을 본다(답 명령은 없다).
        // 자식의 응답이 부모의 셋째·다섯째 요청에 있다.
        const first = JSON.stringify(toB[0].body);
        assert.ok(first.includes("ping"));
        assert.ok(first.includes("You were spawned by your parent session"));
        assert.ok(first.includes("returns to the sender automatically"));
        assert.ok(!first.includes("LOPHN-ONLY-MARK"));
        assert.ok(JSON.stringify(toB[1].body).includes("again"));
        assert.ok(JSON.stringify(toA[2].body).includes("pong"));
        assert.ok(JSON.stringify(toA[4].body).includes("pong2"));
        // ledger: 부모의 첫 turn은 자식을 기다리지 않고 끝났고 결과는 그 뒤 새 turn을 열었다.
        const turns = await turnsOf(c, a);
        assert.deepStrictEqual(turns.length, 3);
        assert.deepStrictEqual(turns[0].outcome?.kind, "completed");
        assert.ok(turns[1].started_at >= turns[0].finished_at!);
      },
    );

    await step(
      "message-parent: 자식이 부모에게 보낸 message에는 자동 답이 없다",
      async () => {
        fake.reset();
        fake.script([text("noted")], HOME);
        fake.script(
          [
            toSender("up", "message", (parent) => ({
              session: parent,
              body: "fyi",
            })),
            text("told"),
          ],
          PROJECT,
        );
        const parentTurns = (await turnsOf(c, a)).length;
        const childTurns = (await turnsOf(c, child)).length;
        const replied = (await messagesOf(c, a)).filter(
          (m) => m.reply_to !== null,
        ).length;
        // 사람이 자식에게 말한 turn은 일을 받은 turn이 아니라 그 끝의 응답이 결과로 가지 않는다.
        await say(c, child, "tell your parent");
        await waitTurnEnd(c, child, childTurns);
        await waitTurnEnd(c, a, parentTurns);
        assertNoMismatch(fake);

        // ledger: 부모는 자식의 call 하나를 답 없는 call로 받았고 가져가며 done이 됐다. 자식의 마지막 응답은 부모에게 가지 않았다.
        // 앞 행이 받은 결과(reply_to가 있는 글)는 call 입력이 아니라 뺀다.
        const received = (await messagesOf(c, a)).filter(
          (m) =>
            m.call !== null && m.from.kind === "agent" && m.reply_to === null,
        );
        assert.deepStrictEqual(received.length, 1);
        assert.deepStrictEqual(
          [received[0].from, received[0].reply],
          [{ kind: "agent", session: child }, "none"],
        );
        assert.deepStrictEqual(
          (await callRecord(c, received[0].call!)).state,
          "done",
        );
        assert.deepStrictEqual((await turnsOf(c, a)).length, parentTurns + 1);
        assert.deepStrictEqual(
          (await messagesOf(c, a)).filter((m) => m.reply_to !== null).length,
          replied,
        );
        // fake: 부모의 요청은 하나, 자식의 요청은 둘이다.
        assert.deepStrictEqual(lane(fake, "home").length, 1);
        assert.deepStrictEqual(lane(fake, "project").length, 2);
      },
    );

    await step(
      "reach: 형제에게는 닿고(자동 답 없음), 조카와 죽은 session은 거절하고, 이름을 못 푼 spawn은 session을 열지 않는다",
      async () => {
        fake.reset();
        // 사람이 연 root끼리는 형제다. x가 보내는 쪽이고 child는 형제 a의 자식이라 x에게 닿지 않는다.
        const x = await openLophnSession(c);
        peer = await openLophnSession(c, atProject);
        const dead = await openLophnSession(c, atProject);
        await archive(c, dead);
        const projectBefore = await sessionIds(c, lophnAtProject, atProject);
        const childMessages = (await messagesOf(c, child)).length;
        fake.script(
          [
            {
              reply: {
                kind: "tool",
                calls: [
                  lophnCall("list", "session list"),
                  lophnCall("to-nephew", "message", {
                    session: child,
                    body: "hi",
                  }),
                  lophnCall("to-dead", "message", {
                    session: dead,
                    body: "hi",
                  }),
                  lophnCall("to-sibling", "message", {
                    session: peer,
                    body: "fyi",
                  }),
                  lophnCall("no-project", "spawn", {
                    agent: "lophn",
                    workspace: { project: "no-such-project" },
                    body: "hi",
                  }),
                ],
              },
            },
            text("done"),
          ],
          HOME,
        );
        fake.script([text("noted")], PROJECT);
        await say(c, x, "reach around");
        await waitTurnEnd(c, x);
        await waitTurnEnd(c, peer);
        assertNoMismatch(fake);

        const toX = lane(fake, "home");
        // fake: 목록은 닿는 session만 담고 칸이 정해져 있다. a는 형제이고 child(조카)는 없다.
        const rows = (
          outcomeOf(toX[1], "list").content as {
            sessions: { session: string; relation: string; state: string }[];
          }
        ).sessions;
        const sibling = rows.find((row) => row.session === a)!;
        assert.deepStrictEqual(
          [sibling.relation, sibling.state],
          ["sibling", "idle"],
        );
        assert.deepStrictEqual(Object.keys(sibling).sort(), [
          "agent",
          "last_answer",
          "name",
          "relation",
          "session",
          "state",
          "title",
          "workspace",
        ]);
        assert.deepStrictEqual(
          rows.find((row) => row.session === peer)?.relation,
          "sibling",
        );
        assert.ok(!rows.some((row) => row.session === child));
        // fake: 닿지 않으면 forbidden, 죽었으면 conflict, 이름을 못 풀면 not_found다.
        assert.deepStrictEqual(
          outcomeOf(toX[1], "to-nephew").code,
          "forbidden",
        );
        const refused = outcomeOf(toX[1], "to-dead");
        assert.deepStrictEqual(
          [refused.status, refused.code],
          ["failure", "conflict"],
        );
        assert.ok(JSON.stringify(refused).includes("is not alive"));
        assert.deepStrictEqual(
          outcomeOf(toX[1], "no-project").code,
          "not_found",
        );
        const sent = outcomeOf(toX[1], "to-sibling");
        assert.deepStrictEqual(
          [sent.status, sent.content?.state, sent.content?.fail_reason],
          ["success", "accepted", null],
        );
        // ledger: 형제는 call 하나를 답 없는 call로 받아 done이 됐다. 조카와 죽은 session은 아무것도 받지 않았고 새 session도 없다.
        const received = (await messagesOf(c, peer)).filter(
          (m) => m.call !== null,
        );
        assert.deepStrictEqual(
          [received.length, received[0].from, received[0].reply],
          [1, { kind: "agent", session: x }, "none"],
        );
        assert.deepStrictEqual(
          (await callRecord(c, String(sent.content?.call))).state,
          "done",
        );
        assert.deepStrictEqual(
          (await messagesOf(c, child)).length,
          childMessages,
        );
        assert.deepStrictEqual(await messagesOf(c, dead), []);
        assert.deepStrictEqual(
          await sessionIds(c, lophnAtProject, atProject),
          projectBefore,
        );
        // ledger: 보낸 x는 자동 답을 받지 않아 turn이 하나다.
        assert.deepStrictEqual((await turnsOf(c, x)).length, 1);
        assert.deepStrictEqual(
          (await messagesOf(c, x)).filter((m) => m.reply_to !== null),
          [],
        );
      },
    );

    await step(
      "session-end: 자기 자손은 끝내고 형제는 끝내지 못한다",
      async () => {
        fake.reset();
        fake.script(
          [
            {
              reply: {
                kind: "tool",
                calls: [
                  lophnCall("end-child", "session end", { session: child }),
                  lophnCall("end-sibling", "session end", { session: peer }),
                ],
              },
            },
            text("ended"),
          ],
          HOME,
        );
        const turns = (await turnsOf(c, a)).length;
        await say(c, a, "end your child");
        await waitTurnEnd(c, a, turns);
        assertNoMismatch(fake);

        const toA = lane(fake, "home");
        assert.deepStrictEqual(outcomeOf(toA[1], "end-child").content, {
          ended: [child],
        });
        assert.deepStrictEqual(
          outcomeOf(toA[1], "end-sibling").code,
          "forbidden",
        );
        const lifecycleOf = async (session: string) =>
          (await c.call(workspaceSessionRead, { session })).session.lifecycle;
        assert.deepStrictEqual(
          [await lifecycleOf(child), await lifecycleOf(peer)],
          ["archived", "open"],
        );
      },
    );

    await step(
      "sender-archived: 부모가 닫혀도 자식의 결과는 자식 쪽에서 끝나고 닫힌 부모를 다시 열지 않는다",
      async () => {
        fake.reset();
        const ask = await shellAsk(folder, "sender-archived");
        fake.script(
          [
            tool("c1", "spawn", { ...spawnProject, body: "ping" }),
            text("sent"),
          ],
          HOME,
        );
        fake.script([{ reply: ask.reply("w1") }, text("finished")], PROJECT);
        const known = await sessionIds(c, lophnAtProject, atProject);
        const sender = await openLophnSession(c);
        await say(c, sender, "ask the project");
        const b = await opened(c, lophnAtProject, atProject, known);
        const { request } = await waitPermission(c, b);
        await waitTurnEnd(c, sender);
        await archive(c, sender);
        // 자식의 허락 질문은 부모에게 간 ask라 부모가 닫히면 사람이 답하기 전에 거절로 닫힌다.
        await assert.rejects(decide(c, b, request, "once"), /does not exist/);
        await waitTurnEnd(c, b);
        const call = await callOf(c, b);
        // 결과는 turn이 끝난 뒤 core가 보낸다. 늦게 닫히므로 닫힐 때까지 기다린다.
        const record = await until("call이 닫힘", async () => {
          const read = await callRecord(c, call);
          return read.state === "accepted" ? undefined : read;
        });
        assertNoMismatch(fake);

        // ledger: call은 받은 session의 끝으로 done이 됐고, 닫힌 부모에 reply 입력도 새 turn도 없다.
        assert.deepStrictEqual(record.state, "done");
        assert.deepStrictEqual((await turnsOf(c, sender)).length, 1);
        assert.deepStrictEqual((await repliesTo(c, sender, call)).length, 0);
      },
    );

    await step(
      "queue-order: 형제의 call이 먼저 와도 사람 message가 먼저 turn이 된다",
      async () => {
        fake.reset();
        const ask = await shellAsk(folder, "queue-order");
        const b = await openLophnSession(c, atProject);
        fake.script(
          [
            tool("c1", "message", { session: b, body: "call-body-marker" }),
            text("sent"),
          ],
          HOME,
        );
        fake.script(
          [
            { reply: ask.reply("w1") },
            text("wrote"),
            text("answered the human"),
            text("handled the call"),
          ],
          PROJECT,
        );
        await say(c, b, "write the file");
        const { request } = await waitPermission(c, b);
        const sender = await openLophnSession(c);
        await say(c, sender, "tell lophn at the project");
        await waitTurnEnd(c, sender);
        const human = (await say(c, b, "human-follow-up")).message;
        await decide(c, b, request, "once");
        await waitTurnEnd(c, b, 2);
        assertNoMismatch(fake);

        // ledger: 둘째 turn의 입력은 사람 message, 셋째 turn의 입력은 call message다.
        const turns = await turnsOf(c, b);
        const callMessage = (await messagesOf(c, b)).find(
          (m) => m.call !== null,
        )!;
        assert.deepStrictEqual(
          turns.map((turn) => turn.input_message).slice(1),
          [human, callMessage.id],
        );
        // fake: 셋째 요청에는 사람 글이 있고, call 글은 넷째 요청에서 call 태그에 싸여 처음 나온다.
        const toB = lane(fake, "project").map((e) => JSON.stringify(e.body));
        assert.ok(toB[2].includes("human-follow-up"));
        assert.ok(toB[3].includes("<lophn-call"));
        // 넷째 요청의 history에는 앞 turn이 가져간 사람 글이 있다.
        assert.ok(toB[3].includes("human-follow-up"));
        // route: B의 turn은 셋이고 모두 completed다.
        assert.deepStrictEqual(
          turns.map((turn) => turn.outcome?.kind),
          ["completed", "completed", "completed"],
        );
        // 아직 가져가지 않은 call의 글은 앞선 turn의 prompt에 들어가지 않는다.
        assert.ok(
          !toB[2].includes("call-body-marker"),
          "아직 turn이 가져가지 않은 call 글이 사람 message turn의 prompt에 태그 없이 들어갔다",
        );
      },
    );

    await step(
      "restart-lost: 자식이 일하던 call은 재시작에 lophn_restarted로 닫히고 부모가 알림을 한 번 받는다",
      async () => {
        fake.reset();
        const ask = await shellAsk(folder, "restart-lost");
        fake.script(
          [
            tool("c1", "spawn", { ...spawnProject, body: "ping" }),
            text("sent"),
            text("noted the restart"),
          ],
          HOME,
        );
        fake.script([{ reply: ask.reply("w1") }], PROJECT);
        const known = await sessionIds(c, lophnAtProject, atProject);
        const sender = await openLophnSession(c);
        await say(c, sender, "ask the project");
        const b = await opened(c, lophnAtProject, atProject, known);
        await waitPermission(c, b);
        await waitTurnEnd(c, sender, 0);
        const call = await callOf(c, b);
        await c.kill();
        core = await bootCore(run);
        const after = core;
        await settle(after);
        await waitTurnEnd(after, sender, 1);
        assertNoMismatch(fake);

        // ledger: call은 failed(lophn_restarted)이고 자식의 첫 turn은 restarted로 끊겼다.
        const record = await callRecord(after, call);
        assert.deepStrictEqual(
          [record.state, record.fail_reason],
          ["failed", "lophn_restarted"],
        );
        assert.deepStrictEqual((await turnsOf(after, b))[0].outcome, {
          kind: "interrupted",
          reason: "restarted",
        });
        // ledger: 부모는 알림을 입력 하나로 받았다.
        assert.deepStrictEqual(
          (await repliesTo(after, sender, call)).length,
          1,
        );
        // fake: 자식 하나와 부모 셋이다.
        assert.deepStrictEqual(fake.journal().length, 4);
      },
    );
  } finally {
    await core?.kill().catch(() => {});
    await fake.close();
    await run.remove();
  }
});
