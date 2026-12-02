import type { Theme as Mode, ThemeFile } from "@lophn/ui";
import { useEffect, useRef, useState } from "react";
import { THEME_ENTRY_MAX_BYTES } from "../../../packages/protocol/config/mod.ts";
import {
  previewThemes,
  readPreviewFiles,
  savePreviewFiles,
} from "../mock/appearance.ts";
import styles from "../gallery.module.css";
import type { Area } from "./types.ts";

const THEMES = [
  { id: "warm-light", name: "Warm", mode: "light" },
  { id: "neon", name: "Neon", mode: "dark" },
  { id: "preset:neumorph", name: "Neumorph", mode: "light" },
  { id: "preset:crt", name: "CRT", mode: "dark" },
  { id: "example-mac-glass-light", name: "Mac Glass Light", mode: "light" },
  { id: "example-mac-glass-dark", name: "Mac Glass Dark", mode: "dark" },
] as const;

const SCREENS = [
  ["Conversation", "new-agent-conversation"],
  ["Sticky header", "new-file-conflict-compare"],
  ["Terminal", "project-terminal-other-machine"],
  ["Agent editor", "new-agent-editor-lophn"],
  ["Harness GUI · Status", "harness-gui-status-limits"],
  ["Permissions", "new-agent-permissions"],
  ["Slash menu", "harness-gui-slash-query"],
  ["Mention menu", "new-agent-mention-menu"],
  ["Sidebar · machine badge", "shell-left-sidebar-not-here"],
  ["Tabs · panel toggles", "shell-project"],
  ["Settings", "new-settings-providers"],
] as const;

function frameUrl(screen: string, theme: { id: string; mode: Mode }) {
  const appearance = `mode:${theme.mode},${theme.mode}_theme:${theme.id}`;
  return `?${new URLSearchParams({
    frame: screen,
    theme: theme.mode,
    appearance,
  })}`;
}

function PreviewFrame({ url, label }: { url: string; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(320);
  useEffect(() => {
    const element = box.current;
    if (element === null) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(entry.contentRect.width);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return (
    <div className={styles.matrixPreview} ref={box}>
      <iframe
        src={url}
        aria-label={label}
        style={{ transform: `scale(${width / 1280})` }}
      />
    </div>
  );
}

function ThemeMatrix() {
  const [files, setFiles] = useState(readPreviewFiles);
  const [error, setError] = useState("");
  const [screen, setScreen] = useState<string>(SCREENS[0][1]);
  const screenLabel = SCREENS.find(([, id]) => id === screen)?.[0];
  const [revision, setRevision] = useState(0);
  const ids = new Set(files.map((file) => file.id));
  const custom = previewThemes(files).list.filter((theme) => ids.has(theme.id));
  const themes = [...THEMES, ...custom];
  const loadFiles = async (selection: FileList | null) => {
    if (!selection?.length) return;
    try {
      const next = await Promise.all(
        Array.from(selection, async (file): Promise<ThemeFile> => {
          if (
            !file.name.endsWith(".json") ||
            file.size > THEME_ENTRY_MAX_BYTES
          ) {
            throw new Error(
              `${file.name} must be a theme JSON file under ${THEME_ENTRY_MAX_BYTES / 1024} KiB.`,
            );
          }
          return { id: file.name.slice(0, -5), text: await file.text() };
        }),
      );
      const resolved = previewThemes(next);
      const broken = resolved.broken.filter((item) =>
        next.some((file) => file.id === item.id),
      );
      if (broken.length) {
        throw new Error(
          broken.map(({ id, reason }) => `${id}: ${reason}`).join(", "),
        );
      }
      savePreviewFiles(next);
      setFiles(next);
      setRevision((value) => value + 1);
      setError("");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    }
  };
  return (
    <section>
      <label>
        Load theme JSON{" "}
        <input
          type="file"
          accept=".json"
          multiple
          onChange={(event) => {
            void loadFiles(event.currentTarget.files);
            event.currentTarget.value = "";
          }}
        />
      </label>
      {files.length > 0 && (
        <button
          type="button"
          onClick={() => {
            savePreviewFiles([]);
            setFiles([]);
            setError("");
          }}
        >
          Clear preview
        </button>
      )}
      {error && <p role="alert">{error}</p>}
      <div className={styles.matrixControls}>
        <label>
          Screen{" "}
          <select
            value={screen}
            onChange={(event) => setScreen(event.currentTarget.value)}
          >
            {SCREENS.map(([label, id]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className={styles.themeMatrix}>
        {themes.map((theme) => {
          const url = frameUrl(screen, theme);
          const label = `${screenLabel} · ${theme.name}`;
          return (
            <article key={theme.id} className={styles.matrixCell}>
              <h2>{theme.name}</h2>
              <a href={url} aria-label={`Open ${label}`}>
                Open full size
              </a>
              <PreviewFrame
                key={`${screen}:${revision}`}
                url={url}
                label={label}
              />
            </article>
          );
        })}
      </div>
    </section>
  );
}

export const themeMatrixArea: Area = {
  id: "theme",
  title: "Theme",
  summary: "한 화면을 대표 theme과 직접 만든 theme으로 비교한다.",
  pages: [
    {
      id: "theme-surface-matrix",
      title: "Theme surface matrix",
      description:
        "CSS가 적용된 제품 화면을 비교한다. 만든 theme JSON과 extends에 쓰는 사용자 theme을 함께 열 수 있다.",
      render: () => <ThemeMatrix />,
    },
  ],
};
