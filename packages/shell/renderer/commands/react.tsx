// command 표의 React 쪽. 등록과 해제의 때만 맡고 판정은 registry·keybinding service가 한다.
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
} from "react";

import {
  bindingLabel,
  chordLabel,
  type KeyOverrides,
} from "../../../protocol/shell/keybindings.ts";

import type { CommandHandler, CommandOptions } from "./registry.ts";
import {
  type CommandPlace,
  type ContributedCommand,
  contributedChords,
  type WindowCommands,
} from "./window.ts";

const CommandsContext = createContext<WindowCommands | null>(null);

export const CommandsProvider = CommandsContext.Provider;

/** 창의 command 표. Desktop 밖(provider 없음)에서는 null이다. */
export function useWindowCommands(): WindowCommands | null {
  return useContext(CommandsContext);
}

/**
 * 화면이 mount되어 있는 동안 command를 올린다. handler는 그릴 때마다 새로 넘겨도 되고 부를 때
 * 가장 최근 것을 쓴다. 올리는 id가 바뀔 때만 다시 등록한다.
 */
export function useCommands(
  handlers: Readonly<Record<string, CommandHandler>>,
  options?: CommandOptions,
): void {
  const commands = useContext(CommandsContext);
  const latest = useRef({ handlers, options });
  latest.current = { handlers, options };
  const ids = Object.keys(handlers).join("\n");
  useEffect(() => {
    if (commands === null || ids === "") return;
    const all = ids
      .split("\n")
      .map((id) =>
        commands.registry.register(
          id,
          (arg) => latest.current.handlers[id]?.(arg),
          { when: () => latest.current.options?.when?.() ?? true },
        ),
      );
    return () => {
      for (const one of all) one.dispose();
    };
  }, [commands, ids]);
}

const NO_OVERRIDES: KeyOverrides = {};
const NO_CONTRIBUTIONS: readonly ContributedCommand[] = [];
const noSubscribe = () => () => {};

/** 지금 기여된 command들. extension을 켜고 끄거나 앱이 생기고 지면 다시 그려진다. */
export function useContributedCommands(): readonly ContributedCommand[] {
  const commands = useContext(CommandsContext);
  return useSyncExternalStore(
    commands?.subscribe ?? noSubscribe,
    () => commands?.contributions() ?? NO_CONTRIBUTIONS,
  );
}

/** 그 자리에 보이는 command. plugin command가 켜지고 꺼지면 다시 그려진다. */
export function useCommandsAt(
  where: CommandPlace,
): readonly ContributedCommand[] {
  const commands = useContext(CommandsContext);
  // 목록은 바뀔 때만 새 배열이라 자리로 거른 배열도 그때만 다시 만든다.
  const all = useContributedCommands();
  // biome-ignore lint/correctness/useExhaustiveDependencies: `all`이 바뀔 때 `contributionsAt`이 다시 읽는다.
  return useMemo(
    () => commands?.contributionsAt(where) ?? NO_CONTRIBUTIONS,
    [commands, all, where],
  );
}

/**
 * binding id의 키 이름을 돌려주는 함수. 사람이 키를 바꾸면 다시 그려진다. 키가 없는 줄과 command 표가 없는
 * 곳(gallery)은 늘 null이다.
 */
export function useKeyLabel(): (bindingId: string) => string | null {
  const commands = useContext(CommandsContext);
  const overrides = useSyncExternalStore(
    commands?.subscribe ?? noSubscribe,
    () => commands?.overrides() ?? NO_OVERRIDES,
  );
  // 기여 목록이 바뀌어도 다시 그려진다(같은 subscribe).
  const contributed = useContributedCommands();
  return useMemo(
    () =>
      commands === null
        ? () => null
        : (id: string) => {
            const table = bindingLabel(id, commands.platform, overrides);
            if (table !== null) return table;
            // 표에 없는 id는 기여된 command다. 키가 실제로 듣는 chord(사람이 바꾼 것, 없으면 기본 key)의 첫 이름이다.
            const command = contributed.find((one) => one.id === id);
            const chord =
              command === undefined
                ? undefined
                : contributedChords(command, commands.platform, overrides)[0];
            return chord === undefined
              ? null
              : chordLabel(chord, commands.platform);
          },
    [commands, overrides, contributed],
  );
}
