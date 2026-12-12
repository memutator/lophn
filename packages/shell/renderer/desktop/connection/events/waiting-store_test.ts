import assert from "node:assert/strict";
import { test } from "node:test";
import type { TurnRequest } from "../../../../../protocol/approvals/turn-request.ts";
import type { ActivationConsent } from "../../../../../protocol/apps/activation/consent.ts";
import {
  busEventSchema,
  type SessionState,
  sessionSnapshotsList,
} from "../../../../../protocol/events/mod.ts";
import { createEventClient } from "./client.ts";
import { createFakeSource, fakeAnswer } from "./fake-source.ts";
import { reactionsOf } from "./reactions.ts";
import { sessionPlace } from "../../../parts/agent-session/activity.ts";
import { createSessionsStore } from "./sessions-store.ts";
import { createWaitingStore, inboxKey } from "./waiting-store.ts";
import {
  buildInbox,
  coalesceHistoryNotices,
  decideInboxFollowUp,
  dismissInboxNotice,
  type InboxSource,
} from "../waiting/inbox-model.ts";
import {
  type Notice,
  noticeDismiss,
  noticesList,
} from "../../../../../protocol/apps/notice.ts";
import {
  loadHistoryProgressively,
  NO_FILTER,
  type ProgressiveHistoryUpdate,
} from "../waiting/history-model.ts";
import type { FollowUpItem } from "../../../../../protocol/base/follow-ups.ts";
import { followUpReport } from "../../../../../protocol/lophn-agent/follow-ups.ts";

const SES = "ses_01h455vb4pex5v6nkc6gd5fd01";
const TURN = "trn_01h455vb4pex5v6nkc6gd5fd01";
const CALL = "tcl_01h455vb4pex5v6nkc6gd5fd01";
const APP = "app_01h455vb4pex5v6nkc6gd5fd01";
const REL = "rel_01h455vb4pex5v6nkc6gd5fd01";
const AT = "2026-10-16T09:00:00.000Z";
const id = (prefix: string, n: number) =>
  `${prefix}_01h455vb4pex5v6nkc6gd5fd${String(n).padStart(2, "0")}`;

function permission(n: number): TurnRequest {
  return {
    id: id("apr", n),
    session: SES,
    turn: TURN,
    tool_call: CALL,
    subject: { kind: "shell", command: "git push origin main" },
    always_patterns: ["git push *"],
    allowed_choices: ["once", "session", "always", "reject"],
    reason: null,
    outside_rewind: true,
    to_parent: false,
    created_at: AT,
  };
}

function consent(): ActivationConsent {
  return {
    app: APP,
    app_name: "Orders",
    release: REL,
    comparison: {
      previous_release: null,
      first: true,
      added_resources: [],
      added_tools: [],
      loss_steps: [],
    },
    requested_at: AT,
  };
}

// schema를 통과하는 event만 흘린다. 틀린 fixture는 여기서 던진다.
const turnRequestOpened = (n: number) =>
  busEventSchema.parse({
    session: SES,
    type: "TurnRequestOpened",
    at: AT,
    payload: { request: permission(n) },
  });
const turnRequestClosed = (n: number) =>
  busEventSchema.parse({
    session: SES,
    type: "TurnRequestClosed",
    at: AT,
    payload: { request: id("apr", n), outcome: "allow" },
  });
const questionAsked = (n: number) =>
  busEventSchema.parse({
    session: SES,
    type: "QuestionAsked",
    at: AT,
    payload: {
      group: id("qgr", n),
      turn: TURN,
      tool_call: CALL,
      to_parent: false,
    },
  });
const consentRequested = () =>
  busEventSchema.parse({
    type: "ActivationConsentRequested",
    subject: REL,
    at: AT,
    payload: { app: APP, app_name: "Orders", release: REL },
  });

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const ids = (store: ReturnType<typeof createWaitingStore>) =>
  store.get().entries.map((entry) => entry.id);

