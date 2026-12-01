// Agent 탭 본문. 화면은 renderer의 AgentView이고, 여기서는 탭의 `sub`가 고른 장면의 fake source(메모리 대화)를 끼워 그린다.
// `sub`는 장면 이름이거나(`working`, `question`, …), Weekly report의 진행(`weekly`와 `chat.stage`), 새 session(`new`),
// 이전 session(`conv:<id>`)이다. 한 탭은 agent 하나에 고정이고 같은 agent의 다른 session은 header에서 바꾼다.
import { useMemo, useState } from "react";
import type { AcpUsage } from "../../../../packages/protocol/acp/mod.ts";
import {
  AGENT_TAB_SCENES,
  type AgentTabScene,
  createFakeAgentTabSource,
  SESSION_ARCHIVED,
  SESSION_MAIN,
} from "../../../../packages/shell/renderer/conversation/agent-tab-fake-source.ts";
import { AgentView } from "../../../../packages/shell/renderer/conversation/agent-view.tsx";
import type { ComposerMachine } from "../../../../packages/shell/renderer/conversation/composer/agent-composer.tsx";
import { desktopParts } from "../../../../packages/shell/renderer/conversation/desktop-parts-impl.tsx";
import {
  type DraftMention,
  DraftStore,
} from "../../../../packages/shell/renderer/conversation/drafts.ts";
import { createEventClient } from "../../../../packages/shell/renderer/desktop/connection/events/client.ts";
import { createFakeSource } from "../../../../packages/shell/renderer/desktop/connection/events/fake-source.ts";
import { EventsProvider } from "../../../../packages/shell/renderer/desktop/connection/events/hooks.tsx";
import {
  type ChatDetail,
  DEFAULT_SHELL_PREFS,
} from "../../../../packages/shell/renderer/desktop/settings/shell/source.ts";
import { ShellPrefsProvider } from "../../../../packages/shell/renderer/desktop/settings/shell/store.tsx";
import { memoryShellPrefsSource } from "../../../../packages/shell/renderer/desktop/settings/shell/testdata/fake-source.ts";
import { MachineTag } from "../../../../packages/shell/renderer/shell/left-sidebar.tsx";
import type { SessionRow } from "../../mock/agents-data.ts";
import {
  click,
  find,
  press,
  runSteps,
  type Step,
  type,
  useDrive,
  wait,
} from "../../mock/drive.ts";
import { documentTab } from "../../mock/phroner-data.ts";
import type { TabSpec } from "./project-window.tsx";

type Open = (tab: TabSpec) => void;

/** 탭 줄의 상태 점에 알리는 session 상태(사람을 기다림·일하는 중). */
export type TabState = "waiting" | "working" | null;

/** 탭 안에서 session을 바꾸거나 새로 연다. */
interface SessionHandlers {
  readonly onSession: (row: SessionRow) => void;
  readonly onNewSession: (agent: string) => void;
  readonly onState: (state: TabState) => void;
}

/** 장면 이름은 아니지만 장면 하나에 손을 더해 열린 모양으로 고정하는 `sub`. */
const COMPOSER = "[data-composer-input]";
const DEMOS: Readonly<
  Record<
    string,
    {
      scene: AgentTabScene;
      steps: readonly Step[];
      status?: Partial<AcpUsage>;
      detail?: ChatDetail;
    }
  >
> = {
  "edit-diff": {
    scene: "report",
    steps: [() => click("[data-edit-diff-toggle]")],
  },
  "sender-chips": {
    scene: "sender-chips",
    steps: [() => click("[data-actor=received] button", undefined, 2)],
  },
  "approval-deny": {
    scene: "approval",
    steps: [
      () => click("[data-approval-id] button", /^Deny$/),
      () =>
        type("[data-approval-id] input", "The issue already exists as #212."),
    ],
  },
  rewind: {
    scene: "rewind",
    steps: [() => click("button", /^Rewind to here$/)],
  },
  "status-footer": {
    scene: "report",
    status: {
      context: { tokens: 188_000, limit: 200_000, parts: [] },
      costs: [{ kind: "estimated", currency: "USD", amount: "0.42" }],
    },
    steps: [() => click("[data-status-footer]")],
  },
  "model-shortcut": {
    scene: "report",
    steps: [
      async () => {
        const input = await find("[data-composer-input]");
        input.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "M",
            ctrlKey: true,
            shiftKey: true,
            bubbles: true,
            cancelable: true,
          }),
        );
        await wait(50);
      },
    ],
  },
  "steps-detail": {
    scene: "report",
    detail: "everything",
    steps: [],
  },
  "working-messages": {
    scene: "working",
    detail: "messages",
    steps: [],
  },
  find: {
    scene: "report",
    steps: [
      async () => {
        const input = await find(COMPOSER);
        input.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "f",
            code: "KeyF",
            ctrlKey: true,
            bubbles: true,
            cancelable: true,
          }),
        );
        await wait(30);
      },
      () => type("[data-find-input]", "report"),
    ],
  },
  "session-search": {
    scene: "working",
    steps: [
      () => click("[data-agent-header] button[aria-label]"),
      () => type("[data-session-popover] input", "recipe"),
      () => wait(400),
    ],
  },
  "mention-menu": {
    scene: "mentions",
    steps: [() => type(COMPOSER, "Compare @")],
  },
  "mention-home": {
    scene: "home",
    steps: [() => type(COMPOSER, "Read @")],
  },
  "mention-chips": {
    scene: "mentions",
    steps: [],
  },
  "attach-menu": {
    scene: "mentions",
    steps: [() => press("[data-attach]")],
  },
};

