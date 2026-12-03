import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { parse } from "yaml";
import {
  compileYamlStepsToFlowCode,
  workflowYamlToFlowStep,
} from "./compile-yaml.ts";

const PRJ = "prj_01hzzzzzzzzzzzzzzzzzzzzzza";

test("compileYamlStepsToFlowCode compiles deterministic sequential, parallel join, and human steps and rejects dynamic branches or cycles", () => {
  const dagYaml = `
inputs:
  target_project:
    type: project
    required: true
participants:
  coder:
    agent: claude-code
    worktree: new
    harness_account: hac_work
  reviewer:
    agent: lophn
    open: background
    credential: crd_main
  you:
    kind: human
steps:
  fanout:
    by: coder
    prompt: Draft implementation
    parallel: true
    next: [lint, audit]
  lint:
    by: coder
    prompt: Run lint checks
    next: [gate]
  audit:
    by: reviewer
    prompt: Check security boundaries
    next: [gate]
  gate:
    by: you
    with: reviewer
    prompt: Approve release
    needs: [lint, audit]
    join: all
    next: [end]
`;
  const compiled = compileYamlStepsToFlowCode(dagYaml);
  assert.equal(compiled.ok, true);
  assert.match(
    compiled.value,
    /import \{ agent, human, input, inputs, report, step \} from "@lophn\/flow";/,
  );
  assert.match(compiled.value, /worktree: "new"/);
  assert.match(compiled.value, /harness_account: "hac_work"/);
  assert.match(compiled.value, /credential: "crd_main"/);
  assert.match(compiled.value, /Promise\.all\(\[/);
  assert.match(compiled.value, /human\(\{/);
  assert.match(compiled.value, /next: "end"/);

  const anyJoin = compileYamlStepsToFlowCode(`
participants:
  fast:
    agent: codex
  thorough:
    agent: claude-code
steps:
  start:
    by: fast
    prompt: Prepare
    parallel: true
    next: [branch_a, branch_b]
  branch_a:
    by: fast
    prompt: Quick check
    next: [winner]
  branch_b:
    by: thorough
    prompt: Deep check
    next: [winner]
  winner:
    by: fast
    prompt: Summarize first result
    needs: [branch_a, branch_b]
    join: any
    next: [end]
`);
  assert.equal(anyJoin.ok, true);
  assert.match(anyJoin.value, /Promise\.any\(\[/);

  const dynamicBranch = compileYamlStepsToFlowCode(`
participants:
  a:
    agent: lophn
steps:
  triage:
    by: a
    prompt: Pick route
    next: [fix, escalate]
  fix:
    by: a
    prompt: Fix
    next: [end]
  escalate:
    by: a
    prompt: Escalate
    next: [end]
`);
  assert.equal(dynamicBranch.ok, false);
  assert.equal(dynamicBranch.error.code, "invalid_input");

  const cyclic = compileYamlStepsToFlowCode(`
participants:
  a:
    agent: lophn
steps:
  first:
    by: a
    prompt: One
    next: [second]
  second:
    by: a
    prompt: Two
    next: [first]
`);
  assert.equal(cyclic.ok, false);
  assert.equal(cyclic.error.code, "invalid_input");
});

test("workflowYamlToFlowStep migrates deterministic YAML folders idempotently and leaves existing flow or dynamic YAML folders intact", async () => {
  const root = await mkdtemp(join(tmpdir(), "lophn-yaml-to-flow-"));
  try {
    const simpleDir = join(root, "projects", PRJ, "workflows", "simple-chain");
    const dynamicDir = join(root, "projects", PRJ, "workflows", "dynamic-loop");
    const existingFlowDir = join(
      root,
      "projects",
      PRJ,
      "workflows",
      "custom-flow",
    );
    await mkdir(simpleDir, { recursive: true });
    await mkdir(dynamicDir, { recursive: true });
    await mkdir(existingFlowDir, { recursive: true });

    await writeFile(
      join(simpleDir, "workflow.yaml"),
      `open: tab
participants:
  builder:
    agent: codex
    worktree: new
steps:
  build:
    by: builder
    prompt: Build feature
    next: [verify]
  verify:
    by: builder
    prompt: Verify feature
    next: [end]
`,
      "utf8",
    );
    const dynamicYaml = `participants:
  builder:
    agent: codex
steps:
  build:
    by: builder
    prompt: Build
    next: [ship, build]
  ship:
    by: builder
    prompt: Ship
    next: [end]
`;
    await writeFile(join(dynamicDir, "workflow.yaml"), dynamicYaml, "utf8");
    await writeFile(
      join(existingFlowDir, "workflow.yaml"),
      "flow_sdk: 1.0.0\n",
      "utf8",
    );
    await writeFile(
      join(existingFlowDir, "flow.ts"),
      "// custom flow\n",
      "utf8",
    );

    const stepDeps = {
      ids: {
        newId: (prefix: string) =>
          `${prefix}_01hzzzzzzzzzzzzzzzzzzzzzza` as never,
      },
    };
    const first = await workflowYamlToFlowStep.run(root, stepDeps);
    assert.equal(first.ok, true);

    const generatedFlow = await readFile(join(simpleDir, "flow.ts"), "utf8");
    assert.match(generatedFlow, /step\("build"/);
    assert.match(generatedFlow, /step\("verify"/);
    const header = parse(
      await readFile(join(simpleDir, "workflow.yaml"), "utf8"),
    ) as Record<string, unknown>;
    assert.equal(typeof header["flow_sdk"], "string");
    assert.equal(header["open"], "tab");

    // Dynamic YAML folder is left untouched without flow.ts.
    await assert.rejects(() => readFile(join(dynamicDir, "flow.ts"), "utf8"));
    assert.equal(
      await readFile(join(dynamicDir, "workflow.yaml"), "utf8"),
      dynamicYaml,
    );
    // Existing flow.ts is untouched.
    assert.equal(
      await readFile(join(existingFlowDir, "flow.ts"), "utf8"),
      "// custom flow\n",
    );

    // Second run is a no-op.
    const second = await workflowYamlToFlowStep.run(root, stepDeps);
    assert.equal(second.ok, true);
    assert.equal(
      await readFile(join(simpleDir, "flow.ts"), "utf8"),
      generatedFlow,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