test("이미 확인된 조건으로 새로 붙는 구독자는 다른 watch의 ready가 늦거나 빠졌어도 바로 ready를 받는다", async () => {
  const listeners = new Set<(message: { kind: "ready" | "closed" }) => void>();
  let watches = 0;
  const client = createEventClient({
    subscribe: () => () => {},
    call: () => Promise.resolve({ ok: true, value: {} }),
    watch: () => {
      watches += 1;
      return Promise.resolve();
    },
    onEvent: (fn) => {
      const wrapped = fn as (message: { kind: "ready" | "closed" }) => void;
      listeners.add(wrapped);
      return () => {
        listeners.delete(wrapped);
      };
    },
  });

  let firstReady = 0;
  const stopA = client.subscribe({ types: ["StateChanged"] }, (msg) => {
    if (msg.kind === "ready") firstReady += 1;
  });
  await settle();
  assert.equal(watches, 1);
  for (const fn of listeners) fn({ kind: "ready" });
  assert.equal(firstReady, 1);

  // 다른 조건의 watch가 나갔지만 아직 ready가 안 온(또는 유실된) 상태.
  const stopB = client.subscribe({ types: ["ObjectRemoved"] }, () => {});
  await settle();
  assert.equal(watches, 2);

  // 이미 확인된 StateChanged로 새 구독자(예: WorkflowPanel)가 붙으면 막히지 않고 바로 ready를 받아야 한다.
  let lateReady = 0;
  const stopC = client.subscribe({ types: ["StateChanged"] }, (msg) => {
    if (msg.kind === "ready") lateReady += 1;
  });
  await settle();
  assert.equal(lateReady, 1);
  // 조건이 안 바뀌는 구독 해제에서는 watch를 다시 보내지 않는다.
  stopC();
  await settle();
  assert.equal(watches, 2);

  stopB();
  stopA();
});

test("a session activity change refreshes the running state without TurnEnded", async () => {
  let state: SessionState = "running";
  const source = createFakeSource({
    snapshots: [],
    consents: [],
    answers: [
      fakeAnswer(sessionSnapshotsList, () => ({
        as_of_seq: "0",
        next_cursor: null,
        snapshots: [
          {
            session: SES,
            agent: "lophn_home",
            workspace: null,
            spawned_by: null,
            runs_on: null,
            state,
            last_turn: null,
            queued: 0,
            turn_requests: [],
            questions: [],
          },
        ],
      })),
    ],
  });
  const store = createSessionsStore(createEventClient(source));
  const stop = store.start();
  try {
    await settle();
    assert.equal(store.get().sessions[0]?.state, "running");
    state = "idle";
    source.emitEvent(
      busEventSchema.parse({
        type: "StateChanged",
        subject: null,
        at: AT,
        payload: { changes: [{ name: "sessions", id: SES }] },
      }),
    );
    await settle();
    assert.equal(store.get().sessions[0]?.state, "idle");
  } finally {
    stop();
  }
});

test("GUI coordinator가 목록에 없어도 background 자식은 첫 event부터 재연결까지 직접 연 동안만 sidebar에 남는다", async () => {
  const child = id("ses", 2);
  const payload = {
    workspace: { kind: "project" as const, id: id("prj", 1) },
    agent: id("agt", 2),
    spawned_by: SES,
    harness: "codex",
    workflow_id: id("wfl", 1),
  };
  const source = createFakeSource({ snapshots: [], consents: [] });
  const store = createSessionsStore(createEventClient(source));
  const stop = store.start();
  try {
    await settle();
    source.emitEvent(
      busEventSchema.parse({
        type: "SessionStarted",
        session: child,
        at: AT,
        payload: { ...payload, revived: false },
      }),
    );
    const entry = store.get().sessions.find((item) => item.session === child);
    assert.equal(entry?.workflow, payload.workflow_id);
    const running = {
      ...entry,
      open: false,
      dot: "working" as const,
      unseen: false,
      at: 0,
      now: 1,
    };
    assert.equal(sessionPlace(running), null);
    assert.equal(sessionPlace({ ...running, open: true }), "current");
    assert.equal(sessionPlace({ ...running, harness: undefined }), "current");
    assert.equal(sessionPlace({ ...running, workflow: undefined }), "current");
    source.disconnect();
    source.reconnect({
      snapshots: [
        {
          session: child,
          ...payload,
          runs_on: null,
          state: "idle",
          last_turn: null,
          queued: 0,
          turn_requests: [],
          questions: [],
        },
      ],
      consents: [],
    });
    await settle();
    const restored = store
      .get()
      .sessions.find((item) => item.session === child);
    assert.ok(restored);
    const closed = { ...restored, open: false, dot: null, at: 0, now: 1 };
    assert.equal(sessionPlace(closed), null);
    assert.equal(sessionPlace({ ...closed, unseen: true }), null);
  } finally {
    stop();
  }
});

