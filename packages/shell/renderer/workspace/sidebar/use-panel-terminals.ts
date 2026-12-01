// sidebar가 터미널 coding agent session을 그리는 값. 이 창의 터미널 탭 가운데 coding agent가 도는 것(live)과 core가
// 저장한 session(saved, `terminals/saved_sessions`)을 합친다. 저장한 것 가운데 지금 도는 session은 live 줄 하나로만 남는다.
// live 줄의 제목과 상태 점은 탭 줄과 같은 값이다(부르는 쪽이 `tabs`로 넣는다).
import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";

import {
  type TerminalAgentSession,
  terminalsSavedSessions,
} from "../../../../protocol/coding-agent/terminals.ts";
import { followCoreRead } from "../../desktop/connection/core-read.ts";
import type { SessionDot } from "../../parts/agent-session/activity.ts";
import { harnessLabel } from "../../parts/harnesses/harnesses.ts";
import { useHarnessList } from "../../parts/harnesses/use-harnesses.tsx";
import { useRemembered } from "../../shell/sidebar-memory.tsx";
import type { TerminalDeps } from "../../terminal/deps.ts";
import { isLiveAgent } from "../../terminal/store.ts";
import type { PanelTerminal } from "./panel-types.ts";

/** 이 창의 터미널 탭 하나가 탭 줄에 보이는 이름과 점. */
export interface TerminalTabView {
  readonly key: string;
  readonly title: string;
  readonly dot: SessionDot | null;
}

const NO_SAVED: readonly TerminalAgentSession[] = [];

export function usePanelTerminals(
  deps: TerminalDeps | undefined,
  /** project 또는 Home(`home`). 앱이면 null이고 저장한 session이 없다. */
  project: string | null,
  tabs: readonly TerminalTabView[],
  /** 창 메모리(`savedTerminals`)의 구분 key. 다른 기계의 Home이 이 컴퓨터의 Home과 겹치지 않게 workspaceKey를 준다. */
  cacheKey: string | null = project,
): readonly PanelTerminal[] {
  const store = deps?.store;
  const core = deps?.core ?? null;
  const harnesses = useHarnessList(core?.events ?? null);
  const version = useSyncExternalStore(
    (listener) => store?.subscribe(listener) ?? (() => {}),
    () => store?.version() ?? 0,
  );
  // workspace를 옮기면 창의 마지막 값에서 시작한다. 비면 Recent 수가 0에서 다시 차오른다.
  const [savedAll, setSavedAll] = useRemembered("savedTerminals");
  const memoryKey = project === null ? null : cacheKey;
  const saved =
    (memoryKey === null ? undefined : savedAll.get(memoryKey)) ?? NO_SAVED;
  useEffect(() => {
    if (core === null || project === null || memoryKey === null) return;
    const follow = followCoreRead<{ sessions: TerminalAgentSession[] }>(
      core.events,
      terminalsSavedSessions,
      { project },
      (loaded) => {
        if (loaded.state !== "ready") return;
        const sessions = loaded.value.sessions;
        setSavedAll((all) => new Map(all).set(memoryKey, sessions));
      },
      () => new Date(),
    );
    return () => follow.stop();
  }, [core, project, memoryKey, setSavedAll]);
  // hook은 시각을 알리지 않는다. 저장한 session의 마지막 움직임을 쓰고, 아직 저장 전이면 처음 본 때를 쓴다.
  const firstSeen = useRef(new Map<string, number>());
  return useMemo(() => {
    const savedBySession = new Map(saved.map((item) => [item.session, item]));
    const liveSessions = new Set<string>();
    const live = tabs.flatMap((tab): PanelTerminal[] => {
      const agent = store?.agentOf(tab.key);
      // hook으로 확인한 TUI agent와 GUI handle이 직접 올린 agent(`source: "gui"`)가 current session이다.
      // foreground로만 알아본 것은 탭 icon에만 보인다.
      if (agent === undefined || !isLiveAgent(agent)) return [];
      // live 줄과 Recent 줄은 같은 대화의 기록(`ses_…`) 하나에서 만난다.
      const id = agent.record;
      if (id !== undefined) liveSessions.add(id);
      const seen = firstSeen.current.get(tab.key) ?? Date.now();
      firstSeen.current.set(tab.key, seen);
      const terminalRef = store?.refOf(tab.key);
      return [
        {
          key: tab.key,
          ...(terminalRef === null || terminalRef === undefined
            ? {}
            : { terminalRef }),
          harness: agent.harness,
          label: harnessLabel(harnesses, agent.harness),
          title: tab.title,
          dot: tab.dot,
          ...(agent.waiting_messages === undefined
            ? {}
            : { waiting: agent.waiting_messages }),
          at:
            (id === undefined ? undefined : savedBySession.get(id)?.last_at) ??
            seen,
          live: { tabKey: tab.key },
          saved: null,
        },
      ];
    });
    const rest = saved.flatMap((item): PanelTerminal[] =>
      liveSessions.has(item.session)
        ? []
        : [
            {
              key: item.session,
              harness: item.harness,
              label: harnessLabel(harnesses, item.harness),
              title:
                item.name ??
                item.title ??
                harnessLabel(harnesses, item.harness),
              dot: null,
              at: item.last_at,
              live: null,
              saved: {
                session: item.session,
                folderRef: item.folder_ref,
                externalSession: item.external_session,
                resumable: item.resumable,
                ...(item.name ? { name: item.name } : {}),
              },
            },
          ],
    );
    return [...live, ...rest];
  }, [store, version, saved, tabs, harnesses]);
}
