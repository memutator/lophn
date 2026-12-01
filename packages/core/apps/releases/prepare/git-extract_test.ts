import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ok } from "../../../../base/mod.ts";
import { CONTACTS_MARK } from "../../../../protocol/projects/lophn-files.ts";
import { extractCommit, type GitRunner } from "./git-extract.ts";

const COMMIT = "a".repeat(40);

// 사람의 변경은 막고 lophn이 만든 file은 막지 않는다. 틀리면 release가 막히거나 사람의 file이 bundle에 나간다.
test("lophn's own files do not block release preparation or enter the bundle, a human's untracked file still blocks", async () => {
  const root = await mkdtemp(join(tmpdir(), "lophn-extract-"));
  try {
    await mkdir(join(root, ".lophn"));
    await writeFile(join(root, ".lophn/contacts.md"), `${CONTACTS_MARK}\nx\n`);
    await mkdir(join(root, ".claude/skills/shared"), { recursive: true });
    await writeFile(join(root, ".claude/skills/shared/.lophn-shared"), "{}");
    await writeFile(join(root, ".claude/skills/shared/SKILL.md"), "skill");
    const tree = [
      "100644 blob 1\tsrc/a.ts",
      // 사람이 연락처 file과 skill 사본을 commit해도 bundle에는 넣지 않는다.
      "100644 blob 2\t.lophn/contacts.md",
      "100644 blob 3\t.claude/skills/shared/.lophn-shared",
      "100644 blob 4\t.claude/skills/shared/SKILL.md",
    ];
    const blobs = new Map([
      ["src/a.ts", "a"],
      [".lophn/contacts.md", `${CONTACTS_MARK}\nx\n`],
      [".claude/skills/shared/.lophn-shared", "{}"],
      [".claude/skills/shared/SKILL.md", "skill"],
    ]);
    let status = [
      "?? .lophn/contacts.md",
      "?? .claude/skills/shared/.lophn-shared",
      "?? .claude/skills/shared/SKILL.md",
    ];
    const git: GitRunner = {
      async run(args) {
        const bytes = (text: string) => new TextEncoder().encode(text);
        if (args.includes("ls-tree")) {
          return ok(bytes(tree.join("\0") + "\0"));
        }
        if (args.includes("status")) {
          return ok(bytes(status.join("\0") + "\0"));
        }
        const blob = args.at(-1)!.slice(COMMIT.length + 1);
        return ok(bytes(blobs.get(blob) ?? ""));
      },
    };
    const input = {
      sourceRoot: root,
      commit: COMMIT,
      boundary: async () => ok(root),
    };

    const clean = await extractCommit(git, input);
    assert.ok(clean.ok);
    assert.deepEqual(
      clean.value.map((file) => file.path),
      ["src/a.ts"],
    );

    status = [...status, "?? notes.txt"];
    const dirty = await extractCommit(git, input);
    assert.ok(!dirty.ok);
    assert.equal(dirty.error.reason, "uncommitted_file");

    // 표시 없는 사람의 `.lophn/contacts.md`는 사람의 file이다.
    status = ["?? .lophn/contacts.md"];
    await writeFile(join(root, ".lophn/contacts.md"), "mine\n");
    const human = await extractCommit(git, input);
    assert.ok(!human.ok);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
