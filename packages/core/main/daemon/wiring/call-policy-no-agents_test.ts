import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  createIdSource,
  manualClock,
  seededRandom,
} from "../../../../base/mod.ts";
import {
  CALL_POLICY_SETTING_KEY,
  callPolicySchema,
} from "../../../../protocol/lophn-agent/call-policy.ts";
import { callPolicyNoAgentsStep } from "./call-policy-no-agents.ts";

const stepDeps = {
  ids: createIdSource({ clock: manualClock(0), random: seededRandom(1) }),
};

// 옛 `agents` key가 남으면 엄격한 schema가 settings 전체를 거절한다. 다른 규칙과 설정은 그대로여야 한다.
test("the stale agents rules are dropped, other rules and settings stay, run twice", async () => {
  const root = await mkdtemp(join(tmpdir(), "lophn-call-policy-no-agents-"));
  try {
    const path = join(root, "settings.json");
    const rule = {
      from: { kind: "project", id: "prj_01hzzzzzzzzzzzzzzzzzzzzzza" },
      to: { kind: "home" },
      allow: false,
    };
    await writeFile(
      path,
      JSON.stringify({
        [CALL_POLICY_SETTING_KEY]: {
          private: [],
          workspaces: [rule],
          agents: [{ from: "agt_a", to: "agt_b", allow: true }],
        },
        "shell.theme": "dark",
      }),
    );
    for (let round = 0; round < 2; round += 1) {
      assert.equal((await callPolicyNoAgentsStep.run(root, stepDeps)).ok, true);
    }
    const settings = JSON.parse(await readFile(path, "utf8"));
    assert.deepEqual(settings["shell.theme"], "dark");
    assert.deepEqual(
      callPolicySchema.parse(settings[CALL_POLICY_SETTING_KEY]),
      {
        private: [],
        workspaces: [rule],
      },
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
