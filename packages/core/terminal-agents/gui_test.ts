import assert from "node:assert/strict";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { manualClock } from "../../base/clock.ts";
import { ok } from "../../base/mod.ts";
import type { AcpTabRequest } from "../../protocol/acp/mod.ts";
import {
  type AcpInput,
  type AcpState,
  type AcpTabHandlers,
  type AcpToolItem,
  type AcpUpdate,
  EMPTY_ACP_STATE,
} from "../../protocol/acp/mod.ts";
import { runtimeOfHarness } from "../../protocol/coding-agent/harness-adapter.ts";
import { terminalHookLineSchema } from "../../protocol/coding-agent/terminal-hook.ts";
import type { TerminalRuntime } from "../../protocol/coding-agent/terminals.ts";
import { activityState } from "../../protocol/lophn-agent/session-activity.ts";
import { activityOfAcp } from "../agent-sessions/activity.ts";
import { createMemoryAgentSessions } from "../agent-sessions/testing.ts";
import { testHarnessRegistry } from "../harness-registry/testing.ts";
import type { Terminals } from "../terminals/ports.ts";
import { createAcp } from "./acp.ts";
import {
  codexTitlesFromIndex,
  codexTitlesFromState,
  type ReadCodexTitles,
} from "./codex-title.ts";
import { createCodingSessions } from "./coding-sessions.ts";
import {
  attachBatched,
  createTabGui,
  type TabGuiDeps,
  type TabHandle,
} from "./gui.ts";
import { createHookIngress } from "./ingress.ts";
import { createSavedSessions } from "./saved-sessions.ts";
import { createTerminalAgents } from "./service.ts";
import { cliEnv } from "./spawner.ts";
import { createTuiLaunches, type TuiLauncher } from "./tui-launch.ts";

const NO_IMAGES: TabGuiDeps["images"] = {
  root: "/tmp/lophn-gui",
  write: () => Promise.resolve(),
  read: () => Promise.resolve(null),
};

const KEY_A = "a".repeat(64);
const KEY_B = "b".repeat(64);

function setup(
  options: {
    state?: () => AcpState;
    images?: TabGuiDeps["images"];
    sideChat?: true;
    sessionPicker?: Pick<AcpTabHandlers, "sessions" | "sessionAction">;
  } = {},
) {
  const requests: AcpTabRequest[] = [];
  const openedRefs: string[] = [];
  const gui = createTabGui({
    registry: testHarnessRegistry(),
    handlers: () => ({
      gui(request) {
        requests.push(request);
        // extension은 탭에 묶인 handle을 열어 core에 알린다.
        gui.opened({
          ...fakeHandle(request.terminal!.id, options.state),
          ...(request.sideChat === undefined
            ? {}
            : { sideChat: request.sideChat }),
        });
      },
      tui: () => {},
      running: () =>
        options.sideChat === true ? { turn: true, tasks: 0 } : null,
      sessions: () => Promise.resolve([]),
      rewindPreview: () => Promise.resolve(null),
      ...options.sessionPicker,
    }),
    ids: { request: () => "req_1" },
    terminals: {
      runtime: (ref) =>
        ref === "trm_a" || ref === "trm_b"
          ? { cwd: "/work", generation: 1 }
          : undefined,
      hookEnv: () => ({}),
      tui: () => null,
      type: () => Promise.resolve(),
      launch: async () => ok(undefined),
      managedTui: () => null,
      onForegroundExit: () => () => {},
    },
    images: options.images ?? NO_IMAGES,
    log: () => {},
  });
  const ingress = createHookIngress({
    socket: "/run/h.sock",
    envName: "LPN_TERMINAL_HOOK",
    maxBytes: 65_536,
    newKey: (() => {
      const keys = [KEY_A, KEY_B];
      return () => keys.shift()!;
    })(),
    guiEvent: "lophn-gui",
    parse(value) {
      const parsed = terminalHookLineSchema.safeParse(value);
      return parsed.success ? parsed.data : null;
    },
    onHook: () => {},
    onGui: (hook) => void gui.request(hook),
  });
  ingress.bind(ingress.issue()!.key, "trm_a");
  ingress.bind(ingress.issue()!.key, "trm_b");
  const line = (key: string, payload: unknown) =>
    ingress.handleLine(
      JSON.stringify({
        v: 1,
        key,
        harness: "claude",
        event: "lophn-gui",
        payload,
      }),
    );
  gui.onHandle((handle) => openedRefs.push(handle.terminal));
  const opened = () => openedRefs;
  const settle = () => new Promise((resolve) => setTimeout(resolve, 5));
  return { requests, opened, line, settle, gui };
}

function fakeHandle(
  terminal: string,
  state: () => AcpState = () => EMPTY_ACP_STATE,
): TabHandle {
  return {
    id: `win_${terminal}`,
    terminal,
    harness: "claude",
    handoff: "restart",
    cwd: "/work",
    state,
    attach: () => () => {},
    input: () => {},
    close: () => {},
  };
}

// 앱이 GUI가 띄운 CLI(extension host의 자식이라 shell_pid로 못 찾는다)를 탭에 잇는 길이다. 이 표지가 빠지거나 extension
// host가 물려받은 값이 새면 앱이 엉뚱한 탭에 process를 붙인다. 탭의 process에는 대화(`LOPHN_SESSION_ID`)가 아니라 탭 표지만 있다.
test("GUI가 띄우는 CLI는 그 탭의 표지를 받고 extension host가 물려받은 표지는 받지 않는다", async () => {
  const t = setup();
  t.line(KEY_A, { cwd: "/work/a" });
  await t.settle();
  const given = t.requests[0]?.terminal?.env;
  assert.equal(given?.LOPHN_TERMINAL, "trm_a");
  assert.equal(given?.LOPHN_SESSION_ID, undefined);
  const env = cliEnv({
    base: {
      PATH: "/usr/bin",
      LOPHN_TERMINAL: "trm_from_host",
      LOPHN_SESSION_ID: "ses_from_host",
    },
    dataRoot: "/data",
    given,
  });
  assert.equal(env.LOPHN_TERMINAL, "trm_a");
  assert.equal(env.LOPHN_SESSION_ID, undefined);
});

test("side chat forks a separate handle while the source turn stays open", async () => {
  const state = {
    ...EMPTY_ACP_STATE,
    session: {
      cli_session: "source-session",
      capabilities: { side_chat: true },
      model: null,
      mode: null,
    },
    items: [{ kind: "message" }],
    turn: { id: "trn_main", phase: "working" },
  } as AcpState;
  const t = setup({ state: () => state, sideChat: true });
  t.line(KEY_A, { cwd: "/work" });
  await t.settle();
  const parent = t.gui.current("trm_a")?.handle;
  const source = t.gui.sideChatSource("trm_a");
  assert.ok(source.ok);
  assert.deepEqual(
    await t.gui.openSideChat("trm_b", source.value, "btw"),
    ok(undefined),
  );
  assert.equal(t.requests[1]?.forkFrom, "source-session");
  assert.equal(t.requests[1]?.sideChat, "btw");
  assert.equal(t.requests[1]?.terminal?.env.LOPHN_TERMINAL, undefined);
  assert.equal(t.gui.current("trm_a")?.handle, parent);
  assert.equal(parent?.state().turn?.phase, "working");
  assert.equal(t.gui.current("trm_b")?.handle.sideChat, "btw");
  assert.equal(
    (await t.gui.toggle({ terminal_ref: "trm_b", to: "tui" })).ok,
    false,
  );
});

// GUI view에는 foreground TUI도 없고 hook이 안 닿을 수 있어 tracker가 이 탭을 모른다. 목록은 handle의 ACP 상태로 채운다.
test("GUI 탭의 session은 ACP 상태의 제목, CLI session, turn 단계로 읽는다", async () => {
  let state = EMPTY_ACP_STATE;
  const t = setup({ state: () => state });
  t.line(KEY_A, { cwd: "/work/a" });
  await t.settle();
  assert.deepEqual(t.gui.tabSessions()[0]?.state, "unknown");
  state = {
    ...EMPTY_ACP_STATE,
    // test는 title과 cli_session만 읽는다.
    session: {
      title: "Fix the build",
      cli_session: "abc-1",
    } as unknown as AcpState["session"],
    turn: { id: "trn_1", phase: "working", started_at: null, elapsed: null },
  };
  assert.deepEqual(t.gui.tabSessions(), [
    {
      terminal_ref: "trm_a",
      harness: "claude",
      view: "gui",
      handoff: "restart",
      title: "Fix the build",
      cli_session: "abc-1",
      activity: {
        known: true,
        turn: { phase: "running" },
        waiting_for: null,
        work: [],
      },
      state: "running",
    },
  ]);
  state = { ...state, turn: { ...state.turn!, phase: "waiting" } };
  assert.equal(t.gui.tabSessions()[0]?.state, "waiting");
});

