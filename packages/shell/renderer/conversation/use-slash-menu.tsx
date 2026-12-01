// composer 위 `/` 명령 메뉴가 source·키보드와 맞물리는 일.
// 목록·거르기는 source가 계산하고, 여기서는 열고 닫기, 줄 옮기기, 제출한 `/…`의 판정만 한다.
import { type ReactNode, useEffect, useRef, useState } from "react";

import type { AcpCommand } from "../../../protocol/acp/mod.ts";
import type { AgentTabSource } from "./agent-tab-source.ts";
import { slashListOf, slashRows } from "./agent-view-model.ts";
import type { MentionKey } from "./composer/mention-input.tsx";
import { sideChatKind } from "./side-chat.ts";
import {
  type SlashEntryView,
  SlashMenu,
  type SlashMenuState,
} from "./slash-menu/slash-menu.tsx";
import { chooseSlash, parseSlash, slashQuery } from "./slash-rule.ts";

interface SlashMenuInput {
  source: Pick<AgentTabSource, "acp" | "draft">;
  session: string | null;
  /** 첫 읽기의 명령. 메뉴를 열 때 snapshot을 다시 읽어 새로 켠 skill을 반영하므로 그 전까지의 값이다. */
  commands: readonly AcpCommand[];
  /** 작업대의 화면 동작은 core의 명령 목록을 새로 읽어도 함께 선다. */
  localCommands?: readonly AcpCommand[];
  /** 입력칸의 글. */
  text: string;
  agentName: string;
  /** harness id. lophn은 null이다. */
  harness: string | null;
  /** 일하는 중이다. 고른 명령은 다음 turn에 들어간다. */
  working: boolean;
  /** 고른 명령을 실행한다. 입력칸을 비우는 일도 실행하는 쪽이 한다. */
  onRun: (entry: SlashEntryView, argument: string) => void;
  /** Enter로 보낸다. 메뉴가 열린 동안 Enter는 입력칸의 보내기가 아니라 이 메뉴의 것이다. */
  onSend: () => void;
  /** 입력칸을 이 글로 바꾸고 커서를 끝에 둔다. */
  onText: (text: string) => void;
}

interface SlashMenuControl {
  /** composer 위에 놓을 메뉴. 닫혀 있으면 null이다. */
  menu: ReactNode | null;
  /** CodeMirror keymap이 부른다(조합 중에는 부르지 않는다). 처리했으면 true다. */
  onKey: (key: MentionKey) => boolean;
  /** 입력칸이 `/…`일 때 Enter·보내기. */
  submit: () => Promise<void>;
}

export function useSlashMenu(input: SlashMenuInput): SlashMenuControl {
  const { source, session, text, working } = input;
  const query = slashQuery(text);
  // 명령 목록은 snapshot에만 있고 skill이 바뀌어도 갱신이 없다. 메뉴를 열 때마다 다시 읽는다.
  const [fresh, setFresh] = useState<readonly AcpCommand[] | null>(null);
  useEffect(() => {
    setFresh(null);
  }, [session]);
  const catalog = fresh ?? input.commands;
  const local = input.localCommands;
  const commands =
    local === undefined || local.length === 0
      ? catalog
      : [
          ...local,
          ...catalog.filter((command) =>
            local.every((one) => one.name !== command.name),
          ),
        ];
  const opened = query !== null;
  useEffect(() => {
    if (!opened) return;
    let live = true;
    // 새 session 화면은 snapshot이 없어 draft를 다시 읽는다.
    const meta =
      session === null
        ? source.draft?.()
        : source
            .acp(session)
            .then((read) =>
              read.ok && read.value.session !== null
                ? { ok: true as const, value: read.value.session }
                : { ok: false as const },
            );
    void meta?.then((read) => {
      if (live && read.ok) setFresh(read.value.commands);
    });
    return () => {
      live = false;
    };
  }, [source, session, opened]);
  const listed =
    query === null ? null : slashListOf(commands, query, session !== null);
  const [unknown, setUnknown] = useState<SlashMenuState | null>(null);
  const [highlight, setHighlight] = useState(0);
  // Esc로 닫은 글. 글이 바뀌면 다시 열린다.
  const [dismissed, setDismissed] = useState<string | null>(null);
  const latest = useRef(input);
  latest.current = input;

  // 글이 바뀌면 고른 줄과 알림은 처음으로 돌아간다.
  useEffect(() => {
    setHighlight(0);
    setUnknown(null);
  }, [text]);

  // 새 글자의 목록을 읽는 동안에도 앞 목록을 그대로 보인다. 읽은 목록이 올 때까지 닫으면 글자마다 menu가
  // 사라졌다 다시 떠서 밑의 대화가 비친다.
  const open =
    unknown !== null ||
    (query !== null && listed !== null && dismissed !== text);
  const state: SlashMenuState | null =
    unknown ?? (open && listed !== null ? listed : null);
  const rows =
    state === null || state.kind === "unknown" ? [] : slashRows(state);

  const onKey = (key: MentionKey): boolean => {
    if (state === null) return false;
    if (key === "Enter") {
      latest.current.onSend();
      return true;
    }
    if (key === "Escape") {
      setUnknown(null);
      setDismissed(text);
      return true;
    }
    if (rows.length === 0) return false;
    const step = key === "ArrowDown" ? 1 : key === "ArrowUp" ? -1 : 0;
    if (step === 0) return false;
    setHighlight((current) => (current + step + rows.length) % rows.length);
    return true;
  };

  const submit = async () => {
    const { name, spaced, argument } = parseSlash(text)!;
    // 인자를 쓰는 중이면 메뉴가 닫혀 있다. 이름으로 목록을 거르고 판정한다.
    const entries = slashRows(slashListOf(commands, name, session !== null));
    const chosen = chooseSlash(entries, name, spaced, highlight);
    if (chosen === undefined) setUnknown({ kind: "unknown", name });
    else if (spaced || sideChatKind(chosen) === name) {
      latest.current.onRun(chosen, argument.trim());
    } else pick(chosen);
  };

  // 메뉴에서 고른 명령(클릭, 이름만 친 Enter). 인자를 받는 명령은 입력칸을 `/<이름> `로 바꾸고 인자를 기다린다.
  // 다시 Enter를 치면 `submit`이 빈 인자째 실행한다.
  const pick = (entry: SlashEntryView) => {
    if (entry.argumentHint !== null) latest.current.onText(`/${entry.name} `);
    else latest.current.onRun(entry, "");
  };

  const menu =
    state === null ? null : (
      <SlashMenu
        agentName={input.agentName}
        harness={input.harness}
        query={query ?? ""}
        working={working}
        state={state}
        highlightedIndex={highlight}
        onPick={pick}
      />
    );

  return { menu, onKey, submit };
}
