// agent 글과 inline code 속 파일 경로(`src/a.ts:12`, `/abs/x.md`, `C:\abs\x.md`)를 파일 탭으로 여는 link로 그린다.
// 터미널 출력의 경로 link와 같은 규칙이다: 대화의 기준 폴더로 절대 경로를 만들고, 그 파일이 디스크에 있을 때만 link다.
import { t } from "@lophn/i18n";
import { Tooltip } from "@lophn/ui/overlay";
import {
  createContext,
  type ReactElement,
  type ReactNode,
  useContext,
  useEffect,
  useState,
} from "react";

import { pathMatches, resolvePath } from "../../terminal/path-links.ts";
import styles from "./chat-markdown.module.css";

export interface ChatPaths {
  /** 글 속 경로를 있는 파일의 절대 경로로 푼다. 없거나 풀 수 없으면 null. */
  resolve(path: string): Promise<string | null>;
  open(path: string, line: number | undefined): void;
}

const ChatPathsContext = createContext<ChatPaths | null>(null);

export const ChatPathsProvider = ChatPathsContext.Provider;

export function useChatPaths(): ChatPaths | null {
  return useContext(ChatPathsContext);
}

/** 대화 하나의 경로 풀이. 같은 경로는 한 번만 디스크에서 본다. 기준 폴더가 없으면 절대 경로만 link가 된다. */
export function createChatPaths(input: {
  readonly cwd: string | null;
  readonly exists: (path: string) => Promise<boolean>;
  readonly open: (path: string, line: number | undefined) => void;
}): ChatPaths {
  const seen = new Map<string, Promise<string | null>>();
  return {
    resolve(path) {
      const absolute = /^(?:[A-Za-z]:)?[\\/]/.test(path)
        ? resolvePath(path, "/")
        : input.cwd === null
          ? null
          : resolvePath(path, input.cwd);
      if (absolute === null) return Promise.resolve(null);
      let found = seen.get(absolute);
      if (found === undefined) {
        found = input
          .exists(absolute)
          .then((yes) => (yes ? absolute : null))
          .catch(() => null);
        seen.set(absolute, found);
      }
      return found;
    },
    open: input.open,
  };
}

/** 글 조각을 경로 link와 글로 나눈다. 경로가 없으면 undefined(기본으로 그린다). inline code는 그 전체가 경로 하나일 때만 link다. */
export function pathPieces(
  text: string,
  paths: ChatPaths,
  code: boolean,
): ReactNode[] | undefined {
  const matches = pathMatches(text);
  if (matches.length === 0) return undefined;
  if (
    code &&
    (matches.length > 1 ||
      matches[0]!.start !== 0 ||
      matches[0]!.end !== text.length)
  ) {
    return undefined;
  }
  const pieces: ReactNode[] = [];
  let at = 0;
  for (const match of matches) {
    pieces.push(
      text.slice(at, match.start),
      <PathLink
        key={match.start}
        paths={paths}
        path={match.path}
        line={match.line}
        label={text.slice(match.start, match.end)}
        code={code}
      />,
    );
    at = match.end;
  }
  pieces.push(text.slice(at));
  return pieces;
}

function PathLink({
  paths,
  path,
  line,
  label,
  code,
}: {
  paths: ChatPaths;
  path: string;
  line: number | undefined;
  label: string;
  code: boolean;
}): ReactElement {
  const [absolute, setAbsolute] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void paths.resolve(path).then((found) => {
      if (live) setAbsolute(found);
    });
    return () => {
      live = false;
    };
  }, [paths, path]);
  if (absolute === null) {
    return code ? (
      <code className={styles.pathCode}>{label}</code>
    ) : (
      <>{label}</>
    );
  }
  return (
    <Tooltip
      content={
        <span className={styles.pathHover}>
          <span className={styles.pathFull}>
            {line === undefined ? absolute : `${absolute}:${line}`}
          </span>
          <span className={styles.pathAction}>
            {t("conversation.label.open-path")}
          </span>
        </span>
      }
    >
      <button
        type="button"
        className={code ? styles.pathLinkCode : styles.pathLink}
        data-path-link={absolute}
        onClick={() => paths.open(absolute, line)}
      >
        {label}
      </button>
    </Tooltip>
  );
}
