import { readdir, readFile, rename, writeFile } from "node:fs/promises";
import { parse, stringify } from "yaml";

const FENCE = "---";
const YAML_OPTIONS = { schema: "core" } as const;
const STRINGIFY_OPTIONS = {
  schema: "core",
  lineWidth: 0,
  aliasDuplicateObjects: false,
} as const;

// 저장된 agent 정의(`agents/agt_*.md`)의 `tools`에서 없어진 tool 이름만 뺀다. 사람의 다른 선택, 다른 칸, 본문(front matter 아래)은 byte 그대로다.
// 다 빠져 빈 목록이 되면 칸을 지운다. front matter가 없거나 YAML이 아니거나 뺄 이름이 없는 file은 쓰지 않으므로 두 번 돌아도 같다.
export async function dropRetiredTools(
  root: string,
  retired: readonly string[],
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
    const found = fields as Record<string, unknown>;
    if (
      !Array.isArray(found.tools) ||
      !found.tools.some((name) => retired.includes(name))
    ) {
      continue;
    }
    const tools = found.tools.filter((name) => !retired.includes(name));
    const { tools: _old, ...rest } = found;
    const moved = tools.length === 0 ? rest : { ...found, tools };
    await writeFile(
      `${path}.tmp`,
      `${FENCE}\n${stringify(moved, STRINGIFY_OPTIONS)}${FENCE}\n${lines.slice(close + 1).join("\n")}`,
      "utf8",
    );
    await rename(`${path}.tmp`, path);
  }
}
