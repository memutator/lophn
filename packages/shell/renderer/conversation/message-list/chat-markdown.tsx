// agent가 쓴 글 하나를 chat 모양 markdown으로 그린다. artifact path는 button link, link는 shell 창 밖으로,
// image는 불러오지 않고 alt 글의 link로 둔다(agent 답의 image 주소로 대화가 새지 않게 한다).
import type { ReactElement, ReactNode } from "react";
import { IconButton } from "@lophn/ui/primitives";
import { Markdown } from "@lophn/ui/reading";
import { t } from "@lophn/i18n";

import { conversationIcons, workspaceIcons } from "../../icons/mod.ts";
import { runnable, shellInput, useFillShell, useRunCode } from "./run-code.ts";
import styles from "./chat-markdown.module.css";

import { artifactMentions } from "../../../../protocol/projects/artifact.ts";
import { useDesktopParts } from "../desktop-parts.ts";
import type { ArtifactsSlice } from "./artifact-text.tsx";
import { pathPieces, useChatPaths } from "./path-link.tsx";
import {
  ArtifactLink,
  artifactPieces,
  useArtifactReload,
} from "./artifact-text.tsx";

export interface ChatMarkdownProps {
  /** agent가 쓴 markdown 원문. 사람 글은 넘기지 않는다(사람 글은 `ArtifactText`). */
  readonly text: string;
  /** 이 창 workspace(project나 앱)의 artifact 목록. 있으면 글과 inline code 속 path를 link로 그리고 모르는 path를 보면 목록을 다시 읽는다. 없으면 path는 글 그대로다. */
  readonly artifacts?: ArtifactsSlice | undefined;
  /**
   * 아직 자라는 중인 code fence의 내용(openFenceContent). 이 글과 같은 code block은 아직 닫히지
   * 않았으므로 mermaid diagram을 그리지 않고 code로 둔다.
   */
  readonly openFence?: string | null | undefined;
  /** 쓰는 중인 글의 꼬리. 더 오면 다르게 그려질 끝을 숨긴다(Markdown `streaming`). */
  readonly streaming?: boolean | undefined;
}

/** markdown 글 전체(원문)에서 모르는 artifact path를 찾아 목록을 다시 읽는다. code 안 path도 본다. */
export function ChatMarkdown({
  text,
  artifacts,
  openFence,
  streaming,
}: ChatMarkdownProps): ReactElement {
  useArtifactReload(text, artifacts);
  const desktop = useDesktopParts();
  const open = desktop?.linkOpener();
  const run = useRunCode();
  const fillShell = useFillShell();
  const paths = useChatPaths();
  // artifact 경로가 먼저다. 그 밖의 파일 경로는 있는 파일일 때 파일 탭 link가 된다.
  const renderText =
    artifacts === undefined && paths === null
      ? undefined
      : (piece: string, kind: "text" | "code"): ReactNode =>
          artifactText(piece, kind) ??
          (paths === null
            ? undefined
            : pathPieces(piece, paths, kind === "code"));
  const artifactText = (piece: string, kind: "text" | "code"): ReactNode => {
    if (artifacts === undefined) return undefined;
    if (kind === "text") return artifactPieces(piece, artifacts);
    // agent는 path를 backtick에 넣는 일이 많다. inline code 전체가 path이면 그것도 link로 둔다.
    if (artifacts.workspace === null) return undefined;
    const mentions = artifactMentions(
      piece,
      artifacts.workspace,
      artifacts.items.map((item) => item.name),
    );
    const one = mentions[0];
    return mentions.length === 1 &&
      one !== undefined &&
      one.start === 0 &&
      one.end === piece.length ? (
      <ArtifactLink artifacts={artifacts} name={one.name} label={piece} />
    ) : undefined;
  };
  return (
    // display: contents라 layout은 그대로이고, 코드 블록을 줄바꿈하는 규칙만 아래로 건다.
    <div className={styles.chat}>
      <Markdown
        source={text}
        streaming={streaming}
        variant="chat"
        images="link"
        onOpenLink={open === undefined ? undefined : (href) => void open(href)}
        renderText={renderText}
        renderCode={(code, language) =>
          desktop !== null &&
          language?.toLowerCase() === "mermaid" &&
          code !== openFence ? (
            <desktop.Diagram code={code} />
          ) : undefined
        }
        codeAction={(code, language) => {
          // `!` 블록은 터미널 명령이 아니라 shell mode 입력이므로 터미널 실행 단추를 두지 않는다.
          if (shellInput(code))
            return fillShell === null ? undefined : (
              <IconButton
                icon={conversationIcons.shell}
                size="sm"
                label={t("conversation.button.fill-shell")}
                data-fill-shell=""
                onClick={() => fillShell(code.trim())}
              />
            );
          return run !== null && runnable(code, language) ? (
            <IconButton
              icon={workspaceIcons.terminal}
              size="sm"
              label={t("conversation.button.run-in-terminal")}
              onClick={() => run(code)}
            />
          ) : undefined;
        }}
      />
    </div>
  );
}
