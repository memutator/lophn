// `lophn skill list|check`: workspace에서 발견된 skill(제외된 skipped 포함)을 보고, skill 폴더 하나를 런타임 규칙으로 검증한다.
// 둘 다 읽기 전용이고 lophn agent와 사람·coding agent 터미널이 같은 명령을 쓴다.
// `lophn skill deploy|undeploy|deployments`: 앱의 public skill을 전역, workspace, agent 층과 coding agent(harness)에 배포하고 거두고 읽는다.
// lophn 내장 skill은 앱 자리에 `lophn`을 쓰고 coding agent에만 배포한다.
import { isAbsolute, resolve } from "node:path";
import { z } from "zod";
import { err, ok, type Result } from "../../base/mod.ts";
import {
  skillsCheck,
  skillsDeploy,
  skillsDeployments,
  skillsList,
  skillsUndeploy,
} from "../../protocol/lophn-agent/skill-settings.ts";
import { WORKSPACE_KINDS } from "../../protocol/lophn-agent/workspaces.ts";
import { type CommandContext, defineCommand } from "./types.ts";

function workspaceFlags(
  input: { project?: string; app?: string },
  ctx: CommandContext,
): Result<{ project?: string; app?: string }> {
  if (input.project !== undefined && input.app !== undefined) {
    return err({
      code: "invalid_input",
      message: "pass either --project or --app, not both",
    });
  }
  if (input.project !== undefined) return ok({ project: input.project });
  if (input.app !== undefined) return ok({ app: input.app });
  if (ctx.workspace?.kind === "project") {
    return ok({ project: ctx.workspace.id });
  }
  if (ctx.workspace?.kind === "app") {
    return ok({ app: ctx.workspace.id });
  }
  return ok({});
}

const list = defineCommand({
  name: "skill.list",
  summary: "List discovered skills and any skipped skill folders",
  description:
    "List every skill discovered for this workspace (name, source, enabled, can_disable, description, path) together with skipped bundles and their reasons. In a terminal outside a workspace, pass --project <name-or-id> or --app <slug-or-id>, or omit both for Home.",
  input: z.strictObject({
    project: z
      .string()
      .min(1)
      .optional()
      .describe(
        "Project name or ID (human terminal only; defaults to current workspace or Home)",
      ),
    app: z
      .string()
      .min(1)
      .optional()
      .describe(
        "App slug or ID (human terminal only; defaults to current workspace or Home)",
      ),
  }),
  effect: "read",
  routes: [skillsList],
  workspaces: WORKSPACE_KINDS,
  run: async (input, ctx) => {
    const scope = workspaceFlags(input, ctx);
    if (!scope.ok) return scope;
    const read = await ctx.core.read(skillsList, scope.value);
    if (!read.ok) return read;
    const { skills, skipped } = read.value;
    return ok({
      summary:
        skipped.length === 0
          ? `${skills.length} skills`
          : `${skills.length} skills (${skipped.length} skipped)`,
      content: { skills, skipped },
      arrayKeys: ["skills", "skipped"],
    });
  },
});

const check = defineCommand({
  name: "skill.check",
  summary: "Validate a skill folder against lophn's skill rules",
  description:
    "Check a skill directory using lophn's runtime parser and limits: SKILL.md frontmatter, folder name match, 24 KiB size caps, flat .md companions, symlink prohibition, unfinished placeholders, code fences, and warnings. Inside an agent session, path must lie inside the session's read scope.",
  input: z.strictObject({
    path: z.string().min(1).describe("Path to the skill folder to validate"),
    project: z
      .string()
      .min(1)
      .optional()
      .describe("Project name or ID for shadow checks (human terminal only)"),
    app: z
      .string()
      .min(1)
      .optional()
      .describe("App slug or ID for shadow checks (human terminal only)"),
  }),
  positional: ["path"],
  effect: "read",
  routes: [skillsCheck],
  workspaces: WORKSPACE_KINDS,
  run: async (input, ctx) => {
    const scope = workspaceFlags(input, ctx);
    if (!scope.ok) return scope;
    // symlink 폴더 자체를 검사할 수 있도록 realpath로 풀지 않고 cwd 기준 절대 경로만 만든다.
    const targetPath =
      !isAbsolute(input.path) && ctx.cwd !== undefined
        ? resolve(ctx.cwd, input.path)
        : input.path;
    const checked = await ctx.core.read(skillsCheck, {
      ...scope.value,
      path: targetPath,
    });
    if (!checked.ok) return checked;
    const result = checked.value;
    const label = result.name ?? targetPath;
    const warnNote =
      result.warnings.length === 0
        ? ""
        : ` (${result.warnings.length} warning${result.warnings.length === 1 ? "" : "s"})`;
    return ok({
      summary: result.ok
        ? `skill ${label} passed${warnNote}`
        : `skill ${label} failed (${result.errors.length} error${result.errors.length === 1 ? "" : "s"}${result.warnings.length === 0 ? "" : `, ${result.warnings.length} warning${result.warnings.length === 1 ? "" : "s"}`})`,
      content: result,
    });
  },
});

