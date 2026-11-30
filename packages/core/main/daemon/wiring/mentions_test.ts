import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { err, manualClock, ok } from "../../../../base/mod.ts";
import type { MentionCandidate } from "../../../../protocol/acp/mentions.ts";
import type { AuthenticatedContext } from "../../../../protocol/server/mod.ts";
import { createMentionsSearchHandler } from "./mentions.ts";

const REMOTE_USER: AuthenticatedContext = {
  principal: "device:dev_01000000000000000000000001",
  actor: "user",
  scope: { operations: ["SearchMentions"], targets: {} },
  conditions: {},
  credential_ref: "device:dev_01000000000000000000000001",
};

const SESSION_A = "ses_01000000000000000000000001";
const SESSION_B = "ses_01000000000000000000000002";
const SESSION_HOME = "ses_01000000000000000000000003";
const SESSION_MISSING = "ses_01000000000000000000000004";
const SESSION_UNAVAILABLE = "ses_01000000000000000000000005";

async function writeTree(root: string, files: Record<string, string>) {
  for (const [rel, content] of Object.entries(files)) {
    const abs = join(root, rel);
    await mkdir(join(abs, ".."), { recursive: true });
    await writeFile(abs, content);
  }
}

test("다른 컴퓨터의 창이 물어도 후보는 그 session의 폴더 안 것뿐이다: 폴더 밖을 가리키는 symlink, .gitignore가 뺀 경로, .git 안, 다른 session의 폴더, data root 아래의 폴더는 나오지 않고 결과는 limit을 넘지 않는다", async (t) => {
  const base = await mkdtemp(join(tmpdir(), "lophn-mentions-"));
  t.after(() => rm(base, { recursive: true, force: true }));

  const dataRoot = join(base, "data");
  const outside = join(base, "outside");
  const folderA = join(base, "session-a");
  const folderB = join(base, "session-b");

  await writeTree(dataRoot, {
    "skills/skill-secret.md": "secret\n",
    "plugins/demo/index.js": "secret\n",
  });
  await writeTree(outside, {
    "secret.txt": "outside\n",
  });
  await writeTree(folderA, {
    ".gitignore": "ignored.txt\nbuild/\n",
    "kept.ts": "export const a = 1;\n",
    "extra1.ts": "export const b = 2;\n",
    "extra2.ts": "export const c = 3;\n",
    "sub/inside.ts": "export const d = 4;\n",
    "ignored.txt": "ignored\n",
    "build/out.ts": "built\n",
    ".git/config": "[core]\n",
  });
  await writeTree(folderB, {
    "other-session.ts": "export const other = true;\n",
  });

  // symlink는 Windows에서 개발자 모드나 관리자 권한이 있어야 만들어진다. 없으면 건너뛴다.
  let hasSymlinks = true;
  try {
    await symlink(
      join(outside, "secret.txt"),
      join(folderA, "escape-file.txt"),
    );
    await symlink(outside, join(folderA, "escape-dir"));
    await symlink(join(folderA, "sub"), join(folderA, "link-sub"));
  } catch (thrown) {
    if (process.platform !== "win32") throw thrown;
    hasSymlinks = false;
  }

  const handler = createMentionsSearchHandler({
    codingCwd: () => undefined,
    codingMentionItems: async () => ok({ candidates: [] }),
    sessionFolders(session) {
      if (session === SESSION_A) {
        return ok([
          folderA,
          join(dataRoot, "skills"),
          join(dataRoot, "plugins"),
        ]);
      }
      if (session === SESSION_B) {
        return ok([folderB, join(dataRoot, "skills")]);
      }
      if (session === SESSION_HOME) {
        return ok([join(dataRoot, "skills"), join(dataRoot, "plugins")]);
      }
      if (session === SESSION_UNAVAILABLE) {
        return err({ code: "unavailable", message: "ledger busy" });
      }
      return ok(null);
    },
    workspaceFolders: () => ok(null),
    dataRoot,
    clock: manualClock(Date.UTC(2026, 10, 30)),
  });

  const resA = await handler(REMOTE_USER, {
    session: SESSION_A,
    source: "file",
    query: "",
    limit: 20,
  });
  assert.ok(resA.ok);
  const candidatesA = (resA.value as { candidates: MentionCandidate[] })
    .candidates;
  const namesA = candidatesA.map((c) => c.name);

  assert.deepStrictEqual(namesA.slice().sort(), [
    ".gitignore",
    "extra1.ts",
    "extra2.ts",
    "kept.ts",
    "sub/",
    "sub/inside.ts",
  ]);
  for (const candidate of candidatesA) {
    assert.strictEqual(candidate.uri, pathToFileURL(candidate.id).href);
  }
  if (hasSymlinks) {
    for (const forbidden of [
      "escape-file.txt",
      "escape-dir",
      "escape-dir/",
      "link-sub",
      "link-sub/",
    ]) {
      assert.ok(!namesA.includes(forbidden), `unexpected ${forbidden}`);
    }
  }

  const limited = await handler(REMOTE_USER, {
    session: SESSION_A,
    source: "file",
    query: "",
    limit: 2,
  });
  assert.ok(limited.ok);
  assert.strictEqual(
    (limited.value as { candidates: MentionCandidate[] }).candidates.length,
    2,
  );

  const resB = await handler(REMOTE_USER, {
    session: SESSION_B,
    source: "file",
    query: "",
    limit: 20,
  });
  assert.ok(resB.ok);
  assert.deepStrictEqual(
    (resB.value as { candidates: MentionCandidate[] }).candidates.map(
      (c) => c.name,
    ),
    ["other-session.ts"],
  );

  const resHome = await handler(REMOTE_USER, {
    session: SESSION_HOME,
    source: "file",
    query: "",
    limit: 20,
  });
  assert.ok(resHome.ok);
  assert.deepStrictEqual(
    (resHome.value as { candidates: MentionCandidate[] }).candidates,
    [],
  );

  const missing = await handler(REMOTE_USER, {
    session: SESSION_MISSING,
    source: "file",
    query: "",
    limit: 20,
  });
  assert.ok(!missing.ok);
  assert.strictEqual(missing.error.code, "not_found");

  const unavailable = await handler(REMOTE_USER, {
    session: SESSION_UNAVAILABLE,
    source: "file",
    query: "",
    limit: 20,
  });
  assert.ok(!unavailable.ok);
  assert.strictEqual(unavailable.error.code, "unavailable");
});
