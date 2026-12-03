import assert from "node:assert/strict";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  createIdSource,
  manualClock,
  seededRandom,
} from "../../../base/mod.ts";
import { parseAgentFile } from "./definition-file.ts";
import { agentHarnessChoicesStep } from "./harness-choices-step.ts";

test("agentHarnessChoicesStep은 추가 runtime을 독립 Coding Preset으로 분리하고 기본 선택을 승격하며 멱등하다", async () => {
  const root = await mkdtemp(join(tmpdir(), "lophn-harness-choices-step-"));
  try {
    await mkdir(join(root, "agents"));
    const sourceId = "agt_01hzzzzzzzzzzzzzzzzzzzzzza" as const;
    const takenId = "agt_01hzzzzzzzzzzzzzzzzzzzzzzb" as const;
    const plainId = "agt_01hzzzzzzzzzzzzzzzzzzzzzzc" as const;

    const sourcePath = join(root, "agents", `${sourceId}.md`);
    const takenPath = join(root, "agents", `${takenId}.md`);
    const plainPath = join(root, "agents", `${plainId}.md`);

    await writeFile(
      sourcePath,
      [
        "---",
        "handle: coder",
        "name: Coder",
        "workspace:",
        "  kind: project",
        "  id: prj_01h455vb4pex5v6nkc6gd5fd01",
        "runtime: claude-code",
        "description: Handles implementation tasks.",
        "harness_config:",
        "  model: claude-sonnet-4-6",
        "harness_account: hac_01h455vb4pex5v6nkc6gd5fd01",
        "harness_choices:",
        "  fast:",
        "    harness: codex",
        "    config:",
        "      model: gpt-5.2-codex",
        "      options:",
        "        effort: low",
        "  deep:",
        "    harness: claude-code",
        "    config:",
        "      model: claude-opus-4-7",
        "      options:",
        "        effort: max",
        "  taken:",
        "    harness: opencode",
        "default_harness_choice: deep",
        "open: tab",
        "---",
        "Keep notes.",
        "",
      ].join("\n"),
    );
    await writeFile(
      takenPath,
      "---\nhandle: coder-taken\nname: Existing Taken\nruntime: codex\n---\n",
    );
    await writeFile(
      plainPath,
      "---\nhandle: reviewer\nname: Reviewer\n---\nCheck diffs.\n",
    );

    const stepDeps = {
      ids: createIdSource({ clock: manualClock(0), random: seededRandom(7) }),
    };
    assert.ok((await agentHarnessChoicesStep.run(root, stepDeps)).ok);

    // 원본은 default_harness_choice였던 deep 설정으로 승격되고 옛 칸이 제거되며 본문이 보존된다.
    const migratedSource = parseAgentFile(await readFile(sourcePath, "utf8"), {
      agent: sourceId,
    });
    assert.ok(migratedSource.ok);
    assert.equal(migratedSource.value.runtime, "claude-code");
    assert.deepEqual(migratedSource.value.harness_config, {
      model: "claude-opus-4-7",
      options: { effort: "max" },
    });
    assert.equal(migratedSource.value.harness_choices, undefined);
    assert.equal(migratedSource.value.default_harness_choice, undefined);
    assert.equal(migratedSource.value.body, "Keep notes.");

    // 이미 쓰인 coder-taken은 덮어쓰지 않고 coder-fast, coder-deep 두 독립 preset만 새로 생긴다.
    const allFiles = (await readdir(join(root, "agents"))).sort();
    assert.equal(allFiles.length, 5);
    const parsedByHandle = new Map<string, ReturnType<typeof parseAgentFile>>();
    for (const file of allFiles) {
      const id = file.slice(0, -3) as typeof sourceId;
      const parsed = parseAgentFile(
        await readFile(join(root, "agents", file), "utf8"),
        { agent: id },
      );
      assert.ok(parsed.ok, file);
      parsedByHandle.set(parsed.value.handle, parsed);
    }

    const fast = parsedByHandle.get("coder-fast");
    assert.ok(fast?.ok);
    assert.equal(fast.value.name, "Coder (fast)");
    assert.equal(fast.value.runtime, "codex");
    assert.deepEqual(fast.value.harness_config, {
      model: "gpt-5.2-codex",
      options: { effort: "low" },
    });
    assert.deepEqual(fast.value.workspace, {
      kind: "project",
      id: "prj_01h455vb4pex5v6nkc6gd5fd01",
    });
    assert.equal(fast.value.open, "tab");
    assert.equal(fast.value.body, "");

    const existingTaken = parsedByHandle.get("coder-taken");
    assert.ok(existingTaken?.ok);
    assert.equal(existingTaken.value.name, "Existing Taken");
    assert.equal(existingTaken.value.runtime, "codex");

    // 다시 실행해도 파일 목록과 모든 파일 내용이 한 바이트도 바뀌지 않는다.
    const snapshotBefore = new Map<string, string>();
    for (const file of allFiles) {
      snapshotBefore.set(
        file,
        await readFile(join(root, "agents", file), "utf8"),
      );
    }
    assert.ok((await agentHarnessChoicesStep.run(root, stepDeps)).ok);
    const afterFiles = (await readdir(join(root, "agents"))).sort();
    assert.deepEqual(afterFiles, allFiles);
    for (const file of afterFiles) {
      assert.equal(
        await readFile(join(root, "agents", file), "utf8"),
        snapshotBefore.get(file),
      );
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
