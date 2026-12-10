import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mock, test } from "node:test";
import { fileURLToPath } from "node:url";
import type {
  CanUseTool,
  Options,
  SDKUserMessage,
  // biome-ignore lint/correctness/noUndeclaredDependencies: Agent SDK는 extension bundle에만 들어간다. core package.json에 두지 않는다(설치본 platform/이 OS별 claude 사본을 받게 된다).
} from "@anthropic-ai/claude-agent-sdk";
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
import { type ClaudeSdk, createClaudeAdapter } from "./claude.ts";

// 녹화(fixtures/claude)로 adapter를 돌린다. 실제 `claude`는 띄우지 않고, SDK의 query()를 녹화 메시지를 내는
// 대역으로 바꾸고 canUseTool은 test가 직접 부른다.

type Entry = { kind: string; data: unknown };
type Permission = {
  toolName: string;
  input: Record<string, unknown> & { questions: { question: string }[] };
  options: { toolUseID: string; requestId: string; suggestions?: unknown[] };
};
const textOf = (entry: Entry) => entry.data as string;
const fixtures = fileURLToPath(new URL("./fixtures/claude/", import.meta.url));
const recording = (name: string): Entry[] =>
  readFileSync(`${fixtures}${name}.jsonl`, "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line))
    // 녹화에 든 옛 형태(문자열 send)와 새 형태({type:"user"})를 모두 읽는다.
    .map((entry: Entry & { uuid?: string }) =>
      entry.kind === "send" && typeof entry.data === "object"
        ? {
            ...entry,
            uuid: (entry.data as SDKUserMessage).uuid,
            data: (entry.data as SDKUserMessage).message.content,
          }
        : entry,
    );

const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

type Fake = {
  options: Options;
  sent: SDKUserMessage[];
  closed: boolean;
};

/** 대역 process. `exit()`가 불려야 끝난다. */
function fakeProcess(
  command = "",
  args: readonly string[] = [],
  cwd: string | undefined = undefined,
  env: Readonly<Record<string, string>> | undefined = undefined,
) {
  const exits: Array<(code: number | null) => void> = [];
  const outs: Array<(text: string) => void> = [];
  const proc: CliProcess = {
    pid: 1,
    write() {},
    end() {},
    kill() {
      made.killed = true;
    },
    onStdout: (listener) => void outs.push(listener),
    onStderr() {},
    onExit: (listener) => void exits.push(listener),
  };
  const made = {
    proc,
    command,
    args,
    cwd,
    env,
    killed: false,
    stdout: (text: string) => outs.forEach((listener) => listener(text)),
    exit: (code = 0) => exits.forEach((listener) => listener(code)),
  };
  return made;
}

async function setup(
  options: {
    history?: unknown[];
    /** transcript의 원본 줄(cost-state 등). */
    entries?: unknown[];
    /** 첫 메시지 전이라 CLI가 저장하지 않은 session. */
    unsaved?: boolean;
    resume?: string;
    forkFrom?: string;
    sideChat?: "side" | "btw";
    terminal?: AcpTerminal | null;
    /** false면 query를 닫아도 process가 끝나지 않는다(test가 `exit()`를 부른다). */
    autoExit?: boolean;
    /** 읽을 수 있는 file(경로 → 글). 나머지는 없다. */
    files?: Record<string, string>;
    models?: unknown[];
    /** getContextUsage가 말하는 resolved model. */
    contextModel?: string;
    /** interrupt·setPermissionMode에 CLI가 답하지 않는다. */
    hang?: boolean;
    /** 두 번째부터의 query는 메시지 없이 끝나거나(`true`) query()가 바로 던진다(`"throw"`). 새 CLI가 뜨지 못함. */
    emptyReopen?: boolean | "throw";
    /** lophn 팀원 탭이다. */
    member?: true;
    launch?: { model?: string; options?: Record<string, string> };
    carry?: { model?: string; effort?: string };
    args?: readonly string[];
    /** getSessionInfo가 돌려줄 metadata. */
    sessionInfo?: () => {
      customTitle?: string;
      firstPrompt?: string;
      summary: string;
    };
    /** get_usage(구독 사용 한도) 응답. */
    usageReport?: () => Promise<unknown>;
    /** SDK가 spawnClaudeCodeProcess에 넘길 env. */
    spawnEnv?: () => Record<string, string | undefined>;
    /** `!` shell 선택용 OS·env·파일 확인. */
    platform?: NodeJS.Platform;
    env?: Readonly<Record<string, string | undefined>>;
    exists?: (path: string) => boolean;
    /** interrupt 응답을 바꾼다. */
    interrupt?: () => Promise<unknown>;
    /** getSubagentMessages 응답을 바꾼다. */
    subagentMessages?: (taskId: string) => unknown[];
  } = {},
) {
  const sdkMessages: unknown[] = [];
  let wake: (() => void) | undefined;
  const queries: Fake[] = [];
  const processes: ReturnType<typeof fakeProcess>[] = [];
  // 옛 session의 transcript를 바꾸는 SDK 호출. open_session은 이것을 부르면 안 된다.
  const calls: string[] = [];
  const backgrounded: string[] = [];
  const flagSettings: Record<string, unknown>[] = [];
  let interrupts = 0;
  const never = () => new Promise<never>(() => {});
  const spawn = (
    command: string,
    args: readonly string[],
    spawnOptions?: { cwd?: string; env?: Readonly<Record<string, string>> },
  ) => {
    const made = fakeProcess(
      command,
      args,
      spawnOptions?.cwd,
      spawnOptions?.env,
    );
    processes.push(made);
    return made.proc;
  };
  const sdk = {
    query(params: { prompt: AsyncIterable<SDKUserMessage>; options: Options }) {
      const fake: Fake = { options: params.options, sent: [], closed: false };
      queries.push(fake);
      const reopened = queries.length > 1;
      if (options.emptyReopen === "throw" && reopened)
        throw new Error("spawn failed");
      void (async () => {
        for await (const message of params.prompt) fake.sent.push(message);
      })();
      params.options.spawnClaudeCodeProcess?.({
        command: "claude",
        args: [],
        env: options.spawnEnv?.() ?? {},
        signal: new AbortController().signal,
      });
      return {
        async *[Symbol.asyncIterator]() {
          if (options.emptyReopen && reopened) return;
          for (;;) {
            const next = sdkMessages.shift();
            if (next instanceof Error) throw next;
            if (next !== undefined) yield next;
            else await new Promise<void>((resolve) => (wake = resolve));
          }
        },
        interrupt() {
          interrupts++;
          if (options.interrupt !== undefined) return options.interrupt();
          return options.hang ? never() : Promise.resolve();
        },
        setPermissionMode: () => (options.hang ? never() : Promise.resolve()),
        setModel: () => Promise.resolve(),
        applyFlagSettings: (settings: Record<string, unknown>) => {
          flagSettings.push(settings);
          return Promise.resolve();
        },
        close() {
          fake.closed = true;
          if (options.autoExit !== false) processes.at(-1)?.exit();
        },
        initializationResult: () => Promise.resolve({}),
        supportedModels: () => Promise.resolve(options.models ?? []),
        supportedCommands: () => Promise.resolve([]),
        supportedAgents: () => Promise.resolve([]),
        getContextUsage: () =>
          Promise.resolve({
            totalTokens: 1,
            maxTokens: 2,
            model: options.contextModel ?? "m",
            categories: [],
          }),
        ...(options.usageReport === undefined
          ? {}
          : {
              usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET: () =>
                options.usageReport!(),
            }),
        cancelAsyncMessage: () => Promise.resolve(true),
        backgroundTasks: (id?: string) => {
          backgrounded.push(id ?? "");
          return Promise.resolve(true);
        },
        rewindFiles: () => {
          calls.push("rewindFiles");
          return Promise.resolve({ canRewind: true });
        },
      };
    },
    getSessionMessages: () => Promise.resolve(options.history ?? []),
    getSubagentMessages: (_id: string, taskId: string) =>
      Promise.resolve(options.subagentMessages?.(taskId) ?? []),
    getSessionInfo: (id: string) =>
      Promise.resolve(
        options.unsaved
          ? undefined
          : {
              sessionId: id,
              lastModified: 0,
              ...(options.sessionInfo?.() ?? { summary: "" }),
            },
      ),
    importSessionToStore: async (
      _id: string,
      store: { append(key: object, entries: unknown[]): Promise<void> },
    ) => {
      await store.append({}, options.entries ?? []);
    },
    forkSession: () => {
      calls.push("forkSession");
      return Promise.resolve({ sessionId: "forked" });
    },
    renameSession: () => {
      calls.push("renameSession");
      return Promise.resolve();
    },
    readFile: (path: string) => {
      const text = options.files?.[path];
      return text === undefined
        ? Promise.reject(new Error("no such file"))
        : Promise.resolve(new TextEncoder().encode(text));
    },
    userDir: "/home/me/.claude",
    ...(options.platform === undefined ? {} : { platform: options.platform }),
    ...(options.env === undefined ? {} : { env: options.env }),
    ...(options.exists === undefined ? {} : { exists: options.exists }),
  } as unknown as ClaudeSdk;

  let state: AcpState = EMPTY_ACP_STATE;
  const published: AcpUpdate[] = [];
  const commits: (readonly AcpUpdate[])[] = [];
  let listener: ((input: AcpInput) => void) | undefined;
  const session: AcpSessionHandle = {
    id: "win_test",
    publish(update) {
      published.push(update);
      state = reduceAcp(state, update);
    },
    commit(updates) {
      commits.push(updates);
      for (const update of updates) state = reduceAcp(state, update);
    },
    onInput: (fn) => void (listener = fn),
    onClose() {},
    close() {},
  };
  const clock = manualClock(Date.UTC(2026, 10, 5));
  const adapter = createClaudeAdapter(sdk);
  const started = await adapter.start({
    terminal: options.terminal ?? null,
    cwd: "/work/test",
    ...(options.resume === undefined ? {} : { resume: options.resume }),
    ...(options.forkFrom === undefined ? {} : { forkFrom: options.forkFrom }),
    ...(options.sideChat === undefined ? {} : { sideChat: options.sideChat }),
    ...(options.member === undefined ? {} : { member: options.member }),
    ...(options.launch === undefined ? {} : { launch: options.launch }),
    ...(options.carry === undefined ? {} : { carry: options.carry }),
    ...(options.args === undefined ? {} : { args: options.args }),
    session,
    spawn,
    clock,
    ids: createIdSource({ clock, random: seededRandom(1) }),
  });

  return {
    adapter,
    spawn,
    started,
    queries,
    published,
    commits,
    processes,
    calls,
    backgrounded,
    flagSettings,
    clock,
    get interrupts() {
      return interrupts;
    },
    get state() {
      return state;
    },
    get queryOptions() {
      return queries.at(-1)?.options;
    },
    async input(input: Record<string, unknown>) {
      listener?.({ ...input } as AcpInput);
      await flush();
    },
    send: (id: string, text: string) =>
      // test 쪽 id는 형식을 보지 않는다.
      ({
        type: "send",
        id: `msg_${id}`,
        key: id,
        content: [{ type: "text", text }],
        delivery: "next_turn",
      }),
    /** 녹화의 사람 메시지 uuid를 adapter가 실제로 보낸 uuid로 바꿔 읽는다. */
    rename: new Map<string, string>(),
    async feed(message: unknown) {
      let text = JSON.stringify(message);
      for (const [from, to] of this.rename) text = text.replaceAll(from, to);
      sdkMessages.push(JSON.parse(text));
      wake?.();
      await flush();
    },
    /** SDK의 message 흐름이 이 오류로 끝난다(CLI가 죽은 것). */
    async fail(error: Error) {
      sdkMessages.push(error);
      wake?.();
      await flush();
    },
    /** 녹화에서 `message` 줄을 다음 message 아닌 줄 앞까지 SDK 메시지로 내보낸다. 그 줄을 돌려준다. */
    async play(
      rec: Entry[],
      cursor: { at: number },
    ): Promise<Entry | undefined> {
      while (cursor.at < rec.length) {
        const entry = rec[cursor.at++] as Entry;
        if (entry.kind !== "message") return entry;
        await this.feed(entry.data);
      }
      return undefined;
    },
    askPermission(entry: Entry) {
      const settled = { done: false };
      const permission = entry.data as Permission;
      const canUseTool = queryOptions()?.canUseTool as CanUseTool;
      const result = canUseTool(permission.toolName, permission.input, {
        ...permission.options,
        signal: new AbortController().signal,
      } as Parameters<CanUseTool>[2]) as Promise<unknown>;
      void result.then(() => (settled.done = true));
      return { result, settled };
    },
  };
  function queryOptions() {
    return queries.at(-1)?.options;
  }
}

const seqs = (state: AcpState) => state.items.map((item) => item.seq);
const contiguous = (state: AcpState) =>
  assert.deepEqual(
    seqs(state),
    seqs(state).map((_, index) => index + 1),
  );
const tools = (state: AcpState) =>
  state.items.flatMap((item) => (item.kind === "tool" ? [item] : []));

const approvalRows = [
  { name: "deny", choice: { kind: "reject" }, tool: "denied" },
  { name: "write_approval", choice: { kind: "once" }, tool: "ok" },
] as const;

// 사람이 보는 탭. shell이 foreground라 GUI가 바로 뜬다.
const TAB = {
  id: "term_tab",
  cwd: "/work/test",
  harness: "claude",
  env: {},
  state: () => "shell",
  sessionId: () => null,
  type() {},
  onForegroundExit: () => () => {},
  writeImage: async () => null,
} as unknown as AcpTerminal;

for (const row of approvalRows) {
  test(`승인 요청은 창이 답하기 전까지 tool을 실행하지 않고 답대로 끝난다 (${row.name})`, async () => {
    // 탭에서 연 run이다. 사람이 없는 background run은 묻지 않고 띄운다.
    const t = await setup({ terminal: TAB });
    // 처음에는 mode를 넘기지 않고 bypassPermissions는 어떤 길로도 쓰지 않는다.
    assert.equal(t.queryOptions?.permissionMode, undefined);
    assert.equal(t.queryOptions?.allowDangerouslySkipPermissions, undefined);

    const rec = recording(row.name);
    const cursor = { at: 0 };
    await t.input(t.send("1", textOf(rec[cursor.at++] as Entry)));
    const asked = (await t.play(rec, cursor)) as Entry;
    assert.equal(asked.kind, "can_use_tool");
    const { result, settled } = t.askPermission(asked);
    await flush();

    // 창이 답하기 전: SDK는 허락을 못 받았고 카드가 떠 있다.
    assert.equal(settled.done, false);
    const approval = t.state.pending.approval;
    assert.ok(approval);
    assert.equal(t.state.turn?.phase, "waiting");
    assert.equal(tools(t.state)[0]?.state, "running");

    await t.input({ type: "decide", request: approval.id, choice: row.choice });
    const recorded = (await t.play(rec, cursor)) as Entry;
    assert.equal(recorded.kind, "permission_result");
    assert.deepEqual(await result, recorded.data);
    await t.play(rec, cursor);

    assert.equal(tools(t.state)[0]?.state, row.tool);
    assert.equal(t.state.pending.approval, null);
    assert.equal(t.state.turn?.phase, "ended");
    assert.equal(t.state.reread, false);
    contiguous(t.state);
  });
}

test("'이 session 동안' 허락은 영구 설정에 쓰지 않고 query를 다시 열 때 allowedTools로 되살린다", async () => {
  const history: unknown[] = [];
  const t = await setup({ history });
  const rec = recording("approve_bash");
  const cursor = { at: 0 };
  await t.input(t.send("1", textOf(rec[cursor.at++] as Entry)));
  const asked = (await t.play(rec, cursor)) as Entry;
  const permission = asked.data as Permission;
  // SDK 제안은 이 허락을 localSettings(영구)에 쓰자고 한다.
  assert.ok(
    (permission.options.suggestions as { destination: string }[]).some(
      (one) => one.destination === "localSettings",
    ),
  );
  const { result } = t.askPermission(asked);
  await flush();
  const approval = t.state.pending.approval;
  assert.ok(approval);
  await t.input({
    type: "decide",
    request: approval.id,
    choice: { kind: "session" },
  });

  const answer = (await result) as {
    updatedPermissions: { destination: string }[];
  };
  assert.ok(answer.updatedPermissions.length > 0);
  assert.ok(
    answer.updatedPermissions.every((one) => one.destination === "session"),
  );

  // rewind가 query를 다시 연다. 기억한 규칙이 새 query의 allowedTools에 든다.
  const userMessage = t.queries[0]?.sent[0];
  assert.ok(userMessage?.uuid);
  // rewind는 transcript에서 그 메시지를 찾는다(못 찾으면 아무것도 하지 않는다).
  history.push({
    type: "user",
    uuid: userMessage.uuid,
    message: { role: "user", content: "touch one.txt" },
  });
  const first = (t.state.items.find((item) => item.kind === "message")?.id ??
    "") as string;
  await t.input({
    type: "rewind",
    key: "r",
    message: first,
    files: false,
    apps: [],
  });
  await flush();
  assert.equal(t.queries.length, 2);
  assert.deepEqual(t.queryOptions?.allowedTools, ["Bash(touch one.txt)"]);
  assert.equal(t.queryOptions?.permissionMode, "acceptEdits");
});

test("사람이 없는 background run은 묻지 않게 띄운다", async () => {
  const t = await setup();
  assert.equal(t.queryOptions?.permissionMode, "bypassPermissions");
  assert.equal(t.queryOptions?.allowDangerouslySkipPermissions, true);
});

test("toggle은 한 session에 두 process를 같이 띄우지 않는다", async () => {
  // TUI → GUI: 터미널에 TUI가 있는 동안은 query를 열지 않고, foreground가 떠난 뒤에야 연다.
  let foreground: "running" | "shell" = "running";
  let left: (() => void) | undefined;
  const keys: string[] = [];
  const terminal = {
    id: "term_1",
    cwd: "/work/test",
    harness: "claude",
    env: {},
    state: () => foreground,
    sessionId: () => "92f4aba9-f419-4338-aaa4-a04f5146a533",
    type: (text: string) => void keys.push(text),
    onForegroundExit(listener: () => void) {
      left = listener;
      return () => void (left = undefined);
    },
  } as unknown as AcpTerminal;

  const blocked = await setup({ terminal });
  assert.equal(blocked.started.ok, false);
  assert.equal(blocked.queries.length, 0);

  const adapter = blocked.adapter;
  let ended = false;
  const exiting = adapter.exitTui(terminal).then((result) => {
    ended = true;
    return result;
  });
  await flush();
  assert.equal(ended, false);
  assert.deepEqual(keys, ["\x03"]);
  foreground = "shell";
  left?.();
  assert.equal((await exiting).ok, true);

  const opened = await setup({
    autoExit: false,
    terminal,
    resume: "92f4aba9-f419-4338-aaa4-a04f5146a533",
  });
  assert.equal(opened.started.ok, true);
  assert.equal(opened.queries.length, 1);
  assert.equal(
    opened.queryOptions?.resume,
    "92f4aba9-f419-4338-aaa4-a04f5146a533",
  );

  // GUI → TUI: stop은 process가 끝날 때까지 기다린다. 실행할 값은 그 전에도 읽을 수 있다.
  assert.ok(opened.started.ok);
  const run = opened.started.value;
  let stopped = false;
  const stopping = run.stop().then(() => {
    stopped = true;
  });
  await flush();
  assert.equal(stopped, false);
  const command = run.tuiCommand();
  assert.equal(opened.queries[0]?.closed, true);
  opened.processes[0]?.exit();
  await stopping;
  assert.deepEqual(run.tuiCommand(), command);
  assert.ok("command" in command);
  assert.equal(command.command, "claude");
  assert.deepEqual(command.args.slice(0, 2), [
    "--resume",
    "92f4aba9-f419-4338-aaa4-a04f5146a533",
  ]);
});

test("AskUserQuestion은 ACP 질문으로 나가고 답이 updatedInput.answers로 돌아간다", async () => {
  const t = await setup();
  const rec = recording("question");
  const cursor = { at: 0 };
  await t.input(t.send("1", textOf(rec[cursor.at++] as Entry)));
  const asked = (await t.play(rec, cursor)) as Entry;
  const { result, settled } = t.askPermission(asked);
  await flush();

  const question = t.state.pending.question;
  assert.ok(question);
  assert.equal(settled.done, false);
  assert.equal(t.state.pending.approval, null);

  const text = (asked.data as Permission).input.questions[0]
    ?.question as string;
  await t.input({
    type: "answer",
    tool_call: question.tool_call,
    answers: [{ question: text, status: "answered", answer: ["Blue"] }],
  });
  const recorded = (await t.play(rec, cursor)) as Entry;
  assert.deepEqual(await result, recorded.data);
  await t.play(rec, cursor);

  const line = tools(t.state)[0]?.detail;
  assert.ok(line?.kind === "question");
  assert.equal(line.outcome, "submitted");
  assert.deepEqual(line.lines, [{ header: "Color", answer: "Blue" }]);
  assert.equal(t.state.reread, false);
  contiguous(t.state);
});

test("도는 중 보낸 메시지는 CLI 줄에 서고 순서대로 turn이 되며, 지금 보내기는 도는 turn을 멈춘 것으로 닫는다", async () => {
  const t = await setup();
  const rec = recording("steer") as (Entry & { uuid?: string })[];
  const cursor = { at: 0 };
  // 녹화의 순서(A 보내기, B·C 줄 서기, C 빼기, D 지금 보내기)를 따라가며 녹화의 uuid를 실제로 보낸 uuid에 잇는다.
  const step = async (kind: string) => {
    const entry = (
      cursor.at === 0 ? rec[cursor.at++] : await t.play(rec, cursor)
    ) as Entry & { uuid?: string };
    assert.equal(entry.kind, kind);
    return entry;
  };
  const sendRecorded = async (entry: Entry & { uuid?: string }, id: string) => {
    await t.input(t.send(id, textOf(entry)));
    t.rename.set(
      entry.uuid as string,
      t.queries[0]?.sent.at(-1)?.uuid as string,
    );
  };
  await sendRecorded(await step("send"), "1");
  await sendRecorded(await step("send"), "2");
  await sendRecorded(await step("send"), "3");
  assert.deepEqual(
    t.state.queued.map((item) => item.id),
    ["msg_2", "msg_3"],
  );
  assert.deepEqual(
    t.queries[0]?.sent.map((one) => one.priority),
    [undefined, "later", "later"],
  );

  // C를 빼고 D를 지금 보내기로 올린다: 도는 turn A는 멈춘 것으로 끝난다.
  await step("call");
  await t.input({ type: "remove_queued", message: "msg_3" });
  const d = await step("send");
  await t.input(t.send("4", textOf(d)));
  await t.input({ type: "send_queued", message: "msg_4" });
  assert.equal(t.queries[0]?.sent.at(-1)?.priority, "now");
  t.rename.set(d.uuid as string, t.queries[0]?.sent.at(-1)?.uuid as string);
  await t.play(rec, cursor);

  const users = t.state.items.flatMap((item) =>
    item.kind === "message" && item.actor === "user" ? [item.id] : [],
  );
  assert.deepEqual(users, ["msg_1", "msg_4", "msg_2"]);
  assert.equal(t.state.queued.length, 0);
  const ends = t.state.items.flatMap((item) =>
    item.kind === "notice" && item.notice.type === "turn_end"
      ? [item.notice.outcome]
      : [],
  );
  assert.deepEqual(ends, ["stopped", "completed", "completed"]);
  assert.equal(t.state.reread, false);
  contiguous(t.state);
});

test("resume은 앞 turn을 live update 없이 snapshot으로 복원하고 다음 입력을 보낸다", async () => {
  const history = JSON.parse(
    readFileSync(`${fixtures}resume-history.json`, "utf8"),
  );
  const t = await setup({
    history,
    resume: "92f4aba9-f419-4338-aaa4-a04f5146a533",
  });
  await flush();
  assert.deepEqual(
    t.published.filter(
      (update) =>
        update.type === "turn_started" ||
        update.type === "turn_ended" ||
        update.type === "message_recorded" ||
        update.type === "tool_ended",
    ),
    [],
  );
  assert.equal(t.commits.length, 1);
  assert.ok(t.commits[0]?.some((update) => update.type === "turn_ended"));
  assert.equal(t.queryOptions?.resume, "92f4aba9-f419-4338-aaa4-a04f5146a533");
  const texts = t.state.items.flatMap((item) =>
    item.kind === "message" ? [[item.actor, item.content[0]]] : [],
  );
  assert.deepEqual(texts, [
    [
      "user",
      {
        type: "text",
        text: "Reply with exactly this sentence and nothing else: Hello from the GUI fixture.",
      },
    ],
    ["agent", { type: "text", text: "Hello from the GUI fixture." }],
  ]);
  assert.equal(t.state.turn?.phase, "ended");
  assert.equal(t.state.reread, false);
  contiguous(t.state);

  await t.input(t.send("follow-up", "Continue with the next task."));
  assert.equal(
    t.queries[0]?.sent[0]?.message.content,
    "Continue with the next task.",
  );
  assert.equal(
    t.published.filter((update) => update.type === "turn_started").length,
    1,
  );
});

for (const mode of ["default", "acceptEdits", "auto"]) {
  test(`plan 카드에서 어느 mode를 골라도 SDK에 가는 허락은 session에만 거는 setMode 하나뿐이다 (${mode})`, async () => {
    const t = await setup();
    const rec = recording("plan_exit");
    const cursor = { at: 0 };
    await t.input(t.send("1", textOf(rec[cursor.at++] as Entry)));
    const asked = (await t.play(rec, cursor)) as Entry;
    assert.equal(asked.kind, "can_use_tool");
    const { result } = t.askPermission(asked);
    await flush();

    const approval = t.state.pending.approval;
    assert.equal(approval?.subject.kind, "plan");
    await t.input({
      type: "decide",
      request: approval?.id,
      choice: { kind: "mode", mode },
    });
    const answer = (await result) as {
      behavior: string;
      updatedPermissions?: unknown[];
    };
    assert.equal(answer.behavior, "allow");
    // 사람의 설정 file(localSettings 등)에는 쓰지 않는다.
    assert.deepEqual(answer.updatedPermissions, [
      { type: "setMode", mode, destination: "session" },
    ]);
  });
}

test("resume으로 다시 그린 사람 메시지의 origin은 처음 보낼 때 단 uuid와 같다", async () => {
  const history = JSON.parse(
    readFileSync(`${fixtures}resume-history.json`, "utf8"),
  );
  const t = await setup({
    history,
    resume: "92f4aba9-f419-4338-aaa4-a04f5146a533",
  });
  await flush();
  const user = t.state.items.find(
    (item) => item.kind === "message" && item.actor === "user",
  );
  // transcript의 uuid는 query()에 push한 uuid 그대로다(녹화 origin). 키가 바뀌면 사람의 bookmark를 잃는다.
  assert.equal(
    user?.kind === "message" ? user.origin : null,
    "78fcee1c-e4ec-4dee-be36-96df9a9f7ac0",
  );
});

// foreground tool이 도는 동안 줄에 선 메시지는 tool이 끝날 때까지 CLI가 읽지 않는다. desktop처럼 tool_use id로 background에 보낸다(녹화 steer_detach).
async function startBash(t: Awaited<ReturnType<typeof setup>>) {
  await t.input(t.send("1", "run it"));
  await t.feed({
    type: "assistant",
    parent_tool_use_id: null,
    message: {
      role: "assistant",
      content: [
        {
          type: "tool_use",
          id: "tu_1",
          name: "Bash",
          input: { command: "sleep 99" },
        },
      ],
    },
  });
}

test("steer는 3초 돈 Bash를 tool_use id로 background에 보내고 next_turn은 건드리지 않는다", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const t = await setup();
    await startBash(t);
    await t.input(t.send("2", "later one"));
    await t.input({ ...t.send("3", "steer"), delivery: "steer" });
    assert.deepEqual(t.backgrounded, []);
    t.clock.advance(3000);
    mock.timers.tick(1000);
    assert.deepEqual(t.backgrounded, ["tu_1"]);
    mock.timers.tick(5000);
    assert.deepEqual(t.backgrounded, ["tu_1"]);
  } finally {
    mock.timers.reset();
  }
});

