// 파일 탭 본문. 탭 key는 파일 경로이고 viewer는 slot `shell.file_viewer`의 등록이다: 내장은 md의 live preview 편집기,
// JSON·YAML·코드 같은 text의 CodeMirror 편집기, 보기만 하는 이미지와 pdf이고, plugin이 같은 확장자에 더할 수 있다.
// 여럿이면 탭 머리에서 사람이 고르고(설정 `shell.file_viewers`가 확장자마다 기억한다) 고르기 전에는 내장이 연다.
// 파일은 shell main이 디스크에서 직접 읽고 쓴다(project 밖 파일도, plugin viewer도 같다).
import { useMemo } from "react";
import { t } from "@lophn/i18n";

import type { SlotRegistration } from "../../../protocol/plugins/mod.ts";
import { useSlot } from "../plugins/slot.tsx";
import { MediaFileView } from "./media-file-view.tsx";
import type { ReadingWidthStore } from "./reading-width.ts";
import type { EditorSessions } from "./sessions.ts";
import { TextFileView } from "./text-file-view.tsx";
import type { InfoTabId } from "./info-panel/info-panel.tsx";
import { ViewerChoiceScope, type ViewerChoiceValue } from "./view-bar.tsx";
import { PluginFileView } from "./viewers/plugin-file-view.tsx";
import {
  type BuiltinViewerName,
  viewerCandidates,
  viewerIdOf,
  viewerKeysOf,
} from "./viewers/registry.ts";
import type { ViewerChoiceStore } from "./viewers/viewer-choice.ts";

/** 탭 tooltip에 쓰는 파일 정보. */
interface DocumentTabMeta {
  readonly fileName: string;
  readonly title: string;
  readonly path: string | null;
  readonly version?: string;
}

/** 파일 탭이 쓰는 통로. 창마다 entry가 만들어 넘긴다. */
export interface EditorDeps {
  /** 창의 편집 session 묶음. 파일 읽기·쓰기·watch 통로(`sessions.files`)를 가진다. */
  readonly sessions: EditorSessions;
  readonly readingWidth: ReadingWidthStore;
}

export interface DocumentViewProps extends EditorDeps {
  /** 파일의 절대 경로. */
  path: string;
  /** 쓰기 허락이 없는 원격 파일이면 읽기 전용으로 연다. */
  readOnly?: boolean;
  /** project에 연결한 폴더 밖의 파일인가. */
  outside?: boolean;
  /** 검색 결과로 열린 줄(1부터). */
  line?: number;
  /** 같은 줄을 다시 열 때 바뀐다. 줄로 다시 scroll한다. */
  lineNonce?: number;
  /** 지우기. 지웠으면 true, 못 지웠으면 false다. 없으면 지우기 항목을 숨긴다. */
  onDelete?: () => Promise<boolean>;
  onMeta?: (meta: DocumentTabMeta) => void;
  /** 처음부터 열어 둘 정보 panel 탭. */
  initialInfo?: InfoTabId;
  /** 저장해 둔 읽던 위치. scroll이 잡힐 때까지 다시 적용한다. */
  initialPosition?: {
    readonly section: string;
    readonly scroll_offset: number;
  };
  /** 읽던 위치. 0은 저장 위치를 적용하기 전에는 올리지 않는다. */
  onReadPosition?: (position: {
    section: string;
    scroll_offset: number;
  }) => void;
  now?: () => number;
  /** 사람이 고른 viewer의 기억(`useViewerChoice`). 없으면 내장이 연다. */
  viewerChoice?: ViewerChoiceStore;
}

function titleOf(registration: SlotRegistration): string {
  return registration.owner.kind === "builtin"
    ? t(`document.label.viewer-${registration.render as BuiltinViewerName}`)
    : (registration.title ?? registration.contribution);
}

export function DocumentView(props: DocumentViewProps) {
  const { path, sessions, viewerChoice } = props;
  const keys = viewerKeysOf(path);
  // 전체 이름과 확장자 두 key의 등록을 모은다(key가 하나뿐이면 같은 것을 두 번 읽어 `Set`이 거른다).
  const named = useSlot("shell.file_viewer", { key: keys[0] });
  const byExtension = useSlot("shell.file_viewer", { key: keys.at(-1) });
  const candidates = viewerCandidates(path, [...named, ...byExtension]);
  // 앞 key의 기억이 먼저다. 기억한 viewer가 후보에 없으면(plugin을 껐다, 던졌다) 다음 key, 그래도 없으면 내장이 열고 기억은 지우지 않는다.
  let chosen = candidates[0];
  let matchedKey: string | null = null;
  for (const key of keys) {
    const found = candidates.find(
      (one) => viewerIdOf(one) === viewerChoice?.chosen[key],
    );
    if (found !== undefined) {
      chosen = found;
      matchedKey = key;
      break;
    }
  }
  const chosenId = chosen === undefined ? "" : viewerIdOf(chosen);
  const infos = candidates.map((one) => ({
    id: viewerIdOf(one),
    title: titleOf(one),
    source: one.owner.kind,
    // 고른 것을 기억하는 key. plugin은 맞은 key이고 내장은 지금 기억이 서 있는 key(없으면 확장자)다.
    key: one.key,
  }));
  // 머리 줄이 값이 바뀔 때마다 다시 그려지므로 내용이 같으면 같은 값을 준다.
  const signature = JSON.stringify([infos, chosenId, matchedKey]);
  const value = useMemo<ViewerChoiceValue | null>(
    () =>
      infos.length < 2
        ? null
        : {
            candidates: infos.map(({ id, title, source }) => ({
              id,
              title,
              source,
            })),
            chosen: chosenId,
            // 탭을 닫을 때처럼 마지막 고침을 보내고, 사람이 남기기를 고르면 바꾸지 않는다.
            onChoose: (id) => {
              if (id === chosenId) return;
              const target = infos.find((one) => one.id === id);
              const key =
                target?.source === "builtin"
                  ? (matchedKey ?? keys.at(-1) ?? path)
                  : (target?.key ?? keys.at(-1) ?? path);
              void sessions.leave(path).then((left) => {
                if (left) viewerChoice?.choose(key, id);
              });
            },
          },
    [signature, sessions, path, viewerChoice],
  );
  const view =
    chosen === undefined || chosen.owner.kind === "builtin" ? (
      chosen?.render === "image" || chosen?.render === "pdf" ? (
        <MediaFileView {...props} />
      ) : (
        <TextFileView {...props} />
      )
    ) : (
      <PluginFileView
        registration={chosen}
        path={path}
        readOnly={props.readOnly ?? false}
        sessions={sessions}
      />
    );
  return <ViewerChoiceScope value={value}>{view}</ViewerChoiceScope>;
}