// `--to`의 `workspace`는 부른 session의 workspace(사람의 터미널은 `LOPHN_WORKSPACE`, 없으면 Home)로 풀어 core에 `workspace:<id>`로 보낸다.
function placeOf(to: string, ctx: CommandContext): string {
  if (to !== "workspace") return to;
  return `workspace:${ctx.workspace === null || ctx.workspace === undefined ? "home" : ctx.workspace.id}`;
}

const deployInput = z.strictObject({
  app: z
    .string()
    .min(1)
    .describe("App slug, or lophn for one of lophn's built-in skills"),
  skill: z
    .string()
    .min(1)
    .describe("Name of one of the app's public skills, or of a built-in skill"),
  to: z
    .string()
    .min(1)
    .describe(
      "Where: global (every agent), workspace (this workspace) or workspace:<project, app or home>, agent:<handle>[@<workspace>], harness:<id>[@<scope>][#<account>] (a coding agent in a terminal; scope is user (default) or project:<name or id>, account is all (default), default or an account's name or id)",
    ),
  on: z
    .string()
    .min(1)
    .optional()
    .describe("Other computer (name or ID) that hosts the app"),
});

const deploy = defineCommand({
  name: "skill.deploy",
  summary:
    "Deploy an app's public skill (or a lophn skill) to every agent, a workspace, an agent or a terminal coding agent",
  description:
    "Deploy one public skill of an app (its slug and the skill name, from the app's active release) so agents that receive it know the app and call its commands without asking. Pass --on <computer> when the app lives on another computer of yours: lophn caches a read-only copy of its skill here and agents call its commands with --on <computer>; it works with --to harness:<id> too. For local apps the record points at the app's own skill, so it follows the active release. --to global gives it to every agent, --to workspace (or workspace:<project, app slug or home>) to the agents that run in that workspace, --to agent:<handle> to one agent (every workspace has a lophn: write agent:lophn@<workspace>, where <workspace> is home, a project or an app slug; an agent that gives none means the lophn of its own workspace), --to harness:<id> copies the skill into the skill folder of that coding agent in a terminal when its lophn hook is installed (the copy follows the active release after the next sync): harness:claude is the person's home folder and every Claude Code account, harness:claude@project:<name> the folders and worktrees of one project, harness:claude#default only the person's own login folder, harness:claude#<account> one Claude Code account. lophn's own skills (the base protocol and the policy skills) go the same way with the app slug lophn: `lophn skill deploy lophn lophn-agent-protocol --to harness:claude`. The person does this freely, an agent in a local app's own workspace may deploy that app's skills anywhere, and the Home lophn may deploy any app (local or remote) anywhere. Any other agent asks the person first (an unattended run is refused; then call the app's command, which asks the person to allow it).",
  input: deployInput,
  positional: ["app", "skill"],
  effect: "write",
  routes: [skillsDeploy],
  workspaces: WORKSPACE_KINDS,
  localOn: true,
  run: async (input, ctx) => {
    const done = await ctx.core.read(skillsDeploy, {
      app: input.app,
      skill: input.skill,
      to: placeOf(input.to, ctx),
      ...(input.on === undefined ? {} : { on: input.on }),
      ...(ctx.caller === undefined ? {} : { tool_call: ctx.caller.tool_call }),
    });
    if (!done.ok) return done;
    const target =
      input.on === undefined
        ? `${input.app}/${input.skill}`
        : `${input.app}/${input.skill} (on ${input.on})`;
    return ok({
      summary: done.value.deployed
        ? `deployed ${target} to ${input.to}`
        : `${target} was already deployed to ${input.to}`,
      content: done.value,
    });
  },
});