// CLI는 Agent를 기본으로 background로 띄워 부모 turn이 바로 끝난다. 0.18에는 hook의 child로 running을 지켰는데, GUI view의
// 상태를 handle의 turn 단계만으로 정하면서 subagent가 도는 동안 부모가 idle로 보였다.
test("GUI 탭은 부모 turn이 끝나도 background subagent가 도는 동안 running이다", async () => {
  const agent = (state: "running" | "done"): AcpToolItem =>
    ({
      kind: "tool",
      id: "tool_1",
      seq: 1,
      at: null,
      by: "agent",
      turn: "trn_1",
      tool: "Agent",
      category: "other",
      title: "Agent review",
      state: "done",
      duration_ms: null,
      detail: {
        kind: "subagent",
        agent: "general-purpose",
        description: "review",
        child: null,
        state,
        model: null,
        last: null,
      },
      body: null,
    }) as unknown as AcpToolItem;
  let state: AcpState = {
    ...EMPTY_ACP_STATE,
    session: { cli_session: "abc-1" } as unknown as AcpState["session"],
    turn: null,
    items: [agent("running")],
  };
  const t = setup({ state: () => state });
  t.line(KEY_A, { cwd: "/work/a" });
  await t.settle();
  assert.equal(t.gui.tabSessions()[0]?.state, "running");
  state = { ...state, items: [agent("done")] };
  assert.equal(t.gui.tabSessions()[0]?.state, "idle");
});

// 한 탭의 `claude gui`가 다른 탭의 GUI를 열거나, 모르는 key가 아무 탭이나 바꾸면 안 된다.
test("lophn-gui 요청은 그 key의 터미널에만 handle을 열고 모르는 key로는 열지 않는다", async () => {
  const t = setup();

  t.line(KEY_A, {
    cwd: "/work/a",
    resume: "abc-1",
    args: ["--dangerously-skip-permissions"],
  });
  await t.settle();
  assert.equal(t.requests.length, 1);
  assert.equal(t.requests[0]?.terminal?.id, "trm_a");
  assert.equal(t.requests[0]?.terminal?.cwd, "/work/a");
  assert.equal(t.requests[0]?.resume, "abc-1");
  assert.deepEqual(t.requests[0]?.args, ["--dangerously-skip-permissions"]);
  assert.deepEqual(t.opened(), ["trm_a"]);

  t.line("c".repeat(64), { cwd: "/work/c" }); // 모르는 key
  t.line(KEY_B, { cwd: "relative/dir" }); // 절대 경로가 아니다
  t.line(KEY_B, { cwd: "/work/b", resume: "../etc" }); // id에 쓸 수 없는 글자
  await t.settle();
  assert.equal(t.requests.length, 1);
  assert.deepEqual(t.opened(), ["trm_a"]);

  t.line(KEY_B, { cwd: "/work/b" });
  await t.settle();
  assert.deepEqual(
    t.requests.map((request) => request.terminal?.id),
    ["trm_a", "trm_b"],
  );
  assert.deepEqual(t.opened(), ["trm_a", "trm_b"]);
});

// GUI가 띄우는 CLI가 lophn을 띄운 Claude Code session의 자식으로 보이면 시작하지 않거나 대화를 저장하지 않는다.
// 반대로 login shell에 둔 API key와 그 탭의 hook env까지 지우면 CLI가 로그인하지 못하고 탭 상태 점이 꺼진다.
test("CLI env에서 상위 session 표지는 빠지고 provider key와 탭의 hook env는 남는다", () => {
  const env = cliEnv({
    base: {
      PATH: "/usr/bin",
      CLAUDECODE: "1",
      CLAUDE_CODE_CHILD_SESSION: "1",
      CODEX_THREAD_ID: "t",
    },
    dataRoot: "/data",
    given: {
      ANTHROPIC_API_KEY: "sk-test",
      CLAUDE_AGENT_SDK_VERSION: "0.3.318",
      LPN_TERMINAL_HOOK: '{"socket":"/s","key":"k"}',
      CLAUDECODE: "1", // login shell이 물려받은 것
      CLAUDE_CODE_SESSION_ID: "s",
    },
  });
  assert.equal(env.ANTHROPIC_API_KEY, "sk-test");
  assert.equal(env.CLAUDE_AGENT_SDK_VERSION, "0.3.318");
  assert.equal(env.LPN_TERMINAL_HOOK, '{"socket":"/s","key":"k"}');
  assert.equal(env.PATH, "/usr/bin");
  assert.equal(env.LOPHN_HOME, "/data");
  for (const marker of [
    "CLAUDECODE",
    "CLAUDE_CODE_CHILD_SESSION",
    "CLAUDE_CODE_SESSION_ID",
    "CODEX_THREAD_ID",
  ]) {
    assert.equal(marker in env, false, marker);
  }
});

// handle은 창과 상관없이 core에 있어 볼 창이 없어도 GUI로 남아야 한다. 반대로 TUI를 끄지 못했는데 GUI가 시작된 것처럼 두면
// 한 CLI session에 process 둘이 뜰 수 있다(harness-gui 불변식 6).
test("GUI 전환은 창 없이 GUI로 남고, TUI를 끄지 못하면 handle을 닫아 failed로 끝나며 TUI는 그대로다", async () => {
  const typed: string[] = [];
  let tuiAlive = true;
  let tuiSession: string | null = "abc-1";
  let tuiState: "running" | "unknown" = "running";
  const requests: AcpTabRequest[] = [];
  let exitFails = false;
  let started = false;
  const handles: { handle: TabHandle; closed: () => boolean }[] = [];
  const gui = createTabGui({
    registry: testHarnessRegistry(),
    handlers: () => ({
      // extension의 길: handle을 열고, foreground TUI를 끈 뒤에야 adapter를 시작한다. 실패는 handle의 실패한 turn이다.
      gui(request) {
        requests.push(request);
        const opened = liveHandle(request.terminal!.id, handles.length);
        handles.push(opened);
        gui.opened(opened.handle);
        if (exitFails) {
          opened.publish({
            type: "turn_ended",
            turn: `trn_01${"c".repeat(24)}`,
            at: "2026-11-15T00:00:00.000Z",
            outcome: "failed",
            active_ms: null,
            error: { code: "unavailable", message: "did not exit" },
            messages: [],
            seq: 1,
          });
          return;
        }
        tuiAlive = false;
        started = true;
      },
      tui: () => {},
      running: () => (started ? { turn: false, tasks: 0 } : null),
      sessions: () => Promise.resolve([]),
      rewindPreview: () => Promise.resolve(null),
    }),
    ids: { request: () => "req_1" },
    terminals: {
      runtime: () => ({ cwd: "/work", generation: 1 }),
      hookEnv: () => ({}),
      tui: () =>
        tuiAlive
          ? {
              harness: "claude",
              state: tuiState,
              session: tuiSession,
              cwd: "/work",
            }
          : null,
      type: (_ref, text) => {
        typed.push(text);
        return Promise.resolve();
      },
      launch: async () => ok(undefined),
      managedTui: () => null,
      onForegroundExit: () => () => {},
    },
    images: NO_IMAGES,
    log: () => {},
  });
  const toggle = () => gui.toggle({ terminal_ref: "trm_a", to: "gui" });

  assert.deepEqual(await toggle(), { ok: true });
  assert.equal(requests[0]?.resume, "abc-1");
  assert.equal(handles[0]?.closed(), false);
  assert.equal(gui.current("trm_a")?.view, "gui");
  handles[0]?.handle.close();

  tuiAlive = true;
  started = false;
  exitFails = true;
  assert.deepEqual(await toggle(), {
    ok: false,
    reason: "failed",
    message: "did not exit",
  });
  assert.equal(handles[1]?.closed(), true);
  assert.equal(gui.current("trm_a"), null);
  assert.equal(tuiAlive, true);
  assert.deepEqual(typed, []);

  exitFails = false;
  tuiSession = null;
  const blocked = await toggle();
  assert.ok(!blocked.ok && blocked.reason === "no_session");

  tuiState = "unknown";
  assert.deepEqual(await toggle(), { ok: true });
  assert.equal(requests[2]?.resume, undefined);
  assert.equal(gui.current("trm_a")?.view, "gui");
});

