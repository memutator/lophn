// 내장 skill 검사. 실행: node tools/check-skills.ts [root] (`--write`는 만든 file을 다시 쓴다)
// 1. 내장 skill의 SKILL.md와 딸린 .md가 skill reader의 읽기 상한 안인지 본다. 넘은 SKILL.md는 발견에서 빠지고
//    딸린 file은 읽히지 않으므로, skill을 늘린 변경이 여기서 멈춘다.
// 2. 코드에서 만드는 skill file(화면 catalog 설명)이 코드와 같은지 본다: 설명의 원본은 catalog 정의 하나이고 skill 폴더의 사본이 어긋나면 안 된다.
import { readdir, readFile, stat, writeFile } from "node:fs/promises";
import process from "node:process";

import { SKILL_BODY_MAX_BYTES } from "../packages/core/lophn-agent/extensions/skills.ts";
import {
  catalogInstructions,
  KIT_CATALOG,
} from "../packages/protocol/a2ui/mod.ts";

const SKILLS = "packages/core/agent-workspaces/skills";
// skill 폴더 안의 file → 그 file의 글을 만드는 코드.
const GENERATED: Record<string, () => string> = {
  "lophn-screens/catalog.md": () => `${catalogInstructions([KIT_CATALOG])}\n`,
};

const write = process.argv.includes("--write");
const root = process.argv.slice(2).find((arg) => !arg.startsWith("--")) ?? ".";
const problems: string[] = [];

for (const [file, make] of Object.entries(GENERATED)) {
  const path = `${root}/${SKILLS}/${file}`;
  const text = make();
  if (write) {
    await writeFile(path, text);
    continue;
  }
  const current = await readFile(path, "utf8").catch(() => null);
  if (current !== text) {
    problems.push(
      `${SKILLS}/${file} is not what the code makes. Run node tools/check-skills.ts --write.`,
    );
  }
}

for (const entry of await readdir(`${root}/${SKILLS}`, {
  withFileTypes: true,
})) {
  if (!entry.isDirectory()) continue;
  const folder = `${SKILLS}/${entry.name}`;
  for (const name of (await readdir(`${root}/${folder}`)).sort()) {
    if (!name.endsWith(".md")) continue;
    const bytes = (await stat(`${root}/${folder}/${name}`)).size;
    if (bytes > SKILL_BODY_MAX_BYTES) {
      problems.push(
        `${folder}/${name}: ${bytes} bytes, over ${SKILL_BODY_MAX_BYTES}. Move parts into bundled .md files.`,
      );
    }
  }
}
if (problems.length > 0) {
  for (const line of problems) console.error(line);
  process.exit(1);
}
console.log("내장 skill 크기 통과");
