// 기계마다 `coding_agents/list`를 한 번 읽어 두고 `StateChanged plugins`에서 다시 읽는다: 등록이 바뀌는 때는 plugin 목록이 바뀔 때뿐이다.
// 한 event 연결(그 기계의 core)에 store 하나이고 처음 찾을 때 읽기 시작한다. 연결이 사라지면 store도 함께 사라지도록 연결에 weak하게 매단다.
// hook 밖(탭 이름 규칙)도 `harnessListOf`로 같은 값을 읽는다.
import {
  createContext,
  type ReactNode,
  useContext,
  useRef,
  useSyncExternalStore,
} from "react";

import {
  codingAgentsList,
  type HarnessSettingsView,
} from "../../../../protocol/coding-agent/coding-agents.ts";
import { followCoreRead } from "../../desktop/connection/core-read.ts";
import type { EventClient } from "../../desktop/connection/events/client.ts";
import {
  type MachineRef,
  useMachineEventClient,
} from "../../desktop/machines/scope.tsx";
import type { HarnessList } from "./harnesses.ts";

interface HarnessStore {
  snapshot(): HarnessList;
  subscribe(listener: () => void): () => void;
}

const NONE: HarnessStore = {
  snapshot: () => null,
  subscribe: () => () => {},
};

const stores = new WeakMap<EventClient, HarnessStore>();

function storeOf(client: EventClient): HarnessStore {
  const known = stores.get(client);
  if (known !== undefined) return known;
  let value: HarnessList = null;
  const listeners = new Set<() => void>();
  followCoreRead<{ harnesses: HarnessSettingsView[] }>(
    client,
    codingAgentsList,
    {},
    (loaded) => {
      if (loaded.state !== "ready") return;
      value = loaded.value.harnesses;
      for (const listener of [...listeners]) listener();
    },
    () => new Date(),
  );
  const made: HarnessStore = {
    snapshot: () => value,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  stores.set(client, made);
  return made;
}

/** 그 연결의 harness 목록. 연결이 없거나 아직 읽지 못했으면 null이다. hook 밖에서 쓴다. */
export function harnessListOf(client: EventClient | null): HarnessList {
  return client === null ? null : storeOf(client).snapshot();
}

/** 그 연결의 harness 목록을 구독한다. */
export function useHarnessList(client: EventClient | null): HarnessList {
  const store = client === null ? NONE : storeOf(client);
  return useSyncExternalStore(store.subscribe, store.snapshot);
}

/** 기계 여럿의 목록(받은 연결 순서대로). 연결이 바뀌어도 목록이 그대로면 같은 배열이다. */
export function useHarnessLists(
  clients: readonly EventClient[],
): readonly HarnessList[] {
  const stores = clients.map(storeOf);
  const last = useRef<readonly HarnessList[]>([]);
  // 기계 수가 바뀔 수 있어 hook deps로 못 쓴다. 매 render 다시 구독해도 Set 하나를 넣고 빼는 값이다.
  const subscribe = (listener: () => void) => {
    const stops = stores.map((store) => store.subscribe(listener));
    return () => stops.forEach((stop) => stop());
  };
  return useSyncExternalStore(subscribe, () => {
    const next = stores.map((store) => store.snapshot());
    if (
      next.length !== last.current.length ||
      next.some((list, at) => list !== last.current[at])
    ) {
      last.current = next;
    }
    return last.current;
  });
}

// 채팅 화면(AgentView)은 core 없는 feed 연결 위에 서서 지금 범위의 연결로는 목록을 읽지 못한다. 그 화면을 그리는 쪽이 읽어 둔 목록을 내려 준다.
const ListContext = createContext<HarnessList | undefined>(undefined);

export function HarnessListProvider({
  list,
  children,
}: {
  list: HarnessList;
  children: ReactNode;
}) {
  return <ListContext.Provider value={list}>{children}</ListContext.Provider>;
}

/** 그 기계(안 주면 지금 범위)의 harness 목록. */
export function useHarnesses(machine?: MachineRef): HarnessList {
  const given = useContext(ListContext);
  const read = useHarnessList(useMachineEventClient(machine));
  return machine === undefined && given !== undefined ? given : read;
}