test("다시 붙으면 snapshot이 대기 목록을 맞추고 사라진 요청은 남지 않는다", async () => {
  const source = createFakeSource({
    snapshots: [
      {
        session: SES,
        agent: "lophn_home",
        workspace: null,
        spawned_by: null,
        runs_on: null,
        last_turn: null,
        queued: 0,
        state: "waiting",
        turn_requests: [permission(1)],
        questions: [],
      },
    ],
    consents: [consent()],
  });
  const store = createWaitingStore(
    createEventClient(source),
    () => "2026-10-16T09:00:01.000Z",
    null,
  );
  const stop = store.start();
  await settle();
  assert.deepStrictEqual(ids(store), [id("apr", 1), REL]);

  // 같은 event를 두 번 받아도 항목은 하나다.
  source.emitEvent(turnRequestOpened(3));
  source.emitEvent(turnRequestOpened(3));
  source.emitEvent(consentRequested());
  source.emitEvent(questionAsked(4));
  await settle();
  assert.deepStrictEqual(store.get().count, 4);

  // 끊긴 사이 1번과 동의는 해결됐다. 다시 붙을 때 읽은 snapshot이 목록을 통째로 맞춘다.
  source.disconnect();
  source.reconnect({
    snapshots: [
      {
        session: SES,
        agent: "lophn_home",
        workspace: null,
        spawned_by: null,
        runs_on: null,
        last_turn: null,
        queued: 0,
        state: "waiting",
        turn_requests: [permission(3)],
        questions: [
          {
            group: id("qgr", 4),
            turn: TURN,
            tool_call: CALL,
            to_parent: false,
          },
        ],
      },
    ],
    consents: [],
  });
  // snapshot을 읽는 동안 온 event는 맞춘 뒤에 적용된다.
  source.emitEvent(turnRequestOpened(5));
  source.emitEvent(turnRequestClosed(3));
  await settle();
  assert.deepStrictEqual(ids(store), [id("qgr", 4), id("apr", 5)]);
  assert.deepStrictEqual(
    store.get().entries.map((entry) => entry.kind),
    ["question", "permission"],
  );

  // snapshot으로 들어온 것은 toast를 만들지 않고 live event는 만든다.
  assert.deepStrictEqual(reactionsOf(consentRequested(), "snapshot"), []);
  assert.deepStrictEqual(reactionsOf(consentRequested(), "live").length, 1);
  stop();
});

test("팀 자식의 요청과 질문(to_parent)은 사람의 대기 목록에 카드로 서지 않는다", async () => {
  const toParent = { ...permission(7), to_parent: true };
  const source = createFakeSource({
    snapshots: [
      {
        session: SES,
        agent: "lophn_home",
        workspace: null,
        spawned_by: null,
        runs_on: null,
        last_turn: null,
        queued: 0,
        state: "waiting",
        turn_requests: [toParent, permission(8)],
        questions: [
          { group: id("qgr", 9), turn: TURN, tool_call: CALL, to_parent: true },
        ],
      },
    ],
    consents: [],
  });
  const store = createWaitingStore(
    createEventClient(source),
    () => "2026-10-16T09:00:01.000Z",
    null,
  );
  const stop = store.start();
  await settle();
  source.emitEvent(
    busEventSchema.parse({
      session: SES,
      type: "TurnRequestOpened",
      at: AT,
      payload: { request: { ...permission(10), to_parent: true } },
    }),
  );
  source.emitEvent(
    busEventSchema.parse({
      session: SES,
      type: "QuestionAsked",
      at: AT,
      payload: {
        group: id("qgr", 11),
        turn: TURN,
        tool_call: CALL,
        to_parent: true,
      },
    }),
  );
  await settle();
  assert.deepStrictEqual(ids(store), [id("apr", 8)]);
  stop();
});

