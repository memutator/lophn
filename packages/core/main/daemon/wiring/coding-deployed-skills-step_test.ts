import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { harnessDeployedSkillsSchema } from "../../../../protocol/lophn-agent/skill-settings.ts";
import { codingDeployedSkillsStep } from "./coding-deployed-skills-step.ts";

const APP = "app_01hzzzzzzzzzzzzzzzzzzzzzza";
const MACHINE = "mch_01hzzzzzzzzzzzzzzzzzzzzzza";

// 사람이 배포해 둔 앱 skill이 이 판으로 올라온 뒤에도 같은 harness들에 계속 배포된다. 설정에는 다른 값도 있다.
test("옛 {app, skill} 기록은 전에 사본을 받던 harness마다 새 기록이 되고 다른 설정은 그대로다", async () => {
  const root = await mkdtemp(join(tmpdir(), "lophn-coding-deployed-"));
  try {
    await mkdir(`${root}/terminal-agents`);
    await writeFile(
      `${root}/terminal-agents/hooks-opt-out.json`,
      JSON.stringify(["pi"]),
    );
    await writeFile(
      `${root}/settings.json`,
      JSON.stringify({
        "coding-agent.deployed_skills": [
          { app: APP, skill: "guide" },
          { app: APP, skill: "remote-guide", machine: MACHINE },
        ],
        "shell.coding_agents": { favorites: ["claude"] },
      }),
    );
    assert.deepEqual(await codingDeployedSkillsStep.run(root, {} as never), {
      ok: true,
      value: undefined,
    });
    const settings = JSON.parse(
      await readFile(`${root}/settings.json`, "utf8"),
    );
    assert.deepEqual(settings["shell.coding_agents"], {
      favorites: ["claude"],
    });
    const records = harnessDeployedSkillsSchema.parse(
      settings["coding-agent.deployed_skills"],
    );
    const text = (kind: string) =>
      records
        .filter((one) => one.source.kind === kind)
        .map((one) => `${one.harness}/${one.source.skill}`)
        .sort();
    assert.deepEqual(text("app"), [
      "claude/guide",
      "claude/remote-guide",
      "codex/guide",
      "codex/remote-guide",
      "opencode/guide",
      "opencode/remote-guide",
      "pi/guide",
      "pi/remote-guide",
    ]);
    // 다른 컴퓨터 앱의 기록은 그 컴퓨터를 잃지 않는다.
    assert.ok(
      records
        .filter((one) => one.source.skill === "remote-guide")
        .every(
          (one) => one.source.kind === "app" && one.source.machine === MACHINE,
        ),
    );
    // 처음 상태: 바닥 skill과 team skill. 사람이 hook을 지워 둔 harness(pi)는 뺀다.
    assert.deepEqual(text("lophn"), [
      "claude/lophn-agent-protocol",
      "claude/lophn-team",
      "codex/lophn-agent-protocol",
      "codex/lophn-team",
      "opencode/lophn-agent-protocol",
      "opencode/lophn-team",
    ]);
    assert.ok(
      records.every((one) => one.scope === "user" && one.account === "all"),
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
