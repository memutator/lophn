import type {
  EnvironmentMark,
  ExportEnvironment,
  SettingsExportItem,
} from "../../protocol/folder/settings-export.ts";

// 내보내는 글에서 보낸 컴퓨터 환경에 기대는 줄을 글자 검색으로 찾는다. 글은 고치지 않는다(받는 쪽 agent가 맞춘다).
// 줄 하나에 표시 하나다: home 경로 > 그 밖의 절대 경로 > workflow의 계정 칸. `~/`는 받는 쪽에서도 뜻이 있어 찾지 않는다.

const MARKS_MAX = 200;
const TEXT_MAX = 200;

// `/`로 시작하는 둘 이상 마디의 경로다. 앞이 글자·`:`·`/`·`.`·`~`면 URL이나 상대 경로의 일부라 아니다.
const SEGMENT = String.raw`[^\s/'"\x60<>()\[\]{},;|]+`;
const UNIX_PATH = new RegExp(
  String.raw`(?<![\w:/.~$}-])/${SEGMENT}(?:/${SEGMENT})+`,
);
const WINDOWS_PATH = /(?<![\w])[A-Za-z]:\\/;
const ACCOUNT_LINE = /^\s*(?:-\s+)?(?:credential|harness_account)\s*:\s*\S/;

function whyOf(
  line: string,
  home: string,
  isWorkflowDeclaration: boolean,
): EnvironmentMark["why"] | null {
  if (home !== "" && home !== "/" && line.includes(home)) return "home_path";
  if (UNIX_PATH.test(line) || WINDOWS_PATH.test(line)) return "absolute_path";
  if (isWorkflowDeclaration && ACCOUNT_LINE.test(line)) return "account";
  return null;
}

export function findEnvironmentMarks(
  items: readonly SettingsExportItem[],
  env: { home: string; os: string },
): ExportEnvironment {
  const marks: EnvironmentMark[] = [];
  let truncated = false;
  for (const item of items) {
    for (const file of item.files) {
      const declaration =
        item.kind === "workflow" && file.rel_path === "workflow.yaml";
      const lines = file.content.split("\n");
      for (let at = 0; at < lines.length; at += 1) {
        const why = whyOf(lines[at]!, env.home, declaration);
        if (why === null) continue;
        if (marks.length >= MARKS_MAX) {
          truncated = true;
          return { os: env.os, home: env.home, marks, truncated };
        }
        marks.push({
          item: { kind: item.kind, id: item.id },
          rel_path: file.rel_path,
          line: at + 1,
          text: lines[at]!.trim().slice(0, TEXT_MAX),
          why,
        });
      }
    }
  }
  return { os: env.os, home: env.home, marks, truncated };
}
