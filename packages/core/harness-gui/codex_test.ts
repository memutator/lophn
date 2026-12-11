import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { mock, test } from "node:test";
import { fileURLToPath } from "node:url";
import { manualClock } from "../../base/clock.ts";
import { createIdSource } from "../../base/id.ts";
import { seededRandom } from "../../base/random.ts";
import type { AcpInput } from "../../protocol/acp/input.ts";
import type {
  AcpSessionHandle,
  AcpTerminal,
  CliProcess,
} from "../../protocol/acp/mod.ts";
import { EMPTY_ACP_STATE, reduceAcp } from "../../protocol/acp/reduce.ts";
import type { AcpState, AcpUpdate } from "../../protocol/acp/state.ts";
import { type CodexLink, createCodexAdapter } from "./codex.ts";
import { builtinGuiAdapter } from "./messages/builtin.ts";

// 녹화(fixtures/codex, 실제 codex 0.166.0이 낸 줄을 scrub한 것)로 adapter를 돌린다. 실제 codex는 띄우지 않는다. 가짜 link가
// 녹화의 `recv` 줄을 내보내고 adapter가 쓴 줄을 모은다. startup.jsonl은 initialize부터 skills/list까지의 시작 순서다.

type Wire = {
  id?: number;
  method?: string;
  params?: Record<string, unknown>;
  result?: Record<string, unknown>;
};
type Entry = { kind: "send" | "recv"; data: Wire };
const fixtures = fileURLToPath(new URL("./fixtures/codex/", import.meta.url));
const recording = (name: string): Entry[] =>
  readFileSync(`${fixtures}${name}.jsonl`, "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));

const endpoint = "ws://127.0.0.1:43101";
const capability = "fake-loopback-capability";

const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

async function boot(
  options: {
    config?: Record<string, unknown>;
    resume?: string;
    forkFrom?: string;
    sideChat?: "side" | "btw";
    unsaved?: boolean;
    member?: true;
    carry?: { model?: string; effort?: string; args?: readonly string[] };
    launch?: { model?: string; options?: Record<string, string> };
    args?: readonly string[];
    apps?: Record<string, unknown>[];
    tab?: true;
    /** core가 실제로 쓰는 길: 메시지 계약(serve·client)으로 감싼다. */
    builtin?: true;
  } = {},
) {
  const written: Wire[] = [];
  let read: (text: string) => void = () => {};
  const emit = (text: string) => {
    if (options.tab === true) {
      read(text);
      return;
    }
    const middle = Math.floor(text.length / 2);
    read(text.slice(0, middle));
    read(text.slice(middle));
  };
  const link: CodexLink = {
    send: (text) => void written.push(JSON.parse(text)),
    onMessage: (listener) => void (read = listener),
    onClose() {},
    close() {},
  };
  const terminal: AcpTerminal = {
    id: "term_test",
    cwd: "/work/startup",
    harness: "codex",
    env: {},
    state: () => "shell",
    sessionId: () => null,
    type() {},
    onForegroundExit: () => () => {},
    writeImage: async () => null,
  };
  const proc: CliProcess = {
    pid: 1,
    write: (text) => {
      assert.ok(text.endsWith("\n"));
      written.push(JSON.parse(text));
    },
    end() {},
    kill() {},
    onStdout: (listener) => void (read = listener),
    onStderr(listener) {
      if (options.tab === true) {
        listener("warning: ws://127.0.0.1:1999 is not the bound address\n");
        listener("  \x1b[2mlistening on:\x1b[0m \x1b[32mws://127.0.0.1:");
        listener("43101\x1b[0m\r\n");
      }
    },
    onExit() {},
  };
  let state: AcpState = EMPTY_ACP_STATE;
  let listener: ((input: AcpInput) => void) | undefined;
  const session: AcpSessionHandle = {
    id: "win_test",
    publish(update: AcpUpdate) {
      state = reduceAcp(state, update);
    },
    onInput: (fn) => void (listener = fn),
    onClose() {},
    close() {},
  };
  const clock = manualClock(Date.UTC(2026, 10, 5));
  const codex = createCodexAdapter({
    token: () => {
      assert.equal(options.tab, true);
      return capability;
    },
    connect: async (url, token) => {
      assert.equal(options.tab, true);
      assert.equal(url, endpoint);
      assert.equal(token, capability);
      return link;
    },
  });
  const adapter =
    options.builtin === true ? builtinGuiAdapter("codex", codex) : codex;
  const starting = adapter.start({
    terminal: options.tab === true ? terminal : null,
    cwd: "/work/startup",
    ...(options.resume === undefined ? {} : { resume: options.resume }),
    ...(options.forkFrom === undefined ? {} : { forkFrom: options.forkFrom }),
    ...(options.sideChat === undefined ? {} : { sideChat: options.sideChat }),
    ...(options.member === undefined ? {} : { member: options.member }),
    ...(options.carry === undefined ? {} : { carry: options.carry }),
    ...(options.launch === undefined ? {} : { launch: options.launch }),
    ...(options.args === undefined ? {} : { args: options.args }),
    session,
    spawn(command, args, spawnOptions) {
      assert.equal(command, "codex");
      const listen =
        options.tab === true && options.sideChat === undefined
          ? [
              "--listen",
              "ws://127.0.0.1:0",
              "--ws-auth",
              "capability-token",
              "--ws-token-sha256",
              createHash("sha256").update(capability).digest("hex"),
            ]
          : ["--listen", "stdio://"];
      assert.deepEqual(args.slice(0, 1 + listen.length), [
        "app-server",
        ...listen,
      ]);
      assert.equal(spawnOptions?.cwd, "/work/startup");
      assert.ok(!Object.values(spawnOptions?.env ?? {}).includes(capability));
      return proc;
    },
    clock,
    ids: createIdSource({ clock, random: seededRandom(1) }),
  });

  const rec = recording("startup");
  const configRead = rec.findIndex((one) => one.data.method === "config/read");
  if (options.tab === true && options.sideChat !== "btw") {
    rec.splice(configRead, 2);
  } else if (options.config !== undefined) {
    const configResponse = rec[configRead + 1]?.data.result;
    assert.ok(configResponse);
    configResponse.config = options.config;
  }
  const hasSpeed =
    options.resume === undefined &&
    options.launch?.options?.speed !== undefined &&
    options.launch.options.speed !== "default";
  // resume이면 시작은 thread/start가 아니라 thread/resume과 앞 turn 목록 읽기다.
  if (options.resume !== undefined) {
    const start = rec.findIndex((one) => one.data.method === "thread/start");
    (rec[start] as Entry).data.method = "thread/resume";
    if (options.unsaved === true) {
      // 손으로 만든 줄: rollout이 없는 thread의 resume 오류 뒤에 thread/start가 이어진다.
      rec.splice(
        start + 1,
        0,
        {
          kind: "recv",
          data: {
            error: {
              code: -32600,
              message: "no rollout found for thread id 01a1aa8e-0000",
            },
          } as Wire,
        },
        { kind: "send", data: { method: "thread/start" } },
      );
    } else rec.splice(start + 2, 0, ...recording("origin"));
  } else if (options.forkFrom !== undefined) {
    const start = rec.findIndex((one) => one.data.method === "thread/start");
    (rec[start] as Entry).data.method = "thread/fork";
  }
  if (hasSpeed) {
    const start = rec.findIndex(
      (one) =>
        one.data.method === "thread/start" || one.data.method === "thread/fork",
    );
    rec.splice(
      start + 2,
      0,
      { kind: "send", data: { method: "thread/settings/update" } },
      { kind: "recv", data: { result: {} } as Wire },
    );
  }
  rec.push(
    { kind: "send", data: { method: "app/list" } },
    { kind: "recv", data: { result: { data: options.apps ?? [] } } as Wire },
  );
  let at = 0;
  let sent = 0;
  let answered = 0;
  const requests = () =>
    written.filter((one) => one.id !== undefined && one.method !== undefined);

  const t = {
    written,
    get state() {
      return state;
    },
    async input(input: Record<string, unknown>) {
      listener?.({ ...input } as AcpInput);
      await flush();
    },
    /**
     * 녹화를 이어서 돌린다. `send` 줄은 adapter가 같은 순서로 요청했는지 보고(요청 id는 adapter의 것으로 맞춘다), `recv` 줄은
     * 내보낸다. server의 요청(승인·질문)을 내보내면 그 줄을 돌려주어 test가 창의 입력으로 답하게 한다.
     */
    async play(): Promise<Entry | undefined> {
      while (at < rec.length) {
        const entry = rec[at] as Entry;
        const data = entry.data;
        if (entry.kind === "send") {
          await flush();
          if (written.length <= sent) return entry;
          assert.equal((written[sent++] as Wire).method, data.method);
          at += 1;
          continue;
        }
        at += 1;
        const isResponse = data.method === undefined;
        const line = isResponse
          ? { ...data, id: requests()[answered++]?.id }
          : data;
        emit(`${JSON.stringify(line)}\n`);
        await flush();
        if (!isResponse && data.id !== undefined) return entry;
      }
      return undefined;
    },
    /** 손으로 만든 줄 하나를 server가 낸 것처럼 내보낸다. */
    async push(line: Wire) {
      emit(`${JSON.stringify(line)}\n`);
      await flush();
    },
    /** server가 낸 글자를 그대로 내보낸다(JSON이 아닐 수도 있다). */
    async raw(text: string) {
      emit(text);
      await flush();
    },
    /** adapter가 마지막으로 보낸 `method` 요청에 답한다. 요청이 없으면 실패다. */
    async reply(method: string, result: Record<string, unknown>) {
      const asked = requests().findLast((one) => one.method === method);
      assert.ok(asked, `no ${method} request`);
      await t.push({ id: asked.id, result });
    },
    /** 이 녹화를 이어 붙인다. */
    append(name: string) {
      rec.push(...recording(name));
    },
  };
  await t.play();
  const started = await starting;
  if (!started.ok) assert.fail(started.error.message);
  return { t, adapter, run: started.value };
}

/** 녹화한 turn/start가 보낸 글과 clientUserMessageId. 이 값으로 보내야 echo가 우리 것으로 읽힌다. */
function firstSend(name: string) {
  const start = recording(name)[0]?.data.params as {
    clientUserMessageId: string;
    input: { text: string }[];
  };
  return { id: start.clientUserMessageId, text: start.input[0]?.text ?? "" };
}

const tools = (state: AcpState) =>
  state.items.flatMap((item) => (item.kind === "tool" ? [item] : []));
const ends = (state: AcpState) =>
  state.items.flatMap((item) =>
    item.kind === "notice" && item.notice.type === "turn_end"
      ? [item.notice.outcome]
      : [],
  );
const results = (written: Wire[]) =>
  written.filter((one) => one.result !== undefined && one.method === undefined);

async function ask(name: string) {
  const booted = await boot();
  booted.t.append(name);
  const sending = firstSend(name);
  await booted.t.input({
    type: "send",
    id: sending.id,
    key: sending.id,
    content: [{ type: "text", text: sending.text }],
    delivery: "next_turn",
  });
  const asked = (await booted.t.play()) as Entry;
  return { ...booted, asked };
}

const decisions = [
  {
    name: "decline",
    file: "decline",
    choice: { kind: "reject" },
    tool: "denied",
    decision: "decline",
  },
  {
    name: "patch",
    file: "patch",
    choice: { kind: "once" },
    tool: "ok",
    decision: "accept",
  },
] as const;

for (const row of decisions) {
  test(`승인은 창이 답하기 전까지 app-server에 답이 나가지 않고 답대로 끝난다 (${row.name})`, async () => {
    const { t, asked } = await ask(row.file);
    assert.ok(asked.data.method?.endsWith("/requestApproval"));

    // 창이 답하기 전: 승인도 거절도 가지 않았고 카드가 떠 있다.
    const approval = t.state.pending.approval;
    assert.ok(approval);
    assert.equal(t.state.turn?.phase, "waiting");
    assert.equal(tools(t.state)[0]?.state, "running");
    assert.equal(results(t.written).length, 0);
    if (row.name === "patch")
      assert.equal(approval.subject.kind, "file_change");

    await t.input({ type: "decide", request: approval.id, choice: row.choice });
    assert.deepEqual(results(t.written), [
      { id: asked.data.id, result: { decision: row.decision } },
    ]);
    await t.play();

    // 거절해도 tool만 declined로 끝나고 turn은 이어 간다.
    assert.equal(tools(t.state)[0]?.state, row.tool);
    assert.equal(t.state.pending.approval, null);
    assert.deepEqual(ends(t.state), ["completed"]);
    assert.equal(t.state.reread, false);
  });
}

test("다른 client가 먼저 답하면(serverRequest/resolved) 이쪽 카드가 답 없이 닫힌다", async () => {
  const { t } = await ask("race");
  assert.ok(t.state.pending.approval);
  assert.equal(results(t.written).length, 0);

  await t.play();
  assert.equal(t.state.pending.approval, null);
  const closed = t.state.items.find((item) => item.kind === "approval");
  assert.equal(closed?.kind === "approval" && closed.outcome, "cancelled");
  assert.equal(results(t.written).length, 0);
  assert.deepEqual(ends(t.state), ["completed"]);
});

const scopes = [
  {
    name: "이 session 동안은 acceptForSession만",
    file: "session",
    choice: { kind: "session" },
    decision: "acceptForSession",
    choices: ["once", "session", "always", "reject"],
  },
  {
    name: "영구 규칙은 영구 선택지에서만",
    file: "session",
    choice: { kind: "always" },
    decision: {
      acceptWithExecpolicyAmendment: {
        execpolicy_amendment: ["touch", "session.txt"],
      },
    },
    choices: ["once", "session", "always", "reject"],
  },
  {
    // 서버가 acceptForSession을 내지 않은 요청은 session을 고르려 해도 한 번 허락이다.
    name: "서버가 내지 않은 session 범위는 한 번 허락으로 줄인다",
    file: "decline",
    choice: { kind: "session" },
    decision: "accept",
    choices: ["once", "always", "reject"],
  },
] as const;

for (const row of scopes) {
  test(`허락 범위: ${row.name}`, async () => {
    const { t } = await ask(row.file);
    const approval = t.state.pending.approval;
    assert.ok(approval);
    assert.deepEqual(approval.choices, row.choices);
    // 영구 선택지에는 영구라는 표시가 붙는다.
    assert.match(approval.always_patterns[0] ?? "", /permanent/);

    await t.input({ type: "decide", request: approval.id, choice: row.choice });
    assert.deepEqual(
      results(t.written).map((one) => one.result),
      [{ decision: row.decision }],
    );
  });
}

test("Codex GUI는 기본 sandbox와 승인 정책을 app-server 설정에 맡긴다", async () => {
  const { t } = await boot({ tab: true });
  const opened = t.written.find((one) => one.method === "thread/start");
  assert.ok(opened?.params);
  assert.equal(opened.params.approvalPolicy, undefined);
  assert.equal(opened.params.sandbox, undefined);
});

test("Codex GUI에서 명시한 권한 flag가 app-server 기본값보다 우선한다", async () => {
  const { t } = await boot({
    tab: true,
    args: ["--ask-for-approval", "on-request", "--sandbox", "read-only"],
  });
  const opened = t.written.find((one) => one.method === "thread/start");
  assert.ok(opened?.params);
  assert.equal(opened.params.approvalPolicy, "on-request");
  assert.equal(opened.params.sandbox, "read-only");
});

test("background 실행은 로컬 Full access에서도 workspace 안에서 묻지 않고 돈다", async () => {
  const { t } = await boot();
  const opened = t.written.find((one) => one.method === "thread/start");
  assert.ok(opened?.params);
  assert.equal(opened.params.approvalPolicy, "never");
  assert.equal(opened.params.sandbox, "workspace-write");
});

test("background 실행은 read-only sandbox를 그대로 쓰고 묻지 않는다", async () => {
  const { t } = await boot({
    config: { approval_policy: "on-request", sandbox_mode: "read-only" },
  });
  const opened = t.written.find((one) => one.method === "thread/start");
  assert.ok(opened?.params);
  assert.equal(opened.params.approvalPolicy, "never");
  assert.equal(opened.params.sandbox, undefined);
});

test("질문은 question_asked가 되고 답은 질문 id로 app-server에 간다", async () => {
  const { t, asked } = await ask("question");
  assert.equal(asked.data.method, "item/tool/requestUserInput");
  const question = t.state.pending.question;
  assert.ok(question);
  assert.equal(question.questions?.[0]?.header, "Favorite color");
  assert.equal(results(t.written).length, 0);

  await t.input({
    type: "answer",
    tool_call: question.tool_call,
    answers: [
      {
        question: "What is your favorite color?",
        status: "answered",
        answer: ["Blue"],
      },
    ],
  });
  assert.deepEqual(
    results(t.written).map((one) => one.result),
    [{ answers: { favorite_color: { answers: ["Blue"] } } }],
  );
  await t.play();
  assert.equal(t.state.pending.question, null);
  assert.deepEqual(ends(t.state), ["completed"]);
});

test("TUI 같은 다른 client가 보낸 메시지는 사람 메시지로 보이고 우리가 보낸 echo는 다시 그리지 않는다", async () => {
  const { t } = await boot({ tab: true });
  t.append("foreign");
  await t.play();
  const users = t.state.items.flatMap((item) =>
    item.kind === "message" && item.actor === "user" ? [item] : [],
  );
  assert.deepEqual(
    users.map((item) => item.content),
    [[{ type: "text", text: "Reply with exactly: from b" }]],
  );
  assert.deepEqual(ends(t.state), ["completed"]);
});

// 손으로 만든 줄: request_user_input_async는 server 요청 없이 `questions`를 단 agentMessage 하나로 온다(녹화가 없다).
test("async 질문은 turn이 끝나도 카드로 남고 답은 새 사람 메시지로 나간다", async () => {
  const { t } = await boot();
  const thread = "01a1aa8e-4ef3-7541-8699-96c63c40a8bb";
  const turn = "01a1aa8f-0000-7000-8000-000000000001";
  const item = {
    type: "agentMessage",
    id: "call_async",
    text: "Which color?\n- Red\n- Blue",
    phase: "final_answer",
    memoryCitation: null,
    delivery: "async",
    questions: [{ title: "Which color?", options: ["Red", "Blue"] }],
  };
  await t.push({
    method: "turn/started",
    params: { threadId: thread, turn: { id: turn, status: "inProgress" } },
  });
  await t.push({
    method: "item/completed",
    params: { threadId: thread, turnId: turn, item },
  });
  assert.equal(
    t.state.pending.question?.questions?.[0]?.header,
    "Which color?",
  );
  await t.push({
    method: "turn/completed",
    params: { threadId: thread, turn: { id: turn, status: "completed" } },
  });
  const question = t.state.pending.question;
  assert.ok(question);
  assert.equal(question.questions?.[0]?.options.length, 2);

  await t.input({
    type: "answer",
    tool_call: question.tool_call,
    answers: [
      { question: "Which color?", status: "answered", answer: ["Blue"] },
    ],
  });
  assert.equal(t.state.pending.question, null);
  const sent = t.written.findLast((one) => one.method === "turn/start");
  assert.deepEqual(
    (sent?.params?.input as { text: string }[])[0]?.text,
    "> Which color?\n\nBlue",
  );
  assert.equal(results(t.written).length, 0);
});

test("실패한 turn은 codexErrorInfo로 원인을 분류해 싣고 lophn 내부 오류로 보이지 않는다", async () => {
  const { t } = await boot();
  const thread = "01a1aa8e-4ef3-7541-8699-96c63c40a8bb";
  const turn = "01a1aa8f-0000-7000-8000-000000000002";
  await t.push({
    method: "turn/started",
    params: { threadId: thread, turn: { id: turn, status: "inProgress" } },
  });
  await t.push({
    method: "turn/completed",
    params: {
      threadId: thread,
      turn: {
        id: turn,
        status: "failed",
        error: {
          message: "Your workspace is out of credits. Add credits to continue.",
          codexErrorInfo: "usageLimitExceeded",
          additionalDetails: null,
        },
      },
    },
  });
  const error = t.state.items.findLast(
    (item) => item.kind === "notice" && item.notice.type === "error",
  );
  assert.ok(error?.kind === "notice" && error.notice.type === "error");
  assert.notEqual(error.notice.code, "internal");
  assert.equal(error.notice.failure?.class, "usage_limit");
  assert.equal(error.notice.failure?.code, "usageLimitExceeded");
  assert.match(error.notice.failure?.message ?? "", /out of credits/);
});

const permissionRows = [
  { name: "거절", choice: { kind: "reject" }, granted: false },
  { name: "한 번", choice: { kind: "once" }, granted: true },
  // 창이 turn을 멈추면 카드는 취소로 닫히고 권한은 나가지 않는다.
  { name: "취소", choice: null, granted: false },
] as const;

for (const row of permissionRows) {
  test(`추가 권한 요청은 창이 답하기 전까지 app-server에 답이 나가지 않는다 (${row.name})`, async () => {
    const { t, asked } = await ask("permissions");
    assert.equal(asked.data.method, "item/permissions/requestApproval");
    const approval = t.state.pending.approval;
    assert.ok(approval);
    assert.equal(approval.subject.kind, "mcp_tool");
    assert.deepEqual(approval.choices, ["once", "session", "reject"]);
    assert.equal(results(t.written).length, 0);

    if (row.choice === null)
      await t.input({ type: "stop", turn: t.state.turn?.id, key: "stop" });
    else
      await t.input({
        type: "decide",
        request: approval.id,
        choice: row.choice,
      });
    // 한 번은 요청한 권한을 이 turn에만, 나머지는 빈 권한이다.
    const asking = (
      asked.data.params as { permissions: { fileSystem: unknown } }
    ).permissions;
    assert.deepEqual(
      results(t.written).map((one) => one.result),
      [
        {
          permissions: row.granted ? { fileSystem: asking.fileSystem } : {},
          scope: "turn",
        },
      ],
    );
  });
}

test("resume 뒤 다시 그린 사람 메시지의 origin은 처음 보낼 때의 id와 같다", async () => {
  const userOrigins = (state: AcpState) =>
    state.items.flatMap((item) =>
      item.kind === "message" && item.actor === "user" ? [item.origin] : [],
    );
  // 창이 보낸 id를 clientUserMessageId로 보내므로 그 id가 origin이다.
  const first = await boot();
  await first.t.input({
    type: "send",
    id: "msg_a1",
    key: "msg_a1",
    content: [{ type: "text", text: "Reply with exactly: first" }],
    delivery: "next_turn",
  });
  assert.deepEqual(userOrigins(first.t.state), ["msg_a1"]);

  // 다시 열면 app-server가 돌려주는 clientId가 같은 key다. 어긋나면 사람의 bookmark를 잃는다.
  const again = await boot({ resume: "01a1aa8e-4ef3-7541-8699-96c63c40a8bb" });
  assert.deepEqual(userOrigins(again.t.state), ["msg_a1", "msg_a2"]);
});

test("rollout이 없는 thread의 resume은 실패하지 않고 새 thread를 연다", async () => {
  const { t } = await boot({ resume: "01a1aa8e-0000", unsaved: true });
  assert.equal(requested(t.written, "thread/start").length, 1);
  assert.equal(
    t.state.session?.cli_session,
    "01a1aa8e-4ef3-7541-8699-96c63c40a8bb",
  );
});

// 0.23.216에서 core가 죽었다: shared run의 serve는 publish마다 tuiCommand()를 읽는데 그것이 알림을 publish해 끝없이 돌았다.
test("첫 메시지 전에는 전환을 거절하고 시작한 뒤에는 token을 env로 넘겨 같은 thread를 연다", async () => {
  const { t, run } = await boot({ builtin: true, tab: true });
  const before = t.state.items.length;
  await t.input({ type: "refresh_usage", key: "usage-refresh-1" });
  await t.reply("account/rateLimits/read", {
    rateLimits: { limitId: "codex", primary: null, secondary: null },
    rateLimitsByLimitId: {},
  });
  assert.equal(t.state.items.length, before);
  const command = run?.tuiCommand();
  assert.ok(command !== undefined && "reason" in command);
  assert.match(command.reason, /cannot resume an empty/);
  const threadId = t.state.session?.cli_session;
  await t.push({
    method: "turn/started",
    params: { threadId, turn: { id: "turn-active" } },
  });
  await t.input({ type: "refresh_usage", key: "usage-refresh-2" });
  await t.reply("account/rateLimits/read", {
    rateLimits: { limitId: "codex", primary: null, secondary: null },
    rateLimitsByLimitId: {},
  });
  assert.deepEqual(run?.tuiCommand(), {
    command: "codex",
    args: [
      "resume",
      threadId,
      "--remote",
      endpoint,
      "--remote-auth-token-env",
      "LOPHN_CODEX_REMOTE_TOKEN",
      "--cd",
      "/work/startup",
    ],
    env: { LOPHN_CODEX_REMOTE_TOKEN: capability },
    cwd: "/work/startup",
  });
});

const requested = (written: Wire[], method: string) =>
  written.filter((one) => one.method === method && one.id !== undefined);
const userMessages = (state: AcpState) =>
  state.items.flatMap((item) =>
    item.kind === "message" && item.actor === "user" ? [item] : [],
  );

test("GUI 그림은 새 turn과 steer 모두에서 localImage로 보낸다", async () => {
  const { t } = await boot({ builtin: true, tab: true });
  assert.equal(t.state.session?.capabilities.images, true);
  const path = "/tmp/100% cache/lophn-gui/term_test/1-screenshot.png";
  const image = {
    type: "resource_link" as const,
    uri: `file://${path}`,
    name: "1-screenshot.png",
    mimeType: "image/png",
  };
  await t.input({
    type: "send",
    id: "msg_image",
    key: "msg_image",
    content: [image],
    delivery: "next_turn",
  });
  assert.deepEqual(requested(t.written, "turn/start")[0]?.params?.input, [
    { type: "localImage", path },
  ]);
  await t.reply("turn/start", { turn: { id: "turn-image" } });

  await t.input({
    type: "send",
    id: "msg_steer",
    key: "msg_steer",
    content: [
      { type: "text", text: "Compare these" },
      image,
      { type: "resource_link", uri: "file:///work/notes.md", name: "notes.md" },
    ],
    delivery: "steer",
  });
  assert.deepEqual(requested(t.written, "turn/steer")[0]?.params?.input, [
    { type: "text", text: "Compare these", text_elements: [] },
    { type: "localImage", path },
    { type: "mention", name: "notes.md", path: "/work/notes.md" },
  ]);
  await t.reply("turn/steer", { turnId: "turn-image" });
});

// 녹화 shell(gpt-6-luna): 도는 turn이 없을 때의 `ls`(app-server가 제 turn을 연다)와 도는 turn 중의 `echo hi`(그 turn에 붙는다).
test("`!`는 thread/shellCommand로만 가고 그 줄은 사람 쪽 tool 하나다(사람 메시지도 turn 꼬리도 없다)", async () => {
  const { t } = await boot();
  const thread = t.state.session?.cli_session;
  await t.input({
    type: "send",
    id: "msg_s1",
    key: "msg_s1",
    content: [{ type: "text", text: "!ls" }],
    delivery: "next_turn",
  });
  assert.equal(requested(t.written, "turn/start").length, 0);
  assert.deepEqual(
    requested(t.written, "thread/shellCommand").map((one) => one.params),
    [{ threadId: thread, command: "ls" }],
  );
  assert.equal(t.state.items.length, 0);

  t.append("shell");
  await t.play(); // turn이 없을 때의 ls. 다음 turn/start에서 선다.
  // 제목과 입력은 친 글이다(item의 command는 `/bin/bash -lc ls` 껍데기).
  assert.deepEqual(
    t.state.items.map((one) => one.kind),
    ["tool"],
  );
  const [ls] = tools(t.state);
  assert.equal(ls?.by, "user");
  assert.equal(ls?.turn, null);
  assert.equal(ls?.state, "ok");
  assert.equal(ls?.title, "ls");
  assert.equal(ls?.body?.input, "ls");

  // 도는 turn 중의 `echo hi`는 run_shell 입력이고 prompt로 가지 않는다. 그 turn에 붙은 사람 쪽 줄 하나다.
  const start = recording("shell").find(
    (one) => one.data.method === "turn/start",
  )?.data.params as { input: { text: string }[] };
  await t.input({
    type: "send",
    id: "msg_a1",
    key: "msg_a1",
    content: [{ type: "text", text: start.input[0]?.text ?? "" }],
    delivery: "next_turn",
  });
  await t.play(); // 도는 turn에서 shellCommand를 요청할 차례에서 선다.
  await t.input({ type: "run_shell", key: "k", command: "echo hi" });
  await t.play();
  assert.equal(requested(t.written, "turn/start").length, 1);
  const [, echo] = tools(t.state);
  assert.equal(echo?.by, "user");
  assert.equal(echo?.title, "echo hi");
  assert.equal(echo?.body?.input, "echo hi");
  assert.equal(echo?.body?.output, "hi\n");
  const [user] = userMessages(t.state);
  assert.equal(echo?.turn, user?.turn);
  assert.deepEqual(ends(t.state), ["completed"]);
});

// 녹화 speed의 새 process에서 한 thread/resume 응답과 origin의 turn 목록.
test("open_session은 thread/resume에 고른 id를 싣고 session_reset 뒤에는 그 thread의 turn만 남는다", async () => {
  // 앞 thread에 사람 메시지 둘이 이미 그려져 있다(origin). 같은 둘이 새 thread에서 오므로 비우지 않으면 넷이 된다.
  const { t } = await boot({ resume: "01a1aa8e-4ef3-7541-8699-96c63c40a8bb" });
  assert.equal(userMessages(t.state).length, 2);

  const chosen = (recording("resume_list")[0] as Entry).data.params
    ?.threadId as string;
  await t.input({ type: "open_session", key: "k", cli_session: chosen });
  t.append("resume_list");
  t.append("origin");
  await t.play();

  assert.deepEqual(
    requested(t.written, "thread/resume")
      .slice(-1)
      .map((one) => one.params?.threadId),
    [chosen],
  );
  // 옛 대화는 session_reset으로 비워졌다. 새 thread의 두 사람 메시지만 남는다.
  assert.deepEqual(
    userMessages(t.state).map((one) => one.content),
    [
      [{ type: "text", text: "Reply with exactly: first" }],
      [{ type: "text", text: "Reply with exactly: second" }],
    ],
  );
  assert.equal(t.state.session?.cli_session, chosen);
});

test("spawn item보다 먼저 온 자식 thread 이벤트는 lane이 열릴 때 그 안에 들어간다", async () => {
  const { t } = await boot();
  const root = (
    recording("startup").find((one) => one.data.result?.thread !== undefined)
      ?.data.result as { thread: { id: string } }
  ).thread.id;
  const child = "child-thread-1";
  await t.push({
    method: "turn/started",
    params: { threadId: root, turn: { id: "turn_root" } },
  });
  // 자식의 첫 메시지가 spawn item보다 먼저 온다.
  await t.push({
    method: "item/completed",
    params: {
      threadId: child,
      item: { type: "agentMessage", id: "am_child", text: "child says hi" },
    },
  });
  await t.push({
    method: "item/completed",
    params: {
      threadId: root,
      item: {
        type: "collabAgentToolCall",
        id: "spawn_1",
        tool: "spawnAgent",
        status: "completed",
        prompt: "do it",
        receiverThreadIds: [child],
        agentsStates: { [child]: { status: "running", message: null } },
      },
    },
  });
  const shown = t.state.children[child]?.items ?? [];
  assert.ok(
    shown.some(
      (item) =>
        item.kind === "message" &&
        JSON.stringify(item.content).includes("child says hi"),
    ),
  );
});

test("깨진 JSON 줄이나 모양이 틀린 thread/tokenUsage/updated가 와도 adapter가 던지지 않고 다음 녹화 메시지를 그대로 그린다", async () => {
  const { t } = await ask("decline");
  assert.ok(t.state.pending.approval);
  await t.raw("{not json\n");
  await t.push({
    method: "thread/tokenUsage/updated",
    params: { tokenUsage: { modelContextWindow: 1000 } },
  });
  await t.raw("{not json again\n");

  const approval = t.state.pending.approval;
  assert.ok(approval);
  await t.input({
    type: "decide",
    request: approval.id,
    choice: { kind: "reject" },
  });
  await t.play();
  assert.deepEqual(ends(t.state), ["completed"]);
  // 알림은 처음 한 번만 낸다.
  const warnings = t.state.items.filter(
    (item) =>
      item.kind === "notice" &&
      item.notice.type === "info" &&
      /could not read/.test(item.notice.text),
  );
  assert.equal(warnings.length, 1);
});

test("app-server가 initialize에 답하지 않으면 30초 뒤 start가 unavailable로 끝나고 process를 끈다", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const exits: ((code: number | null) => void)[] = [];
    let killed = 0;
    const proc: CliProcess = {
      pid: 1,
      write() {},
      end() {},
      kill() {
        killed += 1;
        for (const done of exits) done(null);
      },
      onStdout() {},
      onStderr(listener) {
        listener(
          "token sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789 failed",
        );
      },
      onExit: (listener) => void exits.push(listener),
    };
    const clock = manualClock(Date.UTC(2026, 10, 5));
    const starting = createCodexAdapter({
      token: () => assert.fail("tabless Codex needs no capability token"),
      connect: () => assert.fail("tabless Codex must use stdio"),
    }).start({
      terminal: null,
      cwd: "/work/startup",
      session: {
        id: "win_test",
        publish() {},
        onInput() {},
        onClose() {},
        close() {},
      },
      spawn: () => proc,
      clock,
      ids: createIdSource({ clock, random: seededRandom(1) }),
    });
    await flush();
    mock.timers.tick(30_000);
    const started = await starting;
    assert.equal(started.ok, false);
    if (started.ok) return;
    assert.equal(started.error.code, "unavailable");
    assert.match(started.error.message, /did not answer initialize/);
    assert.doesNotMatch(started.error.message, /sk-ant/);
    assert.equal(killed, 1);
  } finally {
    mock.timers.reset();
  }
});

