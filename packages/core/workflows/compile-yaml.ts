import { randomBytes } from "node:crypto";
import {
  lstat,
  readdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { parse, stringify } from "yaml";
import { err, errorCode, ok, type Result } from "../../base/mod.ts";
import { idSchema } from "../../protocol/base/mod.ts";
import {
  declarationStepSchema,
  FLOW_SDK_VERSION,
  type InstanceStep,
  type Participant,
  STEP_END,
  WORKFLOW_DECLARATION_FILE,
  WORKFLOW_FLOW_FILE,
  type WorkflowDeclaration,
  workflowDeclarationSchema,
  workflowFolder,
  workflowNameSchema,
  workflowsFolder,
} from "../../protocol/workflows/mod.ts";
import type { DataStep } from "../storage/migration/mod.ts";
import { participantsOf, stepsOf } from "./declaration.ts";

function identOf(stepName: string, index: number): string {
  const clean = stepName.replace(/[^a-zA-Z0-9_]/g, "_");
  return `step_${index}_${clean}`;
}

function formatPromptBlock(step: InstanceStep): string {
  const lines = [step.prompt];
  if (step.in !== "") lines.push(`Receives: ${step.in}`);
  if (step.out !== "") lines.push(`Produces: ${step.out}`);
  return lines.join("\n");
}

function formatAgentAddress(
  participant: Extract<Participant, { agent: string }>,
): string {
  if (participant.workspace === undefined) {
    return `{ agent: ${JSON.stringify(participant.agent)} }`;
  }
  return `{ agent: ${JSON.stringify(participant.agent)}, workspace: ${JSON.stringify(participant.workspace)} }`;
}

function emitPrimitiveCall(input: {
  step: InstanceStep;
  participants: Readonly<Record<string, Participant>>;
  inputExpr: string;
  signalExpr?: string;
  indent: string;
}): Result<{ code: string; usesAgent: boolean; usesHuman: boolean }> {
  const { step, participants, inputExpr, signalExpr, indent } = input;
  const by = participants[step.by];
  if (by === undefined) {
    return err({
      code: "invalid_input",
      message: `steps.${step.name}.by references unknown participant '${step.by}'`,
    });
  }
  const prompt = formatPromptBlock(step);
  if ("kind" in by) {
    if (step.with === null) {
      return err({
        code: "invalid_input",
        message: `human step '${step.name}' requires 'with'`,
      });
    }
    const helper = participants[step.with];
    if (helper === undefined || "kind" in helper) {
      return err({
        code: "invalid_input",
        message: `steps.${step.name}.with must reference an agent participant`,
      });
    }
    const open = step.open ?? helper.open;
    const fields = [
      `${indent}  with: ${formatAgentAddress(helper)},`,
      `${indent}  step: ${JSON.stringify(step.name)},`,
      `${indent}  prompt: ${JSON.stringify(prompt)},`,
      `${indent}  input: ${inputExpr},`,
      ...(open !== undefined
        ? [`${indent}  open: ${JSON.stringify(open)},`]
        : []),
      ...(signalExpr !== undefined
        ? [`${indent}  signal: ${signalExpr},`]
        : []),
    ];
    return ok({
      code: `human({\n${fields.join("\n")}\n${indent}})`,
      usesAgent: false,
      usesHuman: true,
    });
  }

  const open = step.open ?? by.open;
  const worktree = step.worktree ?? by.worktree;
  const credential = step.credential ?? by.credential;
  const harnessAccount = step.harness_account ?? by.harness_account;
  const harnessChoice = step.harness_choice ?? by.harness_choice;
  const fields = [
    `${indent}  agent: ${formatAgentAddress(by)},`,
    `${indent}  step: ${JSON.stringify(step.name)},`,
    `${indent}  prompt: ${JSON.stringify(prompt)},`,
    `${indent}  input: ${inputExpr},`,
    ...(open !== undefined
      ? [`${indent}  open: ${JSON.stringify(open)},`]
      : []),
    ...(worktree !== undefined
      ? [`${indent}  worktree: ${JSON.stringify(worktree)},`]
      : []),
    ...(by.on !== undefined
      ? [`${indent}  on: ${JSON.stringify(by.on)},`]
      : []),
    ...(credential !== undefined
      ? [`${indent}  credential: ${JSON.stringify(credential)},`]
      : []),
    ...(harnessAccount !== undefined
      ? [`${indent}  harness_account: ${JSON.stringify(harnessAccount)},`]
      : []),
    ...(harnessChoice !== undefined
      ? [`${indent}  harness_choice: ${JSON.stringify(harnessChoice)},`]
      : []),
    ...(signalExpr !== undefined ? [`${indent}  signal: ${signalExpr},`] : []),
  ];
  return ok({
    code: `agent({\n${fields.join("\n")}\n${indent}})`,
    usesAgent: true,
    usesHuman: false,
  });
}

/**
 * 결정론적 YAML `steps`(순차 사슬 및 `parallel: true` 분기 / `needs` 합류 DAG)를
 * `@lophn/flow` `flow.ts` 코드로 변환하는 순수 함수다.
 * 런타임 동적 분기(`parallel: true` 없이 `next` 후보가 여럿)나 순환(cycle)이 있으면 `invalid_input`을 돌려준다.
 */
export function compileYamlStepsToFlowCode(
  rawDeclaration: WorkflowDeclaration | string,
): Result<string> {
  let declaration: WorkflowDeclaration;
  if (typeof rawDeclaration === "string") {
    let parsedYaml: unknown;
    try {
      parsedYaml = parse(rawDeclaration, { schema: "core" });
    } catch (e) {
      const msg = (e instanceof Error ? e.message : String(e)).split("\n")[0]!;
      return err({ code: "invalid_input", message: msg });
    }
    const checked = workflowDeclarationSchema.safeParse(parsedYaml);
    if (!checked.success) {
      const issue = checked.error.issues[0]!;
      return err({
        code: "invalid_input",
        message: `${issue.path.map(String).join(".") || "(root)"}: ${issue.message}`,
      });
    }
    declaration = checked.data;
  } else {
    declaration = rawDeclaration;
  }

  if (
    declaration.participants === undefined ||
    Object.keys(declaration.participants).length === 0
  ) {
    return err({
      code: "invalid_input",
      message: "participants are required to compile YAML steps",
    });
  }
  const rawSteps = declaration.steps;
  if (rawSteps === undefined || Object.keys(rawSteps).length === 0) {
    return err({
      code: "invalid_input",
      message: "at least one step is required to compile YAML steps",
    });
  }
  for (const [name, item] of Object.entries(rawSteps)) {
    const parsedStep = declarationStepSchema.safeParse(item);
    if (!parsedStep.success) {
      const issue = parsedStep.error.issues[0]!;
      return err({
        code: "invalid_input",
        message: `steps.${name}: ${issue.message}`,
      });
    }
  }

  const participants = participantsOf(declaration);
  const allSteps = stepsOf(declaration);
  const byName = new Map(allSteps.map((s) => [s.name, s]));
  const startName =
    declaration.default_step !== undefined &&
    byName.has(declaration.default_step)
      ? declaration.default_step
      : allSteps[0]!.name;

  // 시작 step에서 도달 가능한 정점과 cycle·비결정적 분기를 검사한다.
  const state = new Map<string, 0 | 1 | 2>();
  const reachable = new Set<string>();

  function visit(name: string, stack: string[]): Result<void> {
    const cur = state.get(name) ?? 0;
    if (cur === 1) {
      return err({
        code: "invalid_input",
        message: `cycle detected in steps: ${[...stack, name].join(" -> ")}`,
      });
    }
    if (cur === 2) return ok(undefined);
    const step = byName.get(name);
    if (step === undefined) {
      return err({
        code: "invalid_input",
        message: `unknown step '${name}' referenced in next`,
      });
    }
    state.set(name, 1);
    reachable.add(name);
    const nexts = step.next.filter((n) => n !== STEP_END);
    if (step.next.includes(STEP_END) && step.next.length > 1) {
      return err({
        code: "invalid_input",
        message: `step '${name}' mixes 'end' with other next steps; dynamic branching requires manual flow.ts`,
      });
    }
    if (nexts.length > 1 && step.parallel !== true) {
      return err({
        code: "invalid_input",
        message: `step '${name}' has dynamic next candidates (${nexts.join(", ")}) without parallel: true`,
      });
    }
    for (const target of nexts) {
      const sub = visit(target, [...stack, name]);
      if (!sub.ok) return sub;
    }
    state.set(name, 2);
    return ok(undefined);
  }

  const walked = visit(startName, []);
  if (!walked.ok) return walked;

  const orderedSteps = allSteps.filter((s) => reachable.has(s.name));
  const predecessors = new Map<string, string[]>();
  for (const s of orderedSteps) predecessors.set(s.name, []);
  for (const s of orderedSteps) {
    for (const target of s.next) {
      if (target !== STEP_END && predecessors.has(target)) {
        predecessors.get(target)!.push(s.name);
      }
    }
  }

  const depsOf = new Map<string, string[]>();
  for (const s of orderedSteps) {
    if (s.name === startName) {
      depsOf.set(s.name, []);
      continue;
    }
    if (s.needs !== undefined && s.needs.length > 0) {
      for (const req of s.needs) {
        if (!reachable.has(req)) {
          return err({
            code: "invalid_input",
            message: `step '${s.name}' needs unreachable step '${req}'`,
          });
        }
      }
      depsOf.set(s.name, [...new Set(s.needs)]);
    } else {
      depsOf.set(s.name, [...new Set(predecessors.get(s.name) ?? [])]);
    }
  }

  // 위상 정렬 wave 구성.
  const waves: InstanceStep[][] = [];
  const done = new Set<string>();
  while (done.size < orderedSteps.length) {
    const ready = orderedSteps.filter(
      (s) =>
        !done.has(s.name) &&
        (depsOf.get(s.name) ?? []).every((dep) => done.has(dep)),
    );
    if (ready.length === 0) {
      return err({
        code: "invalid_input",
        message: "steps contain unsatisfied join dependencies",
      });
    }
    waves.push(ready);
    for (const s of ready) done.add(s.name);
  }

  const varByStep = new Map<string, string>();
  orderedSteps.forEach((s, idx) => {
    varByStep.set(s.name, identOf(s.name, idx + 1));
  });
  const anyJoinVar = new Map<string, string>();

  const hasInputs =
    declaration.inputs !== undefined &&
    Object.keys(declaration.inputs).length > 0;
  let usesAgent = false;
  let usesHuman = false;
  const bodyLines: string[] = [];

  if (hasInputs) {
    bodyLines.push(
      "const initialInput =",
      "  Object.keys(inputs).length > 0 ? { text: input, inputs } : input;",
      "",
    );
  }

  for (let w = 0; w < waves.length; w += 1) {
    const wave = waves[w]!;
    const nextWave = waves[w + 1];
    const singleAnyConsumer =
      wave.length > 1 &&
      nextWave !== undefined &&
      nextWave.length === 1 &&
      nextWave[0]!.join === "any" &&
      (depsOf.get(nextWave[0]!.name)?.length ?? 0) === wave.length &&
      wave.every((s) => depsOf.get(nextWave[0]!.name)?.includes(s.name))
        ? nextWave[0]!
        : null;

    const inputExprOf = (s: InstanceStep): string => {
      if (s.name === startName) return hasInputs ? "initialInput" : "input";
      const raceVar = anyJoinVar.get(s.name);
      if (raceVar !== undefined) return `${raceVar}.summary`;
      const deps = depsOf.get(s.name) ?? [];
      if (deps.length === 0) return hasInputs ? "initialInput" : "input";
      if (deps.length === 1)
        return `${varByStep.get(deps[0]!)!}.result.summary`;
      return `[${deps.map((d) => `${varByStep.get(d)!}.result.summary`).join(", ")}].join("\\n\\n")`;
    };

    if (wave.length === 1) {
      const s = wave[0]!;
      const v = varByStep.get(s.name)!;
      const call = emitPrimitiveCall({
        step: s,
        participants,
        inputExpr: inputExprOf(s),
        indent: "  ",
      });
      if (!call.ok) return call;
      usesAgent ||= call.value.usesAgent;
      usesHuman ||= call.value.usesHuman;
      bodyLines.push(
        `const ${v} = await step(${JSON.stringify(s.name)}, () =>`,
        `  ${call.value.code},`,
        ");",
        `if (!${v}.ok) {`,
        `  throw new Error(\`${s.name}: \${${v}.message}\`);`,
        "}",
        "",
      );
      continue;
    }

    if (singleAnyConsumer !== null) {
      const raceOut = `any_${w + 1}`;
      const ctrl = `abort_${w + 1}`;
      anyJoinVar.set(singleAnyConsumer.name, raceOut);
      bodyLines.push(`const ${ctrl} = new AbortController();`);
      bodyLines.push(`const ${raceOut} = await Promise.any([`);
      for (const s of wave) {
        const call = emitPrimitiveCall({
          step: s,
          participants,
          inputExpr: inputExprOf(s),
          signalExpr: `${ctrl}.signal`,
          indent: "    ",
        });
        if (!call.ok) return call;
        usesAgent ||= call.value.usesAgent;
        usesHuman ||= call.value.usesHuman;
        bodyLines.push(
          `  step(${JSON.stringify(s.name)}, async () => {`,
          `    const res = await ${call.value.code};`,
          `    if (!res.ok) throw new Error(\`${s.name}: \${res.message}\`);`,
          `    ${ctrl}.abort();`,
          "    return res.result;",
          "  }),",
        );
      }
      bodyLines.push("]);", "");
      continue;
    }

    const vars = wave.map((s) => varByStep.get(s.name)!);
    bodyLines.push(`const [${vars.join(", ")}] = await Promise.all([`);
    for (const s of wave) {
      const call = emitPrimitiveCall({
        step: s,
        participants,
        inputExpr: inputExprOf(s),
        indent: "    ",
      });
      if (!call.ok) return call;
      usesAgent ||= call.value.usesAgent;
      usesHuman ||= call.value.usesHuman;
      bodyLines.push(
        `  step(${JSON.stringify(s.name)}, () =>`,
        `    ${call.value.code},`,
        "  ),",
      );
    }
    bodyLines.push("]);");
    for (const s of wave) {
      const v = varByStep.get(s.name)!;
      bodyLines.push(
        `if (!${v}.ok) {`,
        `  throw new Error(\`${s.name}: \${${v}.message}\`);`,
        "}",
      );
    }
    bodyLines.push("");
  }

  const terminals = orderedSteps.filter((s) => {
    const nexts = s.next.filter((n) => n !== STEP_END);
    return nexts.length === 0;
  });
  const finalStep = terminals.at(-1) ?? orderedSteps.at(-1)!;
  const finalRace = anyJoinVar.get(finalStep.name);
  if (finalRace !== undefined) {
    bodyLines.push(
      "await report({",
      `  step: ${JSON.stringify(finalStep.name)},`,
      `  text: ${finalRace}.summary,`,
      `  refs: ${finalRace}.refs,`,
      `  data: ${finalRace}.data,`,
      '  next: "end",',
      "});",
    );
  } else {
    const finalVar = varByStep.get(finalStep.name)!;
    if (terminals.length <= 1) {
      bodyLines.push(
        "await report({",
        `  step: ${JSON.stringify(finalStep.name)},`,
        `  text: ${finalVar}.result.summary,`,
        `  refs: ${finalVar}.result.refs,`,
        `  data: ${finalVar}.result.data,`,
        '  next: "end",',
        "});",
      );
    } else {
      const mergedText = `[${terminals.map((s) => `${varByStep.get(s.name)!}.result.summary`).join(", ")}].join("\\n\\n")`;
      bodyLines.push(
        "await report({",
        `  step: ${JSON.stringify(finalStep.name)},`,
        `  text: ${mergedText},`,
        '  next: "end",',
        "});",
      );
    }
  }

  const imports = [
    ...(usesAgent ? ["agent"] : []),
    ...(usesHuman ? ["human"] : []),
    "input",
    ...(hasInputs ? ["inputs"] : []),
    "report",
    "step",
  ];
  const header = `import { ${imports.join(", ")} } from "@lophn/flow";\n\n`;
  return ok(`${header}${bodyLines.join("\n")}\n`);
}

/**
 * 순수 YAML workflow 선언 문자열을 `flow.ts` 코드와 선언적 메타데이터 헤더(`workflow.yaml`) 쌍으로 옮긴다.
 */
export function migrateYamlWorkflowDeclaration(
  rawYaml: string,
  flowSdkVersion: string = FLOW_SDK_VERSION,
): Result<{ flowCode: string; declarationYaml: string }> {
  let rawObj: unknown;
  try {
    rawObj = parse(rawYaml, { schema: "core" });
  } catch (e) {
    const msg = (e instanceof Error ? e.message : String(e)).split("\n")[0]!;
    return err({ code: "invalid_input", message: msg });
  }
  const checked = workflowDeclarationSchema.safeParse(rawObj);
  if (!checked.success) {
    const issue = checked.error.issues[0]!;
    return err({
      code: "invalid_input",
      message: `${issue.path.map(String).join(".") || "(root)"}: ${issue.message}`,
    });
  }
  const compiled = compileYamlStepsToFlowCode(checked.data);
  if (!compiled.ok) return compiled;

  const decl = checked.data;
  const displaySteps: Record<string, Record<string, unknown>> = {};
  for (const s of stepsOf(decl)) {
    displaySteps[s.name] = {
      by: s.by,
      ...(s.with !== null ? { with: s.with } : {}),
    };
  }
  const headerObj: Record<string, unknown> = {
    flow_sdk: flowSdkVersion,
    ...(decl.agent !== undefined ? { agent: decl.agent } : {}),
    ...(decl.open !== undefined ? { open: decl.open } : {}),
    ...(decl.inputs !== undefined ? { inputs: decl.inputs } : {}),
    ...(decl.outputs !== undefined ? { outputs: decl.outputs } : {}),
    ...(decl.participants !== undefined
      ? { participants: participantsOf(decl) }
      : {}),
    ...(Object.keys(displaySteps).length > 0 ? { steps: displaySteps } : {}),
  };
  return ok({
    flowCode: compiled.value,
    declarationYaml: stringify(headerObj, { lineWidth: 0 }),
  });
}

async function writeAtomic(path: string, content: string): Promise<void> {
  let mode = 0o600;
  try {
    const info = await lstat(path);
    if (info.isSymbolicLink()) throw new Error("refusing symbolic link");
    mode = info.mode & 0o777;
  } catch (e) {
    if (errorCode(e) !== "ENOENT") throw e;
  }
  const tmp = `${path}.tmp-${randomBytes(6).toString("hex")}`;
  try {
    await writeFile(tmp, content, { encoding: "utf8", mode });
    await rename(tmp, path);
  } catch (e) {
    await rm(tmp, { force: true }).catch(() => {});
    throw e;
  }
}

/**
 * 디스크의 workflow 폴더 하나를 검사해, `flow.ts`가 없고 결정론적 YAML `steps`를 가진 경우
 * `flow.ts`와 정리된 `workflow.yaml` 헤더로 멱등하게 이전한다.
 */
export async function migrateYamlWorkflowFolder(
  dir: string,
  options?: { flowSdkVersion?: string },
): Promise<Result<{ migrated: boolean; reason?: string }>> {
  try {
    const info = await lstat(dir);
    if (info.isSymbolicLink() || !info.isDirectory()) {
      return ok({ migrated: false, reason: "not_directory" });
    }
  } catch (e) {
    if (errorCode(e) === "ENOENT") {
      return ok({ migrated: false, reason: "not_found" });
    }
    return err({
      code: "unavailable",
      message: "could not inspect workflow folder",
    });
  }

  const flowPath = `${dir}/${WORKFLOW_FLOW_FILE}`;
  const hasFlow = await lstat(flowPath).then(
    () => true,
    () => false,
  );
  if (hasFlow) {
    return ok({ migrated: false, reason: "already_flow" });
  }

  const declPath = `${dir}/${WORKFLOW_DECLARATION_FILE}`;
  let rawYaml: string;
  try {
    const declStat = await lstat(declPath);
    if (declStat.isSymbolicLink() || !declStat.isFile()) {
      return ok({ migrated: false, reason: "no_declaration" });
    }
    rawYaml = await readFile(declPath, "utf8");
  } catch (e) {
    if (errorCode(e) === "ENOENT") {
      return ok({ migrated: false, reason: "no_declaration" });
    }
    return err({
      code: "unavailable",
      message: `could not read ${WORKFLOW_DECLARATION_FILE}`,
    });
  }

  const converted = migrateYamlWorkflowDeclaration(
    rawYaml,
    options?.flowSdkVersion,
  );
  if (!converted.ok) {
    return ok({ migrated: false, reason: converted.error.message });
  }

  try {
    await writeAtomic(flowPath, converted.value.flowCode);
    await writeAtomic(declPath, converted.value.declarationYaml);
    return ok({ migrated: true });
  } catch {
    return err({
      code: "unavailable",
      message: "could not write migrated flow.ts and workflow.yaml",
    });
  }
}

/**
 * data root 아래 모든 project의 순수 YAML workflow 폴더(결정론적 순차·병렬 `steps`)를 `flow.ts`로 옮기는 data step.
 */
export const workflowYamlToFlowStep: DataStep = {
  id: "workflows.yaml-to-flow",
  async run(root) {
    let projectDirs: string[] = [];
    try {
      const entries = await readdir(`${root}/projects`, {
        withFileTypes: true,
      });
      projectDirs = entries
        .filter(
          (e) =>
            e.isDirectory() &&
            !e.isSymbolicLink() &&
            idSchema("prj").safeParse(e.name).success,
        )
        .map((e) => e.name);
    } catch (e) {
      if (errorCode(e) === "ENOENT") return ok(undefined);
      return err({
        code: "unavailable",
        message: "projects directory could not be read",
      });
    }

    for (const project of projectDirs) {
      const wfRoot = workflowsFolder(root, project);
      let wfNames: string[] = [];
      try {
        const entries = await readdir(wfRoot, { withFileTypes: true });
        wfNames = entries
          .filter(
            (e) =>
              e.isDirectory() &&
              !e.isSymbolicLink() &&
              workflowNameSchema.safeParse(e.name).success,
          )
          .map((e) => e.name);
      } catch (e) {
        if (errorCode(e) === "ENOENT") continue;
        return err({
          code: "unavailable",
          message: "workflows directory could not be read",
        });
      }
      for (const name of wfNames) {
        const res = await migrateYamlWorkflowFolder(
          workflowFolder(root, project, name),
        );
        if (!res.ok) return res;
      }
    }
    return ok(undefined);
  },
};
