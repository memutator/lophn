import { readdir, readFile, rename, writeFile } from "node:fs/promises";
import { parse, stringify } from "yaml";

const FENCE = "---";
const YAML_OPTIONS = { schema: "core" } as const;
const STRINGIFY_OPTIONS = {
  schema: "core",
  lineWidth: 0,
  aliasDuplicateObjects: false,
} as const;

type Plain = Record<string, unknown>;

// 저장된 agent 정의(`agents/agt_*.md`)의 front matter를 `change`로 고친다. `change`는 고친 칸을 돌려주고 바꿀 것이 없으면 null이다(그 file은 쓰지 않는다).
// 다른 칸, 본문(front matter 아래)은 byte 그대로다. front matter가 없거나 YAML이 아닌 file은 건너뛴다.
export async function rewriteDefinitions(
  root: string,
  change: (fields: Plain) => Plain | null,
): Promise<void> {
  const files = await readdir(`${root}/agents`).catch(() => []);
  for (const file of files) {
    if (!/^agt_.+\.md$/.test(file)) continue;
    const path = `${root}/agents/${file}`;
    const lines = (await readFile(path, "utf8")).split("\n");
    const close = lines.findIndex(
      (line, i) => i > 0 && line.replace(/\r$/, "") === FENCE,
    );
    if (lines[0]?.replace(/\r$/, "") !== FENCE || close === -1) continue;
    let fields: unknown;
    try {
      fields = parse(
        lines
          .slice(1, close)
          .map((line) => line.replace(/\r$/, ""))
          .join("\n"),
        YAML_OPTIONS,
      );
    } catch {
      continue;
    }
    if (
      fields === null ||
      typeof fields !== "object" ||
      Array.isArray(fields)
    ) {
      continue;
    }
    const moved = change(fields as Plain);
    if (moved === null) continue;
    await writeFile(
      `${path}.tmp`,
      `${FENCE}\n${stringify(moved, STRINGIFY_OPTIONS)}${FENCE}\n${lines.slice(close + 1).join("\n")}`,
      "utf8",
    );
    await rename(`${path}.tmp`, path);
  }
}

// `tools`에서 없어진 tool 이름만 뺀다. 사람의 다른 선택은 그대로이고, 다 빠져 빈 목록이 되면 칸을 지운다. 뺄 이름이 없는 file은 쓰지 않으므로 두 번 돌아도 같다.
export async function dropRetiredTools(
  root: string,
  retired: readonly string[],
): Promise<void> {
  await rewriteDefinitions(root, (found) => {
    if (
      !Array.isArray(found.tools) ||
      !found.tools.some((name) => retired.includes(name))
    ) {
      return null;
    }
    const tools = found.tools.filter((name) => !retired.includes(name));
    const { tools: _old, ...rest } = found;
    return tools.length === 0 ? rest : { ...found, tools };
  });
}