// 팀원 탭의 `!`는 사람이 친 명령이라 turn 자격 file 없이 돈다. 줄에는 사람이 친 명령만 보이고, 떼는 것은 사람 shell 줄의 맨 앞뿐이다.
test("a member tab's `!` runs without the turn credential file, and only a person shell line's leading unset is hidden", async () => {
  const { t } = await boot({ member: true });
  const thread = t.state.session?.cli_session;
  const item = (id: string, source: string, command: string) =>
    ({
      method: "item/started",
      params: {
        threadId: thread,
        turnId: "turn-x",
        item: {
          type: "commandExecution",
          id,
          command,
          cwd: "/work/startup",
          source,
          status: "inProgress",
          commandActions: [],
          aggregatedOutput: null,
          exitCode: null,
        },
      },
    }) as Wire;
  // 다시 그리는 사람 shell(우리가 보낸 글이 없다)과 agent 자신의 명령.
  await t.push(
    item("u1", "userShell", "/bin/bash -lc 'unset LOPHN_TERMINAL; ls'"),
  );
  await t.push(item("a1", "agent", "unset LOPHN_TERMINAL; echo hi"));
  await t.push(item("u2", "userShell", "echo x; unset LOPHN_TERMINAL; ls"));
  const titles = tools(t.state).map((one) => one.title);
  assert.deepEqual(titles, [
    "/bin/bash -lc 'ls'",
    "shell unset LOPHN_TERMINAL; echo hi",
    "echo x; unset LOPHN_TERMINAL; ls",
  ]);
  await t.input({
    type: "send",
    id: "msg_s1",
    key: "msg_s1",
    content: [
      { type: "text", text: "!lophn tab open --url https://example.com" },
    ],
    delivery: "next_turn",
  });
  assert.deepEqual(
    requested(t.written, "thread/shellCommand").map((one) => one.params),
    [
      {
        threadId: thread,
        command:
          "unset LOPHN_TERMINAL; lophn tab open --url https://example.com",
      },
    ],
  );
});