test("background_tool은 3초를 기다리지 않고 도는 Bash를 tool_use id로 background에 보낸다", async () => {
  const t = await setup();
  await startBash(t);
  await t.input({ type: "background_tool", key: "bg_1" });
  assert.deepEqual(t.backgrounded, ["tu_1"]);
});

test("지금 보내기는 도는 Bash를 바로 tool_use id로 background에 보낸다", async () => {
  const t = await setup();
  await startBash(t);
  await t.input(t.send("2", "later one"));
  await t.input({ type: "send_queued", message: "msg_2" });
  assert.deepEqual(t.backgrounded, ["tu_1"]);
  assert.equal(t.queries[0]?.sent.at(-1)?.priority, "now");
});

const result = (user: string) => ({
  type: "result",
  subtype: "success",
  is_error: false,
  num_turns: 1,
  user_message_uuid: user,
  usage: {},
});

// 줄 선 later 여럿이 한 turn으로 묶여 started가 잇따라 오면 모두 steer로 보였다(고친 뒤 다시 깨진 적 있다).
test("줄 선 later 메시지가 잇따라 시작해도 steer가 아니라 첫 메시지가 연 turn의 next_turn이다", async () => {
  const t = await setup();
  await t.input(t.send("1", "first"));
  await t.input(t.send("2", "second"));
  await t.input(t.send("3", "third"));
  const [, second, third] = t.queries[0]?.sent ?? [];
  await t.feed(result("x"));
  for (const one of [second, third])
    await t.feed({
      type: "command_lifecycle",
      command_uuid: one?.uuid,
      state: "started",
    });
  const taken = (id: string) => {
    const found = t.state.items.find(
      (item) => item.kind === "message" && item.id === id,
    );
    assert.equal(found?.kind, "message");
    return found?.kind === "message" ? found : undefined;
  };
  assert.equal(taken("msg_2")?.delivery, "next_turn");
  assert.equal(taken("msg_3")?.delivery, "next_turn");
  assert.notEqual(taken("msg_2")?.turn, taken("msg_1")?.turn);
  assert.equal(taken("msg_3")?.turn, taken("msg_2")?.turn);
});

