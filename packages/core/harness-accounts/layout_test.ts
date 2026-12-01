import assert from "node:assert/strict";
import {
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  readlink,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import type { HarnessAccountHarness } from "../../protocol/coding-agent/harness-accounts.ts";
import {
  accountFolder,
  codexOAuthBlocked,
  ownership,
  prepareAccountFolder,
  prepareCodexReauth,
  promoteCodexAuth,
  removeAccountFolder,
  syncAccountFolder,
} from "./layout.ts";

const ID = "hac_01";
const NOW = "2026-11-29T00:00:00.000Z";

async function withRoots(
  harness: HarnessAccountHarness,
  run: (roots: {
    home: string;
    data: string;
    defaultFolder: string;
    folder: string;
    input: Parameters<typeof prepareAccountFolder>[0];
  }) => Promise<void>,
): Promise<void> {
  const root = await mkdtemp(join(tmpdir(), "lophn-harness-accounts-"));
  try {
    const home = join(root, "home");
    const data = join(root, "data");
    const defaultFolder = join(
      home,
      harness === "codex" ? ".codex" : ".claude",
    );
    await mkdir(defaultFolder, { recursive: true });
    await mkdir(data);
    const folder = accountFolder(data, harness, ID);
    await run({
      home,
      data,
      defaultFolder,
      folder,
      input: { harness, id: ID, folder, defaultFolder, home, now: NOW },
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

// 폴더 안의 모든 것을 link를 따라가지 않고 적는다. 사람 폴더가 그대로인지 볼 때 쓴다.
async function snapshot(dir: string): Promise<Record<string, string>> {
  const found: Record<string, string> = {};
  async function walk(path: string, name: string): Promise<void> {
    const info = await lstat(path);
    if (info.isSymbolicLink()) found[name] = `link:${await readlink(path)}`;
    else if (info.isDirectory()) {
      found[name] = "dir";
      for (const child of await readdir(path)) {
        await walk(join(path, child), `${name}/${child}`);
      }
    } else found[name] = await readFile(path, "utf8");
  }
  await walk(dir, "");
  return found;
}

const json = async (path: string) =>
  JSON.parse(await readFile(path, "utf8")) as Record<string, unknown>;

test("Claude 계정 폴더를 만들고 맞추고 지워도 사람의 기본 폴더는 그대로이고, 지울 때 link 너머를 지우지 않는다", async () => {
  await withRoots(
    "claude-code",
    async ({ home, defaultFolder, folder, input }) => {
      await mkdir(join(defaultFolder, "projects", "p"), { recursive: true });
      await writeFile(join(defaultFolder, "projects", "p", "a.jsonl"), "talk");
      await mkdir(join(defaultFolder, "skills", "s"), { recursive: true });
      await writeFile(join(defaultFolder, "skills", "s", "SKILL.md"), "skill");
      // lophn이 기본 폴더에 둔 사본(표시가 있다)은 계정이 link하지 않는다: 계정마다 자기 사본을 둔다.
      await mkdir(join(defaultFolder, "skills", "lophn-copy"));
      await writeFile(
        join(defaultFolder, "skills", "lophn-copy", ".lophn-shared"),
        "{}",
      );
      await mkdir(join(defaultFolder, "sessions"));
      await writeFile(join(defaultFolder, "sessions", "1.json"), "{}");
      await mkdir(join(defaultFolder, "plugins"));
      await writeFile(join(defaultFolder, "history.jsonl"), "h\n");
      await writeFile(join(defaultFolder, "CLAUDE.md"), "memory");
      await writeFile(join(defaultFolder, ".credentials.json"), "default");
      await writeFile(join(defaultFolder, "settings.json"), '{"model":"a"}');
      await writeFile(
        join(home, ".claude.json"),
        JSON.stringify({
          theme: "dark",
          oauthAccount: { emailAddress: "me@example.com" },
          projects: { "/w": { allowedTools: ["Bash"], lastCost: 1 } },
        }),
      );
      const before = await snapshot(home);

      assert.deepEqual(await prepareAccountFolder(input), {
        ok: true,
        value: undefined,
      });
      assert.equal(await ownership(folder, "claude-code", ID), "owned");
      assert.equal((await lstat(folder)).mode & 0o777, 0o700);
      assert.equal(
        (await lstat(join(folder, "profile-owner.json"))).mode & 0o777,
        0o600,
      );
      for (const shared of ["projects", "plugins", "history.jsonl"]) {
        assert.ok((await lstat(join(folder, shared))).isSymbolicLink(), shared);
      }
      // `skills`는 진짜 폴더이고 기본 폴더의 skill마다 link가 있다.
      assert.ok((await lstat(join(folder, "skills"))).isDirectory());
      assert.ok((await lstat(join(folder, "skills", "s"))).isSymbolicLink());
      assert.equal(
        await readFile(join(folder, "skills", "s", "SKILL.md"), "utf8"),
        "skill",
      );
      assert.deepEqual(await readdir(join(folder, "skills")), ["s"]);
      // 로그인과 실행 상태는 계정 폴더에 link도 사본도 없다.
      const made = await readdir(folder);
      assert.ok(!made.includes("sessions"));
      assert.ok(!made.includes(".credentials.json"));
      assert.equal(
        await readFile(join(folder, "CLAUDE.md"), "utf8"),
        "@~/.claude/CLAUDE.md\n",
      );
      assert.deepEqual(await json(join(folder, ".claude.json")), {
        theme: "dark",
        projects: { "/w": { allowedTools: ["Bash"] } },
      });

      // 계정으로 도는 CLI가 쓴 것과, 깊은 곳에서 기본 폴더를 가리키는 link.
      await writeFile(join(folder, ".credentials.json"), "account");
      await mkdir(join(folder, "cache"));
      await symlink(
        join(defaultFolder, "skills"),
        join(folder, "cache", "deep"),
      );
      assert.equal((await syncAccountFolder(input)).ok, true);
      assert.deepEqual(await snapshot(home), before);

      assert.deepEqual(
        await removeAccountFolder({ folder, harness: "claude-code", id: ID }),
        { ok: true, value: undefined },
      );
      await assert.rejects(lstat(folder), { code: "ENOENT" });
      await assert.rejects(lstat(`${folder}.settings-sync.json`), {
        code: "ENOENT",
      });
      assert.deepEqual(await snapshot(home), before);
    },
  );
});

test("소유 표시가 없거나 다르거나 경로가 기본 폴더로 새면 쓰지도 지우지도 않는다", async () => {
  await withRoots(
    "claude-code",
    async ({ home, data, defaultFolder, folder, input }) => {
      await mkdir(join(defaultFolder, "projects"));
      await writeFile(join(defaultFolder, "projects", "a.jsonl"), "talk");
      const target = { folder, harness: "claude-code", id: ID } as const;

      // 표시가 없는 폴더.
      await mkdir(folder, { recursive: true });
      await writeFile(join(folder, "keep"), "x");
      assert.equal(await ownership(folder, "claude-code", ID), "untrusted");
      const removed = await removeAccountFolder(target);
      assert.equal(!removed.ok && removed.error.code, "forbidden");
      const synced = await syncAccountFolder(input);
      assert.equal(!synced.ok && synced.error.code, "forbidden");
      assert.deepEqual(await readdir(folder), ["keep"]);

      // 다른 계정의 표시.
      await writeFile(
        join(folder, "profile-owner.json"),
        JSON.stringify({ version: 1, harness: "claude-code", account_id: "x" }),
      );
      assert.equal(await ownership(folder, "claude-code", ID), "untrusted");

      // 계정 폴더 자리가 기본 폴더로 가는 link이고, 그 안에 맞는 표시까지 있다.
      await rm(folder, { recursive: true });
      await writeFile(
        join(defaultFolder, "profile-owner.json"),
        JSON.stringify({ version: 1, harness: "claude-code", account_id: ID }),
      );
      await symlink(defaultFolder, folder);
      const before = await snapshot(home);
      assert.equal(await ownership(folder, "claude-code", ID), "untrusted");
      for (const result of [
        await removeAccountFolder(target),
        await syncAccountFolder(input),
        await prepareAccountFolder(input),
      ]) {
        assert.equal(!result.ok && result.error.code, "forbidden");
      }
      assert.deepEqual(await snapshot(home), before);

      // data root가 기본 폴더 안이면 폴더를 만들기도 전에 거절한다.
      const nested = accountFolder(defaultFolder, "claude-code", ID);
      const overlap = await prepareAccountFolder({ ...input, folder: nested });
      assert.equal(!overlap.ok && overlap.error.code, "forbidden");
      assert.deepEqual(await snapshot(home), before);
      assert.deepEqual(await readdir(data), ["harness-accounts"]);
    },
  );
});

test("settings.json은 기본에서 바뀐 키만 계정에 덮고 계정에서 바꾼 키는 남긴다", async () => {
  await withRoots("claude-code", async ({ defaultFolder, folder, input }) => {
    const source = join(defaultFolder, "settings.json");
    const mine = join(folder, "settings.json");
    await writeFile(
      source,
      JSON.stringify({ model: "a", theme: "dark", env: { KEY: "secret" } }),
    );
    assert.equal((await prepareAccountFolder(input)).ok, true);
    assert.deepEqual(await json(mine), await json(source));

    // 계정 세션에서 `/model`로 바꿨고, 그 뒤 사람이 기본 설정의 다른 키를 고치고 하나를 지웠다.
    await writeFile(
      mine,
      JSON.stringify({ ...(await json(mine)), model: "b", own: 1 }),
    );
    const changed = JSON.stringify({ model: "a", theme: "light", hooks: {} });
    await writeFile(source, changed);
    assert.equal((await syncAccountFolder(input)).ok, true);

    assert.deepEqual(await json(mine), {
      model: "b",
      own: 1,
      theme: "light",
      hooks: {},
    });
    assert.equal(await readFile(source, "utf8"), changed);
    assert.ok((await lstat(mine)).isFile());
    // 형제 file은 계정 폴더 밖에 있고 값이 아니라 hash만 든다.
    const state = await readFile(`${folder}.settings-sync.json`, "utf8");
    assert.ok(!state.includes("secret") && !state.includes("light"));
  });
});

test("Codex 로그인 file은 계정 폴더에만 있고, 다시 로그인은 staging에서 끝난 뒤에만 옛 로그인을 바꾼다", async () => {
  await withRoots("codex", async ({ home, defaultFolder, folder, input }) => {
    await writeFile(join(defaultFolder, "auth.json"), "default-login");
    await writeFile(join(defaultFolder, "config.toml"), 'model = "gpt"\n');
    await mkdir(join(defaultFolder, "sessions"));
    const before = await snapshot(home);

    assert.equal((await prepareAccountFolder(input)).ok, true);
    assert.ok((await lstat(join(folder, "sessions"))).isSymbolicLink());
    assert.ok(!(await readdir(folder)).includes("auth.json"));

    await writeFile(join(folder, "auth.json"), "old-login");
    const staging = await prepareCodexReauth(folder);
    assert.ok(staging.ok);
    assert.deepEqual(await readdir(staging.value), ["config.toml"]);
    assert.ok((await lstat(join(staging.value, "config.toml"))).isFile());
    // 로그인이 끝나기 전에는 옛 로그인이 그대로다.
    assert.equal(
      await readFile(join(folder, "auth.json"), "utf8"),
      "old-login",
    );
    await writeFile(join(staging.value, "auth.json"), "new-login");
    assert.equal((await promoteCodexAuth(folder)).ok, true);
    assert.equal(
      await readFile(join(folder, "auth.json"), "utf8"),
      "new-login",
    );
    assert.equal((await lstat(join(folder, "auth.json"))).mode & 0o777, 0o600);
    await assert.rejects(lstat(staging.value), { code: "ENOENT" });

    // 로그인 file이 link면 멈춘다. 따라가면 사람의 로그인을 덮는다.
    await rm(join(folder, "auth.json"));
    await symlink(join(defaultFolder, "auth.json"), join(folder, "auth.json"));
    const linked = await syncAccountFolder(input);
    assert.equal(!linked.ok && linked.error.code, "forbidden");
    assert.deepEqual(await snapshot(home), before);

    // 기본 config가 API key provider를 고르면 계정을 만들지 않고 흔적도 남기지 않는다.
    await rm(folder, { recursive: true });
    await writeFile(
      join(defaultFolder, "config.toml"),
      'model_provider = "corp"\n[model_providers.corp]\nenv_key = "CORP_KEY"\n',
    );
    assert.equal(await codexOAuthBlocked(defaultFolder), "corp");
    const blocked = await prepareAccountFolder(input);
    assert.equal(!blocked.ok && blocked.error.code, "invalid_input");
    await assert.rejects(lstat(folder), { code: "ENOENT" });
  });
});

test("Codex config.toml은 기본에서 바뀐 키만 받고, 기본에서 trust한 hook은 계정 경로로도 trust하며 기본 file은 그대로다", async () => {
  await withRoots("codex", async ({ home, defaultFolder, folder, input }) => {
    const source = join(defaultFolder, "config.toml");
    const mine = join(folder, "config.toml");
    const trust = (path: string, event: string) =>
      `[hooks.state."${join(path, "hooks.json")}:${event}:0:0"]\ntrusted_hash = "sha256:${event}"\n`;
    await writeFile(join(defaultFolder, "hooks.json"), "{}");
    await writeFile(
      source,
      // TOML 날짜 값도 깨지지 않고 옮겨진다.
      `model = "a"\nnoted = 1979-05-27T07:32:00Z\n${trust(defaultFolder, "stop")}${trust("/elsewhere", "stop")}`,
    );
    assert.equal((await prepareAccountFolder(input)).ok, true);
    const mineKey = (event: string) =>
      `${join(folder, "hooks.json")}:${event}:0:0`;
    const text = await readFile(mine, "utf8");
    assert.ok((await lstat(mine)).isFile());
    assert.ok(text.includes(mineKey("stop")));
    assert.ok(text.includes("noted = 1979-05-27T07:32:00"));

    // 계정 세션이 model을 바꿨고, 그 뒤 기본에서 hook 하나를 더 trust했다.
    await writeFile(mine, text.replace('model = "a"', 'model = "b"'));
    const changed = `model = "a"\nnoted = 1979-05-27T07:32:00Z\n${trust(defaultFolder, "stop")}${trust(defaultFolder, "session_start")}`;
    await writeFile(source, changed);
    const before = await snapshot(home);
    assert.equal((await syncAccountFolder(input)).ok, true);
    const synced = await readFile(mine, "utf8");
    assert.ok(synced.includes('model = "b"'));
    assert.ok(synced.includes(mineKey("session_start")));
    assert.deepEqual(await snapshot(home), before);

    // 이전 배치의 기본 file로 가는 link는 link 너머를 쓰지 않고 계정 file로 바꾼다.
    await rm(mine);
    await symlink(source, mine);
    assert.equal((await syncAccountFolder(input)).ok, true);
    assert.ok((await lstat(mine)).isFile());
    assert.ok((await readFile(mine, "utf8")).includes(mineKey("stop")));
    assert.equal(await readFile(source, "utf8"), changed);
  });
});