test("watch 실패와 starting 전이는 pendingWatches·sentKey를 오염시키지 않고 새 session 구독자가 ready를 받는다", async () => {
  const listeners = new Set<(message: { kind: "ready" | "closed" }) => void>();
  const stateListeners = new Set<
    (state: {
      state: "starting" | "ready" | "stale";
      confirmedAt: number | null;
    }) => void
  >();
  let failNext = false;
  let watches = 0;
  const client = createEventClient({
    subscribe: (fn) => {
      stateListeners.add(fn);
      return () => {
        stateListeners.delete(fn);
      };
    },
    call: () => Promise.resolve({ ok: true, value: {} }),
    watch: () => {
      watches += 1;
      if (failNext) {
        failNext = false;
        return Promise.reject(new Error("remote watch failed"));
      }
      return Promise.resolve();
    },
    onEvent: (fn) => {
      const wrapped = fn as (message: { kind: "ready" | "closed" }) => void;
      listeners.add(wrapped);
      return () => {
        listeners.delete(wrapped);
      };
    },
  });

  const stopBase = client.subscribe({ types: ["StateChanged"] }, () => {});
  await settle();
  for (const fn of listeners) fn({ kind: "ready" });

  // 중간 watch 호출이 실패해도 pendingWatches에 유령 항목이 남지 않고 sentKey도 풀려야 한다.
  failNext = true;
  let acpReady = 0;
  const stopAcp = client.subscribe(
    { session: SES, types: ["AcpUpdated"] },
    (msg) => {
      if (msg.kind === "ready") acpReady += 1;
    },
  );
  await settle();
  assert.equal(watches, 2);
  assert.equal(acpReady, 0);

  // 같은 조건으로 다시 붙을 때 sentKey가 풀려 있어 watch가 다시 나가고, ready를 받는다.
  const stopAcp2 = client.subscribe(
    { session: SES, types: ["AcpUpdated"] },
    (msg) => {
      if (msg.kind === "ready") acpReady += 1;
    },
  );
  await settle();
  assert.equal(watches, 3);
  for (const fn of listeners) fn({ kind: "ready" });
  assert.equal(acpReady, 2);

  // 원격 link가 connected→connecting("starting")으로 내려가면 disconnected가 오고, 재연결 ready에서 다시 동기화된다.
  let disconnected = 0;
  const stopWatchDisconnect = client.subscribe(
    { types: ["NoticeClosed"] },
    (msg) => {
      if (msg.kind === "disconnected") disconnected += 1;
    },
  );
  await settle();
  for (const fn of stateListeners) fn({ state: "starting", confirmedAt: null });
  assert.equal(disconnected, 1);

  stopWatchDisconnect();
  stopAcp2();
  stopAcp();
  stopBase();
});

test("합친 Inbox의 key는 기계를 붙여 같은 앱 id의 동의가 두 기계에서 하나로 접히지 않는다", () => {
  assert.notEqual(inboxKey(null, REL), inboxKey("mch_other", REL));
  assert.notEqual(inboxKey("mch_a", APP), inboxKey("mch_b", APP));
});