test("steer 메시지를 고치거나 옮겨 다시 세워도 priority가 later로 내려가지 않는다", async () => {
  const t = await setup();
  await t.input(t.send("1", "first"));
  await t.input({ ...t.send("2", "steer"), delivery: "steer" });
  await t.input({
    type: "edit_queued",
    message: "msg_2",
    content: [{ type: "text", text: "steer edited" }],
  });
  assert.equal(t.queries[0]?.sent.at(-1)?.priority, "next");
});

// 현재 CLI는 run_in_background 없이도 Agent를 비동기로 띄워 tool 결과가 바로 오고 끝은 task 알림이 알린다. 줄이 done이 되면 running 카드에서 빠졌다.
test("비동기로 띄운 Agent는 tool 결과와 turn 끝 뒤에도 task 알림이 끝낼 때까지 running이다", async () => {
  const t = await setup();
  await t.input(t.send("1", "go"));
  await t.feed({
    type: "assistant",
    parent_tool_use_id: null,
    message: {
      role: "assistant",
      content: [
        {
          type: "tool_use",
          id: "tu_agent",
          name: "Agent",
          input: { description: "d", prompt: "p" },
        },
      ],
    },
  });
  await t.feed({
    type: "system",
    subtype: "task_started",
    task_id: "a1",
    tool_use_id: "tu_agent",
    description: "d",
  });
  await t.feed({
    type: "user",
    parent_tool_use_id: null,
    message: {
      role: "user",
      content: [
        { type: "tool_result", tool_use_id: "tu_agent", content: "launched" },
      ],
    },
    tool_use_result: { status: "async_launched", agentId: "a1" },
  });
  await t.feed(result("x"));
  const stateOf = () => {
    const found = t.state.items.find(
      (item) => item.kind === "tool" && item.tool === "Agent",
    );
    return found?.kind === "tool"
      ? (found.detail as { state?: string } | null)?.state
      : undefined;
  };
  assert.equal(stateOf(), "running");
  await t.feed({
    type: "system",
    subtype: "task_notification",
    task_id: "a1",
    tool_use_id: "tu_agent",
    status: "completed",
    summary: "finished",
  });
  assert.equal(stateOf(), "done");
});

