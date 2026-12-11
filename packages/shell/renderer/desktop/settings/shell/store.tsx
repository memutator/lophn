// 창마다 하나인 shell 설정. Settings 화면과 workspace 창이 같이 읽고 쓴다. 쓰기는 먼저 화면에 반영하고
// core에 보낸 뒤 거절되면 다시 읽는다. 처음 값과 밖에서 바꾼 값(다른 창, `lophn settings set`, agent)은 연결 ready와
// 설정이 바뀌었다는 event에 다시 읽는다.
import { setLocale } from "@lophn/i18n";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
} from "react";

import { useStateChanged } from "../../connection/core-read.ts";
import {
  DEFAULT_SHELL_PREFS,
  type ShellPrefs,
  type ShellPrefsSource,
} from "./source.ts";

export interface ShellPrefsStore {
  snapshot(): ShellPrefs;
  subscribe(listener: () => void): () => void;
  set<K extends keyof ShellPrefs>(key: K, value: ShellPrefs[K]): void;
  /** core에서 다시 읽는다. */
  reload(): void;
}

export function createShellPrefsStore(
  source: ShellPrefsSource,
  initial: ShellPrefs = DEFAULT_SHELL_PREFS,
): ShellPrefsStore {
  let value = initial;
  const listeners = new Set<() => void>();
  const emit = () => {
    for (const listener of listeners) listener();
  };
  // 쓰기 전에 떠난 읽기가 늦게 와서 새 값을 덮지 않게 한다.
  let generation = 0;
  const reload = () => {
    const at = ++generation;
    void source.read().then((read) => {
      if (!read.ok || at !== generation) return;
      value = read.value;
      emit();
    });
  };
  return {
    snapshot: () => value,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    set(key, next) {
      generation++;
      value = { ...value, [key]: next };
      emit();
      void source.write(key, next).then((result) => {
        if (!result.ok) reload();
      });
    },
    reload,
  };
}

const ShellPrefsContext = createContext<ShellPrefsStore | null>(null);

export function ShellPrefsProvider({
  source,
  initial,
  children,
}: {
  source: ShellPrefsSource;
  initial?: ShellPrefs;
  children: ReactNode;
}) {
  const store = useMemo(
    () => createShellPrefsStore(source, initial),
    [source, initial],
  );
  const prefs = useSyncExternalStore(store.subscribe, store.snapshot);
  // 렌더 직전에 현재 언어를 맞춰 하위 컴포넌트의 `t(...)`가 즉시 새 언어를 읽게 한다.
  const activeLocale = setLocale(prefs.language);
  useEffect(() => {
    document.documentElement.lang = activeLocale;
  }, [activeLocale]);
  useEffect(() => {
    store.reload();
  }, [store]);
  useStateChanged(["settings"], store.reload);
  return (
    <ShellPrefsContext.Provider value={store}>
      {children}
    </ShellPrefsContext.Provider>
  );
}

const noSubscribe = () => () => {};
const defaultSnapshot = () => DEFAULT_SHELL_PREFS;
const noSet: ShellPrefsStore["set"] = () => {};

/** provider가 없으면(gallery, test) 기본값이고 쓰기는 버린다. */
export function useShellPrefs(): {
  prefs: ShellPrefs;
  set: ShellPrefsStore["set"];
} {
  const store = useContext(ShellPrefsContext);
  const prefs = useSyncExternalStore(
    store?.subscribe ?? noSubscribe,
    store?.snapshot ?? defaultSnapshot,
  );
  return { prefs, set: store?.set ?? noSet };
}
