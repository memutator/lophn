// agy가 답 글에 넣는 `<agent-embed src="file:///…/widget.html">`를 widget 항목으로 바꾼다(agy의 내장 skill `generative_ui`).
// 순수 함수다. 그 agy 대화의 artifact 폴더 안 `.html`만 widget이고, 그 밖 경로의 tag는 글로 둔다.
// 화면은 이 path를 `acp/widget_read`로만 읽고, 그 route도 같은 폴더 규칙(`insideBrain`)을 다시 본다.
import { dirname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";

import {
  AGY_BRAIN_SEGMENTS,
  insideAgyFolder,
  isAgyConversation,
} from "../../protocol/acp/agy-folder.ts";

export type EmbeddedWidget = { path: string; title: string | null };

/** agy가 대화마다 artifact를 쓰는 폴더들의 부모. */
export const brainRoot = (home: string): string =>
  join(home, ...AGY_BRAIN_SEGMENTS);

/** agy가 그 대화의 artifact를 쓰는 폴더. `conversation`은 ACP session id(= agy conversation id)다. 쓸 수 없는 id면 null이다. */
export function brainFolder(home: string, conversation: string): string | null {
  return isAgyConversation(conversation)
    ? join(brainRoot(home), conversation)
    : null;
}

/** 절대 `path`가 `folder`(그 대화의 폴더) 안의 `.html`인가. symlink는 보지 않는다(읽는 쪽이 realpath로 다시 본다). */
export function insideBrain(folder: string, path: string): boolean {
  return (
    insideAgyFolder(dirname(folder), path) &&
    path.startsWith(folder + sep) &&
    path.toLowerCase().endsWith(".html")
  );
}

// agy 파일의 tag는 속성이 src 하나다. 제목 칸은 없다.
const TAG = /<agent-embed\b([^>]*?)\/?>(?:\s*<\/agent-embed>)?/g;
const SRC = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)')/;

/** 글의 `<agent-embed>` 가운데 `folder` 안 `.html`을 widget으로 빼고 글에서 지운다. */
export function takeEmbeds(
  text: string,
  folder: string | null,
): { text: string; widgets: EmbeddedWidget[] } {
  const widgets: EmbeddedWidget[] = [];
  if (folder === null) return { text, widgets };
  const rest = text.replace(TAG, (whole, attrs: string) => {
    const match = SRC.exec(attrs);
    const src = match?.[1] ?? match?.[2];
    if (src === undefined) return whole;
    let path: string;
    try {
      path = fileURLToPath(src);
    } catch {
      return whole;
    }
    if (!insideBrain(folder, path)) return whole;
    if (!widgets.some((one) => one.path === path)) {
      widgets.push({ path, title: null });
    }
    return "";
  });
  return widgets.length === 0
    ? { text, widgets }
    : { text: rest.replace(/\n{3,}/g, "\n\n").trim(), widgets };
}