// `!` 명령이 model prompt로 새면 사람이 친 shell 명령을 model이 지시로 받는다(녹화 shell_append: shouldQuery false는 turn을 열지 않는다).
test("`!`와 run_shell은 shouldQuery false 메시지만 input queue에 넣고, 도는 turn이 있으면 그 turn이 끝난 뒤에 넣는다", async () => {
  const t = await setup();
  const sent = () => t.queries[0]?.sent ?? [];
  const shells = () => t.processes.filter((one) => one.command !== "claude");

  // 글이 `!`로 시작하는 send도 model에 가지 않는다.
  await t.input({ type: "run_shell", key: "a", command: "ls" });
  await t.input(t.send("1", "!echo hi"));
  assert.deepEqual(
    shells().map((one) => one.args[1]?.split("\n")[0]),
    ["ls", "echo hi"],
  );
  assert.equal(sent().length, 0);
  shells()[0]?.stdout("a.txt\n");
  shells()[0]?.exit();
  await flush();

  assert.deepEqual(
    sent().map((one) => [one.message.content, one.shouldQuery]),
    [
      ["<bash-input>ls</bash-input>", false],
      ["<bash-stdout>a.txt\n</bash-stdout><bash-stderr></bash-stderr>", false],
    ],
  );
  assert.ok(sent().every((one) => one.client_composed === true));
  const first = tools(t.state)[0];
  assert.equal(first?.by, "user");
  assert.equal(first?.state, "ok");
  assert.equal(first?.body?.output, "a.txt\n");
  // 그 result(num_turns 0)는 turn이 아니다. 사람 말풍선도 만들지 않는다.
  await t.feed({ ...result(sent()[0]?.uuid ?? ""), num_turns: 0 });
  assert.equal(t.state.turn, null);
  assert.equal(
    t.state.items.some((item) => item.kind === "message"),
    false,
  );

  // 도는 turn 동안은 끝난 결과도 줄에 넣지 않는다.
  await t.input(t.send("2", "hello"));
  const turnUuid = sent().at(-1)?.uuid ?? "";
  shells()[1]?.exit();
  await flush();
  assert.equal(sent().length, 3);
  await t.feed(result(turnUuid));
  assert.equal(sent().length, 5);
  assert.ok(
    sent()
      .slice(3)
      .every((one) => one.shouldQuery === false),
  );
});

// stop이 아니라 stop_shell이 다른 명령까지 죽이면 사람이 돌려 둔 build 같은 긴 명령이 같이 사라진다.
test("stop_shell은 그 줄의 명령만 죽이고 그 줄을 cancelled로 닫는다", async () => {
  const t = await setup();
  const shells = () => t.processes.filter((one) => one.command !== "claude");
  await t.input({ type: "run_shell", key: "a", command: "sleep 1" });
  await t.input({ type: "run_shell", key: "b", command: "sleep 2" });
  const [first, second] = tools(t.state);

  await t.input({ type: "stop_shell", item: first?.id ?? "" });
  assert.deepEqual(
    shells().map((one) => one.killed),
    [true, false],
  );
  shells()[0]?.exit(143);
  await flush();
  assert.deepEqual(
    tools(t.state).map((one) => one.state),
    ["cancelled", "running"],
  );
  assert.equal(second?.id, tools(t.state)[1]?.id);
});

// open_session이 옛 session을 fork·rewind·rename하면 사람이 열어 둔 대화가 바뀐다.
test("open_session은 지금 session의 transcript를 바꾸는 SDK 호출 없이 고른 id로 resume한 새 query를 열고 bash 기록을 shell 줄로 다시 그린다", async () => {
  const history = JSON.parse(
    readFileSync(`${fixtures}shell-history.json`, "utf8"),
  );
  const t = await setup({ history });
  await t.input({ type: "open_session", key: "k", cli_session: "other-id" });
  await flush();

  assert.equal(t.queries.length, 2);
  assert.equal(t.queries[0]?.closed, true);
  assert.equal(t.queryOptions?.resume, "other-id");
  assert.deepEqual(t.calls, []);

  const user = tools(t.state)[0];
  assert.equal(user?.by, "user");
  assert.equal(user?.title, "ls");
  assert.equal(user?.body?.output, "hello.txt\n");
  const texts = t.state.items.flatMap((item) =>
    item.kind === "message" ? [item.actor] : [],
  );
  assert.deepEqual(texts, ["user"]);
  assert.equal(t.state.reread, false);
});

// 명령마다 새 shell이라, 끝난 cwd를 이어 주지 않으면 `!cd sub` 뒤의 `!ls`가 원래 폴더에서 돈다.
test("`!`는 앞 명령이 끝난 cwd에서 돌고 그 표시는 출력에 남지 않는다", async () => {
  const t = await setup();
  const shells = () => t.processes.filter((one) => one.command !== "claude");

  await t.input({ type: "run_shell", key: "a", command: "cd sub && ls" });
  assert.equal(shells()[0]?.cwd, "/work/test");
  shells()[0]?.stdout("a.txt");
  shells()[0]?.stdout("\n:lophn-cwd:/work/te");
  shells()[0]?.stdout("st/sub\n");
  shells()[0]?.exit();
  await flush();
  assert.equal(tools(t.state)[0]?.body?.output, "a.txt");

  await t.input({ type: "run_shell", key: "b", command: "ls" });
  assert.equal(shells()[1]?.cwd, "/work/test/sub");
});

// CLI가 끝난 뒤 보낸 메시지가 실패로 끝나기만 하면 사람은 TUI로 넘겼다 와야 이어 간다.
test("CLI가 끝난 뒤의 send는 같은 session id로 query를 다시 열어 그 메시지를 넣고, 못 열면 실패한 turn으로 끝난다", async () => {
  const t = await setup({ resume: "resumed-id" });
  const errors = () =>
    t.state.items.flatMap((item) =>
      item.kind === "notice" && item.notice.type === "error"
        ? [item.notice.message]
        : [],
    );
  await t.fail(new Error("boom"));
  assert.deepEqual(errors(), ["boom"]);

  await t.input(t.send("1", "again"));
  assert.equal(t.queries.length, 2);
  assert.equal(t.queryOptions?.resume, "resumed-id");
  assert.equal(
    t.queries[1]?.sent.map((one) => one.message.content).join(""),
    "again",
  );
  assert.equal(t.state.turn?.phase, "working");

  // 다시 죽으면 그 turn이 이유와 함께 실패로 닫힌다.
  await t.fail(new Error("boom again"));
  assert.equal(t.state.turn?.phase, "ended");
  assert.deepEqual(errors(), ["boom", "boom again"]);
  await t.input({ type: "open_session", key: "k", cli_session: "resumed-id" });
  assert.equal(t.queries.length, 3);
});

// 합계가 0부터 다시 세면 앞 대화의 비용을 잃는다. resume한 CLI의 total_cost_usd는 session 누적이라 더하지 않고 바꾼다.
test("resume은 transcript의 cost-state로 합계와 비용을 되살리고 이어 오는 result의 누적 비용에 겹치지 않는다", async () => {
  const history = JSON.parse(
    readFileSync(`${fixtures}resume-history.json`, "utf8"),
  );
  const t = await setup({
    history,
    resume: "92f4aba9-f419-4338-aaa4-a04f5146a533",
    entries: [
      { type: "cost-state", totalCostUSD: 9, modelUsage: { old: {} } },
      {
        type: "cost-state",
        totalCostUSD: 0.5,
        modelUsage: {
          a: {
            inputTokens: 10,
            outputTokens: 20,
            cacheReadInputTokens: 30,
            cacheCreationInputTokens: 40,
          },
          b: { inputTokens: 1, outputTokens: 2 },
        },
      },
    ],
  });
  await flush();
  const usage = () => t.state.session?.usage;
  assert.deepEqual(
    [usage()?.input_tokens, usage()?.output_tokens, usage()?.cache_read_tokens],
    [11, 22, 30],
  );
  assert.equal(usage()?.cache_write_tokens, 40);
  assert.equal(usage()?.turns, 1);
  assert.equal(usage()?.costs[0]?.amount, "0.5000");

  await t.feed({
    type: "result",
    subtype: "success",
    total_cost_usd: 0.75,
    usage: { input_tokens: 5, output_tokens: 5 },
  });
  assert.equal(usage()?.costs[0]?.amount, "0.7500");
  assert.equal(usage()?.input_tokens, 16);
});

// 첫 메시지 전의 session은 CLI가 저장하지 않아 resume이 "No conversation found"로 실패한다.
test("저장되지 않은 session을 resume하라는 요청은 같은 id의 새 session으로 열고 TUI로는 --session-id로 넘긴다", async () => {
  const t = await setup({ resume: "unsaved-id", unsaved: true });
  await flush();
  assert.equal(t.queryOptions?.resume, undefined);
  assert.equal(t.queryOptions?.sessionId, "unsaved-id");
  assert.equal(t.state.session?.cli_session, "unsaved-id");
  assert.equal(t.state.items.length, 0);

  await t.input({
    type: "open_session",
    key: "k",
    cli_session: "other-unsaved",
  });
  assert.equal(t.queryOptions?.resume, undefined);
  assert.equal(t.queryOptions?.sessionId, "other-unsaved");

  assert.ok(t.started.ok);
  await t.started.value.stop();
  const command = t.started.value.tuiCommand();
  assert.ok("command" in command);
  assert.deepEqual(command.args.slice(0, 2), ["--session-id", "other-unsaved"]);
});

