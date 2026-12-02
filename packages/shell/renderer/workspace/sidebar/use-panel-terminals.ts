// sidebar가 터미널 coding agent session을 그리는 값. 이 창의 터미널 탭 가운데 coding agent가 도는 것(live)과 core가
// 저장한 session(saved, `terminals/saved_sessions`)을 합친다. 저장한 것 가운데 지금 도는 session은 live 줄 하나로만 남는다.
// 탭은 창에서 열 위치를 고르고, 대화의 제목과 상태는 core 목록에서 온다.
import { useEffect, useMemo, useSyncExternalStore } from "react";

import {
  type TerminalAgentSession,
  terminalsSavedSessions,
} from "../../../../protocol/coding-agent/terminals.ts";
import { followCoreRead } from "../../desktop/connection/core-read.ts";
import { codingDot } from "../../parts/agent-session/coding.ts";
import { harnessLabel } from "../../parts/harnesses/harnesses.ts";
import { useHarnessList } from "../../parts/harnesses/use-harnesses.tsx";
import { useRemembered } from "../../shell/sidebar-memory.tsx";
import type { TerminalDeps } from "../../terminal/deps.ts";
import type { PanelTerminal } from "./panel-types.ts";

const NO_SAVED: readonly TerminalAgentSession[] = [];

export function usePanelTerminals(
  deps: TerminalDeps | undefined,
  /** project 또는 Home(`home`). 앱이면 null이고 저장한 session이 없다. */
  project: string | null,
  tabs: readonly string[],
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
  return useMemo(() => {
    const liveSessions = new Set<string>();
    const live = tabs.flatMap((key): PanelTerminal[] => {
      const agent = store?.agentOf(key);
      const session = store?.codingOf(key);
      if (session === undefined || session.side_chat !== undefined) return [];
      if (session.session !== null) liveSessions.add(session.session);
      return [
        {
          key,
          terminalRef: session.terminal,
          project: session.project,
          harness: session.harness,
          label: session.label,
          title: session.title ?? session.label,
          dot: codingDot({
            state: session.state,
            unseen: agent?.unseen ?? null,
          }),
          ...(agent?.waiting_messages === undefined
            ? {}
            : { waiting: agent.waiting_messages }),
          at: Date.parse(session.last_active_at ?? "") || 0,
          live: { tabKey: key },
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