test("buildInbox coalesces multi-machine system notices and follow-ups, drops finishedCount, and fans out actions", async () => {
  const dismissedByMachine = new Map<string, string[]>();
  const reportedByMachine = new Map<string, string[]>();

  const makeCore = (tag: string) => ({
    call: async (req: {
      kind: string;
      resource: string;
      method: string;
      body?: unknown;
    }) => {
      const input = (
        req.body as { input?: Record<string, unknown> } | undefined
      )?.input;
      if (
        req.resource === noticeDismiss.resource &&
        req.method === noticeDismiss.method
      ) {
        const list = dismissedByMachine.get(tag) ?? [];
        list.push(String(input?.["id"]));
        dismissedByMachine.set(tag, list);
        return { ok: true as const, value: { id: input?.["id"] } };
      }
      if (
        req.resource === followUpReport.resource &&
        req.method === followUpReport.method
      ) {
        const list = reportedByMachine.get(tag) ?? [];
        list.push(`${String(input?.["item"])}:${String(input?.["state"])}`);
        reportedByMachine.set(tag, list);
        return {
          ok: true as const,
          value: {
            item: {
              id: input?.["item"],
              workspace: { kind: "app", id: APP },
              origin: "app_sdk",
              source_ref: "agent-2.0.0.md",
              title: "Adopt files",
              body: "Use files API",
              state: input?.["state"],
              created_at: AT,
              updated_at: AT,
              outcome: "done",
              session: null,
            },
          },
        };
      }
      return {
        ok: false as const,
        error: { code: "not_found", message: "no" },
      };
    },
    onEvent: () => () => {},
    subscribe: () => () => {},
  });

  const makeProgNotice = (
    noticeId: string,
    kind: Notice["kind"],
    app: string | null,
    title: string,
    persistent: boolean,
  ): Notice => ({
    id: noticeId as Notice["id"],
    source: "program",
    app: app as Notice["app"],
    app_name: app === null ? null : "Orders",
    project: null,
    kind,
    key: null,
    title,
    body: "",
    persistent,
    action: null,
    created_at: AT,
    read_at: null,
  });

  const makeAppNotice = (noticeId: string, title: string): Notice => ({
    id: noticeId as Notice["id"],
    source: "app",
    app: APP,
    app_name: "Orders",
    project: null,
    kind: "app",
    key: null,
    title,
    body: "",
    persistent: false,
    action: null,
    created_at: AT,
    read_at: null,
  });

  const makeFup = (
    fupId: string,
    sourceRef: string | null,
    title: string,
  ): FollowUpItem => ({
    id: fupId as FollowUpItem["id"],
    workspace: { kind: "app", id: APP },
    origin: "app_sdk",
    source_ref: sourceRef,
    title,
    body: "Upgrade SDK",
    state: "open",
    created_at: AT,
    updated_at: AT,
    outcome: null,
    session: null,
  });

  const desktopCore = makeCore("desktop");
  const vmCore = makeCore("vm");
  const offlineCore = makeCore("laptop");

  const ntcD1 = id("ntc", 11);
  const ntcV1 = id("ntc", 12);
  const fupD1 = id("fup", 11);
  const fupD2 = id("fup", 12);
  const fupV1 = id("fup", 21);
  const fupV2 = id("fup", 22);
  const fupL1 = id("fup", 31);

  const sources: InboxSource[] = [
    {
      machine: null,
      name: undefined,
      selfName: "Desktop",
      live: true,
      waiting: {
        entries: [],
        count: 0,
        finished: [{ terminalRef: "trm_1", harness: "claude", title: "repo" }],
        notices: [
          makeProgNotice(
            ntcD1,
            "sdk_update_needed",
            null,
            "SDK updates",
            false,
          ),
          makeAppNotice(id("ntc", 13), "Order #10"),
        ],
        followUps: [
          makeFup(fupD1, "agent-2.0.0.md", "Adopt files"),
          makeFup(fupD2, null, "Clean up config"),
        ],
        historyUnread: 1,
        unreadHistory: [
          makeProgNotice(
            id("ntc", 14),
            "release_failed",
            APP,
            "Release r3 failed",
            true,
          ),
        ],
      },
      sessions: [
        {
          session: SES,
          state: "idle",
          archived: false,
          ended: null,
          agent: "lophn_home",
          workspace: null,
          spawnedBy: null,
          unseen: true,
        },
      ],
      client: createEventClient(createFakeSource()),
      core: desktopCore,
      dismiss: () => {},
    },
    {
      machine: "mch_vm",
      name: "VM",
      live: true,
      waiting: {
        entries: [],
        count: 0,
        finished: [{ terminalRef: "trm_2", harness: "claude", title: "vm" }],
        notices: [
          makeProgNotice(
            ntcV1,
            "sdk_update_needed",
            null,
            "SDK updates",
            false,
          ),
          makeAppNotice(id("ntc", 23), "Order #10"),
        ],
        followUps: [
          makeFup(fupV1, "agent-2.0.0.md", "Adopt files (VM)"),
          makeFup(fupV2, null, "Clean up config"),
        ],
        historyUnread: 1,
        unreadHistory: [
          makeProgNotice(
            id("ntc", 24),
            "release_failed",
            APP,
            "Release r3 failed",
            true,
          ),
        ],
      },
      sessions: [],
      client: createEventClient(createFakeSource()),
      core: vmCore,
      dismiss: () => {},
    },
    {
      machine: "mch_laptop",
      name: "Laptop",
      live: false,
      waiting: {
        entries: [],
        count: 0,
        finished: [],
        notices: [],
        followUps: [makeFup(fupL1, "agent-2.0.0.md", "Adopt files")],
        historyUnread: 0,
        unreadHistory: [],
      },
      sessions: [],
      client: createEventClient(createFakeSource()),
      core: offlineCore,
      dismiss: () => {},
    },
  ];

  const inbox = buildInbox(sources);

  // finishedCount는 sidebar·탭 점과 중복되지 않게 항상 0이다.
  assert.equal(inbox.finishedCount, 0);

  // program 알림은 합쳐져 1줄("Desktop, VM")이 되고, app 출처 알림은 기계별로 따로 남는다.
  assert.equal(inbox.notices.length, 3);
  assert.equal(inbox.notices[0]?.title, "SDK updates");
  assert.equal(inbox.notices[0]?.machineName, "Desktop, VM");
  assert.equal(inbox.notices[1]?.machineName, undefined);
  assert.equal(inbox.notices[2]?.machineName, "VM");

  // 안 읽은 영구 program 기록(release_failed)도 기계 간 중복이 1로 합쳐지고 unreadHistory에 노출된다.
  assert.equal(inbox.historyUnread, 1);
  assert.equal(inbox.unreadHistory.length, 1);
  assert.equal(inbox.unreadHistory[0]?.machineName, "Desktop, VM");

  // 같은 origin + workspace + (source_ref | title) follow-up은 한 줄로 합쳐진다.
  assert.equal(inbox.followUps.length, 2);
  assert.equal(inbox.followUps[0]?.machineName, "Desktop, VM, Laptop");
  assert.equal(inbox.followUps[1]?.machineName, "Desktop, VM");

  // 지우기와 follow-up 완료는 연결된(live) 모든 기계로 전파되고 꺼진 기계는 건너뛴다.
  assert.equal(await dismissInboxNotice(inbox, inbox.notices[0]!), true);
  assert.deepStrictEqual(dismissedByMachine.get("desktop"), [ntcD1]);
  assert.deepStrictEqual(dismissedByMachine.get("vm"), [ntcV1]);
  assert.equal(dismissedByMachine.get("laptop"), undefined);

  assert.equal(
    await decideInboxFollowUp(inbox, inbox.followUps[0]!, "done"),
    true,
  );
  assert.deepStrictEqual(reportedByMachine.get("desktop"), [`${fupD1}:done`]);
  assert.deepStrictEqual(reportedByMachine.get("vm"), [`${fupV1}:done`]);
  assert.equal(reportedByMachine.get("laptop"), undefined);

  // History 줄 합침도 한쪽이라도 안 읽었으면 read_at === null을 유지하고 기계 이름을 합친다.
  const historyRows = coalesceHistoryNotices(
    [
      {
        ...makeProgNotice(
          "ntc_h1",
          "lophn_updated",
          null,
          "lophn was updated to 0.25.0",
          true,
        ),
        read_at: AT,
        machine: null,
        key: "here:ntc_h1",
        machineName: undefined,
      },
      {
        ...makeProgNotice(
          "ntc_h2",
          "lophn_updated",
          null,
          "lophn was updated to 0.25.0",
          true,
        ),
        read_at: null,
        machine: "mch_vm",
        key: "mch_vm:ntc_h2",
        machineName: "VM",
      },
    ],
    "Desktop",
  );
  assert.equal(historyRows.length, 1);
  assert.equal(historyRows[0]?.machineName, "Desktop, VM");
  assert.equal(historyRows[0]?.read_at, null);
  assert.equal(historyRows[0]?.targets.length, 2);
});