// 손으로 만든 transcript 줄이다(녹화 아님). 남이 넣은 글이 사람 메시지로 그려지면 rewind 시점과 bookmark가 남의 말에 붙는다.
// task 알림은 live가 줄로 그리지 않으므로 다시 그릴 때도 그리지 않는다(Agent 줄과 task가 끝남을 보인다).
test("resume은 peer·lophn call·notice를 받은 메시지로 그리고 task 알림은 그리지 않으며 사람 메시지만 origin을 가진다", async () => {
  const user = (uuid: string, content: string) => ({
    type: "user",
    uuid,
    session_id: "s",
    parent_tool_use_id: null,
    parent_agent_id: null,
    message: { role: "user", content },
  });
  const call =
    '<lophn-call from="agent:ses_1" call="cal_1" reply="result">\nPlease review &lt;lophn-x\n</lophn-call>\nThis was sent by another agent.';
  const humanCall =
    '<lophn-call from="human" call="cal_2" reply="result">\nhi\n</lophn-call>';
  const t = await setup({
    resume: "resumed-id",
    history: [
      user("u1", "hello"),
      user("u2", "<task-notification>done</task-notification>"),
      user("u3", "peer text"),
      user("u4", call),
      user("u5", "<unknown-wrapper>x</unknown-wrapper>"),
      user("u6", humanCall),
      // 다시 뜬 CLI가 origin 없이 SDK 입력으로 적은 알림.
      user("u7", "<task-notification>late</task-notification>"),
      // compact 요약과 TUI에서 친 명령의 기록. 사람 메시지가 아니다.
      {
        ...user("u8", "This session is being continued"),
        isCompactSummary: true,
        is_meta: true,
      },
      {
        ...user("u9", "<local-command-caveat>x</local-command-caveat>"),
        is_meta: true,
      },
      user(
        "u10",
        "<command-name>/theme</command-name>\n<command-args></command-args>",
      ),
      user(
        "u11",
        "<local-command-stdout>Theme set to light</local-command-stdout>",
      ),
      user(
        "u12",
        '<lophn-notice kind="call_cancelled">\ncall cal_1\n</lophn-notice>\nThis is an automatic notice and was not written by a person.',
      ),
    ],
    entries: [
      { type: "user", uuid: "u1", origin: { kind: "human" } },
      {
        type: "user",
        uuid: "u2",
        origin: { kind: "task-notification", producer: "session-task" },
      },
      {
        type: "user",
        uuid: "u3",
        origin: { kind: "peer", from: "x", name: "reviewer", body: "hi" },
      },
    ],
  });
  await flush();
  const rows = t.state.items.flatMap((one) =>
    one.kind === "message"
      ? [
          [
            one.actor,
            one.sender?.kind === "agent" ? one.sender.name : one.sender?.kind,
            one.call,
            one.reply_to,
            one.origin,
            one.content[0]?.type === "text" ? one.content[0].text : "",
          ],
        ]
      : [],
  );
  assert.deepEqual(rows, [
    ["user", undefined, null, null, "u1", "hello"],
    ["received", "reviewer", null, null, null, "hi"],
    ["received", "agent:ses_1", "cal_1", null, null, "Please review <lophn-x"],
    [
      "user",
      undefined,
      null,
      null,
      "u5",
      "<unknown-wrapper>x</unknown-wrapper>",
    ],
    ["user", undefined, null, null, "u6", humanCall],
    ["received", "program", null, null, null, "call cal_1"],
  ]);
  assert.ok(
    t.state.items.some(
      (one) =>
        one.kind === "notice" &&
        one.notice.type === "command_output" &&
        one.notice.command === "theme" &&
        one.notice.text === "Theme set to light",
    ),
  );
});

// 사람의 설정이 auto인데 첫 turn 전까지 "Ask before edits"로 보였다.
test("첫 turn 전의 mode는 설정 file 셋을 뒤가 이기게 읽은 값이고, init이 오면 그것이 이긴다", async () => {
  const mode = (value: string) =>
    JSON.stringify({ permissions: { defaultMode: value } });
  const t = await setup({
    terminal: TAB,
    files: {
      "/home/me/.claude/settings.json": mode("plan"),
      "/work/test/.claude/settings.json": mode("auto"),
      "/work/test/.claude/settings.local.json": "{ broken",
    },
  });
  assert.equal(t.state.session?.mode, "auto");
  assert.equal(t.queryOptions?.permissionMode, undefined);
  await t.feed({
    type: "system",
    subtype: "init",
    permissionMode: "acceptEdits",
  });
  assert.equal(t.state.session?.mode, "acceptEdits");
});

test("Default model 줄은 resolved model의 이름으로 보이고 고르는 값은 default 그대로다", async () => {
  const row = (value: string, displayName: string, resolvedModel: string) => ({
    value,
    displayName,
    description: "",
    resolvedModel,
  });
  const t = await setup({
    models: [
      row("default", "Default (recommended)", "claude-opus-5"),
      row("opus", "Opus", "claude-opus-5"),
    ],
    contextModel: "claude-opus-5",
  });
  await flush();
  assert.equal(t.state.session?.model?.model, "default");
  assert.equal(t.state.session?.model?.label, "Opus");
});

// subagent가 띄운 background task의 알림이 root 대화에 회색 줄로 섞여 보였다. Agent 줄은 tool_use 때 즉시 서고 task_started에서 started_at을 갱신한다.
test("subagent 안에서 띄운 task는 root에 알림을 내지 않고 Agent 줄은 즉시 서며 task_started에서 started_at을 채운다", async () => {
  const t = await setup();
  await t.input(t.send("1", "go"));
  const use = (
    id: string,
    name: string,
    input: object,
    parent: string | null,
  ) =>
    t.feed({
      type: "assistant",
      parent_tool_use_id: parent,
      message: {
        role: "assistant",
        content: [{ type: "tool_use", id, name, input }],
      },
    });
  const infos = () =>
    t.state.items.flatMap((item) =>
      item.kind === "notice" && item.notice.type === "info"
        ? [item.notice.text]
        : [],
    );
  const tools = () => t.state.items.filter((item) => item.kind === "tool");
  await use("tu_agent", "Agent", { description: "d", prompt: "p" }, null);
  assert.equal(tools().length, 1);
  const firstTool = tools()[0]!;
  const initialAt = firstTool.at;
  assert.equal(
    firstTool.detail.kind === "subagent" ? firstTool.detail.started_at : null,
    undefined,
  );
  t.clock.advance(4_000);
  await t.feed({
    type: "system",
    subtype: "task_started",
    task_id: "a1",
    tool_use_id: "tu_agent",
    description: "d",
  });
  assert.equal(tools().length, 1);
  const updatedTool = tools()[0]!;
  assert.equal(updatedTool.at, initialAt);
  assert.equal(
    updatedTool.detail.kind === "subagent"
      ? updatedTool.detail.started_at
      : null,
    t.clock.now(),
  );
  await use(
    "tu_bash",
    "Bash",
    { command: "sleep 9", run_in_background: true },
    "tu_agent",
  );
  await t.feed({
    type: "system",
    subtype: "task_started",
    task_id: "b1",
    tool_use_id: "tu_bash",
    description: "child bash",
  });
  await t.feed({
    type: "system",
    subtype: "task_notification",
    task_id: "b1",
    status: "completed",
    summary: "child bash done",
  });
  await t.feed({
    type: "system",
    subtype: "task_started",
    task_id: "r1",
    description: "root bash",
  });
  assert.deepEqual(infos(), ["Started: root bash"]);
});

test("고르지 않은 effort는 init이나 설정 file의 값을 보이고, 고른 값은 건드리지 않는다", async () => {
  const model = {
    value: "default",
    displayName: "Default",
    description: "",
    resolvedModel: "claude-opus-5",
    supportsEffort: true,
    supportedEffortLevels: ["low", "high", "xhigh"],
  };
  const t = await setup({
    models: [model],
    contextModel: "claude-opus-5",
    files: {
      "/home/me/.claude/settings.json": JSON.stringify({ effortLevel: "low" }),
      "/work/test/.claude/settings.local.json": JSON.stringify({
        effortLevel: "high",
        modelSettings: { default: { effortLevel: "xhigh" } },
      }),
    },
  });
  await flush();
  assert.equal(t.state.session?.model?.options.effort, "xhigh");
  await t.feed({ type: "system", subtype: "init", effort: "low" });
  assert.equal(t.state.session?.model?.options.effort, "low");
  await t.feed({ type: "system", subtype: "init", effort: null });
  assert.equal(t.state.session?.model?.options.effort, undefined);
});

// effort를 `/effort` user 메시지(priority later)로 줄에 세우면 앞에 줄 선 메시지의 turn이 옛 effort로 돌았다. CLI는 effort를
// turn마다 정하니 control로 걸면 다음 turn부터 걸린다(녹화 model_mid_turn).
test("도는 turn 중에 고른 effort는 입력 줄에 서지 않고 control로 걸리며 화면에 바로 보인다", async () => {
  const model = {
    value: "default",
    displayName: "Default",
    description: "",
    resolvedModel: "claude-opus-5",
    supportsEffort: true,
    supportedEffortLevels: ["low", "high", "xhigh"],
  };
  const t = await setup({ models: [model], contextModel: "claude-opus-5" });
  await t.feed({ type: "system", subtype: "init", effort: "high" });
  await t.input(t.send("1", "long task"));
  assert.equal(t.state.turn?.phase, "working");
  await t.input({
    type: "set_model",
    model: "default",
    options: { effort: "low" },
  });
  const typed = (t.queries[0]?.sent ?? []).filter((one) =>
    JSON.stringify(one.message.content).includes("/effort"),
  );
  assert.deepEqual(typed, []);
  assert.deepEqual(t.flagSettings, [{ effortLevel: "low" }]);
  assert.equal(t.state.session?.model?.options.effort, "low");
});

