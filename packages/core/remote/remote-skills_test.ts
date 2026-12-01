import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { Id } from "../../protocol/base/ids.ts";
import {
  pruneRemoteSkillCache,
  readCachedRemoteSkills,
  readRemoteAppSkillMeta,
  validateRemoteSkill,
  writeRemoteAppSkillCache,
} from "./remote-skills.ts";

const STUDIO = "mch_01hzzzzzzzzzzzzzzzzzzzzzza" as Id<"mch">;
const OTHER_MACHINE = "mch_01hzzzzzzzzzzzzzzzzzzzzzzb" as Id<"mch">;
const APP = "app_01hzzzzzzzzzzzzzzzzzzzzzza" as Id<"app">;
const REL = "rel_01hzzzzzzzzzzzzzzzzzzzzzza" as Id<"rel">;

const goodSkill = {
  app: APP,
  slug: "notes",
  release: REL,
  name: "notes-guide",
  description: "How to take notes",
  skill_md:
    "---\nname: notes-guide\ndescription: How to take notes\n---\nUse `lophn notes add`.\n",
  files: [{ name: "examples.md", text: "# Examples\n" }],
};

// 경계: 다른 컴퓨터에서 받은 skill 사본은 경로 탈출·비-markdown·과도한 크기를 거절하고, 배포가 남은 캐시만 유지한다.
test("원격 skill 사본은 검증을 통과한 것만 캐시되고, 읽히며, 배포가 빠지면 정리된다", async () => {
  const root = await mkdtemp(join(tmpdir(), "lophn-remote-skills-"));
  try {
    // 경로 탈출 skill 이름은 거절되고, 경로 탈출·비-markdown 보조 파일은 걸러진다.
    assert.equal(
      validateRemoteSkill({ ...goodSkill, name: "../escape" }),
      null,
    );
    assert.deepStrictEqual(
      validateRemoteSkill({
        ...goodSkill,
        files: [{ name: "../secret.md", text: "x" }],
      })?.files,
      [],
    );
    assert.deepStrictEqual(
      validateRemoteSkill({
        ...goodSkill,
        files: [{ name: "script.sh", text: "echo hi" }],
      })?.files,
      [],
    );
    assert.ok(validateRemoteSkill(goodSkill) !== null);

    await writeRemoteAppSkillCache(root, {
      machine: STUDIO,
      machineName: "Studio",
      app: APP,
      skills: [goodSkill],
      now: "2026-10-16T00:00:00.000Z",
    });
    await writeRemoteAppSkillCache(root, {
      machine: OTHER_MACHINE,
      machineName: "Work",
      app: APP,
      skills: [goodSkill],
      now: "2026-10-16T00:00:00.000Z",
    });

    const meta = await readRemoteAppSkillMeta(root, STUDIO, APP);
    assert.ok(meta !== null);
    assert.equal(meta.slug, "notes");
    assert.equal(meta.machine_name, "Studio");
    assert.deepStrictEqual(meta.skills, ["notes-guide"]);

    const cached = await readCachedRemoteSkills(
      root,
      [{ machine: STUDIO, app: APP }],
      (machine) => (machine === STUDIO ? "Studio Live" : undefined),
    );
    assert.equal(cached.length, 1);
    assert.equal(cached[0].machine, STUDIO);
    assert.equal(cached[0].machine_name, "Studio Live");
    assert.equal(cached[0].name, "notes-guide");
    assert.deepStrictEqual(cached[0].files, [
      { name: "examples.md", text: "# Examples\n" },
    ]);

    // 배포가 남은 STUDIO/APP만 유지하고 OTHER_MACHINE/APP은 정리한다.
    await pruneRemoteSkillCache(root, [
      { machine: STUDIO, app: APP, skill: "notes-guide" },
    ]);
    assert.ok((await readRemoteAppSkillMeta(root, STUDIO, APP)) !== null);
    assert.equal(await readRemoteAppSkillMeta(root, OTHER_MACHINE, APP), null);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