test("launch의 model·effort·speed는 새 thread에 실리고, args > carry > launch 순이며 resume에는 launch를 덮지 않고 forkFrom은 thread/fork를 쓴다", async () => {
  const launched = await boot({
    launch: {
      model: "gpt-x",
      options: { effort: "high", speed: "priority" },
    },
  });
  const start = launched.t.written.find((one) => one.method === "thread/start");
  assert.equal(start?.params?.model, "gpt-x");
  assert.deepEqual(start?.params?.config, { model_reasoning_effort: "high" });
  const speedUpdate = launched.t.written.find(
    (one) => one.method === "thread/settings/update",
  );
  assert.equal(speedUpdate?.params?.serviceTier, "priority");

  const carried = await boot({
    carry: { model: "gpt-carry", effort: "medium" },
    launch: { model: "gpt-x", options: { effort: "high" } },
  });
  const carriedStart = carried.t.written.find(
    (one) => one.method === "thread/start",
  );
  assert.equal(carriedStart?.params?.model, "gpt-carry");
  assert.deepEqual(carriedStart?.params?.config, {
    model_reasoning_effort: "medium",
  });

  const flagged = await boot({
    carry: { model: "gpt-carry", effort: "medium" },
    launch: { model: "gpt-x", options: { effort: "high" } },
    args: ["--model", "gpt-y", "-c", "model_reasoning_effort=low"],
  });
  const flaggedStart = flagged.t.written.find(
    (one) => one.method === "thread/start",
  );
  assert.equal(flaggedStart?.params?.model, "gpt-y");
  assert.equal(flaggedStart?.params?.config, undefined);

  // resume은 기존 thread의 model을 보존해 launch를 덮지 않는다.
  const resumed = await boot({
    resume: "01a1aa8e-0000",
    launch: {
      model: "gpt-x",
      options: { effort: "high", speed: "priority" },
    },
  });
  const resumeReq = resumed.t.written.find(
    (one) => one.method === "thread/resume",
  );
  assert.equal(resumeReq?.params?.model, undefined);
  assert.equal(resumeReq?.params?.config, undefined);
  assert.equal(
    resumed.t.written.some((one) => one.method === "thread/settings/update"),
    false,
  );

  // forkFrom은 thread/fork로 새 thread를 연다.
  const forked = await boot({
    forkFrom: "01a1aa8e-src",
    launch: { model: "gpt-x", options: { effort: "high" } },
  });
  const forkReq = forked.t.written.find((one) => one.method === "thread/fork");
  assert.equal(forkReq?.params?.threadId, "01a1aa8e-src");
  assert.equal(forkReq?.params?.model, "gpt-x");
  assert.deepEqual(forkReq?.params?.config, { model_reasoning_effort: "high" });
});

