// 파일 탭의 순수 규칙. 화면은 이 값을 그대로 그린다.
import { parseOutline } from "../../../protocol/projects/outline-markdown.ts";

export type FileKind = "markdown" | "text" | "image" | "pdf" | "html";

/** text 말고 종류가 확장자로 정해지는 file. 내장 viewer 등록(`editor/viewers/registry.ts`)과 `fileKindOf`가 같은 표를 쓴다. */
export const FILE_KIND_EXTENSIONS = {
  markdown: ["md", "markdown"],
  image: ["png", "jpg", "jpeg", "gif", "webp", "svg"],
  pdf: ["pdf"],
  html: ["html", "htm"],
} as const satisfies Record<Exclude<FileKind, "text">, readonly string[]>;

/** 경로의 마지막 이름. */
export function fileNameOf(path: string): string {
  const parts = path.split(/[\\/]/).filter((part) => part !== "");
  return parts.at(-1) ?? path;
}

/** 점 없는 소문자 확장자. 없으면(`Dockerfile`, `.gitignore`) null이다. */
export function extensionOf(path: string): string | null {
  const name = fileNameOf(path);
  const dot = name.lastIndexOf(".");
  return dot <= 0 || dot === name.length - 1
    ? null
    : name.slice(dot + 1).toLowerCase();
}

/** 확장자로 file 종류를 정한다. md가 아니고 이미지·pdf·html도 아니면 text다(html은 artifact 탭이 열고 소스는 text 편집기다). */
export function fileKindOf(path: string): FileKind {
  const extension = extensionOf(path);
  if (extension === null) return "text";
  for (const [kind, extensions] of Object.entries(FILE_KIND_EXTENSIONS)) {
    if ((extensions as readonly string[]).includes(extension)) {
      return kind as FileKind;
    }
  }
  return "text";
}

/** 지침 파일. 없으면 빈 buffer로 열고 첫 저장이 만든다. */
export function isInstructionsFile(path: string): boolean {
  return fileNameOf(path) === "LOPHN.md";
}

/** project에 연결한 폴더 안의 파일인가. */
export function isInsideFolders(
  path: string,
  folders: readonly string[],
): boolean {
  return folders.some((folder) =>
    path.startsWith(folder.endsWith("/") ? folder : `${folder}/`),
  );
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export type CodeLanguage = "json" | "yaml" | null;

export function languageOf(path: string): CodeLanguage {
  if (/\.json$/i.test(path)) return "json";
  if (/\.ya?ml$/i.test(path)) return "yaml";
  return null;
}

/** outline의 절 하나. line은 제목 줄(1부터)이다. */
export interface OutlineSection {
  readonly key: string;
  readonly title: string;
  readonly level: number;
  readonly line: number;
}

/** 화면이 가진 본문에서 목차를 만든다. 편집 중에도 부른다. */
export function outlineOf(text: string): readonly OutlineSection[] {
  const outline = parseOutline("text/markdown", text);
  if (outline.status !== "ready") return [];
  return outline.sections.map((node) => ({
    key: node.key,
    title: node.title,
    level: node.level,
    line: node.subtree_range.start_line,
  }));
}

/** 읽기 위치에 저장하는 section key. 한도를 넘으면 문서 전체로 본다. */
export function sectionKeyOf(
  sections: readonly OutlineSection[],
  currentLine: number,
): string {
  let found: OutlineSection | undefined;
  for (const section of sections) {
    if (section.line <= currentLine) found = section;
    else break;
  }
  const raw = (found ?? sections[0])?.key ?? "document";
  return raw.length >= 1 && raw.length <= 128 ? raw : "document";
}