function liveHandle(terminal: string, n: number) {
  let closed = false;
  const listeners = new Set<Parameters<TabHandle["attach"]>[0]>();
  const handle: TabHandle = {
    id: `win_${n}`,
    terminal,
    harness: "claude",
    handoff: "restart",
    cwd: "/work",
    state: () => EMPTY_ACP_STATE,
    attach(listener) {
      if (closed) {
        listener.closed();
        return () => {};
      }
      listener.snapshot(EMPTY_ACP_STATE);
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    input: () => {},
    close() {
      if (closed) return;
      closed = true;
      for (const listener of [...listeners]) listener.closed();
    },
  };
  return {
    handle,
    closed: () => closed,
    publish(update: AcpUpdate) {
      for (const listener of listeners) listener.update(update);
    },
  };
}

const AT = "2026-11-15T00:00:00.000Z";
const tool = (
  id: string,
  body: AcpToolItem["body"],
  by: AcpToolItem["by"] = "agent",
): AcpToolItem => ({
  id,
  seq: 1,
  at: AT,
  kind: "tool",
  by,
  turn: null,
  tool: "shell.run",
  category: "command",
  title: id,
  state: "ok",
  duration_ms: null,
  detail: { kind: "generic" },
  body,
});
const bodyOf = (text: string) => ({
  input: `${text} in`,
  output: `${text} out`,
  truncated: false,
});

// 긴 coding session의 snapshot은 대부분이 tool 본문이라 폰 frame 한도(16 MiB)에 걸린다. 본문이 새면 그 한도로 다시 돌아가고,
// 본문 read가 다른 tool의 것을 주면 펼친 줄에 남의 출력이 보인다.
test("coding session의 snapshot에는 tool 본문이 없고 본문 read가 그 tool의 것만 준다", () => {
  const state: AcpState = {
    ...EMPTY_ACP_STATE,
    items: [
      tool("t1", bodyOf("one")),
      tool("t2", bodyOf("two"), "user"),
      {
        id: "h1",
        seq: 3,
        at: AT,
        kind: "hidden",
        checkpoint: "m1",
        choice: "messages_only",
        count: 1,
        restored: 0,
        left: [],
        items: [tool("t3", bodyOf("three"))],
      },
    ],
    children: {
      c1: {
        ...EMPTY_ACP_STATE,
        items: [tool("t4", bodyOf("four"))],
      } as AcpState["children"][string],
    },
  };
  const t = setup({ state: () => state });
  const listeners: Parameters<TabHandle["attach"]>[0][] = [];
  const handle: TabHandle = {
    ...fakeHandle("trm_a", () => state),
    attach(listener) {
      listener.snapshot(state);
      listeners.push(listener);
      return () => {};
    },
  };
  t.gui.opened(handle);

  const sent: unknown[] = [];
  const timers: (() => void)[] = [];
  attachBatched(
    handle,
    (_ms, run) => {
      timers.push(run);
      return () => {};
    },
    {
      snapshot: (snapshot) => sent.push(snapshot),
      updates: (updates) => sent.push(...updates),
      closed: () => {},
    },
  );
  for (const listener of listeners) {
    listener.update({ type: "tool_started", item: tool("t5", bodyOf("five")) });
    listener.update({
      type: "tool_ended",
      tool_call: "t5",
      state: "ok",
      at: AT,
      detail: null,
      body: bodyOf("five"),
    });
    listener.update({
      type: "child_update",
      child: "c1",
      update: { type: "tool_started", item: tool("t6", bodyOf("six")) },
    });
  }
  for (const run of timers.splice(0)) run();
  const wire = JSON.stringify(sent);
  for (const word of ["one", "three", "four", "five", "six", "two out"]) {
    assert.equal(wire.includes(word), false, word);
  }
  // 사람이 친 명령은 그 줄에 명령 전체를 보이므로 명령 글만 남는다.
  assert.equal(wire.includes("two in"), true);

  for (const [id, part, value] of [
    ["t1", "output", "one out"],
    ["t2", "output", "two out"],
    ["t3", "input", "three in"],
    ["t4", "output", "four out"],
  ] as const) {
    assert.deepEqual(t.gui.toolBody("trm_a", id, part), {
      value,
      truncated: false,
    });
  }
  assert.equal(t.gui.toolBody("trm_a", "t9", "output"), null);
  assert.equal(t.gui.toolBody("trm_other", "t1", "output"), null);
});

// 폰과 창이 준 이름은 믿을 수 없는 글이다. 그림이 탭 임시 폴더 밖에 쓰이거나 그 밖의 file이 읽히면 사람의 file을 덮거나 내보낸다.
test("폰이 보낸 그림이 그 탭의 임시 폴더 밖에 쓰이지 않는다", async () => {
  const root = await mkdtemp(join(tmpdir(), "lophn-gui-test-"));
  try {
    const t = setup({
      images: {
        root,
        async write(path, data) {
          await mkdir(dirname(path), { recursive: true });
          await writeFile(path, data);
        },
        read: (path) =>
          readFile(path).then(
            (data) => new Uint8Array(data),
            () => null,
          ),
      },
    });
    t.gui.opened(fakeHandle("trm_a"));
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
    const written: string[] = [];
    for (const name of [
      "phone-image",
      "../../escape.png",
      "/etc/x.png",
      "..",
    ]) {
      const path = await t.gui.uploadImage("trm_a", { name, data: png });
      assert.notEqual(path, null, name);
      assert.equal(dirname(path!), join(root, "trm_a"), name);
      assert.match(path!, /\.(png|jpe?g|gif|webp)$/);
      written.push(path!);
    }
    assert.equal(
      await t.gui.uploadImage("trm_a", {
        name: "x.png",
        data: new TextEncoder().encode("#!/bin/sh"),
      }),
      null,
    );
    assert.deepEqual((await readdir(root)).sort(), ["trm_a"]);
    assert.equal((await readdir(join(root, "trm_a"))).length, written.length);

    assert.deepEqual(await t.gui.readImage("trm_a", written[0]!), {
      mime: "image/png",
      data: png,
    });
    await writeFile(join(root, "outside.png"), png);
    await mkdir(join(root, "trm_b"));
    await writeFile(join(root, "trm_b", "other.png"), png);
    for (const path of [
      join(root, "outside.png"),
      join(root, "trm_b", "other.png"),
      join(root, "trm_a", "..", "outside.png"),
    ]) {
      assert.equal(await t.gui.readImage("trm_a", path), null, path);
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("picker archive cannot reach the adapter for a session open in another tab", async () => {
  const archived: string[] = [];
  const rows = ["current", "other-tab", "saved"].map((id) => ({
    id,
    title: null,
    updated_at: null,
    actions: ["archive" as const],
  }));
  const { gui } = setup({
    sessionPicker: {
      sessions: async () => rows,
      sessionAction: async (_terminal, action) => {
        archived.push(action.session);
        return ok(null);
      },
    },
  });
  gui.opened(fakeHandle("trm_a"));
  const runtimes = rows.slice(0, 2).map(
    ({ id }, index) =>
      ({
        terminal_ref: index === 0 ? "trm_a" : "trm_b",
        project: "home",
        cwd_at_start: "/work",
        state: "running",
        agent: {
          harness: "claude",
          state: "idle",
          hooked: true,
          foreground: true,
          session: id,
        },
      }) as TerminalRuntime,
  );
  const coding = createCodingSessions({
    registry: testHarnessRegistry(),
    clock: manualClock(0),
    terminals: { list: () => runtimes },
    recordOf: () => null,
    sessions: createMemoryAgentSessions(),
    gui,
    after: () => () => {},
    publish: () => {},
    redact: (value) => value,
  });

  const list = await coding.cliSessions("trm_a");
  assert.ok(list.ok);
  assert.deepEqual(
    list.value.sessions.map(({ actions }) => actions),
    [[], [], ["archive"]],
  );
  const blocked = await coding.cliSessionAction({
    terminal: "trm_a",
    action: { type: "archive", session: "other-tab" },
  });
  assert.equal(!blocked.ok && blocked.error.code, "conflict");
  assert.deepEqual(archived, []);
  assert.deepEqual(
    await coding.cliSessionAction({
      terminal: "trm_a",
      action: { type: "archive", session: "saved" },
    }),
    ok(null),
  );
  assert.deepEqual(archived, ["saved"]);
});

test("coding_sessions/switch rejects with conflict when stops changed since switch_plan", async () => {
  const ulid = "01AAAAAAAAAAAAAAAAAAAAAAAA";
  const terminalRef = `trm_${ulid}`;
  const toggled: { terminal_ref: string; to: "gui" | "tui" }[] = [];
  let view: "tui" | "gui" = "tui";
  let tuiState: "idle" | "running" | "waiting" = "idle";
  let tuiSession: string | undefined;
  let guiState: AcpState = EMPTY_ACP_STATE;
  const handle = fakeHandle(terminalRef, () => guiState);
  const runtime = (): TerminalRuntime =>
    ({
      terminal_ref: terminalRef,
      project: `prj_${ulid}`,
      cwd_at_start: "/work",
      state: "running",
      generation: 1,
      agent: {
        harness: "antigravity",
        state: tuiState,
        hooked: true,
        foreground: true,
        session: tuiSession,
      },
    }) as TerminalRuntime;

  const coding = createCodingSessions({
    registry: testHarnessRegistry(),
    clock: manualClock(0),
    terminals: { list: () => [runtime()] },
    recordOf: () => null,
    sessions: createMemoryAgentSessions(),
    gui: {
      request: async () => null,
      opened: () => {},
      onHandle: () => () => {},
      running: () => null,
      toggle: async (input) => {
        toggled.push(input);
        view = input.to;
        return { ok: true };
      },
      sessions: async () => [],
      sessionAction: async () => ok(null),
      rewindPreview: async () => null,
      mentionItems: async () => [],
      current: () => (view === "gui" ? { handle, view: "gui" } : null),
      tabSessions: () =>
        view === "gui"
          ? [
              {
                terminal_ref: terminalRef,
                harness: "antigravity",
                view: "gui",
                handoff: "restart",
                title: null,
                cli_session: "conv-1",
                activity: activityOfAcp(guiState),
                state: activityState(activityOfAcp(guiState)),
              },
            ]
          : [],
      input: () => false,
      takeWhy: () => null,
      toolBody: () => null,
      uploadImage: async () => null,
      readImage: async () => null,
      terminalChanged: () => {},
      stop: () => {},
    },
    after: () => () => {},
    publish: () => {},
    redact: (value) => value,
  });

  // 1) TUI idle 계획을 확인한 뒤 turn이 시작하면 conflict로 거절하고 toggle하지 않는다.
  const idlePlan = coding.switchPlan(terminalRef);
  assert.ok(idlePlan.ok);
  assert.equal(idlePlan.value.blocked, null);
  assert.deepEqual(idlePlan.value.stops, { turn: false, tasks: 0, queued: 0 });

  tuiState = "running";
  tuiSession = "conv-1";
  const stale = await coding.switch({
    terminal: terminalRef,
    to: "gui",
    key: "k-stale",
    stops: idlePlan.value.stops,
  });
  assert.equal(stale.ok, false);
  if (!stale.ok) {
    assert.equal(stale.error.code, "conflict");
    assert.equal(stale.error.details?.reason, "stale_plan");
  }
  assert.deepEqual(toggled, []);

  // 실패한 key는 풀리고, 새 계획(turn: true)으로 다시 확인하면 바뀐다.
  const runningPlan = coding.switchPlan(terminalRef);
  assert.ok(runningPlan.ok);
  assert.deepEqual(runningPlan.value.stops, {
    turn: true,
    tasks: 0,
    queued: 0,
  });
  const switched = await coding.switch({
    terminal: terminalRef,
    to: "gui",
    key: "k-stale",
    stops: runningPlan.value.stops,
  });
  assert.deepEqual(switched, { ok: true, value: { ok: true } });
  assert.deepEqual(toggled, [{ terminal_ref: terminalRef, to: "gui" }]);

  // 2) GUI → TUI에서도 계획 확인 뒤 메시지가 줄 서면 conflict다.
  const guiIdlePlan = coding.switchPlan(terminalRef);
  assert.ok(guiIdlePlan.ok);
  assert.deepEqual(guiIdlePlan.value.stops, {
    turn: false,
    tasks: 0,
    queued: 0,
  });
  guiState = {
    ...EMPTY_ACP_STATE,
    queued: [{ id: "q1", at: AT, content: [{ type: "text", text: "hi" }] }],
  };
  const staleGui = await coding.switch({
    terminal: terminalRef,
    to: "tui",
    key: "k-gui-stale",
    stops: guiIdlePlan.value.stops,
  });
  assert.equal(staleGui.ok, false);
  if (!staleGui.ok) {
    assert.equal(staleGui.error.code, "conflict");
    assert.equal(staleGui.error.details?.reason, "stale_plan");
  }
  assert.equal(toggled.length, 1);

  // stops를 생략한 옛 호출자는 계속 동작한다.
  const compat = await coding.switch({
    terminal: terminalRef,
    to: "tui",
    key: "k-compat",
  });
  assert.deepEqual(compat, { ok: true, value: { ok: true } });
});

test("GUI ACP session title updates persist to the saved sessions without overwriting a user-pinned name", async () => {
  const root = await mkdtemp(join(tmpdir(), "lophn-gui-title-"));
  const prj = "prj_01AAAAAAAAAAAAAAAAAAAAAAAA";
  const terminalRef = "trm_01AAAAAAAAAAAAAAAAAAAAAAAA";
  const sideRef = "trm_01BBBBBBBBBBBBBBBBBBBBBBBB";
  try {
    const sessions = createMemoryAgentSessions(() => 1000);
    const store = createSavedSessions({
      sessions,
      resumable: () => true,
    });
    const rt = {
      terminal_ref: terminalRef,
      project: prj,
      folder_ref: `${prj}_0`,
      cwd_at_start: "/work",
      state: "running",
      generation: 1,
    } as TerminalRuntime;
    const terminals: Terminals = {
      open: async () => ({ ok: true, value: rt }),
      close: async () => ({ ok: true, value: rt }),
      restart: async () => ({ ok: true, value: rt }),
      write: async () => ({ ok: true, value: undefined }),
      resize: async () => ({ ok: true, value: rt }),
      snapshot: async () => ({ ok: true, value: { runtime: rt, output: [] } }),
      screen: async () => ({ ok: true, value: {} as never }),
      tuiState: async () => ({ ok: true, value: {} as never }),
      tuiSnapshot: async () => ({ ok: true, value: {} as never }),
      setClientAttached: () => {},
      list: () => [rt, { ...rt, terminal_ref: sideRef }],
      runtime: (ref) =>
        ref === terminalRef
          ? rt
          : ref === sideRef
            ? { ...rt, terminal_ref: sideRef }
            : null,
      patch: () => {},
      onRuntime: () => () => {},
      onOutput: () => () => {},
      onForeground: () => () => {},
      onHumanInput: () => () => {},
      useEnv: () => () => {},
      anyOpen: () => true,
      stop: async () => {},
    };
    const agents = createTerminalAgents({
      tuiLaunchId: () => KEY_A,
      registry: testHarnessRegistry(),
      terminals,
      clock: manualClock(1000),
      after: () => () => {},
      publish: () => {},
      attention: () => ({ signal: () => {}, dismiss: () => {} }),
      handlers: () => null,
      redact: (value) => value,
      sessions,
      store,
      images: NO_IMAGES,
      ids: { request: () => "req_1" },
      hookEnv: () => ({}),
      identified: () => {},
      beat: () => {},
      log: () => {},
    });

    let state: AcpState = EMPTY_ACP_STATE;
    const listeners = new Set<Parameters<TabHandle["attach"]>[0]>();
    const handle: TabHandle = {
      id: "win_1",
      terminal: terminalRef,
      harness: "antigravity",
      handoff: "restart",
      cwd: "/work",
      state: () => state,
      attach(listener) {
        listener.snapshot(state);
        listeners.add(listener);
        return () => void listeners.delete(listener);
      },
      input: () => {},
      close: () => {},
    };
    agents.opened(handle);

    const emitSession = (title: string | null) => {
      state = {
        ...state,
        session: {
          cli_session: "conv-1",
          title,
        } as unknown as AcpState["session"],
      };
      for (const listener of listeners) {
        listener.update({
          type: "session_changed",
          session: { cli_session: "conv-1", title },
        });
      }
    };
    emitSession("Generated ACP Title");
    await new Promise((resolve) => setTimeout(resolve, 20));
    let saved = await store.list(prj);
    assert.equal(saved[0]?.external_session, "conv-1");
    assert.equal(saved[0]?.title, "Generated ACP Title");
    assert.equal(saved[0]?.name, "Generated ACP Title");

    // 사람이 이름을 고정하면 이후 ACP 제목 갱신이 덮어쓰지 않는다.
    const renamed = await agents.renameSaved({
      project: prj,
      harness: "antigravity",
      external_session: "conv-1",
      name: "My Pinned Title",
    });
    assert.equal(renamed.ok, true);
    emitSession("Later ACP Title");
    await new Promise((resolve) => setTimeout(resolve, 20));
    saved = await store.list(prj);
    assert.equal(saved[0]?.name, "My Pinned Title");
    assert.equal(saved[0]?.pinned, true);

    const sideState = {
      ...EMPTY_ACP_STATE,
      session: { cli_session: "side-2", title: "Side question" },
    } as AcpState;
    agents.opened({
      ...fakeHandle(sideRef, () => sideState),
      sideChat: "btw",
      attach(listener) {
        listener.snapshot(sideState);
        return () => {};
      },
    });
    assert.equal(agents.recordOf(sideRef), null);
    assert.deepEqual(
      (await store.list(prj)).map((one) => one.external_session),
      ["conv-1"],
    );
    assert.equal(
      agents.coding.list(prj).find((one) => one.terminal === sideRef)
        ?.side_chat,
      "btw",
    );
    const forbidden = agents.coding.send({
      terminal: sideRef,
      type: "run_shell",
      command: "touch unwanted",
      key: "side-shell",
    });
    assert.equal(!forbidden.ok && forbidden.error.code, "invalid_input");
    agents.stop();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("gui.toggle passes launch args from TUI to AcpTabRequest and keeps the reopened GUI on a failed restart", async () => {
  const requests: AcpTabRequest[] = [];
  let opened: ReturnType<typeof liveHandle> | null = null;
  let fail = true;
  const gui = createTabGui({
    registry: testHarnessRegistry(),
    handlers: () => ({
      gui(request) {
        requests.push(request);
        opened = liveHandle(request.terminal!.id, 1);
        const origState = opened.handle.state;
        opened.handle.state = () => ({
          ...origState(),
          session: {
            cli_session: "conv-1",
            title: "My Chat",
          } as unknown as AcpState["session"],
        });
        gui.opened(opened.handle);
      },
      tui(terminal) {
        opened?.handle.close();
        if (!fail) return;
        opened = liveHandle(terminal, 2);
        gui.opened(opened.handle);
        throw new Error("The CLI could not be started.");
      },
      running: () => ({ turn: false, tasks: 0 }),
      sessions: async () => [],
      sessionAction: async () => ok(null),
      rewindPreview: async () => null,
    }),
    ids: { request: () => "req_1" },
    terminals: {
      runtime: () => ({ cwd: "/work", generation: 1 }),
      hookEnv: () => ({}),
      tui: () => ({
        harness: "antigravity",
        state: "idle",
        session: "conv-1",
        cwd: "/work",
        args: ["--dangerously-skip-permissions"],
      }),
      type: async () => {},
      launch: async () => ok(undefined),
      managedTui: () => null,
      onForegroundExit: () => () => {},
    },
    images: NO_IMAGES,
    log: () => {},
  });

  assert.deepEqual(await gui.toggle({ terminal_ref: "trm_a", to: "gui" }), {
    ok: true,
  });
  assert.deepEqual(requests[0]?.args, ["--dangerously-skip-permissions"]);
  assert.equal(requests[0]?.resume, "conv-1");

  assert.deepEqual(await gui.toggle({ terminal_ref: "trm_a", to: "tui" }), {
    ok: false,
    reason: "failed_after_stop",
    message: "Error: The CLI could not be started.",
  });
  assert.equal(gui.current("trm_a")?.view, "gui");

  fail = false;
  assert.deepEqual(await gui.toggle({ terminal_ref: "trm_a", to: "tui" }), {
    ok: true,
  });
  assert.equal(gui.current("trm_a"), null);
});

test("createCodingSessions.list includes Home (project: home) terminals and filters by project", () => {
  const terminalRef = "trm_01HHHHHHHHHHHHHHHHHHHHHHHH";
  const rt = {
    terminal_ref: terminalRef,
    project: "home",
    folder_ref: "home_0",
    cwd_at_start: "/home/person",
    state: "running",
    generation: 1,
    agent: {
      harness: "claude",
      state: "idle",
      hooked: true,
      foreground: true,
      session: "cli-home",
    },
  } as TerminalRuntime;

  const coding = createCodingSessions({
    registry: testHarnessRegistry(),
    clock: manualClock(0),
    terminals: { list: () => [rt] },
    recordOf: () => null,
    sessions: createMemoryAgentSessions(),
    gui: {
      request: async () => null,
      opened: () => {},
      onHandle: () => () => {},
      running: () => null,
      toggle: async () => ({ ok: true }),
      sessions: async () => [],
      sessionAction: async () => ok(null),
      rewindPreview: async () => null,
      mentionItems: async () => [],
      current: () => null,
      tabSessions: () => [],
      input: () => false,
      takeWhy: () => null,
      toolBody: () => null,
      uploadImage: async () => null,
      readImage: async () => null,
      terminalChanged: () => {},
      stop: () => {},
    },
    after: () => () => {},
    publish: () => {},
    redact: (value) => value,
  });

  const all = coding.list();
  assert.equal(all.length, 1);
  assert.equal(all[0]?.project, "home");
  assert.equal(all[0]?.terminal, terminalRef);
  assert.equal(coding.list("home").length, 1);
  assert.equal(coding.list(`prj_${"0".repeat(26)}`).length, 0);
});

// 화면은 handle이 열리면 바로 보내지만 agy adapter는 CLI가 `session/new`를 끝낸 뒤(1~2초)에야 listener를 단다. 그 사이 입력이
// 버려져 첫 메시지가 agy에 닿지 않았고, 화면은 OK를 받았다.
test("adapter가 listener를 달기 전에 온 입력은 버리지 않고 달 때 순서대로 넘긴다", () => {
  let openedHandle: TabHandle | null = null;
  const { acp } = createAcp({ newId: (prefix) => `${prefix}_1` }, (handle) => {
    openedHandle = handle;
  });
  const session = acp.open({
    terminal: {
      id: "trm_early",
      cwd: "/work",
      harness: "antigravity",
      env: {},
      state: () => "shell",
      sessionId: () => null,
      type: () => {},
      onForegroundExit: () => () => {},
      writeImage: async () => null,
    },
    harness: "antigravity",
    title: "Antigravity",
    handoff: "restart",
  });
  const handle = openedHandle as unknown as TabHandle;
  const send = (id: string) =>
    ({
      type: "send",
      session: "ses_x",
      id,
      key: id,
      content: [{ type: "text", text: id }],
      delivery: "next_turn",
    }) as AcpInput;
  handle.input(send("msg_1"));
  handle.input(send("msg_2"));
  const got: string[] = [];
  session.onInput((input) => got.push(input.type === "send" ? input.id : ""));
  handle.input(send("msg_3"));
  assert.deepEqual(got, ["msg_1", "msg_2", "msg_3"]);
});

test("AcpSessionHandle.commit folds updates silently and fires snapshot once, dropping buffered updates in attachBatched", () => {
  let seq = 0;
  let openedHandle: TabHandle | null = null;
  const { acp } = createAcp(
    { newId: (prefix) => `${prefix}_${++seq}` },
    (handle) => {
      openedHandle = handle;
    },
  );
  const sessionHandle = acp.open({
    terminal: {
      id: "trm_commit",
      cwd: "/work",
      harness: "antigravity",
      env: {},
      state: () => "shell",
      sessionId: () => null,
      type: () => {},
      onForegroundExit: () => () => {},
      writeImage: async () => null,
    },
    harness: "antigravity",
    title: "Antigravity",
    handoff: "restart",
  });
  assert.ok(openedHandle !== null);
  const handle = openedHandle as TabHandle;

  const changedRefs: (string | undefined)[] = [];
  const gui = createTabGui({
    registry: testHarnessRegistry(),
    handlers: () => null,
    ids: { request: () => "req_1" },
    terminals: {
      runtime: () => ({ cwd: "/work", generation: 1 }),
      hookEnv: () => ({}),
      tui: () => null,
      type: async () => {},
      launch: async () => ok(undefined),
      managedTui: () => null,
      onForegroundExit: () => () => {},
    },
    images: NO_IMAGES,
    log: () => {},
    changed: (ref) => changedRefs.push(ref),
  });
  gui.opened(handle);
  assert.deepEqual(changedRefs, ["trm_commit"]);

  const snapshots: AcpState[] = [];
  const batches: AcpUpdate[][] = [];
  const timers: { fn: () => void; cancelled: boolean }[] = [];
  attachBatched(
    handle,
    (_ms, run) => {
      const t = { fn: run, cancelled: false };
      timers.push(t);
      return () => {
        t.cancelled = true;
      };
    },
    {
      snapshot: (s) => snapshots.push(s),
      updates: (u) => batches.push(u),
      closed: () => {},
    },
  );
  assert.equal(snapshots.length, 1);

  // Buffer a live update, then commit a replay batch: buffered update must be dropped and snapshot fired once.
  sessionHandle.publish({
    type: "tool_started",
    item: tool("t-live", bodyOf("live")),
  });
  assert.equal(timers.length, 1);

  sessionHandle.commit!([
    {
      type: "session_changed",
      session: {
        capabilities: {} as never,
        cli_session: "agy-conv-1",
        title: "Replayed Chat",
        models: [],
        model: null,
        commands: [],
        modes: [],
        mode: null,
        usage: null,
      } as never,
    },
    {
      type: "tool_started",
      item: tool("t-replayed", bodyOf("secret-body")),
    },
  ]);

  assert.equal(timers[0]?.cancelled, true);
  assert.equal(batches.length, 0);
  assert.equal(snapshots.length, 2);
  assert.equal(snapshots[1]?.session?.cli_session, "agy-conv-1");
  assert.equal(snapshots[1]?.session?.title, "Replayed Chat");
  assert.equal(
    JSON.stringify(snapshots[1]).includes("secret-body"),
    false,
    "attachBatched strips tool bodies on commit snapshot",
  );
  // Subsequent snapshot from commit also notified gui.deps.changed.
  assert.deepEqual(changedRefs, ["trm_commit", "trm_commit"]);
});

test("unified terminal-agent state uses native Codex and ACP titles without waiting for a turn", async () => {
  const root = await mkdtemp(join(tmpdir(), "lophn-unified-agent-"));
  const prj = "prj_01BBBBBBBBBBBBBBBBBBBBBBBB";
  const terminalRef = "trm_01BBBBBBBBBBBBBBBBBBBBBBBB";
  try {
    const sessions = createMemoryAgentSessions(() => 2000);
    const codexId = "codex-saved";
    const unnamedId = "codex-desktop";
    const statePath = join(root, "state_5.sqlite");
    {
      using state = new DatabaseSync(statePath);
      state.exec(
        "create table threads (id text primary key, name text, title text, preview text)",
      );
      state
        .prepare("insert into threads values (?, null, '', ?)")
        .run(unnamedId, "Find why the build stopped\nMore detail");
    }
    let index = [
      JSON.stringify({ id: codexId, thread_name: "Earlier name" }),
      JSON.stringify({
        id: codexId,
        thread_name: "Agent profile and runtimes",
      }),
      '{"id":',
    ].join("\n");
    const readCodexTitles: ReadCodexTitles = async (account, ids) => {
      assert.equal(account, "hac_test");
      return new Map([
        ...codexTitlesFromState(statePath, ids, (text) => text),
        ...[...codexTitlesFromIndex(index, ids)].map(
          ([id, name]) => [id, { name, prompt: null }] as const,
        ),
      ]);
    };
    const store = createSavedSessions({
      sessions,
      resumable: () => true,
      readCodexTitles,
    });
    let rt: TerminalRuntime = {
      terminal_ref: terminalRef,
      project: prj,
      folder_ref: `${prj}_0`,
      cwd_at_start: "/work",
      state: "running",
      generation: 1,
    } as TerminalRuntime;
    const events: { type: string; payload?: unknown }[] = [];
    let foreground: Parameters<Terminals["onForeground"]>[0] = () => {};
    let output: Parameters<Terminals["onOutput"]>[0] = () => {};
    const terminals: Terminals = {
      open: async () => ({ ok: true, value: rt }),
      close: async () => ({ ok: true, value: rt }),
      restart: async () => ({ ok: true, value: rt }),
      write: async () => ({ ok: true, value: undefined }),
      resize: async () => ({ ok: true, value: rt }),
      snapshot: async () => ({ ok: true, value: { runtime: rt, output: [] } }),
      screen: async () => ({ ok: true, value: {} as never }),
      tuiState: async () => ({ ok: true, value: {} as never }),
      tuiSnapshot: async () => ({ ok: true, value: {} as never }),
      setClientAttached: () => {},
      list: () => [rt],
      runtime: (ref) => (ref === terminalRef ? rt : null),
      patch: (ref, patch) => {
        if (ref !== terminalRef) return;
        if (patch.agent === null) {
          const { agent: _removed, ...rest } = rt;
          rt = rest as TerminalRuntime;
        } else if (patch.agent !== undefined) {
          rt = { ...rt, agent: patch.agent };
        }
      },
      onRuntime: () => () => {},
      onOutput(listener) {
        output = listener;
        return () => {};
      },
      onForeground(listener) {
        foreground = listener;
        return () => {};
      },
      onHumanInput: () => () => {},
      useEnv: () => () => {},
      anyOpen: () => true,
      stop: async () => {},
    };
    const agents = createTerminalAgents({
      tuiLaunchId: () => KEY_A,
      registry: testHarnessRegistry(),
      terminals,
      clock: manualClock(2000),
      after: () => () => {},
      publish: (event) =>
        events.push(event as { type: string; payload?: unknown }),
      attention: () => ({ signal: () => {}, dismiss: () => {} }),
      handlers: () => null,
      redact: (value) => value,
      sessions,
      store,
      readCodexTitles,
      terminalAccount: () => "hac_test",
      images: NO_IMAGES,
      ids: { request: () => "req_1" },
      hookEnv: () => ({}),
      identified: () => {},
      beat: () => {},
      log: () => {},
    });

    const codexSaved = await sessions.adopt({
      harness: "codex",
      harness_id: codexId,
      project: prj,
      worktree_id: null,
      account: "hac_test",
      cwd: "/work",
      folder_ref: rt.folder_ref,
      title: "The full first prompt about agent profiles",
    });
    assert.ok(codexSaved.ok);
    const unnamed = await sessions.adopt({
      harness: "codex",
      harness_id: unnamedId,
      project: prj,
      worktree_id: null,
      account: "hac_test",
      cwd: "/work",
      folder_ref: rt.folder_ref,
    });
    assert.ok(unnamed.ok);
    const recentOf = async (id: string) =>
      (await agents.savedSessions(prj)).sessions.find(
        (row) => row.external_session === id,
      );
    const recent = await recentOf(codexId);
    assert.equal(recent?.name, "Agent profile and runtimes");
    assert.equal(recent?.title, "The full first prompt about agent profiles");
    assert.equal(
      (await recentOf(unnamedId))?.title,
      "Find why the build stopped",
    );
    foreground({
      terminal_ref: terminalRef,
      generation: 1,
      argv: ["codex", "resume", codexId],
    });
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.equal(agents.coding.list(prj)[0]?.title, recent.name);

    index = `${JSON.stringify({ id: codexId, thread_name: "Renamed thread" })}\n`;
    output([
      {
        terminal_ref: terminalRef,
        generation: 1,
        seq: 1,
        chunk: "\x1b]2;Renamed thread | lophn\x07",
        dropped_output: false,
      },
    ]);
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.equal(agents.coding.list(prj)[0]?.title, "Renamed thread");
    assert.equal((await recentOf(codexId))?.name, "Renamed thread");
    foreground({ terminal_ref: terminalRef, generation: 1, argv: null });

    const pinned = await agents.renameSaved({
      project: prj,
      harness: "codex",
      external_session: codexId,
      name: "My saved name",
    });
    assert.ok(pinned.ok);
    assert.equal((await recentOf(codexId))?.name, "My saved name");

    const saved = await sessions.adopt({
      harness: runtimeOfHarness("antigravity"),
      harness_id: "agy-saved",
      project: prj,
      worktree_id: null,
      account: null,
      cwd: "/work",
      folder_ref: rt.folder_ref,
      title: "First prompt",
      name: "Saved title",
    });
    assert.ok(saved.ok);

    foreground({
      terminal_ref: terminalRef,
      generation: 1,
      argv: ["agy", "--conversation", "agy-saved"],
    });
    await new Promise<void>((resolve) => setImmediate(resolve));
    const resumed = agents.coding.list(prj)[0];
    assert.equal(resumed?.session, saved.value);
    assert.equal(resumed?.title, "Saved title");
    assert.equal(resumed?.switch, null);
    assert.equal(resumed?.view, "tui");
    assert.equal(rt.agent?.hooked, false);
    foreground({ terminal_ref: terminalRef, generation: 1, argv: null });

    let seq = 0;
    let openedHandle: TabHandle | null = null;
    const { acp } = createAcp(
      { newId: (prefix) => `${prefix}_${++seq}` },
      (h) => {
        openedHandle = h;
      },
    );
    const sessionHandle = acp.open({
      terminal: {
        id: terminalRef,
        cwd: "/work",
        harness: "antigravity",
        env: {},
        state: () => "shell",
        sessionId: () => null,
        type: () => {},
        onForegroundExit: () => () => {},
        writeImage: async () => null,
      },
      harness: "antigravity",
      title: "Antigravity",
      handoff: "restart",
    });
    // Opening agy --gui immediately patches runtime.agent with source: "gui" without any hook.
    agents.opened(openedHandle!);
    assert.equal(rt.agent?.source, "gui");
    assert.equal(rt.agent?.harness, "antigravity");
    assert.equal(rt.agent?.hooked, false);
    assert.equal(agents.coding.list(prj).length, 1);
    assert.equal(agents.coding.list(prj)[0]?.view, "gui");

    // Commit session info with real title, then try overwriting with default label / null / session_reset.
    sessionHandle.commit!([
      {
        type: "session_changed",
        session: {
          capabilities: {} as never,
          cli_session: "agy-conv-99",
          title: "Real Agy Title",
          models: [],
          model: null,
          commands: [],
          modes: [],
          mode: null,
          usage: null,
        } as never,
      },
    ]);
    assert.equal(rt.agent?.session, "agy-conv-99");
    assert.equal(rt.agent?.name, "Real Agy Title");

    sessionHandle.publish({
      type: "session_changed",
      session: { title: "Antigravity" },
    });
    sessionHandle.publish({ type: "session_reset" });
    assert.equal(rt.agent?.name, "Real Agy Title");

    // Wait for store note and confirm saved session + StateChanged notification.
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal((await store.list(prj)).length, 4);
    assert.ok(
      events.some(
        (e) =>
          e.type === "StateChanged" &&
          JSON.stringify(e.payload).includes("terminal_saved_sessions"),
      ),
    );
    sessionHandle.close();

    // Codex GUI session with no explicit name still persists its prompt title from state DB,
    // and renaming it from the sidebar forwards `rename` to the open GUI handle.
    const forwarded: unknown[] = [];
    const codexHandle = acp.open({
      terminal: {
        id: terminalRef,
        cwd: "/work",
        harness: "codex",
        env: {},
        state: () => "shell",
        sessionId: () => null,
        type: () => {},
        onForegroundExit: () => () => {},
        writeImage: async () => null,
      },
      harness: "codex",
      title: "Codex",
      handoff: "restart",
    });
    codexHandle.onInput((msg) => forwarded.push(msg));
    agents.opened(openedHandle!);
    codexHandle.commit!([
      {
        type: "session_changed",
        session: {
          capabilities: { rename: true } as never,
          cli_session: unnamedId,
          title: null,
          models: [],
          model: null,
          commands: [],
          modes: [],
          mode: null,
          usage: null,
        } as never,
      },
    ]);
    await new Promise((resolve) => setTimeout(resolve, 30));
    const persisted = (await store.list(prj)).find(
      (one) => one.external_session === unnamedId,
    );
    assert.equal(persisted?.title, "Find why the build stopped");
    const syncedRename = await agents.renameSaved({
      project: prj,
      harness: "codex",
      external_session: unnamedId,
      name: "Build failure investigation",
    });
    assert.ok(syncedRename.ok);
    assert.ok(
      forwarded.some(
        (msg) =>
          (msg as { type?: string; title?: string }).type === "rename" &&
          (msg as { title?: string }).title === "Build failure investigation",
      ),
    );
    codexHandle.close();
    agents.stop();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("savedSessions filters historical antigravity subagents and live agy GUI hooks do not record spawned subagents", async () => {
  const root = await mkdtemp(join(tmpdir(), "lophn-agy-recent-subagent-"));
  try {
    const prj = "prj_00000000000000000000000099";
    const terminalRef = "trm_00000000000000000000000099";
    let rt: TerminalRuntime = {
      terminal_ref: terminalRef,
      project: prj,
      folder_ref: `${prj}_0`,
      cwd_at_start: "/work",
      generation: 1,
      state: "running",
    } as TerminalRuntime;
    const sessions = createMemoryAgentSessions(() => 1000);
    const store = createSavedSessions({
      sessions,
      resumable: () => true,
    });
    // 기존에 오염돼 저장된 agy subagent와 정상 main·claude 세션이 섞여 있는 상태를 만든다.
    await sessions.adopt({
      project: prj,
      folder_ref: `${prj}_0`,
      cwd: "/work",
      worktree_id: null,
      harness: runtimeOfHarness("antigravity"),
      harness_id: "parent-main",
      title: "Fix bugs",
      name: "UI/UX and Bug Fixes",
      account: null,
    });
    await sessions.adopt({
      project: prj,
      folder_ref: `${prj}_0`,
      cwd: "/work",
      worktree_id: null,
      harness: runtimeOfHarness("antigravity"),
      harness_id: "old-subagent-1",
      title: null,
      name: null,
      account: null,
    });
    await sessions.adopt({
      project: prj,
      folder_ref: `${prj}_0`,
      cwd: "/work",
      worktree_id: null,
      harness: runtimeOfHarness("claude"),
      harness_id: "claude-main",
      title: "Claude prompt",
      name: "Claude prompt",
      account: null,
    });

    const knownSubagents = new Set(["old-subagent-1", "live-subagent-db"]);
    const terminals: Terminals = {
      open: async () => ({ ok: true, value: rt }),
      close: async () => ({ ok: true, value: rt }),
      restart: async () => ({ ok: true, value: rt }),
      write: async () => ({ ok: true, value: undefined }),
      resize: async () => ({ ok: true, value: rt }),
      snapshot: async () => ({ ok: true, value: { runtime: rt, output: [] } }),
      screen: async () => ({ ok: true, value: {} as never }),
      tuiState: async () => ({ ok: true, value: {} as never }),
      tuiSnapshot: async () => ({ ok: true, value: {} as never }),
      setClientAttached: () => {},
      list: () => [rt],
      runtime: (ref) => (ref === terminalRef ? rt : null),
      patch: (ref, patch) => {
        if (ref !== terminalRef) return;
        if (patch.agent === null) {
          const { agent: _removed, ...rest } = rt;
          rt = rest as TerminalRuntime;
        } else if (patch.agent !== undefined) {
          rt = { ...rt, agent: patch.agent };
        }
      },
      onRuntime: () => () => {},
      onOutput: () => () => {},
      onForeground: () => () => {},
      onHumanInput: () => () => {},
      useEnv: () => () => {},
      anyOpen: () => true,
      stop: async () => {},
    };
    const agents = createTerminalAgents({
      tuiLaunchId: () => KEY_A,
      registry: testHarnessRegistry(),
      terminals,
      clock: {
        now: () => "2026-11-26T00:00:00.000Z",
        nowMs: () => 2000,
      },
      after: () => () => {},
      publish: () => {},
      attention: () => ({ signal: () => {}, dismiss: () => {} }),
      handlers: () => null,
      redact: <T>(value: T) => value,
      sessions,
      store,
      images: {
        root: join(root, "images"),
        write: async () => {},
        read: async () => null,
      },
      ids: { request: () => "req" },
      hookEnv: () => ({}),
      identified: () => {},
      beat: () => {},
      isAntigravitySubagent: (id) => knownSubagents.has(id),
      readAntigravitySubagentIds: (ids) =>
        new Set(ids.filter((id) => knownSubagents.has(id))),
      log: () => {},
    });

    // 1) savedSessions는 기존에 저장된 agy subagent만 걸러 내고 main·claude 세션은 유지한다.
    const initial = await agents.savedSessions(prj);
    assert.deepEqual(
      initial.sessions.map((s) => `${s.harness}:${s.external_session}`).sort(),
      ["antigravity:parent-main", "claude:claude-main"],
    );

    // 2) live agy hook이 toolCall.name="invoke_subagent" 뒤 subagent hook을 보내도 store에 새로 쌓이지 않는다.
    agents.hook({
      terminal_ref: terminalRef,
      harness: "antigravity",
      event: "PreToolUse",
      payload: {
        conversationId: "parent-main",
        toolCall: { id: "tc_1", name: "invoke_subagent", args: {} },
      },
    });
    agents.hook({
      terminal_ref: terminalRef,
      harness: "antigravity",
      event: "SessionStart",
      payload: {
        conversationId: "live-subagent-toolcall",
        lastUserInput: "",
      },
    });
    agents.hook({
      terminal_ref: terminalRef,
      harness: "antigravity",
      event: "PostToolUse",
      payload: {
        conversationId: "live-subagent-db",
        toolCall: { id: "tc_2", name: "run_command", args: {} },
      },
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    const storedIds = (await store.list(prj)).map((s) => s.external_session);
    assert.equal(storedIds.includes("live-subagent-toolcall"), false);
    assert.equal(storedIds.includes("live-subagent-db"), false);

    agents.stop();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("coding.send rejects stale decide with conflict and forwards matching decide and set_mode", () => {
  const ulid = "01BBBBBBBBBBBBBBBBBBBBBBBB";
  const terminalRef = `trm_${ulid}`;
  const received: AcpInput[] = [];
  let state: AcpState = {
    ...EMPTY_ACP_STATE,
    pending: {
      approval: {
        id: "apr_01BBBBBBBBBBBBBBBBBBBBBBBB",
        subject: { kind: "shell", command: "ls" },
        choices: ["once", "reject"],
        always_patterns: [],
      },
      question: null,
    },
  };
  const handle = fakeHandle(terminalRef, () => state);
  const coding = createCodingSessions({
    registry: testHarnessRegistry(),
    clock: manualClock(0),
    terminals: { list: () => [] },
    recordOf: () => null,
    sessions: createMemoryAgentSessions(),
    gui: {
      request: async () => null,
      opened: () => {},
      onHandle: () => () => {},
      running: () => null,
      toggle: async () => ({ ok: true }),
      sessions: async () => [],
      sessionAction: async () => ok(null),
      rewindPreview: async () => null,
      mentionItems: async () => [],
      current: () => ({ handle, view: "gui" }),
      tabSessions: () => [],
      takeWhy: () => null,
      input: (_ref, input) => {
        received.push(input);
        return true;
      },
      toolBody: () => null,
      uploadImage: async () => null,
      readImage: async () => null,
      terminalChanged: () => {},
      stop: () => {},
    },
    after: () => () => {},
    publish: () => {},
    redact: (value) => value,
  });

  // 낡은 승인 id는 ok로 삼키지 않고 conflict로 거절해 화면이 snapshot을 다시 읽게 한다.
  const stale = coding.send({
    type: "decide",
    terminal: terminalRef,
    request: "apr_01CCCCCCCCCCCCCCCCCCCCCCCC",
    choice: { kind: "once" },
  });
  assert.equal(stale.ok, false);
  assert.equal(!stale.ok && stale.error.code, "conflict");
  assert.equal(received.length, 0);

  // 현재 pending 승인 id와 set_mode는 정상 전달된다.
  const matched = coding.send({
    type: "decide",
    terminal: terminalRef,
    request: "apr_01BBBBBBBBBBBBBBBBBBBBBBBB",
    choice: { kind: "once" },
  });
  assert.equal(matched.ok, true);
  const mode = coding.send({
    type: "set_mode",
    terminal: terminalRef,
    key: "mode_1",
    mode: "acceptEdits",
  });
  assert.equal(mode.ok, true);
  assert.deepEqual(
    received.map((one) => one.type),
    ["decide", "set_mode"],
  );

  // 승인이 닫힌 뒤 같은 id로 다시 보내면 conflict다.
  state = EMPTY_ACP_STATE;
  const afterClose = coding.send({
    type: "decide",
    terminal: terminalRef,
    request: "apr_01BBBBBBBBBBBBBBBBBBBBBBBB",
    choice: { kind: "once" },
  });
  assert.equal(afterClose.ok, false);
  assert.equal(!afterClose.ok && afterClose.error.code, "conflict");

  // 낡은 answer·stop도 conflict로 거절하고, 일치하는 대상만 전달하며 retry는 key로 중복을 막는다.
  state = {
    ...EMPTY_ACP_STATE,
    turn: {
      id: "trn_1",
      phase: "waiting",
      started_at: "2026-10-17T00:00:00.000Z",
      elapsed: null,
    },
    pending: {
      approval: null,
      question: { group: "qgr_1", tool_call: "tcl_q1", questions: [] },
    },
  };
  const staleAnswer = coding.send({
    type: "answer",
    terminal: terminalRef,
    tool_call: "tcl_other",
    answers: [],
  });
  assert.equal(!staleAnswer.ok && staleAnswer.error.code, "conflict");
  assert.equal(
    coding.send({
      type: "answer",
      terminal: terminalRef,
      tool_call: "tcl_q1",
      answers: [],
    }).ok,
    true,
  );
  const staleStop = coding.send({
    type: "stop",
    terminal: terminalRef,
    turn: "trn_other",
    key: "stp_stale",
  });
  assert.equal(!staleStop.ok && staleStop.error.code, "conflict");
  assert.equal(
    coding.send({
      type: "stop",
      terminal: terminalRef,
      turn: "trn_1",
      key: "stp_ok",
    }).ok,
    true,
  );
  const beforeRetry = received.length;
  assert.equal(
    coding.send({
      type: "retry",
      terminal: terminalRef,
      turn: "trn_1",
      key: "rty_1",
    }).ok,
    true,
  );
  assert.equal(
    coding.send({
      type: "retry",
      terminal: terminalRef,
      turn: "trn_1",
      key: "rty_1",
    }).ok,
    true,
  );
  assert.equal(received.length, beforeRetry + 1);
});

test("TUI launch is bound to one terminal generation and keeps env out of PTY input", async () => {
  let generation = 1;
  const typed: string[] = [];
  const events: string[] = [];
  let exited = () => {};
  const command = {
    command: "cli",
    args: ["resume", "conv-1"],
    env: { TOKEN: "only-the-launcher-gets-this" },
  };
  const launches = createTuiLaunches({
    newId: () => KEY_A,
    generation: () => generation,
    after: () => () => {},
    async type(ref, text, at) {
      assert.equal(ref, "trm_a");
      assert.equal(at, generation);
      typed.push(text);
      return ok(undefined);
    },
    started(ref, harness, argv, session) {
      assert.deepEqual(
        [ref, harness, argv, session],
        ["trm_a", "claude", ["cli", "resume", "conv-1"], "conv-1"],
      );
      events.push("started");
    },
    ended: () => events.push("foreground-cleared"),
  });
  const peer: TuiLauncher = {
    async start(value) {
      assert.deepEqual(value, command);
      return ok(undefined);
    },
    requestStop() {
      events.push("stop");
    },
    onExit(listener: () => void) {
      exited = listener;
    },
    onClose() {},
    close() {
      events.push("closed");
    },
  };
  const pending = launches.launch("trm_a", "claude", command, "conv-1");
  assert.deepEqual(typed, [` __lophn_tui ${KEY_A}\r`]);
  assert.equal(launches.accept("trm_b", KEY_A, peer), false);
  assert.equal(launches.accept("trm_a", KEY_B, peer), false);
  assert.equal(launches.accept("trm_a", KEY_A, peer), true);
  assert.equal(launches.accept("trm_a", KEY_A, peer), false);
  assert.deepEqual(await pending, ok(undefined));
  assert.deepEqual(events, ["started"]);
  const argv = ["node", "cli.js", "hook", "tui", KEY_A];
  assert.equal(launches.foreground("trm_a", argv), true);
  assert.equal(launches.foreground("trm_a", null), false);
  assert.ok(launches.managed("trm_a"));
  assert.equal(launches.foreground("trm_a", ["vim"]), false);
  assert.equal(launches.foreground("trm_a", argv), true);
  assert.deepEqual(events, ["started", "started"]);

  const managed = launches.managed("trm_a")!;
  const stopping = managed.stop();
  assert.equal(managed.stop(), stopping);
  assert.deepEqual(events, ["started", "started", "stop"]);
  assert.equal(typed.length, 1);
  const competing = await launches.launch("trm_a", "claude", command, "conv-1");
  assert.equal(competing.ok, false);
  exited();
  assert.deepEqual(await stopping, ok(undefined));
  assert.equal(launches.managed("trm_a"), null);
  assert.deepEqual(events, [
    "started",
    "started",
    "stop",
    "closed",
    "foreground-cleared",
  ]);

  const stale = launches.launch("trm_a", "claude", command, "conv-1");
  generation += 1;
  assert.equal(launches.accept("trm_a", KEY_A, peer), false);
  launches.terminalChanged("trm_a");
  assert.equal((await stale).ok, false);
});
