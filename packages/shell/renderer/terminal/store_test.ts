import assert from "node:assert/strict";
import { test } from "node:test";

import type {
  TerminalAgent,
  TerminalRuntime,
} from "../../../protocol/coding-agent/terminals.ts";
import { TERMINAL_REVEAL_CHANNEL } from "../../ipc/terminal.ts";
import { createTerminalApi } from "../../preload/terminal-api.ts";
import { isGuiAgent, isLiveAgent, TerminalStore } from "./store.ts";

const runtime = (agent: TerminalAgent): TerminalRuntime => ({
  terminal_ref: "trm_1",
  project: "prj_1",
  folder_ref: "fld_1",
  cwd_at_start: "/tmp",
  program_path: "/bin/bash",
  state: "running",
  generation: 1,
  columns: 80,
  rows: 24,
  exit_code: null,
  failure_reason: null,
  output_seq: 0,
  dropped_output: false,
  agent,
});

// Claude의 SessionStart hook이 1초 foreground 훑기보다 먼저 오면 foreground만 다른 push가 뒤따른다.
// 그것을 버리면 첫 메시지 전까지 GUI로 바꾸는 단추가 "foreground가 아니다"로 막혔다.
test("foreground나 이름만 바뀐 agent push도 반영한다", () => {
  const store = new TerminalStore(null);
  store.remember("tab", "trm_1");
  const hooked: TerminalAgent = {
    harness: "claude",
    state: "idle",
    hooked: true,
    session: "s1",
  };
  store.noteRuntime(runtime(hooked));
  store.noteRuntime(runtime({ ...hooked, foreground: true }));
  assert.equal(store.agentOf("tab")?.foreground, true);
  store.noteRuntime(runtime({ ...hooked, foreground: true, name: "research" }));
  assert.equal(store.agentOf("tab")?.name, "research");
});

// GUI 탭은 xterm이 서지 않아 항목의 generation이 0에 머문다(core가 연 탭) 하거나 항목이 아예 없다(다시 켠 앱).
// 그래도 core가 알린 runtime의 generation으로 focus를 보고해야 못 본 끝의 점이 꺼진다.
const AGENT: TerminalAgent = {
  harness: "claude",
  state: "idle",
  hooked: true,
};

test("generationOf는 adopt한 0과 layout만 읽은 탭도 runtime의 generation을 따른다", () => {
  const store = new TerminalStore(null);
  store.adopt("adopted", {
    terminalRef: "trm_1",
    generation: 0,
    folderRef: null,
  });
  store.remember("restored", "trm_2");
  assert.equal(store.generationOf("adopted"), 0);
  assert.equal(store.generationOf("restored"), 0);
  const seen: number[] = [];
  store.subscribe(() => seen.push(store.version()));
  store.noteRuntime(runtime(AGENT));
  store.noteRuntime({
    ...runtime(AGENT),
    terminal_ref: "trm_2",
    generation: 3,
  });
  assert.equal(store.generationOf("adopted"), 1);
  assert.equal(store.generationOf("restored"), 3);
  assert.equal(store.refOf("restored"), "trm_2");
  assert.ok(seen.length >= 2);
});

test("source가 gui인 agent는 hook 없이도 live로 보고 unseen·상태 갱신을 반영한다", () => {
  const store = new TerminalStore(null);
  store.remember("gui-tab", "trm_1");
  store.remember("pty-tab", "trm_2");

  const guiAgent = {
    harness: "antigravity",
    state: "running",
    hooked: false,
    session: "agy-conv-1",
    title: "Refactor ACP",
    source: "gui",
  } as TerminalAgent;
  const foregroundOnly: TerminalAgent = {
    harness: "antigravity",
    state: "unknown",
    hooked: false,
    foreground: true,
  };

  store.noteRuntime(runtime(guiAgent));
  store.noteRuntime({
    ...runtime(foregroundOnly),
    terminal_ref: "trm_2",
  });

  const live = store.agentOf("gui-tab");
  assert.ok(live !== undefined);
  assert.equal(isGuiAgent(live), true);
  assert.equal(isLiveAgent(live), true);
  assert.equal(live.unseen, null);
  assert.equal(store.terminalOfCliSession("agy-conv-1"), "trm_1");

  const fg = store.agentOf("pty-tab");
  assert.equal(isGuiAgent(fg), false);
  assert.equal(isLiveAgent(fg), false);

  store.noteUnseen(new Map([["trm_1", "failed"]]));
  assert.equal(store.agentOf("gui-tab")?.unseen, "failed");

  store.noteRuntime(
    runtime({
      ...guiAgent,
      state: "idle",
      title: "Refactored ACP",
    } as TerminalAgent),
  );
  assert.equal(store.agentOf("gui-tab")?.state, "idle");
  assert.equal(store.agentOf("gui-tab")?.title, "Refactored ACP");
  assert.equal(store.agentOf("gui-tab")?.unseen, "failed");
});

test("알림 reveal은 store에만 있는 다른 workspace 탭을 골랐다고 하지 않는다", () => {
  const store = new TerminalStore();
  store.adopt("other-workspace", {
    terminalRef: "trm_other",
    generation: 1,
    folderRef: null,
  });
  store.remember("current", "trm_current");
  assert.equal(store.has("trm_other"), true);
  assert.equal(store.reveal("trm_other"), false);
  const selected: string[] = [];
  const stop = store.onSelect((key) => {
    if (key !== "current") return false;
    selected.push(key);
    return true;
  });
  assert.equal(store.reveal("trm_other"), false);
  assert.equal(store.reveal("trm_unknown"), false);
  assert.equal(store.reveal("trm_current"), true);
  assert.deepEqual(selected, ["current"]);
  stop();
  assert.equal(store.reveal("trm_current"), false);
});

test("새 창의 terminal reveal은 첫 구독까지 보관하고 다시 구독해도 재생하지 않는다", () => {
  const incoming = new Map<
    string,
    (event: unknown, payload: unknown) => void
  >();
  const api = createTerminalApi({
    invoke: async () => null,
    on: (channel, listener) => {
      incoming.set(channel, listener);
    },
    removeListener: () => {},
  });
  const emit = (payload: unknown) =>
    incoming.get(TERMINAL_REVEAL_CHANNEL)!(null, payload);
  const target = { terminal: "trm_current", project: "prj_current" };
  emit({ terminal: "invalid" });
  emit(target);
  const seen: unknown[] = [];
  const stop = api.onReveal((reveal) => seen.push(reveal));
  assert.deepEqual(seen, [target]);
  stop();
  api.onReveal((reveal) => seen.push(reveal));
  assert.deepEqual(seen, [target]);
  emit(target);
  assert.deepEqual(seen, [target, target]);
});
