// Agent 탭이 core의 현재 기록을 읽어 맞추는 일. ACP snapshot(`AcpState`)을 처음과 다시 붙을 때, `reread`가 설 때만
// 읽고 그 사이는 열린 session의 `AcpUpdated` 갱신을 `reduceAcp`로 접는다. 접은 상태를 줄로 늘어놓는 일은
// `thread-layout.ts`다. 끊기면 마지막 내용과 확인 시각을 둔다.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  type AcpState,
  type AcpUpdate,
  reduceAcp,
} from "../../../protocol/acp/mod.ts";
import { readFirst, useStateChanged } from "../desktop/connection/core-read.ts";
import {
  useAcpUpdates,
  useSessions,
} from "../desktop/connection/events/hooks.tsx";
import type { SessionEntry as KnownSession } from "../desktop/connection/events/sessions-store.ts";
import type {
  AgentFace,
  AgentTabSource,
  SessionEntry,
  SessionStatus,
  ThreadView,
} from "./agent-tab-source.ts";
import { createLayoutCache, layoutOf } from "./thread-layout.ts";

const MODEL_CHANGES = ["models", "providers", "agents"] as const;

type TabConnection = "loading" | "live" | "reconnecting";

/** useSessions의 상태를 목록의 점으로 옮긴다. */
function statusOf(known: KnownSession): SessionStatus {
  return known.state === "waiting"
    ? "waiting"
    : known.state === "running"
      ? "working"
      : known.failed && known.ended === null
        ? "failed"
        : "idle";
}

interface AgentTabList {
  /** undefined는 아직 읽지 않았다. null은 이 agent가 없다. */
  readonly agent: AgentFace | null | undefined;
  readonly sessions: readonly SessionEntry[];
  /** 마지막 읽기가 실패했다. 이전 내용은 그대로 둔다. */
  readonly failed: boolean;
  /** 이름을 바꾸는 등 event가 없는 변경 뒤에 다시 읽는다. */
  readonly refresh: () => Promise<void>;
}

/** 열린 session이 없는 화면(새 대화)이 쓴다. session 목록은 session 상태 store가 바뀔 때 다시 읽는다. */
export function useAgentTabList(source: AgentTabSource): AgentTabList {
  const known = useSessions().sessions;
  const [read, setRead] = useState<{
    agent: AgentFace | null | undefined;
    sessions: readonly SessionEntry[];
    failed: boolean;
  }>({ agent: undefined, sessions: [], failed: false });
  const sequence = useRef(0);
  // agent를 읽은 source. 그 source로 읽기 전의 unavailable은 바쁜 것이라 기다렸다 다시 읽는다(첫 503에 "다시 시도" 화면을 띄우지 않는다).
  const agentLoaded = useRef<AgentTabSource | null>(null);

  const refresh = useCallback(async () => {
    const token = (sequence.current += 1);
    // agent 정보와 지난 session 목록은 같이 읽되, 느린 원격 cli_sessions 응답이 화면 첫 표시를 막지 않게 agent부터 반영한다.
    const agentTask = readFirst(
      () => source.agent(),
      () => token === sequence.current && agentLoaded.current !== source,
    );
    const sessionsTask = source.sessions();
    const agent = await agentTask;
    if (token !== sequence.current) return;
    if (!agent.ok && agent.code === "not_found") {
      setRead({ agent: null, sessions: [], failed: false });
      return;
    }
    if (!agent.ok) {
      setRead((state) => ({ ...state, failed: true }));
      return;
    }
    agentLoaded.current = source;
    setRead((state) => ({
      agent: agent.value,
      sessions: state.sessions,
      failed: false,
    }));
    const sessions = await sessionsTask;
    if (token !== sequence.current) return;
    if (!sessions.ok) {
      setRead((state) => ({ ...state, failed: true }));
      return;
    }
    setRead({ agent: agent.value, sessions: sessions.value, failed: false });
  }, [source]);

  // 이 tab의 agent·자리에서 session이 생기거나 끝나면 목록도 바뀐다. 다른 agent나 자리의 변화에는 다시 읽지 않는다.
  // agent를 알기 전(null)에는 첫 읽기가 맡고, 그 읽기가 끝나 처음 정해진 값은 기준으로만 삼는다.
  const face = read.agent ?? null;
  const membership =
    face === null
      ? null
      : known
          .filter(
            (one) =>
              one.agent === face.agent &&
              (one.workspace?.kind ?? null) === (face.workspace?.kind ?? null),
          )
          // 자동 제목은 첫 말에 붙고 session이 생긴 때에는 아직 없다. turn이 돌기 시작할 때도 다시 읽는다.
          .map(
            (one) => `${one.session}:${one.ended}:${one.state === "running"}`,
          )
          .join();
  const seen = useRef<string | null>(null);
  useEffect(() => {
    seen.current = null;
    void refresh();
  }, [refresh]);
  useEffect(() => {
    if (membership === null) return;
    const before = seen.current;
    seen.current = membership;
    if (before !== null && before !== membership) void refresh();
  }, [refresh, membership]);
  useEffect(() => source.changed?.(() => void refresh()), [source, refresh]);

  const sessions = useMemo(() => {
    const byId = new Map(known.map((one) => [one.session, one]));
    return read.sessions.map((entry) => {
      const one = byId.get(entry.id);
      return one === undefined ? entry : { ...entry, status: statusOf(one) };
    });
  }, [read.sessions, known]);

  return { agent: read.agent, sessions, failed: read.failed, refresh };
}

export interface AgentTabData extends AgentTabList {
  /** null은 아직 읽지 않았다. */
  readonly thread: ThreadView | null;
  readonly connection: TabConnection;
  /** 마지막으로 현재 기록을 확인한 시각. */
  readonly checkedAt: number | null;
  /** 보던 session이 없어졌다. */
  readonly gone: boolean;
  /** 갱신이 알리지 않는 변경(rewind 등) 뒤에 현재 기록을 다시 읽는다. */
  readonly reload: () => Promise<void>;
}