const undeploy = defineCommand({
  name: "skill.undeploy",
  summary:
    "Remove a deployed skill from every agent, a workspace, an agent or a terminal coding agent",
  description:
    "Remove one deployed skill from the place it was deployed to (the same --to and optional --on <computer> as skill deploy). Who may do it without asking is the same as for deploy.",
  input: deployInput,
  positional: ["app", "skill"],
  effect: "write",
  routes: [skillsUndeploy],
  workspaces: WORKSPACE_KINDS,
  localOn: true,
  run: async (input, ctx) => {
    const done = await ctx.core.read(skillsUndeploy, {
      app: input.app,
      skill: input.skill,
      to: placeOf(input.to, ctx),
      ...(input.on === undefined ? {} : { on: input.on }),
      ...(ctx.caller === undefined ? {} : { tool_call: ctx.caller.tool_call }),
    });
    if (!done.ok) return done;
    const target =
      input.on === undefined
        ? `${input.app}/${input.skill}`
        : `${input.app}/${input.skill} (on ${input.on})`;
    return ok({
      summary: done.value.removed
        ? `removed ${target} from ${input.to}`
        : `${target} was not deployed to ${input.to}`,
      content: done.value,
    });
  },
});

const deployments = defineCommand({
  name: "skill.deployments",
  summary: "List who receives which app skills",
  description:
    "List the deployed skills: for each, the app (lophn for a built-in skill), the skill, optional computer (when the app lives on another computer) and where it is deployed (global, harness as <harness>@<scope>#<account>, a workspace or an agent). `provided` is false when nobody receives the skill now: the app's active release no longer offers it as public (removed, made private), or the app is archived (`archived` is true; the record stays and reaches again when the person unarchives the app). With --app, only that app's skills: every place that holds one of them; with --on <computer>, only deployments of apps on that computer. An agent sees only the places that concern it (every agent, coding agents, its own workspace and the agents of its own workspace); the Home lophn and the person see all. An app's own agent that asks about its own app gets its rows plus the count of the other places (`others`), not their names. `unreadable` counts places that could not be read, so the list may be incomplete.",
  input: z.strictObject({
    app: z.string().min(1).optional().describe("App slug"),
    on: z
      .string()
      .min(1)
      .optional()
      .describe("Only deployments from this computer (name or ID)"),
  }),
  effect: "read",
  routes: [skillsDeployments],
  workspaces: WORKSPACE_KINDS,
  localOn: true,
  run: async (input, ctx) => {
    const read = await ctx.core.read(skillsDeployments, input);
    if (!read.ok) return read;
    const gone = read.value.deployments.filter(
      (one) => !one.provided && !one.archived,
    ).length;
    const archived = read.value.deployments.filter(
      (one) => one.archived,
    ).length;
    return ok({
      summary: `${read.value.deployments.length} deployed skills${gone === 0 ? "" : `, ${gone} no longer provided by the app (provided: false; undeploy them or deploy the replacement)`}${archived === 0 ? "" : `, ${archived} of an archived app (archived: true; nobody receives them until the app is unarchived)`}${read.value.others === 0 ? "" : `, ${read.value.others} more place${read.value.others === 1 ? "" : "s"} elsewhere receive it (names are not shown to an app's agent)`}${read.value.unreadable === 0 ? "" : `, could not read ${read.value.unreadable} place${read.value.unreadable === 1 ? "" : "s"}: this list may be incomplete`}`,
      content: read.value,
      arrayKeys: ["deployments"],
    });
  },
});

export const SKILL_COMMANDS = [list, check, deploy, undeploy, deployments];