test("fetchCatalog는 thread/start 없이 model/list와 config/read만 부르고 server를 끈다", async () => {
  const methods: string[] = [];
  let killed = false;
  const exits: ((code: number | null) => void)[] = [];
  let emit: (text: string) => void = () => {};
  const proc: CliProcess = {
    pid: 1,
    write(text) {
      assert.ok(text.endsWith("\n"));
      const message = JSON.parse(text) as Wire;
      if (message.method !== undefined) methods.push(message.method);
      if (message.id === undefined) return;
      const results: Record<string, Record<string, unknown>> = {
        initialize: {},
        "model/list": {
          data: [
            {
              model: "gpt-x",
              displayName: "GPT X",
              isDefault: true,
              supportedReasoningEfforts: [{ reasoningEffort: "low" }],
            },
            { model: "hidden", hidden: true },
          ],
        },
        "config/read": {
          config: { model: "gpt-x", model_reasoning_effort: "medium" },
        },
      };
      setImmediate(() =>
        emit(
          `${JSON.stringify({
            id: message.id,
            result: results[message.method ?? ""] ?? {},
          })}\n`,
        ),
      );
    },
    end() {},
    kill() {
      killed = true;
      for (const listener of exits) listener(0);
    },
    onStdout: (listener) => void (emit = listener),
    onStderr() {},
    onExit: (listener) => void exits.push(listener),
  };
  const adapter = createCodexAdapter({
    token: () => assert.fail("catalog discovery needs no capability token"),
    connect: () => assert.fail("catalog discovery must use stdio"),
  });
  const result = await adapter.fetchCatalog({
    spawn(command, args) {
      assert.equal(command, "codex");
      assert.deepEqual(args, ["app-server", "--listen", "stdio://"]);
      return proc;
    },
    signal: new AbortController().signal,
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.value.defaults, {
    model: "gpt-x",
    options: { effort: "medium" },
  });
  assert.deepEqual(
    result.value.models[0]?.models.map((one) => one.id),
    ["gpt-x"],
  );
  assert.deepEqual(methods, [
    "initialize",
    "initialized",
    "model/list",
    "config/read",
  ]);
  assert.equal(killed, true);
});

test("refresh_usage는 account/rateLimits/read를 다시 부르고 빈 rateLimitsByLimitId와 credits를 처리한다", async () => {
  const { t } = await boot();
  assert.deepEqual(
    t.state.session?.usage?.limits.map((one) => ({
      id: one.id,
      label: one.label,
      used_percent: one.used_percent,
    })),
    [
      { id: "codex.primary", label: "5h", used_percent: 6 },
      { id: "codex.secondary", label: "weekly", used_percent: 9 },
    ],
  );

  await t.input({ type: "refresh_usage", key: "usage-refresh-1" });
  await t.reply("account/rateLimits/read", {
    rateLimits: {
      limitId: "codex",
      primary: {
        usedPercent: 42,
        windowDurationMins: 300,
        resetsAt: 1800000000,
      },
      secondary: { usedPercent: 15, windowDurationMins: null, resetsAt: null },
      credits: { hasCredits: true, unlimited: false, balance: "12.5" },
    },
    rateLimitsByLimitId: {},
  });
  assert.deepEqual(
    t.state.session?.usage?.limits.map((one) => ({
      id: one.id,
      label: one.label,
      used_percent: one.used_percent,
      left: one.left,
    })),
    [
      { id: "codex.primary", label: "5h", used_percent: 42, left: null },
      { id: "codex.secondary", label: "limit", used_percent: 15, left: null },
      {
        id: "codex.credits",
        label: "Credits",
        used_percent: null,
        left: "$12.50 left",
      },
    ],
  );
});

test("Codex side questions fork ephemerally and override permissive settings", async () => {
  const { t, run } = await boot({
    forkFrom: "01a1aa8e-source",
    sideChat: "btw",
    builtin: true,
    config: {
      approval_policy: "never",
      sandbox_mode: "danger-full-access",
      mcp_servers: { project: {} },
    },
    args: ["--dangerously-bypass-approvals-and-sandbox"],
  });
  const fork = t.written.find((entry) => entry.method === "thread/fork");
  assert.equal(fork?.params?.threadId, "01a1aa8e-source");
  assert.equal(fork?.params?.ephemeral, true);
  assert.equal(fork?.params?.sandbox, "read-only");
  assert.equal(fork?.params?.approvalPolicy, "never");
  assert.equal(
    (fork?.params?.config as Record<string, unknown>)[
      "mcp_servers.project.enabled"
    ],
    false,
  );
  assert.equal(t.state.session?.side_chat, "btw");
  assert.equal(t.state.session?.capabilities.shell, false);
  assert.ok("reason" in run.tuiCommand());
  await t.input({
    type: "send",
    id: "msg_side",
    content: [{ type: "text", text: "!plain-question" }],
    delivery: "next_turn",
  });
  assert.ok(t.written.some((entry) => entry.method === "turn/start"));
  assert.ok(!t.written.some((entry) => entry.method === "thread/shellCommand"));
  await run.stop();
});

test("Codex GUI sets a first-prompt fallback title and writes an AI title via ephemeral thread on first turn completion", async () => {
  const { t, run } = await boot({ tab: true });
  const rootId = t.state.session?.cli_session;
  assert.ok(rootId);
  assert.equal(t.state.session?.title, null);

  await t.input({
    type: "send",
    id: "msg_title_1",
    content: [{ type: "text", text: "Fix Codex account picker in sidebar" }],
    delivery: "next_turn",
  });
  assert.equal(t.state.session?.title, "Fix Codex account picker in sidebar");

  await t.reply("turn/start", { turn: { id: "turn-1" } });
  await t.push({
    method: "item/completed",
    params: {
      threadId: rootId,
      turnId: "turn-1",
      item: { type: "agentMessage", id: "am-1", text: "Done." },
    },
  });
  await t.push({
    method: "turn/completed",
    params: { threadId: rootId, turn: { id: "turn-1", status: "completed" } },
  });

  const helperStarts = t.written.filter(
    (entry) =>
      entry.method === "thread/start" && entry.params?.ephemeral === true,
  );
  assert.equal(helperStarts.length, 1);
  const helperId = "01a1aa8e-helper-title";
  await t.reply("thread/start", { thread: { id: helperId } });
  await t.reply("turn/start", { turn: { id: "turn-title" } });
  await t.push({
    method: "item/completed",
    params: {
      threadId: helperId,
      turnId: "turn-title",
      item: {
        type: "agentMessage",
        id: "am-title",
        text: '"Codex account picker fix"',
      },
    },
  });
  await t.push({
    method: "turn/completed",
    params: {
      threadId: helperId,
      turn: { id: "turn-title", status: "completed" },
    },
  });
  const renameReq = t.written.find(
    (entry) =>
      entry.method === "thread/name/set" && entry.params?.threadId === rootId,
  );
  assert.equal(renameReq?.params?.name, "Codex account picker fix");
  await t.reply("thread/name/set", {});
  assert.equal(t.state.session?.title, "Codex account picker fix");
  // Helper thread output must not leak into the root conversation transcript.
  assert.equal(
    t.state.items.some(
      (item) =>
        item.kind === "message" &&
        item.content.some(
          (block) =>
            block.type === "text" &&
            block.text.includes("Codex account picker fix"),
        ),
    ),
    false,
  );
});