test("already-read NoticePosted events do not inflate waitingStore historyUnread", async () => {
  const source = createFakeSource({ snapshots: [], consents: [] });
  const store = createWaitingStore(createEventClient(source), () => AT, null);
  const stop = store.start();
  try {
    await settle();
    source.emitEvent(
      busEventSchema.parse({
        type: "NoticePosted",
        subject: APP,
        at: AT,
        payload: {
          id: id("ntc", 1),
          source: "program",
          app: APP,
          app_name: "Orders",
          project: null,
          kind: "release_activated",
          key: null,
          title: "Release r2 is live",
          body: "",
          persistent: true,
          action: null,
          created_at: AT,
          read_at: AT,
        },
      }),
    );
    await settle();
    assert.equal(store.get().historyUnread, 0);
  } finally {
    stop();
  }
});

test("EventClient subsumes narrower type subscriptions without sending extra watches", async () => {
  const listeners = new Set<(message: { kind: "ready" | "closed" }) => void>();
  let watches = 0;
  const client = createEventClient({
    subscribe: () => () => {},
    call: () => Promise.resolve({ ok: true, value: {} }),
    watch: () => {
      watches += 1;
      return Promise.resolve();
    },
    onEvent: (fn) => {
      const wrapped = fn as (message: { kind: "ready" | "closed" }) => void;
      listeners.add(wrapped);
      return () => {
        listeners.delete(wrapped);
      };
    },
  });

  const stopWide = client.subscribe(
    { types: ["NoticePosted", "NoticeClosed", "NoticeRead", "StateChanged"] },
    () => {},
  );
  await settle();
  assert.equal(watches, 1);
  for (const fn of listeners) fn({ kind: "ready" });

  let narrowReady = 0;
  const stopNarrow = client.subscribe(
    { types: ["NoticePosted", "NoticeRead"] },
    (msg) => {
      if (msg.kind === "ready") narrowReady += 1;
    },
  );
  await settle();
  // 상위 조건이 이미 확인됐으므로 새 watch round-trip 없이 즉시 ready를 받는다.
  assert.equal(narrowReady, 1);
  assert.equal(watches, 1);

  stopNarrow();
  await settle();
  assert.equal(watches, 1);
  stopWide();
});

