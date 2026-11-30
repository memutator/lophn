// 앱 page에 보내는 단축키와 창 command로 돌려보낼 단축키.
import { useMemo } from "react";

import {
  parseChord,
  resolveBindings,
  type Stroke,
} from "../../../protocol/shell/keybindings.ts";
import type { AppKeysPayload } from "../../ipc/app-keys.ts";
import type { KeyEventLike } from "./keybinding-service.ts";
import { useWindowCommands } from "./react.tsx";
import { contributedChords, type WindowCommands } from "./window.ts";

export { appKeyCommand } from "./window.ts";

/** webview element마다 쓰는 key 통로. 창의 command 표를 감싼다. */
export interface AppKeysBridge {
  /** 이 앱 page에 보낼 글. */
  payload(app: string): AppKeysPayload;
  /** page가 넘긴 shell key 글을 창의 service로 돌린다. target은 그 webview element다(context가 거기서 정해진다). */
  run(chord: string, target: Element): void;
  subscribe(listener: () => void): () => void;
}

/** 이 앱의 key 글. 사람이 바꾼 키가 있으면 그것이다. */
function ownKeys(
  commands: WindowCommands,
  app: string,
): Record<string, string[]> {
  const prefix = `app.${app}.`;
  const overrides = commands.overrides();
  const keys: Record<string, string[]> = {};
  for (const command of commands.contributions()) {
    if (command.appPage !== true || !command.id.startsWith(prefix)) continue;
    keys[command.id.slice(prefix.length)] = [
      ...contributedChords(command, commands.platform, overrides),
    ];
  }
  return keys;
}

/**
 * page가 맞으면 삼키고 shell로 넘길 홑 타 글. 표의 줄과 기여 command 가운데 이 앱 context나 전역에서 듣는 것 중 지금 부를 수 있는 것만 든다. 앱 자기 key는 registry에 없어 빠진다.
 */
function forwardChords(
  commands: WindowCommands,
  app: string | undefined,
): string[] {
  const overrides = commands.overrides();
  const entries = [
    ...resolveBindings(commands.platform, overrides).map((binding) => ({
      command: binding.command,
      context: binding.context,
      chords: binding[commands.platform],
    })),
    ...commands.contributions().map((command) => ({
      command: command.id,
      context: command.context,
      chords: contributedChords(command, commands.platform, overrides),
    })),
  ];
  const chords = new Set<string>();
  for (const entry of entries) {
    if (
      (entry.context !== undefined &&
        entry.context !== "global" &&
        entry.context !== `app:${app}`) ||
      !commands.registry.canRun(entry.command)
    ) {
      continue;
    }
    for (const text of entry.chords) {
      if (parseChord(text).strokes.length === 1) chords.add(text);
    }
  }
  return [...chords];
}

/** 넘겨받은 글을 keydown처럼 창의 service에 넘길 event. target이 webview라 context는 그 앱 것이다. */
function eventOf(chord: string, target: Element): KeyEventLike {
  const stroke: Stroke = parseChord(chord).strokes[0]!;
  return {
    key: stroke.letter ?? stroke.code,
    code: stroke.code,
    ctrlKey: stroke.ctrl,
    metaKey: stroke.meta,
    altKey: stroke.alt,
    shiftKey: stroke.shift,
    repeat: false,
    isComposing: false,
    target,
    preventDefault() {},
    stopPropagation() {},
  };
}

export function createAppKeysBridge(commands: WindowCommands): AppKeysBridge {
  return {
    payload: (app) => ({
      keys: ownKeys(commands, app),
      forward: forwardChords(commands, app),
    }),
    run(chord, target) {
      // page가 보낸 글이라도 지금 넘기기로 보낸 것만 돌린다.
      const context = target.getAttribute("data-key-context");
      const app = context?.startsWith("app:") ? context.slice(4) : undefined;
      if (!forwardChords(commands, app).includes(chord)) return;
      commands.keybindings.handle(eventOf(chord, target));
    },
    subscribe: (listener) => commands.subscribe(listener),
  };
}

/** 창의 key 통로. 창이 없으면(gallery, mock) null이다. */
export function useAppKeysBridge(): AppKeysBridge | null {
  const commands = useWindowCommands();
  return useMemo(
    () => (commands === null ? null : createAppKeysBridge(commands)),
    [commands],
  );
}