// 두 번 고친 것: SDK 값 그대로 event마다 떴고, 한도가 넉넉해도(서버의 낮은 문턱) 떴다.
test("사용 한도 warning은 TUI처럼 70%부터, 창마다 단계가 바뀔 때 한 번만 뜬다", async () => {
  const t = await setup({});
  const event = (utilization: number, status: string) => ({
    type: "rate_limit_event",
    rate_limit_info: {
      status: "allowed",
      rateLimitType: "five_hour",
      unifiedWindows: {
        five_hour: {
          utilization: 0.1,
          resetsAt: 1794080400,
          status: "allowed",
        },
        seven_day: { utilization, resetsAt: 1794636000, status },
      },
    },
  });
  await t.feed(event(0.3, "allowed_warning"));
  await t.feed(event(0.71, "allowed_warning"));
  await t.feed(event(0.72, "allowed_warning"));
  await t.feed(event(1, "rejected"));
  const warnings = t.state.items.flatMap((one) =>
    one.kind === "notice" && one.notice.type === "info"
      ? [one.notice.text]
      : [],
  );
  assert.equal(warnings.length, 2);
  assert.match(warnings[0] ?? "", /^You've used 71% of your weekly limit\./);
  assert.match(warnings[1] ?? "", /^You've hit your weekly limit\./);
});

test("시작과 refresh_usage에서 SDK get_usage로 구독 한도를 채우고 utilization 없는 rate_limit_event에도 유지한다", async () => {
  let reads = 0;
  const t = await setup({
    usageReport: async () => {
      reads += 1;
      return {
        session: {
          total_cost_usd: 0,
          total_api_duration_ms: 0,
          total_duration_ms: 0,
          total_lines_added: 0,
          total_lines_removed: 0,
          model_usage: {},
        },
        subscription_type: "max",
        rate_limits_available: true,
        rate_limits: {
          five_hour: {
            utilization: reads === 1 ? 32.4 : 45.6,
            resets_at: "2026-11-25T20:00:00+00:00",
          },
          seven_day: {
            utilization: 18,
            resets_at: "2026-12-01T00:00:00.000Z",
          },
          model_scoped: [
            {
              display_name: "Sonnet",
              utilization: 12,
              resets_at: "2026-12-01T00:00:00Z",
            },
          ],
          extra_usage: {
            is_enabled: true,
            monthly_limit: 5000,
            used_credits: 1250,
            utilization: 25,
            currency: "USD",
          },
        },
        behaviors: null,
      };
    },
  });
  await flush();
  assert.equal(reads, 1);
  assert.deepEqual(
    t.state.session?.usage?.limits.map((one) => ({
      id: one.id,
      label: one.label,
      used_percent: one.used_percent,
      left: one.left,
      resets_at: one.resets_at,
    })),
    [
      {
        id: "five_hour",
        label: "5h",
        used_percent: 32.4,
        left: null,
        resets_at: "2026-11-25T20:00:00.000Z",
      },
      {
        id: "seven_day",
        label: "7d",
        used_percent: 18,
        left: null,
        resets_at: "2026-12-01T00:00:00.000Z",
      },
      {
        id: "model_scoped:Sonnet",
        label: "7d Sonnet",
        used_percent: 12,
        left: null,
        resets_at: "2026-12-01T00:00:00.000Z",
      },
      {
        id: "overage",
        label: "Extra usage",
        used_percent: 25,
        left: "$12.50 / $50.00",
        resets_at: null,
      },
    ],
  );

  // utilization이 빠진 allowed event가 와도 기존 %를 지우지 않는다.
  await t.feed({
    type: "rate_limit_event",
    rate_limit_info: {
      status: "allowed",
      rateLimitType: "five_hour",
      resetsAt: 1795636800,
    },
  });
  assert.equal(
    t.state.session?.usage?.limits.find((one) => one.id === "five_hour")
      ?.used_percent,
    32.4,
  );

  // refresh_usage는 새 plan usage를 다시 읽는다.
  await t.input({ type: "refresh_usage", key: "usage-1" });
  await flush();
  assert.equal(reads, 2);
  assert.equal(
    t.state.session?.usage?.limits.find((one) => one.id === "five_hour")
      ?.used_percent,
    45.6,
  );
});

// 두 번 고친 것: `/compact` 출력이 색 code와 hook 글을 단 채 명령 출력으로 그려졌다.
test("명령 출력은 색 code를 떼고 `/compact` 출력은 그리지 않는다", async () => {
  const t = await setup({});
  await t.feed({
    type: "system",
    subtype: "local_command_output",
    content:
      "\u001b[2mCompacted (ctrl+o to see full summary)\u001b[22m PostCompact [$HOME]",
  });
  await t.feed({
    type: "system",
    subtype: "local_command_output",
    content: "\u001b[1mTheme set\u001b[22m",
  });
  const notices = t.state.items.flatMap((one) =>
    one.kind === "notice" ? [one.notice] : [],
  );
  assert.deepEqual(
    notices.map((one) => ("text" in one ? one.text : "")),
    ["Theme set"],
  );
});

const infos = (state: AcpState) =>
  state.items.flatMap((item) =>
    item.kind === "notice" && item.notice.type === "info"
      ? [item.notice.text]
      : [],
  );

// 앞 입력(set_mode)이 답 없는 CLI를 기다리면 줄이 멈춘다. Stop과 승인 답까지 거기 서면 사람이 끌 수 없다.
test("앞 입력이 CLI 답을 기다리는 동안에도 Stop과 승인 답은 바로 처리된다", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const t = await setup({ hang: true });
    const rec = recording("write_approval");
    const cursor = { at: 0 };
    await t.input(t.send("1", textOf(rec[cursor.at++] as Entry)));
    const asked = (await t.play(rec, cursor)) as Entry;
    const { result } = t.askPermission(asked);
    await flush();
    const approval = t.state.pending.approval;
    assert.ok(approval);

    await t.input({ type: "set_mode", mode: "plan" });
    await t.input({
      type: "decide",
      request: approval.id,
      choice: { kind: "once" },
    });
    assert.equal(t.state.pending.approval, null);
    assert.equal(((await result) as { behavior: string }).behavior, "allow");

    await t.input({ type: "stop" });
    assert.equal(t.interrupts, 1);

    // 기한이 지나면 줄이 풀리고 실패가 사람에게 보인다.
    mock.timers.tick(30_000);
    await flush();
    assert.ok(
      infos(t.state).some((text) => text.startsWith("set_mode failed:")),
    );
  } finally {
    mock.timers.reset();
  }
});

for (const mode of [true, "throw"] as const) {
  test(`rewind로 연 새 CLI가 메시지 없이 끝나면 다음 send와 TUI 명령은 앞 session id를 쓰고 숨긴 구간이 되살아난다 (${mode === true ? "empty" : "query throws"})`, async () => {
    const options: Parameters<typeof setup>[0] = { emptyReopen: mode };
    const t = await setup(options);
    assert.ok(t.started.ok);
    const run = t.started.value;
    const before = run.sessionId();
    await t.input(t.send("1", "hello"));
    const uuid = t.queries[0]?.sent[0]?.uuid;
    // 손으로 만든 transcript다(녹화 아님). rewind가 사람 메시지 uuid를 여기서 찾는다.
    options.history = [{ type: "user", uuid, message: { content: "hello" } }];

    await t.input({ type: "rewind", message: "msg_1", files: false });
    await flush();
    assert.equal(t.queries.length, 2);
    assert.equal(run.sessionId(), before);
    assert.equal(
      t.state.items.some((item) => item.kind === "hidden"),
      false,
    );
    assert.ok(
      t.state.items.some(
        (item) => item.kind === "message" && item.id === "msg_1",
      ),
    );
    assert.ok(
      infos(t.state).some((text) => text.startsWith("Rewind did not happen")),
    );

    await t.input(t.send("2", "again"));
    assert.equal(t.queryOptions?.resume, before);
    await run.stop();
    const command = run.tuiCommand();
    assert.ok("command" in command);
    assert.equal(command.command, "claude");
    assert.deepEqual(command.args.slice(0, 2), ["--resume", before]);
  });
}

test("interrupt에 답하지 않는 CLI도 stop()이 3초 뒤 query를 닫고 끝난다", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const t = await setup({ hang: true });
    assert.ok(t.started.ok);
    await t.input(t.send("1", "run it"));
    let done = false;
    const stopping = t.started.value.stop().then(() => (done = true));
    await flush();
    assert.equal(t.queries[0]?.closed, false);
    mock.timers.tick(3000);
    await stopping;
    assert.equal(done, true);
    assert.equal(t.queries[0]?.closed, true);
  } finally {
    mock.timers.reset();
  }
});

test("세션 제목은 SDK summary(lastPrompt)보다 firstPrompt를 먼저 쓰고 customTitle이 생기면 갱신한다", async () => {
  let info: { customTitle?: string; firstPrompt?: string; summary: string } = {
    firstPrompt: "First prompt",
    summary: "Last prompt after second turn",
  };
  const t = await setup({ sessionInfo: () => info });
  await t.input(t.send("1", "First prompt"));
  await t.feed({ type: "result", subtype: "success", is_error: false });
  await flush();
  assert.equal(t.state.session?.title, "First prompt");

  info = {
    customTitle: "AI Generated Title",
    firstPrompt: "First prompt",
    summary: "AI Generated Title",
  };
  await t.input(t.send("2", "Second prompt"));
  await t.feed({ type: "result", subtype: "success", is_error: false });
  await flush();
  assert.equal(t.state.session?.title, "AI Generated Title");
});

test("lophn 봉투로 싼 firstPrompt는 봉투를 벗긴 본문 첫 줄이 제목이 되고 customTitle이 생기면 그쪽으로 갱신한다", async () => {
  let info: { customTitle?: string; firstPrompt?: string; summary: string } = {
    firstPrompt:
      '<lophn-call from="agent:ses_x" call="cal_1" reply="result">\nResearch the pricing page\nmore detail',
    summary:
      '<lophn-call from="program" call="cal_2" reply="result" instance="wfi_1" task="research#1">\nStep body',
  };
  const t = await setup({ sessionInfo: () => info });
  await t.input(t.send("1", "x"));
  await t.feed({ type: "result", subtype: "success", is_error: false });
  await flush();
  assert.equal(t.state.session?.title, "Research the pricing page");

  // 닫는 tag 없이 잘린 firstPrompt와 summary의 step 봉투도 같다.
  info = {
    firstPrompt: '<lophn-call from="agent:ses_x" call="cal_1">',
    summary:
      '<lophn-call from="program" call="cal_2" reply="result" instance="wfi_1" task="research#1">\nStep body',
  };
  await t.input(t.send("2", "y"));
  await t.feed({ type: "result", subtype: "success", is_error: false });
  await flush();
  assert.equal(t.state.session?.title, "Step body");

  info = {
    customTitle: "AI title",
    firstPrompt: info.firstPrompt,
    summary: "",
  };
  await t.input(t.send("3", "z"));
  await t.feed({ type: "result", subtype: "success", is_error: false });
  await flush();
  assert.equal(t.state.session?.title, "AI title");
});

// 팀원 탭의 `!`는 사람이 친 명령이다. turn 자격 file 경로를 비운 env로 띄워 `!lophn …`이 사람 자격으로 돈다. 팀원 탭은 `lophn`을 부를
// Bash를 허락한다.
test("a member tab's `!` runs with the tab marker cleared, and the CLI may run lophn", async () => {
  const member = await setup({
    member: true,
  });
  await member.input(member.send("1", "!lophn tab open --url https://x"));
  const shell = member.processes.find((one) => one.command !== "claude");
  assert.deepEqual(shell?.env, { LOPHN_TERMINAL: "", LPN_TERMINAL_HOOK: "" });
  const options = member.queries[0]?.options;
  assert.ok(options?.allowedTools?.includes("Bash(lophn *)"));

  const person = await setup();
  await person.input(person.send("1", "!ls"));
  const plain = person.processes.find((one) => one.command !== "claude");
  assert.deepEqual(plain?.env, { LPN_TERMINAL_HOOK: "" });
  assert.equal(person.queries[0]?.options.allowedTools, undefined);
});

