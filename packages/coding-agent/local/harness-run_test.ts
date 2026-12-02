import assert from "node:assert/strict";
import {
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import {
  cliLauncher,
  linuxInstallLayout,
} from "../../base/install/linux-install.ts";
import { winCliLauncher } from "../../base/install/win-install.ts";
import { err, ok } from "../../base/mod.ts";
import { hookStdoutRows } from "../../protocol/coding-agent/mod.ts";
import type { HarnessDeployment } from "../../protocol/lophn-agent/skill-settings.ts";
import { HARNESS_COMMANDS } from "./harness.ts";
import { runHarnessInstall, runHarnessSyncSkills } from "./harness-run.ts";
import {
  HOOK_COMMANDS,
  harnessAncestorPid,
  stripTerminalHookFromClaudeEnvFile,
} from "./hook.ts";
import type { LocalContext } from "./types.ts";

const exists = (path: string) =>
  readFile(path).then(
    () => true,
    () => false,
  );

const APP = "app_01hzzzzzzzzzzzzzzzzzzzzzza";
const NOW = "2026-11-12T00:00:00Z";

const lophn = (name: string) => ({
  source: { kind: "lophn" as const, skill: name },
  release: "built-in",
  name,
  skill_md: `---\nname: ${name}\ndescription: d\n---\n`,
  files: [],
});
const appSkill = (name: string) => ({
  source: { kind: "app" as const, app: APP, skill: name },
  release: "rel_1",
  name,
  skill_md: `---\nname: ${name}\ndescription: d\n---\n`,
  files: [],
});
const record = (
  source: HarnessDeployment["source"],
  harness: string,
  over: Partial<HarnessDeployment> = {},
): HarnessDeployment => ({
  source,
  harness,
  scope: "user",
  account: "all",
  ...over,
});
const NO_PLACES = { projects: [], accounts: [], apps: [] };

// 사람 home의 skill 폴더에 쓰는 일이라 지킨다: 사본은 hook을 놓은 harness의 폴더에만 두고, 사람의 같은 이름 폴더는 건드리지 않는다.
test("sync-skills는 hook이 놓인 harness에만 사본을 두고 사람의 같은 이름 폴더는 건드리지 않는다", async () => {
  const home = await mkdtemp(join(tmpdir(), "lophn-skill-"));
  try {
    assert.equal(
      (await runHarnessInstall({ harness: "claude" }, home, NOW)).ok,
      true,
    );
    const mine = join(home, ".claude/skills/lophn-team");
    await mkdir(mine, { recursive: true });
    await writeFile(join(mine, "SKILL.md"), "mine");

    const synced = await runHarnessSyncSkills(
      {
        deployed: [
          record({ kind: "lophn", skill: "lophn-agent-protocol" }, "claude"),
          record({ kind: "lophn", skill: "lophn-team" }, "claude"),
          // cursor는 hook이 없다: 기록이 있어도 폴더를 만들지 않는다.
          record({ kind: "lophn", skill: "lophn-team" }, "cursor"),
        ],
        skills: [lophn("lophn-agent-protocol"), lophn("lophn-team")],
        places: NO_PLACES,
      },
      home,
      NOW,
    );
    assert.equal(synced.ok, true);
    const protocol = join(home, ".claude/skills/lophn-agent-protocol");
    assert.equal(await exists(join(protocol, ".lophn-shared")), true);
    assert.equal(await readFile(join(mine, "SKILL.md"), "utf8"), "mine");
    assert.equal(
      await stat(join(home, ".cursor")).then(
        () => true,
        () => false,
      ),
      false,
    );
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

// 배포하지 않은 skill이 사람의 harness에 복사되면 안 되고, 배포를 거두면 우리가 쓴 사본만 지워진다(같은 이름의 사람 폴더는 남는다).
test("sync-skills는 기록에 적힌 skill만 복사하고 배포를 거두면 표시 있는 사본만 지운다", async () => {
  const home = await mkdtemp(join(tmpdir(), "lophn-skill-deployed-"));
  try {
    assert.equal(
      (await runHarnessInstall({ harness: "claude" }, home, NOW)).ok,
      true,
    );
    const folder = (name: string) => join(home, ".claude/skills", name);
    const skills = [appSkill("export"), appSkill("import")];
    const exportRecord = record(
      { kind: "app", app: APP, skill: "export" },
      "claude",
    );
    const places = { ...NO_PLACES, apps: [{ id: APP, archived: false }] };
    await runHarnessSyncSkills(
      { skills, deployed: [exportRecord], places },
      home,
      NOW,
    );
    assert.equal(await exists(join(folder("export"), "SKILL.md")), true);
    assert.equal(await exists(join(folder("import"), "SKILL.md")), false);

    // 사람이 만든 같은 이름이 아닌 폴더는 지우지 않는다.
    await mkdir(folder("mine"), { recursive: true });
    await writeFile(join(folder("mine"), "SKILL.md"), "mine");
    await runHarnessSyncSkills({ skills, deployed: [], places }, home, NOW);
    assert.equal(await exists(join(folder("export"), "SKILL.md")), false);
    assert.equal(
      await readFile(join(folder("mine"), "SKILL.md"), "utf8"),
      "mine",
    );
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

// 데이터 보존이다(이슈 orphan-sweep-deleted-by-absence). 지움은 기록이 말한 것만이다: 저장한 목록이 없는 새 settings는 아무것도 지우지 않고,
// 기록은 있으나 이 ledger가 모르는 앱(새 ledger)의 사본은 그대로 둔다. 보관한 앱의 사본만 거둔다.
test("sync-skills는 새 settings나 새 ledger에서 사본을 지우지 않는다", async () => {
  const home = await mkdtemp(join(tmpdir(), "lophn-skill-absent-"));
  try {
    assert.equal(
      (await runHarnessInstall({ harness: "claude" }, home, NOW)).ok,
      true,
    );
    const copy = (name: string) => join(home, ".claude/skills", name);
    const wanted = [
      record({ kind: "app", app: APP, skill: "export" }, "claude"),
      record({ kind: "app", app: APP, skill: "import" }, "claude"),
    ];
    const known = { ...NO_PLACES, apps: [{ id: APP, archived: false }] };
    await runHarnessSyncSkills(
      {
        skills: [appSkill("export"), appSkill("import")],
        deployed: wanted,
        places: known,
      },
      home,
      NOW,
    );
    assert.equal(await exists(join(copy("export"), "SKILL.md")), true);

    // 새 ledger: 기록은 그대로인데 앱을 모른다. 내용도 못 읽었다.
    const fresh = await runHarnessSyncSkills(
      { skills: [], deployed: wanted, places: NO_PLACES },
      home,
      NOW,
    );
    assert.equal(fresh.ok, true);
    assert.equal(await exists(join(copy("export"), "SKILL.md")), true);
    assert.equal(await exists(join(copy("import"), "SKILL.md")), true);

    // 앱을 보관하면 기록은 두고 사본은 거둔다.
    await runHarnessSyncSkills(
      {
        skills: [],
        deployed: wanted,
        places: { ...NO_PLACES, apps: [{ id: APP, archived: true }] },
      },
      home,
      NOW,
    );
    assert.equal(await exists(join(copy("export"), "SKILL.md")), false);

    // 저장한 목록이 없는 새 settings는 명령이 아무것도 하지 않는다.
    await runHarnessSyncSkills(
      {
        skills: [appSkill("export")],
        deployed: wanted.slice(0, 1),
        places: known,
      },
      home,
      NOW,
    );
    assert.equal(await exists(join(copy("export"), "SKILL.md")), true);
    const sync = HARNESS_COMMANDS.find(
      (one) => one.name === "harness.sync_skills",
    )!;
    const done = await sync.run(
      {},
      {
        env: { get: () => undefined },
        home,
        cwd: home,
        now: () => NOW,
        stdin: () => Promise.resolve(""),
        core: () =>
          ok({
            read: (route: { method: string }) =>
              Promise.resolve(
                route.method === "list"
                  ? ok({ settings: [{ key: "coding-agent.deployed_skills" }] })
                  : err({ code: "unavailable", message: "must not be read" }),
              ),
          } as never),
      },
    );
    assert.deepEqual(done, { ok: true, value: [] });
    assert.equal(await exists(join(copy("export"), "SKILL.md")), true);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

// project scope는 그 project의 폴더에만, 계정은 그 계정 폴더에만 쓴다. 다른 project나 사람의 기본 폴더에 새지 않는다.
test("sync-skills는 project scope는 그 project 폴더에, 계정은 그 계정 폴더에만 쓴다", async () => {
  const home = await mkdtemp(join(tmpdir(), "lophn-skill-scope-"));
  try {
    assert.equal(
      (await runHarnessInstall({ harness: "claude" }, home, NOW)).ok,
      true,
    );
    const mine = join(home, "work/mine");
    const other = join(home, "work/other");
    const accountA = join(home, "data/harness-accounts/claude/hac_a");
    const accountB = join(home, "data/harness-accounts/claude/hac_b");
    const places = {
      projects: [
        { id: "prj_mine", folders: [mine] },
        { id: "prj_other", folders: [other] },
      ],
      accounts: [
        { id: "hac_a", harness: "claude-code", folder: accountA },
        { id: "hac_b", harness: "claude-code", folder: accountB },
      ],
      apps: [],
    };
    const done = await runHarnessSyncSkills(
      {
        skills: [lophn("lophn-team"), lophn("lophn-agent-protocol")],
        deployed: [
          record({ kind: "lophn", skill: "lophn-team" }, "claude", {
            scope: { project: "prj_mine" },
          }),
          record({ kind: "lophn", skill: "lophn-agent-protocol" }, "claude", {
            account: "hac_a" as never,
          }),
        ],
        places,
      },
      home,
      NOW,
    );
    assert.equal(done.ok, true);
    const at = (dir: string, name: string) =>
      exists(join(dir, name, "SKILL.md"));
    assert.equal(await at(join(mine, ".claude/skills"), "lophn-team"), true);
    assert.equal(await at(join(other, ".claude/skills"), "lophn-team"), false);
    assert.equal(await at(join(home, ".claude/skills"), "lophn-team"), false);
    assert.equal(
      await at(join(accountA, "skills"), "lophn-agent-protocol"),
      true,
    );
    assert.equal(
      await at(join(accountB, "skills"), "lophn-agent-protocol"),
      false,
    );
    assert.equal(
      await at(join(home, ".claude/skills"), "lophn-agent-protocol"),
      false,
    );
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test("`.claude/settings.json`이 symlink면 설치 뒤에도 symlink이고 대상 file에 우리 hook이 들며 mode가 그대로다", async () => {
  const home = await mkdtemp(join(tmpdir(), "lophn-install-"));
  try {
    const target = join(home, "dotfiles/claude-settings.json");
    const link = join(home, ".claude/settings.json");
    await mkdir(join(home, "dotfiles"), { recursive: true });
    await mkdir(join(home, ".claude"), { recursive: true });
    await writeFile(target, JSON.stringify({ theme: "dark" }), {
      mode: 0o600,
    });
    await symlink(target, link);

    const done = await runHarnessInstall(
      { harness: "claude" },
      home,
      "2026-11-12T00:00:00Z",
    );
    assert.equal(done.ok, true);
    assert.equal((await lstat(link)).isSymbolicLink(), true);
    const written = JSON.parse(await readFile(target, "utf8"));
    assert.equal(written.theme, "dark");
    assert.match(JSON.stringify(written.hooks), /lophn hook claude /);
    assert.equal((await stat(target)).mode & 0o777, 0o600);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test("antigravity PreToolUse hook과 launcher는 stdout을 완전히 비우고 Stop·나머지는 JSON을 낸다", async () => {
  const hookCommand = HOOK_COMMANDS[0]!;
  const ctx: LocalContext = {
    env: { get: () => undefined },
    home: "/tmp",
    cwd: "/tmp",
    now: () => "2026-11-25T00:00:00Z",
    stdin: () => Promise.resolve("{}"),
    core: () => err({ code: "unavailable", message: "unused" }),
  };

  const preTool = await hookCommand.run(
    { harness: "antigravity", event: "PreToolUse" },
    ctx,
  );
  assert.deepStrictEqual(preTool, { ok: true, value: undefined });

  const stop = await hookCommand.run(
    { harness: "antigravity", event: "Stop" },
    ctx,
  );
  assert.deepStrictEqual(stop, { ok: true, value: '{"decision":"stop"}' });

  const postTool = await hookCommand.run(
    { harness: "antigravity", event: "PostToolUse" },
    ctx,
  );
  assert.deepStrictEqual(postTool, { ok: true, value: "{}" });

  const rows = hookStdoutRows();
  const sh = cliLauncher(linuxInstallLayout(), rows);
  assert.equal(sh.includes("    antigravity:PreToolUse) ;;"), true);
  assert.equal(sh.includes("antigravity:PreToolUse) printf"), false);
  assert.ok(
    sh.indexOf("antigravity:PreToolUse) ;;") < sh.indexOf("antigravity:*)"),
  );

  const cmd = winCliLauncher(rows);
  assert.equal(
    cmd.includes('if "%~2:%~3"=="antigravity:PreToolUse" exit /b 0'),
    true,
  );
  assert.equal(cmd.includes('antigravity:PreToolUse" (echo'), false);
  assert.ok(
    cmd.indexOf('if "%~2:%~3"=="antigravity:PreToolUse" exit /b 0') <
      cmd.indexOf('if "%~2"=="antigravity"'),
  );
});

test("harnessAncestorPid finds nearest nested harness pid and Claude SessionStart unsets LPN_TERMINAL_HOOK in CLAUDE_ENV_FILE", async () => {
  // claude(100) -> bash(150) -> claude -p(200) -> sh(250) -> lophn hook
  const files: Record<string, string> = {
    "/proc/250/cmdline": "/bin/sh\0-c\0lophn hook\0",
    "/proc/250/stat": "250 (sh) S 200 100 100",
    "/proc/200/cmdline": "claude\0-p\0hi\0",
    "/proc/200/stat": "200 (claude) S 150 100 100",
    "/proc/150/cmdline": "bash\0",
    "/proc/150/stat": "150 (bash) S 100 100 100",
    "/proc/100/cmdline": "claude\0",
    "/proc/100/stat": "100 (claude) S 50 100 100",
  };
  const readProc = (path: string) => {
    const val = files[path];
    if (val === undefined) throw new Error("ENOENT");
    return val;
  };
  assert.equal(harnessAncestorPid(250, readProc), 200);
  assert.equal(harnessAncestorPid(150, readProc), 100);

  const dir = await mkdtemp(join(tmpdir(), "lophn-claude-env-"));
  try {
    const envFile = join(dir, "env.sh");
    await writeFile(envFile, "export FOO=bar", "utf8");
    const env = {
      get: (k: string) => (k === "CLAUDE_ENV_FILE" ? envFile : undefined),
    };
    await stripTerminalHookFromClaudeEnvFile(env);
    await stripTerminalHookFromClaudeEnvFile(env);
    assert.equal(
      await readFile(envFile, "utf8"),
      "export FOO=bar\nunset LPN_TERMINAL_HOOK\n",
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