test("loadHistoryProgressively renders fast local rows immediately and times out hung remote machines", async () => {
  const localNotice: Notice = {
    id: id("ntc", 71),
    source: "program",
    app: null,
    app_name: null,
    project: null,
    kind: "lophn_updated",
    key: null,
    title: "lophn was updated to 0.24.0",
    body: "",
    persistent: true,
    action: null,
    created_at: "2026-12-10T10:00:00.000Z",
    read_at: "2026-12-10T10:00:00.000Z",
  };
  const localCore = {
    subscribe: () => () => {},
    call: async (req: { resource: string; method: string }) => {
      if (
        req.resource === noticesList.resource &&
        req.method === noticesList.method
      ) {
        return {
          ok: true as const,
          value: {
            notices: [localNotice],
            as_of_seq: "1",
            next_cursor: null,
          },
        };
      }
      return {
        ok: false as const,
        error: { code: "not_found", message: "no" },
      };
    },
  };
  const hungRemoteCore = {
    subscribe: () => () => {},
    call: () => new Promise<never>(() => {}),
  };

  const updates: ProgressiveHistoryUpdate[] = [];
  const stop = loadHistoryProgressively(
    [
      { machine: null, name: undefined, core: localCore },
      { machine: "mch_vps", name: "VPS", core: hungRemoteCore },
    ],
    NO_FILTER,
    (update) => updates.push(update),
    { remoteTimeoutMs: 40 },
  );
  try {
    await settle();
    assert.equal(updates.length, 1);
    assert.equal(updates[0]?.status, "ready");
    assert.equal(updates[0]?.rows.length, 1);
    assert.deepStrictEqual(updates[0]?.syncingMachines, ["VPS"]);
    assert.equal(updates[0]?.done, false);

    await new Promise((resolve) => setTimeout(resolve, 80));
    assert.equal(updates.length, 2);
    assert.equal(updates[1]?.status, "ready");
    assert.equal(updates[1]?.rows.length, 1);
    assert.deepStrictEqual(updates[1]?.syncingMachines, []);
    assert.deepStrictEqual(updates[1]?.failedMachines, ["VPS"]);
    assert.equal(updates[1]?.done, true);
  } finally {
    stop();
  }
});
