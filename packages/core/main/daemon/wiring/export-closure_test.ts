import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { manualClock, ok, seededRandom } from "../../../../base/mod.ts";
import type { Id } from "../../../../protocol/base/ids.ts";
import type { SettingsExportDeps } from "../../../folder/settings-export.ts";
import { createSettingsExportService } from "../../../folder/settings-export.ts";
import type { AuthenticatedContext } from "../../../../protocol/server/mod.ts";
import { createDependencyReader } from "./export-closure.ts";

const ME = "mch_01hzzzzzzzzzzzzzzzzzzzzzzz" as Id<"mch">;
const OTHER = "mch_01hyyyyyyyyyyyyyyyyyyyyyyy" as Id<"mch">;
const APP = "app_01hzzzzzzzzzzzzzzzzzzzzzzz";

const person: AuthenticatedContext = {
  principal: "user:me",
  actor: "user",
  scope: { operations: [], targets: {} },
  conditions: {},
  credential_ref: "user:test",
};

const AGENT = `---
handle: reviewer
name: Reviewer
runtime: custom
skills:
  - review
  - new-app
  - ghost
  - toobig
deployed_skills:
  - app: ${APP}
    skill: guide
---
Review things.
`;

// 지우면 사람이 고르지 않은 것이 .env 같은 비밀과 함께 가거나, 못 실은 것 하나로 보내기가 막히거나,
// 일부만 적용했는데 안 쓴 항목의 없는 것이 알려지거나, 다른 종류의 같은 이름 항목까지 적용된다.
test("settings export: 같이 싣는 것은 비밀 file 없이 가고, 못 실은 것은 막지 않고 알리며, 적용은 kind:id로 고른 항목만 쓴다", () => {
  const dir = mkdtempSync(join(tmpdir(), "lophn-closure-"));
  const run = async () => {
    const sender = join(dir, "sender");
    const receiver = join(dir, "receiver");
    mkdirSync(join(sender, "agents"), { recursive: true });
    writeFileSync(join(sender, "agents", "reviewer.md"), AGENT);
    const skill = join(sender, "skills", "review");
    mkdirSync(join(skill, ".git"), { recursive: true });
    mkdirSync(join(skill, "node_modules", "x"), { recursive: true });
    writeFileSync(join(skill, "SKILL.md"), "# review\n");
    writeFileSync(join(skill, ".env"), "TOKEN=secret\n");
    writeFileSync(join(skill, ".git", "config"), "[core]\n");
    writeFileSync(join(skill, "node_modules", "x", "i.js"), "x\n");
    writeFileSync(join(skill, "image.bin"), Buffer.from([1, 0, 2]));
    const big = join(sender, "skills", "toobig");
    mkdirSync(big, { recursive: true });
    for (let at = 0; at < 257; at += 1)
      writeFileSync(join(big, `${at}.md`), "x");

    const clock = manualClock(Date.UTC(2026, 10, 30));
    const random = seededRandom(7);
    let counter = 0;
    const reader = createDependencyReader({
      sql: { get: () => undefined, all: () => [] },
      agentDirectory: () => ({
        agents: () => [],
        agent: () => null,
        cardOf: () => null,
      }),
    });
    const followUps: unknown[] = [];
    const service = (
      root: string,
    ): ReturnType<typeof createSettingsExportService> => {
      mkdirSync(join(root, "computers"), { recursive: true });
      const deps: SettingsExportDeps = {
        dataRoot: root,
        computersRoot: join(root, "computers"),
        me: () => ({ id: ME, name: "Desk" }),
        resolveMachine: () =>
          ok({ machine: OTHER, name: "Laptop", self: false }),
        onlineMachines: () => [
          { machine: OTHER, status: "connected", hub: false },
        ],
        holds: async () => false,
        readPermissionRules: () => ({ global: [], projects: {} }),
        applyPermissionRules: async () => ok("applied"),
        dependsOn: reader.dependsOn,
        homeDir: "/home/test",
        platform: "linux",
        appExists: () => false,
        skillFolders: () => [],
        appSkillOf: () => null,
        writeFollowUp: (input) => {
          followUps.push(input);
          return ok("fup_test");
        },
        clock,
        random,
        newBatchId: () =>
          `stg_01hzzzzzzzzzzzzzzzzzzzzzz${(counter += 1).toString().padStart(1, "0")}` as Id<"stg">,
        carryKick: () => {},
        log: () => {},
      };
      return createSettingsExportService(deps);
    };

    const sent = await service(sender).send(person, {
      to: OTHER,
      items: [{ kind: "agent", id: "reviewer" }],
      raw_items: [
        {
          kind: "workflow",
          id: "review",
          title: "review",
          files: [
            {
              rel_path: "workflow.yaml",
              content: "steps: {}\n",
              sha256: createHashHex("steps: {}\n"),
            },
          ],
        },
      ],
    });
    assert.ok(sent.ok, sent.ok ? "" : sent.error.message);
    const outgoing = join(
      sender,
      "staged-settings",
      "outgoing",
      `${sent.value.batch}.json`,
    );
    const batch = JSON.parse(readFileSync(outgoing, "utf8"));
    const skillItem = batch.items.find(
      (item: { kind: string; id: string }) => item.kind === "skill",
    );
    assert.deepEqual(
      skillItem.files.map((file: { rel_path: string }) => file.rel_path),
      ["SKILL.md"],
    );
    const states = Object.fromEntries(
      sent.value.dependencies.map((dep) => [
        `${dep.to.kind}:${dep.to.id}`,
        dep.state,
      ]),
    );
    assert.deepEqual(states, {
      "skill:review": "added",
      "skill:ghost": "not_found",
      "skill:toobig": "not_found",
      [`app:${APP}`]: "other_path",
    });

    // 받는 쪽: batch를 두고 skill 하나만 적용한다.
    mkdirSync(join(receiver, "staged-settings"), { recursive: true });
    copyFileSync(
      outgoing,
      join(receiver, "staged-settings", `${sent.value.batch}.json`),
    );
    const target = service(receiver);
    const first = await target.apply(person, {
      batch: sent.value.batch,
      item_ids: ["skill:review"],
    });
    assert.ok(first.ok);
    assert.deepEqual(
      first.value.applied.map((row) => `${row.kind}:${row.id}`),
      ["skill:review"],
    );
    assert.equal(existsSync(join(receiver, "workflows", "review")), false);
    assert.deepEqual(first.value.missing, []);
    assert.equal(followUps.length, 0);

    const second = await target.apply(person, {
      batch: sent.value.batch,
      item_ids: ["agent:reviewer"],
      confirm_permissions: true,
    });
    assert.ok(second.ok);
    assert.deepEqual(
      second.value.missing.map((to) => `${to.kind}:${to.id}`).sort(),
      [`app:${APP}`, "skill:ghost", "skill:toobig"].sort(),
    );
    assert.equal(second.value.follow_up, "fup_test");
    assert.equal(followUps.length, 1);
    assert.ok(readdirSync(join(receiver, "agents")).includes("reviewer.md"));
  };
  return run().finally(() => rmSync(dir, { recursive: true, force: true }));
});

function createHashHex(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}
