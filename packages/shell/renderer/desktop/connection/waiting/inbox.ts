// 한 창의 Inbox. 모든 기계의 대기 목록(`stores.waiting`)을 한 목록으로 합쳐 Inbox overlay·탭·배지가 쓴다.
// 결정은 항목의 기계 core로 가고, 여러 기계에서 합쳐진 program 알림·follow-up 행동은 묶인 모든 기계로 퍼진다.
import { useCallback, useMemo, useRef, useSyncExternalStore } from "react";

import { useMachinesView } from "../../machines/context.tsx";
import { type MachineRef, useMachineHub } from "../../machines/scope.tsx";
import {
  useDismissUnseen,
  useEventClient,
  useSessions,
  useWaiting,
} from "../events/hooks.tsx";
import type { SessionEntry } from "../events/sessions-store.ts";
import type { WaitingState } from "../events/waiting-store.ts";
import { buildInbox, type Inbox, type InboxSource } from "./inbox-model.ts";

export {
  buildInbox,
  type CoalescedHistoryNotice,
  type CoalescedTarget,
  coalesceHistoryNotices,
  decideInboxFollowUp,
  dismissInboxNotice,
  followUpSignature,
  type Inbox,
  type InboxEntry,
  type InboxFollowUp,
  type InboxNotice,
  type InboxSource,
  sourceMachineLabel,
  systemNoticeSignature,
} from "./inbox-model.ts";

// hub가 없는 화면: 범위의 기계 하나.
function useScopeSources(): readonly InboxSource[] {
  const waiting = useWaiting();
  const { sessions } = useSessions();
  const client = useEventClient();
  const dismiss = useDismissUnseen();
  return useMemo(
    () => [
      {
        machine: null,
        name: undefined,
        live: true,
        waiting,
        sessions,
        client,
        core: client.core,
        dismiss,
      },
    ],
    [waiting, sessions, client, dismiss],
  );
}

interface Row {
  readonly machine: MachineRef;
  readonly name: string | undefined;
  readonly selfName?: string | undefined;
  readonly live: boolean;
}

// hub의 기계마다 store를 읽는다. store는 마운트한 동안 돌려야 하므로 구독할 때 같이 시작한다(여러 곳이 시작해도 한 번만 돈다).
// 합친 값은 안의 값이 모두 그대로이면 같은 값이다: 읽는 화면이 구독을 다시 걸지 않게.
function useHubSources(
  hub: ReturnType<typeof useMachineHub>,
): readonly InboxSource[] {
  const view = useMachinesView();
  const selfName = view?.thisComputer?.name;
  const rowKey = JSON.stringify(
    (view?.machines ?? [])
      .filter((one) => one.status !== "removed")
      .map((one) => [one.id, one.name, one.status === "connected"]),
  );
  const hasHub = hub !== null;
  const rows = useMemo(
    (): readonly Row[] =>
      hasHub
        ? [
            { machine: null, name: undefined, selfName, live: true },
            ...(JSON.parse(rowKey) as [string, string, boolean][]).map(
              ([machine, name, live]) => ({ machine, name, live }),
            ),
          ]
        : [],
    [hasHub, rowKey, selfName],
  );
  const datas = useMemo(
    () => (hub === null ? [] : rows.map((row) => hub.get(row.machine))),
    [hub, rows],
  );
  const subscribe = useCallback(
    (listener: () => void) => {
      const stops = datas.flatMap((data) => [
        data.stores.waiting.subscribe(listener),
        data.stores.sessions.subscribe(listener),
        data.stores.start(),
      ]);
      return () => stops.forEach((stop) => stop());
    },
    [datas],
  );
  const cache = useRef<{
    inputs: readonly unknown[];
    value: readonly InboxSource[];
  } | null>(null);
  const getSnapshot = useCallback(() => {
    const inputs = [
      rows,
      ...datas.flatMap((data) => [
        data.stores.waiting.get(),
        data.stores.sessions.get(),
      ]),
    ];
    const last = cache.current;
    if (
      last !== null &&
      last.inputs.length === inputs.length &&
      last.inputs.every((one, at) => one === inputs[at])
    ) {
      return last.value;
    }
    const value = rows.map(
      (row, at): InboxSource => ({
        ...row,
        waiting: inputs[1 + at * 2] as WaitingState,
        sessions: (inputs[2 + at * 2] as { sessions: readonly SessionEntry[] })
          .sessions,
        client: datas[at]!.events,
        core: datas[at]!.core,
        dismiss: datas[at]!.stores.unseen.dismiss,
      }),
    );
    cache.current = { inputs, value };
    return value;
  }, [rows, datas]);
  return useSyncExternalStore(subscribe, getSnapshot);
}

/** 모든 기계의 Inbox. 한 창에 같은 값이다. */
export function useInbox(): Inbox {
  const hub = useMachineHub();
  const scope = useScopeSources();
  const hubbed = useHubSources(hub);
  const sources = hub === null ? scope : hubbed;
  return useMemo(() => buildInbox(sources), [sources]);
}
