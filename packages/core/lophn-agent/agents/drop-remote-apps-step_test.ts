import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  createIdSource,
  manualClock,
  seededRandom,
} from "../../../base/mod.ts";
import { parseAgentFile } from "./definition-file.ts";
import { agentDropRemoteAppsStep } from "./drop-remote-apps-step.ts";

const stepDeps = {
  ids: createIdSource({ clock: manualClock(0), random: seededRandom(1) }),
};

// 사람의 data를 잃으면 안 된다: 옛 `remote_apps`만 지우고 `deployed_skills`·다른 칸·본문은 그대로다. 안 지우면 새 schema가 정의 파일을 거절한다.
test("옛 remote_apps만 지우고 deployed_skills·다른 칸·본문은 그대로이며 다시 돌려도 같다", async () => {
  const root = await mkdtemp(join(tmpdir(), "lophn-drop-remote-apps-"));
  try {
    await mkdir(join(root, "agents"));
    const agent = "agt_01hzzzzzzzzzzzzzzzzzzzzzza" as never;
    const path = join(root, "agents", `${agent}.md`);
    await writeFile(
      path,
      `---
handle: reviewer
name: Reviewer
remote_apps:
  - machine: mch_01hzzzzzzzzzzzzzzzzzzzzzza
    app: app_01hzzzzzzzzzzzzzzzzzzzzzza
    name: Notes
    removed: []
deployed_skills:
  - app: app_01hzzzzzzzzzzzzzzzzzzzzzzb
    skill: guide
    machine: mch_01hzzzzzzzzzzzzzzzzzzzzzza
skills_off:
  - triage
---
remote_apps:
  - not a field, this is the body
`,
    );
    const lophn = join(root, "agents", "lophn_home.md");
    await writeFile(
      lophn,
      `---
remote_apps:
  - machine: mch_01hzzzzzzzzzzzzzzzzzzzzzza
    app: app_01hzzzzzzzzzzzzzzzzzzzzzza
    name: Notes
    removed: []
---
`,
    );
    const clean = join(root, "agents", "agt_01hzzzzzzzzzzzzzzzzzzzzzzb.md");
    const kept = "---\nhandle: ok\nname: Ok\n---\nx\n";
    await writeFile(clean, kept);

    assert.ok((await agentDropRemoteAppsStep.run(root, stepDeps)).ok);
    const text = await readFile(path, "utf8");
    const read = parseAgentFile(text, { agent });
    assert.ok(read.ok);
    assert.deepStrictEqual(read.value.deployed_skills, [
      {
        app: "app_01hzzzzzzzzzzzzzzzzzzzzzzb",
        skill: "guide",
        machine: "mch_01hzzzzzzzzzzzzzzzzzzzzzza",
      },
    ]);
    assert.deepStrictEqual(read.value.skills_off, ["triage"]);
    assert.ok(!text.split("---\n")[1].includes("remote_apps:"));
    assert.ok(
      text.endsWith("---\nremote_apps:\n  - not a field, this is the body\n"),
    );
    assert.equal(await readFile(lophn, "utf8"), "");
    assert.equal(await readFile(clean, "utf8"), kept);

    assert.ok((await agentDropRemoteAppsStep.run(root, stepDeps)).ok);
    assert.equal(await readFile(path, "utf8"), text);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