// gallery 칩 장면에 넣는 1x1 PNG(네트워크 없이 data URL로 그림 tile을 보인다).
const SAMPLE_IMAGE_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=";

function seedMentionChipsDraft(store: DraftStore, session: string): void {
  const text =
    "Check eval/findings.md and docs/reports/ with LIN-482 before sending.";
  const fileStart = text.indexOf("eval/findings.md");
  const folderStart = text.indexOf("docs/reports/");
  const issueStart = text.indexOf("LIN-482");
  const mentions: DraftMention[] = [
    {
      start: fileStart,
      end: fileStart + "eval/findings.md".length,
      source: "file",
      id: "/workspace/phroner/eval/findings.md",
      name: "eval/findings.md",
      kind: "file",
      uri: "file:///workspace/phroner/eval/findings.md",
    },
    {
      start: folderStart,
      end: folderStart + "docs/reports/".length,
      source: "file",
      id: "/workspace/phroner/docs/reports/",
      name: "docs/reports/",
      kind: "folder",
      uri: "file:///workspace/phroner/docs/reports/",
    },
    {
      start: issueStart,
      end: issueStart + "LIN-482".length,
      source: "plugin.fake.issues",
      id: "LIN-482",
      name: "LIN-482",
      uri: "https://linear.app/phroner/issue/LIN-482",
      truncated: true,
      content: {
        title: "LIN-482",
        uri: "https://linear.app/phroner/issue/LIN-482",
        text: "Fix stale cache read in recipe lookup.",
        truncated: true,
      },
    },
  ];
  store.save(session, {
    text,
    selection: [text.length, text.length],
    mentions,
    attachments: [
      {
        kind: "image",
        name: "eval-chart.png",
        image: new Blob([], { type: "image/png" }),
        url: SAMPLE_IMAGE_DATA_URL,
      },
    ],
  });
}

const STAGE_SCENE = {
  question: "question",
  answered: "question-answered",
  approval: "approval",
  report: "report",
} as const;

function isScene(sub: string): sub is AgentTabScene {
  return (AGENT_TAB_SCENES as readonly string[]).includes(sub);
}

/** 이 탭이 어느 장면이고 어느 session을 여는지. */
function sceneOf(tab: TabSpec): { scene: AgentTabScene; archived: boolean } {
  const sub = tab.sub ?? "";
  if (DEMOS[sub] !== undefined) {
    return { scene: DEMOS[sub].scene, archived: false };
  }
  if (isScene(sub)) return { scene: sub, archived: false };
  if (sub === "weekly") {
    return {
      scene: STAGE_SCENE[tab.chat?.stage ?? "question"],
      archived: false,
    };
  }
  if (sub === "new" || sub === "new-machine" || sub === "new-machine-open") {
    return { scene: "empty", archived: false };
  }
  if (sub === "conv:harness") return { scene: "working", archived: false };
  if (sub === "conv:old-1") return { scene: "report", archived: true };
  return { scene: "report", archived: false };
}

