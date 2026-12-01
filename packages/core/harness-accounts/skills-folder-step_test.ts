import assert from "node:assert/strict";
import {
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { accountSkillsFolderStep } from "./skills-folder-step.ts";

// 사람의 데이터다. 옛 판은 계정 폴더의 skills를 기본 폴더로 통째 link했다. 옮긴 뒤에도 사람이 기본 폴더에 둔 skill은 계정에서 보이고,
// 기본 폴더는 그대로이며(link만 지운다), 소유 표시가 없는 폴더는 건드리지 않는다.
test("계정 폴더 data step 뒤에도 사람이 기본 폴더에 둔 skill이 계정에서 보인다", async () => {
  const base = await mkdtemp(join(tmpdir(), "lophn-skills-folder-"));
  try {
    const defaultSkills = join(base, "home/.claude/skills");
    await mkdir(join(defaultSkills, "mine"), { recursive: true });
    await writeFile(join(defaultSkills, "mine/SKILL.md"), "mine");
    const owned = join(base, "data/harness-accounts/claude/hac_a");
    const stranger = join(base, "data/harness-accounts/claude/hac_b");
    for (const folder of [owned, stranger]) {
      await mkdir(folder, { recursive: true });
      await symlink(defaultSkills, join(folder, "skills"), "dir");
    }
    await writeFile(join(owned, "profile-owner.json"), "{}");

    const done = await accountSkillsFolderStep.run(
      join(base, "data"),
      {} as never,
    );
    assert.equal(done.ok, true);

    assert.equal((await lstat(join(owned, "skills"))).isDirectory(), true);
    assert.equal(
      await readFile(join(owned, "skills/mine/SKILL.md"), "utf8"),
      "mine",
    );
    assert.deepEqual(await readdir(defaultSkills), ["mine"]);
    assert.equal(
      await readFile(join(defaultSkills, "mine/SKILL.md"), "utf8"),
      "mine",
    );
    // 표시가 없는 폴더는 사람의 것일 수 있어 그대로다.
    assert.equal(
      (await lstat(join(stranger, "skills"))).isSymbolicLink(),
      true,
    );
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});
