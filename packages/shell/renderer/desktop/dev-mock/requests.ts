// mock 모드의 core 연결과 event 연결. core는 provider 읽기와 Project settings의 명령·worktree 설정 읽기만 대신 답하고(그 밖의 호출은 unavailable이다),
// event 연결은 대기 항목을 채운 fake Gateway이고 Settings와 앱 상세가 읽는 route에도 답한다.
import { codingAgentsList } from "../../../../protocol/coding-agent/coding-agents.ts";
import type { fakeDetail } from "../../app-frame/app-detail/testdata/fake-source.ts";
import { FAKE_HARNESSES } from "../../parts/harnesses/testdata/fake-harnesses.ts";
import type { ConnectionState, CoreSource } from "../connection/connection.ts";
import { answering, fakeAnswer } from "../connection/events/fake-source.ts";
import { createFakeWaiting } from "../connection/waiting/fake-source.ts";
import type { FakeSettingsScreen } from "../settings/testdata/fake-screen.ts";
import { fakeContactAnswers } from "./contacts.ts";

const PROVIDERS = [
  {
    id: "pvd_01h455vb4pex5v6nkc6gd5fd01",
    name: "Claude",
    credential: { state: "available" },
  },
  {
    id: "pvd_01h455vb4pex5v6nkc6gd5fd02",
    name: "ChatGPT",
    credential: { state: "available" },
  },
];

// Project settings의 Commands·Worktrees 탭이 읽는 값. 왼쪽 sidebar의 명령 목록은 `include_env` 없이 읽어서 이 값을 받지 않는다.
const PROJECT_COMMANDS = {
  commands: [
    { id: "dev", name: "Dev server", command: "npm run dev", kind: "service" },
    { id: "test", name: "Test", command: "npm test", kind: "action" },
    {
      id: "setup",
      name: "Install",
      command: "npm ci && npm run build",
      kind: "action",
    },
  ],
  runs: [],
  settings: {
    agents: "all",
    ask_before_run: false,
    approve_agent_writes: true,
  },
  can_run: true,
};
const WORKTREE_SETTINGS = {
  copy_patterns: [".env*", "config/local.json"],
  setup_command: null,
  teardown_command: null,
  run_setup: true,
};

/** 항상 ready인 core 통로. provider 목록과 Project settings가 읽는 값만 읽히고 나머지 호출은 unavailable이다. */
export function mockCore(): CoreSource {
  const state: ConnectionState = { state: "ready", confirmedAt: Date.now() };
  return {
    subscribe(listener) {
      listener(state);
      return () => {};
    },
    current: () => state,
    call(input) {
      if (input.resource === "providers" && input.method === "list") {
        return Promise.resolve({
          ok: true,
          value: { providers: PROVIDERS, next_cursor: null },
        });
      }
      if (
        input.resource === "project_commands" &&
        input.method === "list" &&
        (input.body as { include_env?: boolean } | undefined)?.include_env
      ) {
        return Promise.resolve({ ok: true, value: PROJECT_COMMANDS });
      }
      if (input.resource === "worktrees" && input.method === "settings_get") {
        return Promise.resolve({
          ok: true,
          value: { settings: WORKTREE_SETTINGS },
        });
      }
      return Promise.resolve({
        ok: false,
        error: { code: "unavailable", message: "mock mode has no core" },
      });
    },
  };
}

/** 대기 목록이 읽는 fake Gateway. 결정하면 항목이 빠진다. 설정과 앱 상세의 fake 쓰기는 `StateChanged`로 흐른다. */
export function mockEvents(
  settings: FakeSettingsScreen,
  detail: ReturnType<typeof fakeDetail>,
): CoreSource {
  const waiting = createFakeWaiting();
  settings.core.attach(waiting);
  return answering(
    [
      ...settings.core.answers,
      ...fakeContactAnswers(),
      ...detail.answers,
      fakeAnswer(codingAgentsList, { harnesses: [...FAKE_HARNESSES] }),
    ],
    detail.onChanged,
  )(waiting);
}