test("launch는 model·effort·fast를 SDK 옵션으로 넘기고 args와 carry가 launch보다 앞선다", async () => {
  const launched = await setup({
    launch: { model: "opus", options: { effort: "high", fast: "on" } },
  });
  assert.equal(launched.queryOptions?.model, "opus");
  assert.equal(launched.queryOptions?.effort, "high");
  assert.deepEqual(launched.queryOptions?.settings, { fastMode: true });

  const off = await setup({ launch: { options: { effort: "off" } } });
  assert.equal(off.queryOptions?.effort, undefined);
  assert.deepEqual(off.queryOptions?.thinking, { type: "disabled" });

  const carried = await setup({
    launch: { model: "opus", options: { effort: "high" } },
    carry: { model: "sonnet", effort: "low" },
  });
  assert.equal(carried.queryOptions?.model, "sonnet");
  assert.equal(carried.queryOptions?.effort, "low");

  const flagged = await setup({
    launch: { model: "opus", options: { effort: "high" } },
    carry: { model: "sonnet", effort: "low" },
    args: ["--model", "haiku", "--effort", "max"],
  });
  assert.equal(flagged.queryOptions?.model, "haiku");
  assert.equal(flagged.queryOptions?.effort, "max");
});

test("fetchCatalog는 메시지 없이 model 목록과 설정의 기본값을 읽고 query를 닫는다", async () => {
  const t = await setup({
    models: [
      {
        value: "default",
        displayName: "Default",
        description: "",
        supportsEffort: true,
        supportedEffortLevels: ["low", "high"],
      },
    ],
    files: {
      "/home/me/.claude/settings.json": JSON.stringify({
        model: "opus",
        effortLevel: "high",
      }),
    },
  });
  const before = t.queries.length;
  const result = await t.adapter.fetchCatalog({
    cwd: "/work/test",
    spawn: t.spawn,
    signal: new AbortController().signal,
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.value.defaults, {
    model: "opus",
    options: { effort: "high" },
  });
  assert.equal(result.value.models[0]?.models[0]?.id, "default");
  const probe = t.queries[before];
  assert.ok(probe);
  assert.equal(probe.options.persistSession, false);
  assert.deepEqual(probe.sent, []);
  assert.equal(probe.closed, true);

  const cancelled = new AbortController();
  cancelled.abort();
  const stopped = await t.adapter.fetchCatalog({
    spawn: t.spawn,
    signal: cancelled.signal,
  });
  assert.equal(stopped.ok, false);
  assert.equal(t.queries.at(-1)?.closed, true);
});

test("SDK가 process.env.CLAUDE_AGENT_SDK_VERSION을 먼저 덮어써도 자식 CLI env에 SDK 표지를 그대로 넘긴다", async () => {
  const prevSdkVer = process.env.CLAUDE_AGENT_SDK_VERSION;
  const prevHostMarker = process.env.LOPHN_TEST_HOST_ONLY_VAR;
  process.env.CLAUDE_AGENT_SDK_VERSION = "0.3.318";
  process.env.LOPHN_TEST_HOST_ONLY_VAR = "from-host";
  try {
    const t = await setup({
      spawnEnv: () => ({
        CLAUDE_AGENT_SDK_VERSION: "0.3.318",
        CLAUDE_CODE_ENABLE_SDK_FILE_CHECKPOINTING: "true",
        CLAUDE_CODE_SDK_READS_SESSION_STATE: "1",
        LOPHN_TEST_HOST_ONLY_VAR: "from-host",
      }),
    });
    assert.deepEqual(t.queries[0]?.options.env, {});
    const env = t.processes[0]?.env;
    assert.equal(env?.CLAUDE_AGENT_SDK_VERSION, "0.3.318");
    assert.equal(env?.CLAUDE_CODE_ENABLE_SDK_FILE_CHECKPOINTING, "true");
    assert.equal(env?.CLAUDE_CODE_SDK_READS_SESSION_STATE, "1");
    assert.equal(env?.CLAUDE_CODE_ENABLE_TODO_TOOLS, "1");
    assert.equal(env?.LOPHN_TEST_HOST_ONLY_VAR, undefined);
  } finally {
    if (prevSdkVer === undefined) delete process.env.CLAUDE_AGENT_SDK_VERSION;
    else process.env.CLAUDE_AGENT_SDK_VERSION = prevSdkVer;
    if (prevHostMarker === undefined)
      delete process.env.LOPHN_TEST_HOST_ONLY_VAR;
    else process.env.LOPHN_TEST_HOST_ONLY_VAR = prevHostMarker;
  }
});

test("첫 turn 직후 AI 제목이 아직 없으면 긴 firstPrompt를 60자로 자르고 비동기 ai-title이 쓰이면 다음 turn 없이 갱신한다", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const longPrompt =
      "antigravity를 home에다 막 .agy 이런 거 분리해서 설치해서 여러 credential을 등록해둘 수 있나? cli에서는 하나 계정 밖에 등록이 안 되더라고";
    let info: { customTitle?: string; firstPrompt?: string; summary: string } =
      {
        firstPrompt: longPrompt,
        summary: longPrompt,
      };
    let infoCalls = 0;
    const t = await setup({
      sessionInfo: () => {
        infoCalls += 1;
        return info;
      },
    });
    await t.input(t.send("1", longPrompt));
    await t.feed({ type: "result", subtype: "success", is_error: false });
    await flush();
    const fallback = t.state.session?.title ?? "";
    assert.equal(fallback.endsWith("…"), true);
    assert.equal(fallback.length <= 61, true);
    assert.notEqual(fallback, longPrompt);

    // turn이 끝난 뒤 Claude CLI가 비동기로 ai-title을 기록한다.
    info = {
      customTitle: "Antigravity 다중 계정 설정",
      firstPrompt: longPrompt,
      summary: "Antigravity 다중 계정 설정",
    };
    mock.timers.tick(1500);
    await flush();
    assert.equal(t.state.session?.title, "Antigravity 다중 계정 설정");

    // customTitle을 얻었으면 더 이상 poll하지 않는다.
    const afterResolved = infoCalls;
    mock.timers.tick(10_000);
    await flush();
    assert.equal(infoCalls, afterResolved);
  } finally {
    mock.timers.reset();
  }
});

// CLI는 AI 제목을 첫 prompt 뒤 몇 초 안에 transcript에만 쓰고 stream으로 알리지 않는다(`session_title_changed`는 bridge의 사람
// rename뿐, CLI 2.1.330; 녹화 effort_mid_turn에서 turn 중 getSessionInfo가 이미 customTitle을 준다). workflow step처럼 첫 turn이
// 몇 시간인 session은 turn이 끝날 때까지 AI 제목을 못 읽었다.
test("첫 turn이 끝나기 전에도 CLI가 쓴 AI 제목을 읽어 제목을 바꾼다", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const prompt =
      '<lophn-call from="program" call="cal_3" reply="result" instance="wfi_x" task="implement#1">\nYou implement a lophn feature yourself.\n</lophn-call>';
    let info: { customTitle?: string; firstPrompt?: string; summary: string } =
      { firstPrompt: prompt, summary: prompt };
    const t = await setup({ sessionInfo: () => info });
    await t.input(t.send("1", prompt));
    await flush();
    assert.equal(
      t.state.session?.title,
      "You implement a lophn feature yourself.",
    );
    info = {
      customTitle: "Git worktree 2단계 화면 구현",
      firstPrompt: prompt,
      summary: "Git worktree 2단계 화면 구현",
    };
    mock.timers.tick(1500);
    await flush();
    assert.equal(t.state.turn?.phase, "working");
    assert.equal(t.state.session?.title, "Git worktree 2단계 화면 구현");
  } finally {
    mock.timers.reset();
  }
});

test("system session_title_changed는 즉시 제목을 갱신하고 대기 중이던 제목 poll을 멈춘다", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    let infoCalls = 0;
    const t = await setup({
      sessionInfo: () => {
        infoCalls += 1;
        return { firstPrompt: "Initial prompt", summary: "Initial prompt" };
      },
    });
    await t.input(t.send("1", "Initial prompt"));
    await t.feed({ type: "result", subtype: "success", is_error: false });
    await flush();
    assert.equal(t.state.session?.title, "Initial prompt");

    await t.feed({
      type: "system",
      subtype: "session_title_changed",
      title: "Renamed via /rename",
    });
    assert.equal(t.state.session?.title, "Renamed via /rename");

    const afterEvent = infoCalls;
    mock.timers.tick(10_000);
    await flush();
    assert.equal(infoCalls, afterEvent);
    assert.equal(t.state.session?.title, "Renamed via /rename");
  } finally {
    mock.timers.reset();
  }
});

test("병렬 canUseTool 승인 요청은 차례로 열리고, 대기 중 취소된 요청은 현재 카드를 깨뜨리지 않는다", async () => {
  const t = await setup();
  const canUseTool = t.queryOptions?.canUseTool;
  assert.ok(canUseTool);

  const ac1 = new AbortController();
  const ac2 = new AbortController();
  const ac3 = new AbortController();
  const p1 = canUseTool(
    "Bash",
    { command: "echo one" },
    { signal: ac1.signal, toolUseID: "tu_1", requestId: "req_1" },
  );
  const p2 = canUseTool(
    "Bash",
    { command: "echo two" },
    { signal: ac2.signal, toolUseID: "tu_2", requestId: "req_2" },
  );
  const p3 = canUseTool(
    "Bash",
    { command: "echo three" },
    { signal: ac3.signal, toolUseID: "tu_3", requestId: "req_3" },
  );
  await flush();

  // 첫 요청만 카드로 열리고 뒤 요청이 덮어쓰지 않는다.
  const first = t.state.pending.approval;
  assert.ok(first);
  assert.deepEqual(first.subject, { kind: "shell", command: "echo one" });

  // 대기 중인 두 번째 요청이 취소되어도 현재 카드는 그대로이고 reread도 서지 않는다.
  ac2.abort();
  await flush();
  assert.equal((await p2)?.behavior, "deny");
  assert.equal(t.state.pending.approval?.id, first.id);
  assert.equal(t.state.reread, false);

  // 첫 요청을 승인하면 세 번째 요청이 바로 다음 카드로 열린다.
  await t.input({
    type: "decide",
    request: first.id,
    choice: { kind: "once" },
  });
  assert.equal((await p1)?.behavior, "allow");
  const third = t.state.pending.approval;
  assert.ok(third);
  assert.deepEqual(third.subject, { kind: "shell", command: "echo three" });
  assert.equal(t.state.reread, false);

  await t.input({
    type: "decide",
    request: third.id,
    choice: { kind: "once" },
  });
  assert.equal((await p3)?.behavior, "allow");
  assert.equal(t.state.pending.approval, null);
  assert.equal(t.state.reread, false);
});