/** 장면 위에 사람이 하는 것처럼 얹는 손. */
function stepsOf(tab: TabSpec): readonly Step[] {
  const demo = DEMOS[tab.sub ?? ""];
  if (demo !== undefined) return demo.steps;
  const chat = tab.chat ?? {};
  const steps: Step[] = [];
  if (tab.sub === "new-machine-open") {
    steps.push(() => click("[data-composer-machine]"));
  }
  if (chat.switcher === "open" || chat.switcher === "edit") {
    steps.push(() => click("[data-agent-header] button[aria-label]"));
  }
  if (chat.switcher === "edit") {
    steps.push(() =>
      click("[data-session-popover] [role=option] button[aria-label=Delete]"),
    );
  }
  if (chat.modelDemo !== undefined) {
    steps.push(() => click("[data-model-button]"));
  }
  if (chat.modelDemo === "manage") {
    steps.push(() => click("[data-picker-section=foot] button"));
    steps.push(...(chat.afterManage ?? []));
  }
  if (chat.slash !== undefined) {
    const slash = chat.slash;
    steps.push(() => type(COMPOSER, slash));
  }
  if (chat.view !== undefined) {
    const view = chat.view;
    steps.push(() => type(COMPOSER, `/${view}`, true));
  }
  return steps;
}

// 장면의 시각은 모두 이 날의 아침이다. 지금은 마지막 줄(at(43))보다 뒤여야 일하는 중 줄의 경과가 음수로 끝나지
// 않는다.
const NOW = Date.parse("2026-10-06T09:45:00Z");
const now = () => NOW;

/** 같은 project가 세 기계에 있는 새 session의 자리 chip: 이 컴퓨터가 앞이고 꺼진 기계와 이 컴퓨터를 못 가리키는 자리도 보인다. */
const MACHINE_CHIP: ComposerMachine = {
  tag: <MachineTag name="This computer" />,
  choices: [
    { key: "", label: "This computer", current: true },
    { key: "mch_home", label: "Home server", current: false },
    {
      key: "mch_laptop",
      label: "Laptop",
      current: false,
      unavailable: "Offline",
    },
  ],
  onPick: () => {},
};

/** Agent 탭. */
export function Conversation({
  tab,
  open,
  handlers,
}: {
  tab: TabSpec;
  open: Open;
  answer?: string | null;
  onAnswer?: (answer: string) => void;
  handlers: SessionHandlers;
}) {
  const { scene, archived } = sceneOf(tab);
  const source = useMemo(
    () =>
      createFakeAgentTabSource({
        scene,
        picker: tab.chat?.picker,
        status: tab.chat?.status ?? DEMOS[tab.sub ?? ""]?.status,
      }),
    [scene, tab.key],
  );
  const [drafts] = useState(() => {
    const store = new DraftStore();
    if (tab.sub === "mention-chips") {
      seedMentionChipsDraft(store, SESSION_MAIN);
    }
    return store;
  });
  // 다른 컴퓨터가 팀원으로 연 session은 부모가 그 컴퓨터의 session id다(이 컴퓨터에는 없다).
  const [client] = useState(() =>
    createEventClient(
      createFakeSource(
        scene === "member-opened"
          ? {
              snapshots: [
                {
                  session: SESSION_MAIN,
                  agent: null,
                  workspace: null,
                  spawned_by: "ses_01h455vb4pex5v6nkc6gd5f016",
                  runs_on: null,
                  last_turn: null,
                  queued: 0,
                  state: "running",
                  turn_requests: [],
                  questions: [],
                },
              ],
              consents: [],
            }
          : undefined,
      ),
    ),
  );
  const [session, setSession] = useState<string | null>(
    scene === "empty" ? null : archived ? SESSION_ARCHIVED : SESSION_MAIN,
  );
  const demoDetail = DEMOS[tab.sub ?? ""]?.detail;
  const prefs = useMemo(
    () =>
      demoDetail === undefined
        ? null
        : {
            initial: { ...DEFAULT_SHELL_PREFS, chatDetail: demoDetail },
            source: memoryShellPrefsSource({
              ...DEFAULT_SHELL_PREFS,
              chatDetail: demoDetail,
            }),
          },
    [demoDetail],
  );
  useDrive(() => runSteps(stepsOf(tab)), [tab.key]);
  const agentView = (
    <AgentView
      source={source}
      drafts={drafts}
      session={session}
      onSessionChange={(next) => {
        setSession(next);
        handlers.onState(null);
      }}
      host={{
        openFile: (path) => open(documentTab(path)),
        openPermissions: () => {},
        openAgentSettings: () => {},
        openForked: setSession,
        openSession: () => {},
        desktop: desktopParts,
      }}
      now={now}
      {...(tab.sub?.startsWith("new-machine") ? { machine: MACHINE_CHIP } : {})}
    />
  );
  return (
    <EventsProvider client={client}>
      {prefs === null ? (
        agentView
      ) : (
        <ShellPrefsProvider source={prefs.source} initial={prefs.initial}>
          {agentView}
        </ShellPrefsProvider>
      )}
    </EventsProvider>
  );
}