/** 열린 session 하나의 화면 값. snapshot은 처음과 다시 붙을 때, `reread`가 설 때만 읽고 그 사이는 갱신을 접는다. */
export function useAgentTabData(
  source: AgentTabSource,
  session: string,
  now: () => number = Date.now,
): AgentTabData {
  const list = useAgentTabList(source);
  const stream = useAcpUpdates(session);
  const [base, setBase] = useState<{
    session: string;
    state: AcpState;
    mark: number;
  } | null>(null);
  const [checkedAt, setCheckedAt] = useState<number | null>(null);
  const [threadFailed, setThreadFailed] = useState(false);
  const [gone, setGone] = useState(false);
  const sequence = useRef(0);
  // 읽기를 시작한 때 이미 쌓인 갱신은 그 snapshot이 담고 있다.
  const updateCount = useRef(0);
  updateCount.current = stream.count;
  // 접은 결과와 접은 개수를 기억해 새 갱신만 접는다. delta가 초당 여럿 와도 앞 갱신을 다시 접지 않는다.
  const foldedRef = useRef<{
    base: AcpState;
    upTo: number;
    state: AcpState;
  } | null>(null);
  const layoutCache = useRef(createLayoutCache());

  // 이 session의 기록을 한 번이라도 읽었다(session이 바뀌면 다시 처음이다).
  const acpLoaded = useRef<string | null>(null);
  const readAcp = useCallback(async () => {
    const token = (sequence.current += 1);
    // 다시 읽을 때마다 그때까지 쌓인 갱신은 그 snapshot이 담는다.
    let mark = updateCount.current;
    const result = await readFirst(
      () => {
        mark = updateCount.current;
        return source.acp(session);
      },
      () => token === sequence.current && acpLoaded.current !== session,
    );
    if (token !== sequence.current) return;
    if (result.ok) {
      acpLoaded.current = session;
      setBase({ session, state: result.value, mark });
      setCheckedAt(now());
      setThreadFailed(false);
      setGone(false);
    } else if (result.code === "not_found") setGone(true);
    else setThreadFailed(true);
  }, [source, session, now]);

  useEffect(() => {
    void readAcp();
  }, [readAcp]);
  useEffect(() => source.changed?.(() => void readAcp()), [source, readAcp]);
  // Manage models나 Settings에서 쓸 모델·provider·agent 설정이 바뀌면 열린 대화의 model picker도 바로 다시 읽는다.
  // 구독이 처음 붙을 때의 ready는 위 첫 읽기가 맡는다. 같이 부르면 탭을 열 때마다 core가 대화 기록을 두 번 지었다.
  useStateChanged(MODEL_CHANGES, () => {
    if (acpLoaded.current === session) void readAcp();
  });

  // 끊겼다 다시 붙으면 놓친 갱신을 하나씩 다시 보이지 않고 현재 기록으로 맞춘다.
  const previous = useRef(stream.status);
  useEffect(() => {
    if (previous.current === "reconnecting" && stream.status === "live") {
      void readAcp();
    }
    previous.current = stream.status;
  }, [stream.status, readAcp]);

  // 이 session의 조건이 다시 걸려 ready가 또 오면 그 사이 놓친 갱신이 있을 수 있다.
  // 끊김으로 나타나지 않으니 맞춘 횟수가 늘 때마다 현재 기록으로 다시 맞춘다. 처음 맞춤은 위의 첫 읽기가 맡는다.
  const syncedBefore = useRef(stream.synced);
  useEffect(() => {
    if (stream.synced > syncedBefore.current && syncedBefore.current > 0) {
      void readAcp();
    }
    syncedBefore.current = stream.synced;
  }, [stream.synced, readAcp]);

  const folded = useMemo(() => {
    if (base === null || base.session !== session) return null;
    const known = foldedRef.current;
    const fold = (state: AcpState, updates: readonly AcpUpdate[]) =>
      updates.reduce(reduceAcp, state);
    const state =
      known !== null && known.base === base.state
        ? fold(known.state, stream.since(known.upTo))
        : fold(base.state, stream.since(base.mark));
    foldedRef.current = { base: base.state, upTo: stream.count, state };
    return state;
  }, [base, session, stream]);

  // 순번이 빠졌거나 글의 offset이 맞지 않았다. 현재 기록으로 맞춘다. 읽고도 같은 까닭으로 서 있으면 값이 그대로라
  // 다시 읽지 않으므로 읽기를 되풀이하는 고리를 만들지 않는다(글 조각의 어긋남은 `message_recorded`가 맞춘다).
  const reread = folded?.reread === true;
  useEffect(() => {
    if (reread) void readAcp();
  }, [reread, readAcp]);

  // 글만 자라는 동안 items는 그대로다. 줄도 같은 배열로 두어 화면이 줄 전체를 다시 계산하지 않게 한다.
  const lastEntries = useRef<{
    items: AcpState["items"];
    entries: ThreadView["entries"];
  } | null>(null);
  const thread = useMemo<ThreadView | null>(() => {
    if (folded === null) return null;
    const view = layoutOf(folded, layoutCache.current);
    const last = lastEntries.current;
    const entries =
      last !== null && last.items === folded.items
        ? last.entries
        : view.entries;
    lastEntries.current = { items: folded.items, entries };
    return entries === view.entries ? view : { ...view, entries };
  }, [folded]);

  return {
    ...list,
    thread,
    connection: stream.status,
    checkedAt,
    failed: list.failed || threadFailed,
    gone,
    reload: readAcp,
  };
}