test("초기 --permission-mode는 시작 meta에 그대로 실리고 set_mode로 다른 mode와 왕복할 수 있다", async () => {
  const t = await setup({ args: ["--permission-mode", "acceptEdits"] });
  assert.equal(t.state.session?.mode, "acceptEdits");

  await t.input({ type: "set_mode", mode: "plan" });
  assert.equal(t.state.session?.mode, "plan");

  await t.input({ type: "set_mode", mode: "acceptEdits" });
  assert.equal(t.state.session?.mode, "acceptEdits");
});

test("Claude side questions use the original context without tools or persisted state", async () => {
  const t = await setup({
    forkFrom: "source-session",
    sideChat: "btw",
    args: ["--dangerously-skip-permissions"],
  });
  assert.ok(t.started.ok);
  assert.equal(t.queryOptions?.resume, "source-session");
  assert.equal(t.queryOptions?.forkSession, true);
  assert.equal(t.queryOptions?.persistSession, false);
  assert.equal(t.queryOptions?.permissionMode, "dontAsk");
  assert.equal(t.queryOptions?.allowDangerouslySkipPermissions, undefined);
  assert.deepEqual(t.queryOptions?.tools, []);
  assert.deepEqual(t.queryOptions?.disallowedTools, ["*"]);
  assert.equal(t.queryOptions?.strictMcpConfig, true);
  assert.equal(t.state.session?.side_chat, "btw");
  assert.equal(t.state.session?.capabilities.shell, false);
  await t.input(t.send("side", "!plain-question"));
  assert.equal(t.processes.length, 1);
  assert.equal(t.queries[0]?.sent.length, 1);
  await t.started.value.stop();
});

test("`!` shell streams output live before exit without leaking CWD_MARK and picks Git Bash or PowerShell on Windows", async () => {
  const t = await setup({
    platform: "win32",
    env: { ProgramFiles: "C:\\Program Files" },
    exists: (p) => p === "C:\\Program Files\\Git\\bin\\bash.exe",
  });
  const shells = () => t.processes.filter((one) => one.command !== "claude");
  await t.input({ type: "run_shell", key: "k1", command: "echo step" });
  assert.equal(shells()[0]?.command, "C:\\Program Files\\Git\\bin\\bash.exe");
  shells()[0]?.stdout("line1\n");
  // 끝내기 전에 이미 live output이 반영돼야 한다(끝 `\n`은 CWD_MARK 접두사라 잠시 보류).
  assert.equal(tools(t.state)[0]?.state, "running");
  assert.equal(tools(t.state)[0]?.body?.output, "line1");
  shells()[0]?.stdout("line2\n:lophn-cw");
  assert.equal(tools(t.state)[0]?.body?.output, "line1\nline2");
  shells()[0]?.stdout("d:C:/work/next\n");
  assert.equal(tools(t.state)[0]?.body?.output, "line1\nline2");
  shells()[0]?.exit(0);
  await flush();
  assert.equal(tools(t.state)[0]?.state, "ok");
  assert.equal(tools(t.state)[0]?.body?.output, "line1\nline2");

  // Git Bash가 없는 Windows에서는 PowerShell로 떨어진다.
  const ps = await setup({ platform: "win32", env: {}, exists: () => false });
  await ps.input({ type: "run_shell", key: "k2", command: "Write-Output hi" });
  const psProc = ps.processes.find((one) => one.command !== "claude");
  assert.equal(psProc?.command, "powershell.exe");
});

test("SendMessage로 끝난 subagent를 다시 깨우면 running으로 돌아오고 자식 대화에 이어서 쌓인다", async () => {
  let fillCalls = 0;
  const t = await setup({
    subagentMessages: () => {
      fillCalls += 1;
      if (fillCalls === 1) {
        return [
          {
            type: "user",
            uuid: "u_stage1",
            message: { content: "Run STAGE1" },
          },
          {
            type: "assistant",
            uuid: "a_stage1_done",
            message: { content: [{ type: "text", text: "STAGE1_OK" }] },
          },
        ];
      }
      return [
        {
          type: "user",
          uuid: "u_stage1",
          message: { content: "Run STAGE1" },
        },
        {
          type: "assistant",
          uuid: "a_stage1_done",
          message: { content: [{ type: "text", text: "STAGE1_OK" }] },
        },
        {
          type: "user",
          uuid: "u_wrapped",
          message: {
            content:
              "The coordinator sent a message while you were working:\nRun STAGE2\n\nAddress this message.",
          },
        },
        {
          type: "assistant",
          uuid: "a_stage2_done",
          message: { content: [{ type: "text", text: "STAGE2_OK" }] },
        },
      ];
    },
  });
  await t.input(t.send("1", "run worker"));
  await t.feed({
    type: "assistant",
    parent_tool_use_id: null,
    message: {
      role: "assistant",
      content: [
        {
          type: "tool_use",
          id: "tu_agent",
          name: "Agent",
          input: { description: "stage 1", prompt: "Run STAGE1" },
        },
      ],
    },
  });
  await t.feed({
    type: "system",
    subtype: "task_started",
    task_id: "ag_1",
    tool_use_id: "tu_agent",
    prompt: "Run STAGE1",
  });
  await t.feed({
    type: "system",
    subtype: "task_notification",
    task_id: "ag_1",
    tool_use_id: "tu_agent",
    status: "completed",
    summary: "stage 1 done",
  });
  await flush();
  const agentDetail = () => {
    const found = tools(t.state).find((one) => one.detail.kind === "subagent");
    return found?.detail.kind === "subagent" ? found.detail : null;
  };
  assert.equal(agentDetail()?.state, "done");

  // SendMessage 재개: SDK는 task_started·task_progress에 SendMessage tool_use_id와 원래 task_id를 싣고,
  // 자식 메시지는 원래 Agent tool_use_id를 parent_tool_use_id로 싣는다(실제 녹화).
  await t.feed({
    type: "system",
    subtype: "task_started",
    task_id: "ag_1",
    tool_use_id: "tu_send_msg",
    task_type: "local_agent",
    prompt: "Run STAGE2",
  });
  assert.equal(agentDetail()?.state, "running");
  assert.equal(t.state.children.tu_agent?.turn?.phase, "working");

  await t.feed({
    type: "system",
    subtype: "task_progress",
    task_id: "ag_1",
    tool_use_id: "tu_send_msg",
    summary: "running stage 2",
  });
  assert.equal(agentDetail()?.last, "running stage 2");

  await t.feed({
    type: "assistant",
    parent_tool_use_id: "tu_agent",
    uuid: "a_stage2_stream",
    message: {
      role: "assistant",
      content: [{ type: "text", text: "working on stage 2" }],
    },
  });
  await t.feed({
    type: "system",
    subtype: "task_notification",
    task_id: "ag_1",
    tool_use_id: "tu_send_msg",
    status: "completed",
    summary: "stage 2 done",
  });
  await flush();
  assert.equal(agentDetail()?.state, "done");
  assert.equal(t.state.children.tu_agent?.turn?.phase, "ended");
  const childUsers = (t.state.children.tu_agent?.items ?? []).filter(
    (one) => one.kind === "message" && one.actor === "user",
  );
  // fillChild가 감싼 prompt를 중복 추가하지 않아야 한다.
  assert.equal(childUsers.length, 2);
});

test("Escape stop cancels queued messages into draft_set and closes turn if interrupt fails", async () => {
  const t = await setup({
    interrupt: () => Promise.reject(new Error("interrupt timeout")),
  });
  await t.input(t.send("1", "long task"));
  const firstUuid = t.queries[0]!.sent[0]!.uuid!;
  await t.feed({
    type: "command_lifecycle",
    state: "started",
    command_uuid: firstUuid,
  });
  await t.input(t.send("2", "queued follow up"));
  assert.equal(t.state.queued.length, 1);

  await t.input({ type: "stop", turn: t.state.turn!.id, key: "stp_1" });
  await flush();
  assert.equal(t.state.queued.length, 0);
  assert.deepEqual(t.state.draft?.content, [
    { type: "text", text: "queued follow up" },
  ]);
  assert.equal(t.state.turn?.phase, "ended");
});

test("retry preserves ui_action and <lophn-ui-action> CLI text and is ignored while a turn is running", async () => {
  const t = await setup();
  await t.input(t.send("1", "show form"));
  const firstUuid = t.queries[0]!.sent[0]!.uuid!;
  await t.feed({
    type: "command_lifecycle",
    state: "started",
    command_uuid: firstUuid,
  });
  const surface = JSON.stringify({
    version: "1.0",
    createSurface: {
      surfaceId: "s1",
      components: [{ id: "root", component: "Text", text: "Ship" }],
    },
  });
  await t.feed({
    type: "assistant",
    uuid: "a_surf",
    message: {
      role: "assistant",
      content: [{ type: "text", text: `<a2ui>\n${surface}\n</a2ui>` }],
    },
  });
  await t.feed(result(firstUuid));

  await t.input({
    type: "send",
    id: "m_act",
    key: "k_act",
    content: [{ type: "text", text: "Ship" }],
    delivery: "next_turn",
    ui_action: {
      surface: "s1",
      revision: 1,
      component: "root",
      action: "ship",
      context: { env: "prod" },
    },
  });
  const actUuid = t.queries[0]!.sent[1]!.uuid!;
  await t.feed({
    type: "command_lifecycle",
    state: "started",
    command_uuid: actUuid,
  });
  const actTurn = t.state.turn!.id;

  // 도는 turn 중에는 retry가 무시된다.
  await t.input({ type: "retry", turn: actTurn, key: "r_busy" });
  assert.equal(t.queries[0]!.sent.length, 2);

  // 실패 뒤 retry하면 ui_action 표시와 <lophn-ui-action> 본문이 그대로 다시 간다.
  await t.feed({
    type: "result",
    subtype: "error_during_execution",
    is_error: true,
    user_message_uuid: actUuid,
    errors: ["boom"],
  });
  await t.input({ type: "retry", turn: actTurn, key: "r_1" });
  assert.equal(t.queries[0]!.sent.length, 3);
  assert.ok(
    String(t.queries[0]!.sent[2]!.message.content).includes("<lophn-ui-action"),
  );
  assert.ok(
    String(t.queries[0]!.sent[2]!.message.content).includes('"env":"prod"'),
  );
  const retried = t.state.items.findLast(
    (one) => one.kind === "message" && one.actor === "user",
  );
  assert.equal(
    retried?.kind === "message" ? retried.ui_action?.action : undefined,
    "ship",
  );
});
