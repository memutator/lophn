// 작업 공간 정본 reader(`declared`/`mentioned` 정적 영향 조회, 작업 공간 스냅샷, release 계약 변경 하류 조회).
// 별도 캐시 표를 두지 않고 부를 때 ledger와 디스크 정본을 직접 읽으며, 보관된(archived) 앱·project는 늘 건너뛴다.
// memory.md와 LOPHN.md는 읽지 않는다(인계 고정 문구로 정리한다).
import { lstat, readdir, readFile } from "node:fs/promises";
import { parse as parseYaml } from "yaml";
import { err, errorCode, ok, type Result } from "../../../../base/mod.ts";
import type { ContractChange } from "../../../../protocol/apps/releases.ts";
import type { WorkspaceUpdateSummary } from "../../../../protocol/apps/updates.ts";
import {
  type DeclaredRef,
  type FollowUpWorkspace,
  type Id,
  type ImpactSummary,
  idSchema,
  type MentionedRef,
  parseActor,
} from "../../../../protocol/base/mod.ts";
import {
  type JobAction,
  type JobTrigger,
  jobActionSchema,
  jobTriggerSchema,
} from "../../../../protocol/jobs/mod.ts";
import {
  type AgentId,
  type AgentRuntime,
  codingBuiltinOf,
  type ImpactTarget,
  impactRead,
  impactTargetSchema,
  isHarnessRuntime,
  isLophn,
  workspaceOfLophn,
} from "../../../../protocol/lophn-agent/mod.ts";
import type { ObjectRef } from "../../../../protocol/objects/kinds.ts";
import { artifactsFolder } from "../../../../protocol/projects/artifact.ts";
import type { Sql } from "../../../../protocol/server/mod.ts";
import {
  WORKFLOW_DECLARATION_FILE,
  WORKFLOW_FLOW_FILE,
  type WorkflowDeclaration,
  workflowDeclarationSchema,
  workflowFolder,
  workflowNameSchema,
  workflowsFolder,
} from "../../../../protocol/workflows/mod.ts";
import { workspaceDataSkillsFolder } from "../../../agent-workspaces/workspace/data-folder.ts";
import type { AppDeclaration } from "../../../apps/declaration/mod.ts";
import { loadApp, loadApps } from "../../../apps/registration/store.ts";
import { loadActiveDeclaration } from "../../../apps/releases/store.ts";
import { parseAgentFile } from "../../../lophn-agent/agents/definition-file.ts";
import { SKILL_DEPLOYMENT_SETTINGS } from "../../../lophn-agent/extensions/objects.ts";
import {
  loadSession,
  workspaceOf,
} from "../../../lophn-agent/session/model.ts";
import type {
  ObjectGraphMain,
  ObjectPreview,
} from "../../../object-graph/ports.ts";
import { artifactObjectId } from "../../../projects/artifacts/objects.ts";
import { loadProject, loadProjects } from "../../../projects/registry/store.ts";
import { openConnection } from "../../../storage/ledger/mod.ts";
import { OBJECT_DECLARATIONS } from "../object-declarations.ts";
import type { WiringFactory } from "./context.ts";
import {
  createSkillDeployments,
  type DeploymentEntry,
} from "./skill-deploy.ts";
import {
  createWorkflowDirectory,
  workflowDirectoryOf,
} from "./workflows-files.ts";

type Query = Pick<Sql, "get" | "all">;

export type ActiveAppSnapshot = {
  id: Id<"app">;
  slug: string;
  name: string;
  source_path: string | null;
  active_release: Id<"rel"> | null;
  declaration: AppDeclaration | null;
};

export type ActiveProjectSnapshot = {
  id: Id<"prj">;
  name: string;
  folders: readonly string[];
};

export type WorkflowSnapshot = {
  project: Id<"prj">;
  project_name: string;
  name: string;
  declaration: WorkflowDeclaration | null;
  flow_sdk: string | null;
  has_flow: boolean;
  flow_source: string | null;
};

export type SkillDocSnapshot = {
  workspace: FollowUpWorkspace | null;
  workspace_name: string;
  skill: string;
  file: string;
  content: string;
};

export type AgentSnapshot = {
  id: AgentId;
  handle: string;
  name: string;
  workspace: FollowUpWorkspace | null;
  runtime: AgentRuntime;
};

export type JobSnapshot = {
  id: Id<"job">;
  title: string;
  creator_agent: string;
  creator_workspace: FollowUpWorkspace | null;
  enabled: boolean;
  action: JobAction;
  trigger: JobTrigger | null;
};

export type WorkspaceSnapshot = {
  apps: readonly ActiveAppSnapshot[];
  projects: readonly ActiveProjectSnapshot[];
  workflows: readonly WorkflowSnapshot[];
  skills: readonly SkillDocSnapshot[];
  agents: readonly AgentSnapshot[];
  jobs: readonly JobSnapshot[];
  summary: WorkspaceUpdateSummary;
};

// 그 앱의 skill을 받는 자리를 읽는 한 길이다(`createSkillDeployments(ctx).receivers`). 읽지 못하면 받는 자리가 없는 것이다.
export function receiversOf(
  ctx: Parameters<typeof createSkillDeployments>[0],
  warn?: (message: string) => void,
): Receivers {
  const deployments = createSkillDeployments(ctx);
  return async (app, skills) => {
    try {
      const read = await deployments.receivers(app, skills);
      if (read.ok) return read.value;
      warn?.(`skill receivers of ${app} not read: ${read.error.message}`);
    } catch (thrown) {
      warn?.(`skill receivers of ${app} not read: ${String(thrown)}`);
    }
    // 읽지 못한 것은 "받는 곳 0"이 아니다: 읽지 못했다고 센다.
    return { found: [], unreadable: 1 };
  };
}

export type Receivers = (
  app: string,
  skills?: readonly string[],
) => Promise<{ found: readonly DeploymentEntry[]; unreadable: number }>;

// 받는 자리를 자리(층과 이름)마다 한 줄로 묶는다. 같은 자리의 skill 이름은 모은다.
export function receiverPlaces(entries: readonly DeploymentEntry[]): {
  layer: DeploymentEntry["layer"];
  at: string | null;
  workspace: DeploymentEntry["workspace"];
  skills: string[];
}[] {
  const places = new Map<
    string,
    {
      layer: DeploymentEntry["layer"];
      at: string | null;
      workspace: DeploymentEntry["workspace"];
      skills: string[];
    }
  >();
  for (const entry of entries) {
    const key = `${entry.layer}\0${entry.at ?? ""}`;
    const place = places.get(key) ?? {
      layer: entry.layer,
      at: entry.at,
      workspace: entry.workspace,
      skills: [],
    };
    if (!place.skills.includes(entry.skill)) place.skills.push(entry.skill);
    places.set(key, place);
  }
  return [...places.values()];
}

// 받는 자리 하나를 영향 목록의 줄로: workspace 층은 그 workspace에, agent는 속한 workspace에 걸고 전역과 harness는 workspace 없이(Home 줄) 싣는다.
function skillDeploymentRef(
  place: ReturnType<typeof receiverPlaces>[number],
  appSlug: string,
  wsName: (workspace: FollowUpWorkspace | null) => string,
): DeclaredRef {
  const workspace = (place.workspace ?? null) as FollowUpWorkspace | null;
  return {
    kind: "skill_deployment",
    workspace,
    workspace_name:
      place.layer === "global" || place.layer === "harness"
        ? receiverLabel(place)
        : wsName(workspace),
    label: receiverLabel(place),
    detail: `skills ${place.skills.join(", ")} of app ${appSlug} are deployed here`,
  };
}

// 한 자리를 사람이 읽는 말로: 모든 agent, 터미널 coding agent, workspace, agent.
export function receiverLabel(place: {
  layer: DeploymentEntry["layer"];
  at: string | null;
}): string {
  switch (place.layer) {
    case "global":
      return "every agent";
    case "harness":
      return "the coding agents in terminals";
    case "workspace":
      return `workspace ${place.at}`;
    case "agent":
      return `@${place.at}`;
  }
}

export type WorkspaceReaderDeps = {
  sql: Query;
  dataRoot: string;
  // 그 앱(id)의 skill을 받는 바깥 자리(`createSkillDeployments(ctx).receivers`). 없으면 받는 자리가 없는 것으로 본다.
  receivers?: Receivers;
};

const plural = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`;

// kind 이름이 사람이 읽는 말이 아닌 것만 따로 둔다(나머지는 kind 이름에 s를 붙인 그대로다).
const KIND_WORDS: Record<string, [one: string, many: string]> = {
  memory_entry: ["memory entry", "memory entries"],
};

// agent를 지울 때 같이 지우는 것의 줄이다. 미리 보기가 kind마다 한 번씩만 센 object 수를 쓴다. session 안의 기록 표(kind 없는 group)는
// 줄로 싣지 않는다. commit 뒤 정리의 미리 보기(MCP secret)는 그대로 싣는다.
function immediateOfAgent(preview: ObjectPreview): string[] {
  const removed = new Map(
    preview.objects
      .filter((one) => one.outcome === "removed")
      .map((one) => [one.kind, one.count]),
  );
  const lines: string[] = [];
  const sessions = removed.get("session") ?? 0;
  if (sessions > 0) lines.push(plural(sessions, "session"));
  const jobs = removed.get("job") ?? 0;
  if (jobs > 0) lines.push(plural(jobs, "job"));
  const entries = removed.get("memory_entry") ?? 0;
  if (entries > 0)
    lines.push(plural(entries, "memory entry", "memory entries"));
  for (const group of preview.groups) {
    const cleanup = group.examples[0];
    if (
      group.outcome === "removed" &&
      group.kind === null &&
      cleanup?.id === group.reference
    ) {
      lines.push(plural(group.count, cleanup.label));
    }
  }
  return lines;
}

// workflow를 지울 때 같이 지우는 것의 줄이다: 그 workflow를 시작하는 job과 flow SDK 검토 기록(kind 없는 ledger 행 group).
function immediateOfWorkflow(preview: ObjectPreview): string[] {
  const lines: string[] = [];
  const jobs =
    preview.objects.find(
      (one) => one.outcome === "removed" && one.kind === "job",
    )?.count ?? 0;
  if (jobs > 0) lines.push(plural(jobs, "job"));
  for (const group of preview.groups) {
    if (
      group.outcome === "removed" &&
      group.reference === "follow-ups.flow_sdk_reviews.workflow_id"
    ) {
      lines.push(plural(group.count, "flow SDK review"));
    }
  }
  return lines;
}

// 지우기 확인 창의 "같이 지워지는 것" 줄이다. 미리 보기가 kind마다 한 번씩만 센 object 수를 쓴다(`release`는 "App data" 줄에 든다).
// 설정 참조 group은 한 줄로 합친다. kind가 없는 ledger 행 group은 "App data"에 든다.
function immediateOfApp(preview: ObjectPreview): string[] {
  const removed = new Map(
    preview.objects
      .filter((one) => one.outcome === "removed")
      .map((one) => [one.kind, one.count]),
  );
  // skill 배포 설정 둘은 받는 곳 줄("receive its skills")이 이미 보이므로 이 셈에서 뺀다.
  const deploymentNames = new Set(
    (SKILL_DEPLOYMENT_SETTINGS.settings ?? []).map((one) => one.name),
  );
  const settingNames = new Set(
    OBJECT_DECLARATIONS.flatMap((declaration) =>
      (declaration.settings ?? []).map((one) => one.name),
    ).filter((name) => !deploymentNames.has(name)),
  );
  const lines = [
    `App data and ${plural(removed.get("release") ?? 0, "release")}`,
  ];
  const sessions = removed.get("session") ?? 0;
  if (sessions > 0) lines.push(plural(sessions, "session"));
  const agents = removed.get("agent") ?? 0;
  if (agents > 0) lines.push(plural(agents, "app-scoped agent definition"));
  const jobs = removed.get("job") ?? 0;
  if (jobs > 0) lines.push(plural(jobs, "job"));
  for (const [kind, count] of removed) {
    if (["release", "session", "agent", "job"].includes(kind)) continue;
    lines.push(plural(count, ...(KIND_WORDS[kind] ?? [kind])));
  }
  const settings = preview.groups
    .filter((group) => settingNames.has(group.reference))
    .reduce((total, group) => total + group.count, 0);
  if (settings > 0) {
    lines.push(
      `${settings} settings ${settings === 1 ? "entry" : "entries"} that point to it`,
    );
  }
  return lines;
}

export type ImpactReadResult = {
  target_label: string;
  immediate: string[];
  blocked?: string[];
  impact: ImpactSummary;
};

export type ContractChangeInput = Pick<
  ContractChange,
  "surface" | "name" | "change"
>;

export type AffectedWorkspace = {
  workspace: FollowUpWorkspace | null;
  workspace_name: string;
  reasons: string[];
};

export type ReleaseContractImpact = {
  app: Id<"app">;
  slug: string;
  app_name: string;
  declared: DeclaredRef[];
  mentioned: MentionedRef[];
  affected_workspaces: AffectedWorkspace[];
};

function hasTable(sql: Query, name: string): boolean {
  return (
    sql.get(
      "SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = ?",
      [name],
    ) !== undefined
  );
}

function safeCount(
  sql: Query,
  query: string,
  params: readonly (string | number | null)[] = [],
): number {
  try {
    const row = sql.get(query, [...params]);
    return Number(row?.["n"] ?? 0);
  } catch {
    return 0;
  }
}

async function isRegularDir(path: string): Promise<boolean> {
  try {
    return (await lstat(path)).isDirectory();
  } catch {
    return false;
  }
}

async function readTextIfFile(path: string): Promise<string | null> {
  try {
    if (!(await lstat(path)).isFile()) return null;
    return await readFile(path, "utf8");
  } catch {
    return null;
  }
}

async function readDirNames(path: string): Promise<string[]> {
  try {
    const entries = await readdir(path, { withFileTypes: true });
    return entries.map((e) => e.name).sort();
  } catch (cause) {
    if (errorCode(cause) === "ENOENT") return [];
    return [];
  }
}

function parseWorkspaceId(raw: unknown): FollowUpWorkspace | null {
  if (typeof raw !== "string" || raw.length === 0) return null;
  if (raw.startsWith("prj_")) {
    return { kind: "project", id: raw as Id<"prj"> };
  }
  if (raw.startsWith("app_")) {
    return { kind: "app", id: raw as Id<"app"> };
  }
  return null;
}

function workspaceKey(workspace: FollowUpWorkspace | null): string {
  return workspace === null ? "home" : `${workspace.kind}:${workspace.id}`;
}

function sameWorkspace(
  a: FollowUpWorkspace | null,
  b: FollowUpWorkspace | null,
): boolean {
  if (a === null || b === null) return a === b;
  return a.kind === b.kind && a.id === b.id;
}

function parseWorkflowYaml(text: string | null): WorkflowDeclaration | null {
  if (text === null) return null;
  try {
    const parsed = parseYaml(text, { schema: "core" });
    const shaped = workflowDeclarationSchema.safeParse(parsed);
    return shaped.success ? shaped.data : null;
  } catch {
    return null;
  }
}

async function readSkillsUnder(
  rootDir: string,
  displayPrefix: string,
  workspace: FollowUpWorkspace | null,
  workspaceName: string,
): Promise<SkillDocSnapshot[]> {
  const out: SkillDocSnapshot[] = [];
  for (const name of await readDirNames(rootDir)) {
    const dir = `${rootDir}/${name}`;
    if (!(await isRegularDir(dir))) continue;
    const skillPath = `${dir}/SKILL.md`;
    const content = await readTextIfFile(skillPath);
    if (content === null) continue;
    out.push({
      workspace,
      workspace_name: workspaceName,
      skill: name,
      file: `${displayPrefix}/${name}/SKILL.md`,
      content,
    });
  }
  return out;
}

async function readAgentsFromDisk(
  dataRoot: string,
  activeAppIds: ReadonlySet<string>,
  activeProjectIds: ReadonlySet<string>,
): Promise<AgentSnapshot[]> {
  const folder = `${dataRoot}/agents`;
  const agents: AgentSnapshot[] = [];
  for (const entry of await readDirNames(folder)) {
    if (!entry.endsWith(".md")) continue;
    const id = entry.slice(0, -3);
    const validId =
      idSchema("agt").safeParse(id).success ||
      isLophn(id) ||
      codingBuiltinOf(id) !== null;
    if (!validId) continue;
    const text = await readTextIfFile(`${folder}/${entry}`);
    if (text === null) continue;
    const parsed = parseAgentFile(text, { agent: id as AgentId });
    if (!parsed.ok) continue;
    const def = parsed.value;
    let workspace: FollowUpWorkspace | null = null;
    if (isLophn(id)) {
      workspace = workspaceOfLophn(id) as FollowUpWorkspace | null;
    } else if (def.workspace !== undefined) {
      workspace = def.workspace as FollowUpWorkspace;
    }
    if (
      workspace !== null &&
      ((workspace.kind === "app" && !activeAppIds.has(workspace.id)) ||
        (workspace.kind === "project" && !activeProjectIds.has(workspace.id)))
    ) {
      continue;
    }
    agents.push({
      id: id as AgentId,
      handle: def.handle ?? id,
      name: def.name ?? def.handle ?? id,
      workspace,
      runtime: def.runtime ?? "lophn",
    });
  }
  return agents;
}

function readActiveJobs(
  sql: Query,
  activeAppIds: ReadonlySet<string>,
  activeProjectIds: ReadonlySet<string>,
): JobSnapshot[] {
  if (!hasTable(sql, "jobs")) return [];
  const jobs: JobSnapshot[] = [];
  const rows = sql.all(
    "SELECT id, title, creator_agent, creator_workspace, enabled, action, trigger FROM jobs ORDER BY id",
    [],
  );
  for (const row of rows) {
    const creatorWorkspace = parseWorkspaceId(row["creator_workspace"]);
    if (
      creatorWorkspace !== null &&
      ((creatorWorkspace.kind === "app" &&
        !activeAppIds.has(creatorWorkspace.id)) ||
        (creatorWorkspace.kind === "project" &&
          !activeProjectIds.has(creatorWorkspace.id)))
    ) {
      continue;
    }
    let parsedAction: ReturnType<typeof jobActionSchema.safeParse>;
    try {
      parsedAction = jobActionSchema.safeParse(
        JSON.parse(String(row["action"])),
      );
    } catch {
      continue;
    }
    if (!parsedAction.success) continue;
    let trigger: JobTrigger | null = null;
    if (row["trigger"] !== null && row["trigger"] !== undefined) {
      try {
        const parsedTrigger = jobTriggerSchema.safeParse(
          JSON.parse(String(row["trigger"])),
        );
        if (parsedTrigger.success) trigger = parsedTrigger.data;
      } catch {
        trigger = null;
      }
    }
    jobs.push({
      id: String(row["id"]) as Id<"job">,
      title: String(row["title"]),
      creator_agent: String(row["creator_agent"]),
      creator_workspace: creatorWorkspace,
      enabled: Number(row["enabled"]) === 1,
      action: parsedAction.data,
      trigger,
    });
  }
  return jobs;
}

function countPairedMachines(sql: Query): number {
  const devices = hasTable(sql, "devices")
    ? safeCount(sql, "SELECT COUNT(*) AS n FROM devices")
    : 0;
  const reach = hasTable(sql, "roster_reach")
    ? Math.max(0, safeCount(sql, "SELECT COUNT(*) AS n FROM roster_reach") - 1)
    : 0;
  return Math.max(devices, reach);
}

// 작업 공간의 활성 정본(보관된 앱·project 제외)을 디스크와 ledger에서 직접 읽는다.
export async function readWorkspaceSnapshot(
  deps: WorkspaceReaderDeps,
): Promise<Result<WorkspaceSnapshot>> {
  const { sql, dataRoot } = deps;
  const loadedApps = hasTable(sql, "apps") ? loadApps(sql, "active") : ok([]);
  if (!loadedApps.ok) return loadedApps;

  const apps: ActiveAppSnapshot[] = [];
  for (const app of loadedApps.value) {
    let declaration: AppDeclaration | null = null;
    if (hasTable(sql, "releases")) {
      const active = loadActiveDeclaration(sql, app.id);
      if (!active.ok) return active;
      declaration = active.value?.declaration ?? null;
    }
    apps.push({
      id: app.id as Id<"app">,
      slug: app.slug,
      name: app.name,
      source_path: app.source_path,
      active_release: app.active_release as Id<"rel"> | null,
      declaration,
    });
  }

  const loadedProjects = hasTable(sql, "projects") ? loadProjects(sql) : ok([]);
  if (!loadedProjects.ok) return loadedProjects;
  const projects: ActiveProjectSnapshot[] = loadedProjects.value
    .filter((p) => p.status === "active")
    .map((p) => ({
      id: p.id as Id<"prj">,
      name: p.name,
      folders: p.folders.map((f) => f.path),
    }));

  const activeAppIds = new Set(apps.map((a) => a.id));
  const activeProjectIds = new Set(projects.map((p) => p.id));

  const workflows: WorkflowSnapshot[] = [];
  const skills: SkillDocSnapshot[] = [];

  skills.push(
    ...(await readSkillsUnder(
      workspaceDataSkillsFolder(dataRoot, null),
      "home/skills",
      null,
      "Home",
    )),
  );

  for (const project of projects) {
    const wfRoot = workflowsFolder(dataRoot, project.id);
    for (const name of await readDirNames(wfRoot)) {
      if (!workflowNameSchema.safeParse(name).success) continue;
      const dir = workflowFolder(dataRoot, project.id, name);
      if (!(await isRegularDir(dir))) continue;
      const yamlText = await readTextIfFile(
        `${dir}/${WORKFLOW_DECLARATION_FILE}`,
      );
      const flowSource = await readTextIfFile(`${dir}/${WORKFLOW_FLOW_FILE}`);
      const declaration = parseWorkflowYaml(yamlText);
      workflows.push({
        project: project.id,
        project_name: project.name,
        name,
        declaration,
        flow_sdk: declaration?.flow_sdk ?? null,
        has_flow: flowSource !== null,
        flow_source: flowSource,
      });
    }

    const ws: FollowUpWorkspace = { kind: "project", id: project.id };
    skills.push(
      ...(await readSkillsUnder(
        workspaceDataSkillsFolder(dataRoot, ws),
        "skills",
        ws,
        project.name,
      )),
    );
    const primaryFolder = project.folders[0];
    if (primaryFolder !== undefined) {
      skills.push(
        ...(await readSkillsUnder(
          `${primaryFolder}/.lophn/skills`,
          ".lophn/skills",
          ws,
          project.name,
        )),
      );
    }
  }

  for (const app of apps) {
    const ws: FollowUpWorkspace = { kind: "app", id: app.id };
    skills.push(
      ...(await readSkillsUnder(
        workspaceDataSkillsFolder(dataRoot, ws),
        "skills",
        ws,
        app.name,
      )),
    );
    if (app.source_path !== null) {
      skills.push(
        ...(await readSkillsUnder(
          `${app.source_path}/.lophn/skills`,
          ".lophn/skills",
          ws,
          app.name,
        )),
      );
    }
  }

  const agents = await readAgentsFromDisk(
    dataRoot,
    activeAppIds,
    activeProjectIds,
  );
  const jobs = readActiveJobs(sql, activeAppIds, activeProjectIds);

  const providers = hasTable(sql, "providers")
    ? safeCount(sql, "SELECT COUNT(*) AS n FROM providers")
    : 0;
  const machines = countPairedMachines(sql);

  const summary: WorkspaceUpdateSummary = {
    active_apps: apps.length,
    active_projects: projects.length,
    workflows: workflows.length,
    custom_agents: agents.filter((a) => a.runtime === "custom").length,
    harness_agents: agents.filter((a) => isHarnessRuntime(a.runtime)).length,
    providers,
    machines,
  };

  return ok({
    apps,
    projects,
    workflows,
    skills,
    agents,
    jobs,
    summary,
  });
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function excerptAt(source: string, index: number): string {
  const lineStart = source.lastIndexOf("\n", index) + 1;
  const lineEnd = source.indexOf("\n", index);
  const line = source
    .slice(lineStart, lineEnd === -1 ? source.length : lineEnd)
    .trim();
  return line.length > 160 ? `${line.slice(0, 157)}...` : line;
}

function wordMentionExcerpt(
  content: string,
  terms: readonly string[],
): string | null {
  for (const term of terms) {
    if (term.length === 0) continue;
    const pattern = new RegExp(
      `(?<![A-Za-z0-9_-])${escapeRegExp(term)}(?![A-Za-z0-9_-])`,
    );
    const match = pattern.exec(content);
    if (match !== null) {
      return excerptAt(content, match.index);
    }
  }
  return null;
}

// flow.ts 안의 agent(...), tool(...), workflow(...), onEvent(...) 리터럴 호출을 뽑는다.
// @lophn/flow 2.0 객체 인자(`tool({ app: "x", tool: "y" })`)와 문자열 리터럴 인자(`tool("x.y")`) 모두 잡는다.
function extractFlowToolCalls(
  source: string,
): Array<{ app: string; tool?: string; excerpt: string }> {
  const found: Array<{ app: string; tool?: string; excerpt: string }> = [];
  const objPattern = /\btool\s*\(\s*\{([\s\S]*?)\}\s*\)/g;
  for (const m of source.matchAll(objPattern)) {
    const body = m[1] ?? "";
    const appMatch = /\bapp\s*:\s*["'`]([^"'`]+)["'`]/.exec(body);
    if (appMatch === null) continue;
    const toolMatch = /\btool\s*:\s*["'`]([^"'`]+)["'`]/.exec(body);
    found.push({
      app: appMatch[1],
      ...(toolMatch !== null ? { tool: toolMatch[1] } : {}),
      excerpt: excerptAt(source, m.index ?? 0),
    });
  }
  const strPattern =
    /\btool\s*\(\s*["'`]([^"'`]+)["'`](?:\s*,\s*["'`]([^"'`]+)["'`])?/g;
  for (const m of source.matchAll(strPattern)) {
    const first = m[1];
    const second = m[2];
    if (second !== undefined) {
      found.push({
        app: first,
        tool: second,
        excerpt: excerptAt(source, m.index ?? 0),
      });
    } else {
      const sep = /[.:/]/.exec(first);
      if (sep !== null) {
        found.push({
          app: first.slice(0, sep.index),
          tool: first.slice(sep.index + 1),
          excerpt: excerptAt(source, m.index ?? 0),
        });
      } else {
        found.push({
          app: first,
          excerpt: excerptAt(source, m.index ?? 0),
        });
      }
    }
  }
  return found;
}

function extractFlowOnEventCalls(
  source: string,
): Array<{ source: string; event?: string; excerpt: string }> {
  const found: Array<{ source: string; event?: string; excerpt: string }> = [];
  const objPattern = /\bonEvent\s*\(\s*\{([\s\S]*?)\}/g;
  for (const m of source.matchAll(objPattern)) {
    const body = m[1] ?? "";
    const srcMatch = /\bsource\s*:\s*["'`]([^"'`]+)["'`]/.exec(body);
    if (srcMatch === null) continue;
    const evMatch = /\bevent\s*:\s*["'`]([^"'`]+)["'`]/.exec(body);
    found.push({
      source: srcMatch[1],
      ...(evMatch !== null ? { event: evMatch[1] } : {}),
      excerpt: excerptAt(source, m.index ?? 0),
    });
  }
  const strPattern =
    /\bonEvent\s*\(\s*["'`]([^"'`]+)["'`](?:\s*,\s*["'`]([^"'`]+)["'`])?/g;
  for (const m of source.matchAll(strPattern)) {
    const first = m[1];
    const second = m[2];
    if (second !== undefined) {
      found.push({
        source: first,
        event: second,
        excerpt: excerptAt(source, m.index ?? 0),
      });
    } else {
      const sep = /[.:/]/.exec(first);
      if (sep !== null) {
        found.push({
          source: first.slice(0, sep.index),
          event: first.slice(sep.index + 1),
          excerpt: excerptAt(source, m.index ?? 0),
        });
      } else {
        found.push({
          source: first,
          excerpt: excerptAt(source, m.index ?? 0),
        });
      }
    }
  }
  return found;
}

function extractFlowAgentCalls(
  source: string,
): Array<{ agent: string; excerpt: string }> {
  const found: Array<{ agent: string; excerpt: string }> = [];
  const strPattern = /\bagent\s*\(\s*["'`]([^"'`]+)["'`]/g;
  for (const m of source.matchAll(strPattern)) {
    found.push({ agent: m[1], excerpt: excerptAt(source, m.index ?? 0) });
  }
  const objPattern = /\bagent\s*\(\s*\{([\s\S]*?)\}\s*\)/g;
  for (const m of source.matchAll(objPattern)) {
    const body = m[1] ?? "";
    const inner = /\bagent\s*:\s*["'`]([^"'`]+)["'`]/.exec(body);
    if (inner !== null) {
      found.push({ agent: inner[1], excerpt: excerptAt(source, m.index ?? 0) });
    }
  }
  const humanPattern = /\bhuman\s*\(\s*\{([\s\S]*?)\}\s*\)/g;
  for (const m of source.matchAll(humanPattern)) {
    const body = m[1] ?? "";
    const direct = /\bwith\s*:\s*["'`]([^"'`]+)["'`]/.exec(body);
    if (direct !== null) {
      found.push({
        agent: direct[1],
        excerpt: excerptAt(source, m.index ?? 0),
      });
      continue;
    }
    const nested = /\bwith\s*:\s*\{[^}]*\bagent\s*:\s*["'`]([^"'`]+)["'`]/.exec(
      body,
    );
    if (nested !== null) {
      found.push({
        agent: nested[1],
        excerpt: excerptAt(source, m.index ?? 0),
      });
    }
  }
  return found;
}

function extractFlowWorkflowCalls(
  source: string,
): Array<{ workflow: string; excerpt: string }> {
  const found: Array<{ workflow: string; excerpt: string }> = [];
  const strPattern = /\bworkflow\s*\(\s*["'`]([^"'`]+)["'`]/g;
  for (const m of source.matchAll(strPattern)) {
    found.push({ workflow: m[1], excerpt: excerptAt(source, m.index ?? 0) });
  }
  const objPattern = /\bworkflow\s*\(\s*\{([\s\S]*?)\}\s*\)/g;
  for (const m of source.matchAll(objPattern)) {
    const body = m[1] ?? "";
    const wfMatch = /\bworkflow\s*:\s*["'`]([^"'`]+)["'`]/.exec(body);
    if (wfMatch !== null) {
      found.push({
        workflow: wfMatch[1],
        excerpt: excerptAt(source, m.index ?? 0),
      });
    }
  }
  return found;
}

function workspaceNameResolver(snapshot: WorkspaceSnapshot) {
  const projectNames = new Map<string, string>(
    snapshot.projects.map((p) => [p.id, p.name]),
  );
  const appNames = new Map<string, string>(
    snapshot.apps.map((a) => [a.id, a.name]),
  );
  return (workspace: FollowUpWorkspace | null): string => {
    if (workspace === null) return "Home";
    if (workspace.kind === "project") {
      return projectNames.get(workspace.id) ?? workspace.id;
    }
    return appNames.get(workspace.id) ?? workspace.id;
  };
}

function matchesAgentScope(
  agentWorkspace: FollowUpWorkspace | null,
  workflowProjectId: Id<"prj">,
  workflowProjectName: string,
  explicitWorkspace:
    | { project: string }
    | { app: string }
    | { home: true }
    | undefined,
  appById: ReadonlyMap<string, ActiveAppSnapshot>,
  projectById: ReadonlyMap<string, ActiveProjectSnapshot>,
): boolean {
  if (agentWorkspace === null) {
    // 전역 agent는 workspace 지정이 없거나 home일 때 어디서나 부른다.
    return explicitWorkspace === undefined || "home" in explicitWorkspace;
  }
  if (explicitWorkspace !== undefined) {
    if ("home" in explicitWorkspace) return false;
    if ("project" in explicitWorkspace) {
      if (agentWorkspace.kind !== "project") return false;
      const p = projectById.get(agentWorkspace.id);
      return (
        explicitWorkspace.project === agentWorkspace.id ||
        (p !== undefined && explicitWorkspace.project === p.name)
      );
    }
    if (agentWorkspace.kind !== "app") return false;
    const a = appById.get(agentWorkspace.id);
    return (
      explicitWorkspace.app === agentWorkspace.id ||
      (a !== undefined &&
        (explicitWorkspace.app === a.slug || explicitWorkspace.app === a.name))
    );
  }
  return (
    agentWorkspace.kind === "project" &&
    (agentWorkspace.id === workflowProjectId ||
      projectById.get(agentWorkspace.id)?.name === workflowProjectName)
  );
}

// 계정을 지우거나 이름을 바꿀 때의 줄이다. 지울 때 같이 가는 것(계정 폴더, 저장된 로그인·key)과 남는 session 고정은 미리 보기가 같은 선언에서 낸다.
function immediateOfAccount(preview: ObjectPreview): string[] {
  const lines: string[] = [];
  for (const group of preview.groups) {
    if (group.outcome !== "removed") continue;
    if (group.reference === "harness-accounts.folder") {
      lines.push("Account folder");
    }
    if (group.reference === "lophn-agent.provider_secrets") {
      lines.push("Saved sign-in or key");
    }
  }
  const sessions =
    preview.objects.find(
      (one) => one.outcome === "kept" && one.kind === "session",
    )?.count ?? 0;
  if (sessions > 0) {
    lines.push(
      `${plural(sessions, "session")} using this account stay${sessions === 1 ? "s" : ""} and stop${sessions === 1 ? "s" : ""} at the next turn`,
    );
  }
  return lines;
}

// 계정을 이름으로 가리키는 workflow 정의의 전체 목록이다(미리 보기의 examples는 다섯까지라 쓰지 않는다). 그 참조의 `find`를 그대로 부른다.
function workflowsReferencingAccount(
  sql: Query,
  target: ObjectRef,
): DeclaredRef[] {
  const directory = workflowDirectoryOf(sql);
  const found = new Map<
    string,
    { project: string; name: string; places: string[] }
  >();
  for (const reference of OBJECT_DECLARATIONS.flatMap(
    (declaration) => declaration.files ?? [],
  )) {
    if (reference.from !== "workflow" || reference.to !== target.kind) continue;
    for (const one of reference.find(sql, target.id)) {
      const at = directory.where(one.id);
      if (at === null) continue;
      const entry = found.get(one.id) ?? { ...at, places: [] };
      entry.places.push(reference.place.replace(/^.*workflow\.yaml의 /, ""));
      found.set(one.id, entry);
    }
  }
  return [...found.values()].map((one) => ({
    kind: "workflow_account",
    workspace: { kind: "project", id: one.project as Id<"prj"> },
    workspace_name: directory.projectName(one.project) ?? one.project,
    label: one.name,
    detail: one.places.join(", "),
  }));
}

// 대상(app·agent·artifact·workflow·계정)을 지우거나 고치기 전 즉각 정리 항목(immediate)과
// lophn 인계 대상(declared: 정확 / mentioned: 후보)을 계산한다.
export async function scanImpact(
  deps: WorkspaceReaderDeps & { objects: Pick<ObjectGraphMain, "preview"> },
  target: ImpactTarget,
): Promise<Result<ImpactReadResult>> {
  if (target.kind === "provider_account" || target.kind === "harness_account") {
    const ref: ObjectRef =
      target.kind === "provider_account"
        ? { kind: "provider_account", id: target.credential }
        : { kind: "harness_account", id: target.account };
    const action = target.action ?? "delete";
    const previewed = await deps.objects.preview(deps.sql, ref, action);
    if (!previewed.ok) return previewed;
    return ok({
      target_label: previewed.value.target.label,
      immediate: action === "delete" ? immediateOfAccount(previewed.value) : [],
      impact: {
        declared: workflowsReferencingAccount(deps.sql, ref),
        mentioned: [],
      },
    });
  }

  if (target.kind === "project") {
    const preview = await deps.objects.preview(
      deps.sql,
      { kind: "project", id: target.project },
      "delete",
    );
    if (!preview.ok) return preview;
    const { target: project, objects, groups } = preview.value;
    return ok({
      target_label: project.label,
      immediate: objects
        .filter((one) => one.outcome === "removed")
        .map((one) =>
          plural(one.count, ...(KIND_WORDS[one.kind] ?? [one.kind])),
        ),
      blocked: groups
        .filter((group) => group.outcome === "blocked")
        .flatMap((group) => group.examples.map((example) => example.label)),
      impact: { declared: [], mentioned: [] },
    });
  }

  const snapshotResult = await readWorkspaceSnapshot(deps);
  if (!snapshotResult.ok) return snapshotResult;
  const snapshot = snapshotResult.value;
  const wsName = workspaceNameResolver(snapshot);
  const declared: DeclaredRef[] = [];
  const mentioned: MentionedRef[] = [];
  const immediate: string[] = [];

  if (target.kind === "app") {
    const loaded = loadApp(deps.sql, target.app);
    if (!loaded.ok) return loaded;
    if (loaded.value === null) {
      return err({ code: "not_found", message: "app not found" });
    }
    const app = loaded.value;
    const target_label = `${app.name} (${app.slug})`;

    const receiverRead = await deps.receivers?.(app.id);
    const receivers = receiverPlaces(receiverRead?.found ?? []);
    const unreadable = receiverRead?.unreadable ?? 0;

    // 지울 때 같이 가는 것은 object graph의 미리 보기가 같은 선언에서 낸다(지우는 것과 보이는 것이 어긋나지 않는다).
    const previewed = await deps.objects.preview(
      deps.sql,
      { kind: "app", id: app.id },
      "delete",
    );
    if (!previewed.ok) return previewed;
    immediate.push(...immediateOfApp(previewed.value));
    if (receivers.length > 0) {
      immediate.push(
        `${receivers.length} place${receivers.length === 1 ? "" : "s"} that receive${receivers.length === 1 ? "s" : ""} its skills (they lose them)`,
      );
    }

    for (const other of snapshot.apps) {
      if (other.id === app.id || other.declaration === null) continue;
      for (const conn of other.declaration.app_connections) {
        if (conn.app === app.id || conn.app === app.slug) {
          declared.push({
            kind: "app_connection",
            workspace: { kind: "app", id: other.id },
            workspace_name: other.name,
            label: `${other.slug} -> ${conn.commands.join(", ")}`,
            detail: conn.reason,
          });
        }
      }
      for (const sub of other.declaration.subscriptions ?? []) {
        if (
          sub.machine === undefined &&
          (sub.source === app.slug || sub.source === app.id)
        ) {
          declared.push({
            kind: "app_subscription",
            workspace: { kind: "app", id: other.id },
            workspace_name: other.name,
            label: `${other.slug} subscribes to ${sub.source}.${sub.event}`,
            detail: `on.${sub.source}.${sub.event}`,
          });
        }
      }
    }

    for (const job of snapshot.jobs) {
      if (
        job.creator_workspace?.kind === "app" &&
        job.creator_workspace.id === app.id
      ) {
        continue;
      }
      if (job.action.kind === "tool_run" && job.action.app === app.id) {
        declared.push({
          kind: "job_action",
          workspace: job.creator_workspace,
          workspace_name: wsName(job.creator_workspace),
          label: job.title,
          detail: `tool_run ${app.slug}.${job.action.tool}`,
        });
      }
      if (
        job.trigger !== null &&
        job.trigger.source_machine === undefined &&
        job.trigger.app === app.id
      ) {
        declared.push({
          kind: "job_trigger",
          workspace: job.creator_workspace,
          workspace_name: wsName(job.creator_workspace),
          label: job.title,
          detail: `event trigger ${app.slug}.${job.trigger.event}`,
        });
      }
    }

    for (const place of receivers) {
      declared.push(skillDeploymentRef(place, app.slug, wsName));
    }

    for (const wf of snapshot.workflows) {
      if (wf.flow_source === null) continue;
      const ws: FollowUpWorkspace = { kind: "project", id: wf.project };
      const file = `workflows/${wf.name}/${WORKFLOW_FLOW_FILE}`;
      for (const call of extractFlowToolCalls(wf.flow_source)) {
        if (call.app === app.slug || call.app === app.id) {
          mentioned.push({
            kind: "flow_literal",
            workspace: ws,
            workspace_name: wf.project_name,
            file,
            excerpt: call.excerpt,
          });
        }
      }
      for (const ev of extractFlowOnEventCalls(wf.flow_source)) {
        if (ev.source === app.slug || ev.source === app.id) {
          mentioned.push({
            kind: "flow_literal",
            workspace: ws,
            workspace_name: wf.project_name,
            file,
            excerpt: ev.excerpt,
          });
        }
      }
    }

    for (const doc of snapshot.skills) {
      if (doc.workspace?.kind === "app" && doc.workspace.id === app.id) {
        continue;
      }
      const excerpt = wordMentionExcerpt(doc.content, [app.slug, app.id]);
      if (excerpt !== null) {
        mentioned.push({
          kind: "skill_mention",
          workspace: doc.workspace,
          workspace_name: doc.workspace_name,
          file: doc.file,
          excerpt,
        });
      }
    }

    return ok({
      target_label,
      immediate,
      impact: {
        declared,
        mentioned,
        ...(unreadable > 0 ? { unreadable } : {}),
      },
    });
  }

  if (target.kind === "agent") {
    const fileText = await readTextIfFile(
      `${deps.dataRoot}/agents/${target.agent}.md`,
    );
    if (fileText === null) {
      return err({ code: "not_found", message: "agent not found" });
    }
    const parsed = parseAgentFile(fileText, { agent: target.agent });
    const handle = parsed.ok
      ? (parsed.value.handle ?? target.agent)
      : target.agent;
    const name = parsed.ok ? (parsed.value.name ?? handle) : handle;
    const agentWorkspace: FollowUpWorkspace | null = parsed.ok
      ? ((parsed.value.workspace as FollowUpWorkspace | undefined) ?? null)
      : null;
    const target_label = `${name} (@${handle})`;

    // 같이 지워지는 것은 object graph의 미리 보기가 같은 선언에서 낸다(session은 보관한 것까지 센다).
    const previewed = await deps.objects.preview(
      deps.sql,
      { kind: "agent", id: target.agent },
      "delete",
    );
    if (!previewed.ok) return previewed;
    immediate.push(
      `Agent definition and memory (@${handle})`,
      ...immediateOfAgent(previewed.value),
    );

    for (const job of snapshot.jobs) {
      if (
        job.action.kind === "agent_run" &&
        job.action.agent === target.agent
      ) {
        declared.push({
          kind: "job_action",
          workspace: job.creator_workspace,
          workspace_name: wsName(job.creator_workspace),
          label: job.title,
          detail: `agent_run @${handle}`,
        });
      }
    }

    const appById = new Map(snapshot.apps.map((a) => [a.id, a]));
    const projectById = new Map(snapshot.projects.map((p) => [p.id, p]));
    const matchesRef = (ref: string) => ref === handle || ref === target.agent;

    for (const wf of snapshot.workflows) {
      const ws: FollowUpWorkspace = { kind: "project", id: wf.project };
      if (wf.declaration !== null) {
        for (const [key, participant] of Object.entries(
          wf.declaration.participants ?? {},
        )) {
          if ("kind" in participant || participant.on !== undefined) continue;
          if (
            matchesRef(participant.agent) &&
            matchesAgentScope(
              agentWorkspace,
              wf.project,
              wf.project_name,
              participant.workspace,
              appById,
              projectById,
            )
          ) {
            declared.push({
              kind: "workflow_participant",
              workspace: ws,
              workspace_name: wf.project_name,
              label: `${wf.name} (${key})`,
              detail: `participant agent ${participant.agent}`,
            });
          }
        }
        if (
          wf.declaration.agent !== undefined &&
          matchesRef(wf.declaration.agent) &&
          matchesAgentScope(
            agentWorkspace,
            wf.project,
            wf.project_name,
            undefined,
            appById,
            projectById,
          )
        ) {
          declared.push({
            kind: "workflow_creator",
            workspace: ws,
            workspace_name: wf.project_name,
            label: wf.name,
            detail: `creator agent ${wf.declaration.agent}`,
          });
        }
        for (const [inputKey, field] of Object.entries(
          wf.declaration.inputs ?? {},
        )) {
          if (
            field.type === "agent" &&
            typeof field.default === "string" &&
            matchesRef(field.default) &&
            matchesAgentScope(
              agentWorkspace,
              wf.project,
              wf.project_name,
              undefined,
              appById,
              projectById,
            )
          ) {
            declared.push({
              kind: "workflow_input",
              workspace: ws,
              workspace_name: wf.project_name,
              label: `${wf.name} (input: ${inputKey})`,
              detail: `default agent ${field.default}`,
            });
          }
        }
      }

      if (wf.flow_source !== null) {
        const file = `workflows/${wf.name}/${WORKFLOW_FLOW_FILE}`;
        for (const call of extractFlowAgentCalls(wf.flow_source)) {
          if (
            matchesRef(call.agent) &&
            matchesAgentScope(
              agentWorkspace,
              wf.project,
              wf.project_name,
              undefined,
              appById,
              projectById,
            )
          ) {
            mentioned.push({
              kind: "flow_literal",
              workspace: ws,
              workspace_name: wf.project_name,
              file,
              excerpt: call.excerpt,
            });
          }
        }
      }
    }

    for (const doc of snapshot.skills) {
      if (
        agentWorkspace !== null &&
        doc.workspace !== null &&
        !sameWorkspace(doc.workspace, agentWorkspace)
      ) {
        continue;
      }
      const excerpt = wordMentionExcerpt(doc.content, [
        `@${handle}`,
        handle,
        target.agent,
      ]);
      if (excerpt !== null) {
        mentioned.push({
          kind: "skill_mention",
          workspace: doc.workspace,
          workspace_name: doc.workspace_name,
          file: doc.file,
          excerpt,
        });
      }
    }

    return ok({ target_label, immediate, impact: { declared, mentioned } });
  }

  if (target.kind === "workflow") {
    const project = loadProject(deps.sql, target.project);
    if (!project.ok) return project;
    if (project.value === null) {
      return err({ code: "not_found", message: "project not found" });
    }
    const dir = workflowFolder(deps.dataRoot, target.project, target.name);
    if (!(await isRegularDir(dir))) {
      return err({ code: "not_found", message: "workflow not found" });
    }
    const target_label = `${project.value.name}/${target.name}`;

    // 가리키는 쪽(instance, job, SDK 검토 기록)은 정의 id로 찾는다. lophn이 아직 못 본 폴더는 가리키는 쪽이 없다.
    const workflowId = createWorkflowDirectory(deps.sql, deps.dataRoot).idOf(
      target.project,
      target.name,
    );
    const runningInstances =
      workflowId !== null && hasTable(deps.sql, "workflow_instances")
        ? safeCount(
            deps.sql,
            "SELECT COUNT(*) AS n FROM workflow_instances WHERE workflow_id = ? AND state = 'running'",
            [workflowId],
          )
        : 0;
    const wfJobs = snapshot.jobs.filter(
      (j) =>
        j.action.kind === "workflow_start" &&
        workflowId !== null &&
        j.action.workflow_id === workflowId,
    );
    // 같이 지워지는 것은 object graph의 미리 보기가 같은 선언에서 낸다.
    const previewed =
      workflowId === null
        ? null
        : await deps.objects.preview(
            deps.sql,
            { kind: "workflow", id: workflowId },
            "delete",
          );
    if (previewed !== null && !previewed.ok) return previewed;

    immediate.push(`Workflow folder workflows/${target.name} and desk layout`);
    if (runningInstances > 0) {
      immediate.push(
        `${runningInstances} running workflow instance${runningInstances === 1 ? "" : "s"}`,
      );
    }
    if (previewed !== null) {
      immediate.push(...immediateOfWorkflow(previewed.value));
    }

    for (const job of wfJobs) {
      declared.push({
        kind: "job_action",
        workspace: job.creator_workspace,
        workspace_name: wsName(job.creator_workspace),
        label: job.title,
        detail: `workflow_start ${project.value.name}/${target.name}`,
      });
    }

    for (const wf of snapshot.workflows) {
      if (wf.project !== target.project || wf.name === target.name) continue;
      if (wf.flow_source === null) continue;
      const file = `workflows/${wf.name}/${WORKFLOW_FLOW_FILE}`;
      for (const call of extractFlowWorkflowCalls(wf.flow_source)) {
        if (call.workflow === target.name) {
          mentioned.push({
            kind: "flow_literal",
            workspace: { kind: "project", id: wf.project },
            workspace_name: wf.project_name,
            file,
            excerpt: call.excerpt,
          });
        }
      }
    }

    for (const doc of snapshot.skills) {
      if (
        doc.workspace !== null &&
        !(
          doc.workspace.kind === "project" &&
          doc.workspace.id === target.project
        )
      ) {
        continue;
      }
      const excerpt = wordMentionExcerpt(doc.content, [
        `${project.value.name}/${target.name}`,
        target.name,
      ]);
      if (excerpt !== null) {
        mentioned.push({
          kind: "skill_mention",
          workspace: doc.workspace,
          workspace_name: doc.workspace_name,
          file: doc.file,
          excerpt,
        });
      }
    }

    return ok({ target_label, immediate, impact: { declared, mentioned } });
  }

  // target.kind === "artifact"
  let ownerName: string;
  if (target.workspace.kind === "project") {
    const project = loadProject(deps.sql, target.workspace.id);
    if (!project.ok) return project;
    if (project.value === null) {
      return err({ code: "not_found", message: "project not found" });
    }
    ownerName = project.value.name;
  } else {
    const app = loadApp(deps.sql, target.workspace.id);
    if (!app.ok) return app;
    if (app.value === null) {
      return err({ code: "not_found", message: "app not found" });
    }
    ownerName = app.value.name;
  }
  const artifactDir = `${artifactsFolder(deps.dataRoot, target.workspace)}/${target.name}`;
  if (!(await isRegularDir(artifactDir))) {
    return err({ code: "not_found", message: "artifact not found" });
  }
  const target_label = `${ownerName}/${target.name}`;
  // 같이 지워지는 것은 object graph의 미리 보기가 같은 선언에서 낸다(`kept`인 annotation은 싣지 않는다).
  const previewed = await deps.objects.preview(
    deps.sql,
    { kind: "artifact", id: artifactObjectId(target.workspace, target.name) },
    "delete",
  );
  if (!previewed.ok) return previewed;
  immediate.push(
    `Artifact folder artifacts/${target.name}`,
    ...previewed.value.groups
      .filter((group) => group.outcome === "removed")
      .map((group) => `${group.count} ${group.reference}`),
  );

  const artifactPattern = new RegExp(
    `["'\`](?:[^"'\`]*\\/)?artifacts\\/${escapeRegExp(target.name)}(?:\\/[^"'\`]*)?["'\`]`,
  );
  if (target.workspace.kind === "project") {
    for (const wf of snapshot.workflows) {
      if (wf.project !== target.workspace.id || wf.flow_source === null) {
        continue;
      }
      const match = artifactPattern.exec(wf.flow_source);
      if (match !== null) {
        mentioned.push({
          kind: "flow_literal",
          workspace: target.workspace,
          workspace_name: ownerName,
          file: `workflows/${wf.name}/${WORKFLOW_FLOW_FILE}`,
          excerpt: excerptAt(wf.flow_source, match.index),
        });
      }
    }
  }

  for (const doc of snapshot.skills) {
    if (
      doc.workspace !== null &&
      !sameWorkspace(doc.workspace, target.workspace)
    ) {
      continue;
    }
    const excerpt = wordMentionExcerpt(doc.content, [
      `artifacts/${target.name}`,
      target.name,
    ]);
    if (excerpt !== null) {
      mentioned.push({
        kind: "skill_mention",
        workspace: doc.workspace,
        workspace_name: doc.workspace_name,
        file: doc.file,
        excerpt,
      });
    }
  }

  return ok({ target_label, immediate, impact: { declared, mentioned } });
}

// Wave 2 사후 인계용: release.activate로 바뀐/지워진 command·skill·event를 가리키는 하류 활성 workspace를 찾는다.
export async function scanReleaseContractUsers(
  sql: Query,
  dataRoot: string,
  appId: Id<"app">,
  contractChanges: readonly ContractChangeInput[],
  receivers?: Receivers,
): Promise<Result<ReleaseContractImpact>> {
  const loaded = loadApp(sql, appId);
  if (!loaded.ok) return loaded;
  if (loaded.value === null) {
    return err({ code: "not_found", message: "app not found" });
  }
  const app = loaded.value;
  if (contractChanges.length === 0) {
    return ok({
      app: app.id as Id<"app">,
      slug: app.slug,
      app_name: app.name,
      declared: [],
      mentioned: [],
      affected_workspaces: [],
    });
  }

  const snapshotResult = await readWorkspaceSnapshot({ sql, dataRoot });
  if (!snapshotResult.ok) return snapshotResult;
  const snapshot = snapshotResult.value;
  const wsName = workspaceNameResolver(snapshot);

  const changedCommands = new Map<string, ContractChange["change"]>();
  const changedSkills = new Map<string, ContractChange["change"]>();
  const changedEvents = new Map<string, ContractChange["change"]>();
  for (const change of contractChanges) {
    if (change.surface === "command") {
      changedCommands.set(change.name, change.change);
    } else if (change.surface === "skill") {
      changedSkills.set(change.name, change.change);
    } else {
      changedEvents.set(change.name, change.change);
    }
  }

  const declared: DeclaredRef[] = [];
  const mentioned: MentionedRef[] = [];
  const affected = new Map<string, AffectedWorkspace>();
  const noteWorkspace = (
    workspace: FollowUpWorkspace | null,
    workspace_name: string,
    reason: string,
  ) => {
    if (workspace?.kind === "app" && workspace.id === app.id) return;
    const key = workspaceKey(workspace);
    let entry = affected.get(key);
    if (entry === undefined) {
      entry = { workspace, workspace_name, reasons: [] };
      affected.set(key, entry);
    }
    if (!entry.reasons.includes(reason)) entry.reasons.push(reason);
  };

  // 1. 다른 활성 앱의 app_connections(command) & non-remote subscriptions(event).
  for (const other of snapshot.apps) {
    if (other.id === app.id || other.declaration === null) continue;
    const ws: FollowUpWorkspace = { kind: "app", id: other.id };
    if (changedCommands.size > 0) {
      for (const conn of other.declaration.app_connections) {
        if (conn.app !== app.id && conn.app !== app.slug) continue;
        const hits = conn.commands.filter((cmd) => changedCommands.has(cmd));
        if (hits.length === 0) continue;
        const reason = `app_connection to ${app.slug}: ${hits.map((c) => `${c} (${changedCommands.get(c)})`).join(", ")}`;
        declared.push({
          kind: "app_connection",
          workspace: ws,
          workspace_name: other.name,
          label: `${other.slug} -> ${hits.join(", ")}`,
          detail: reason,
        });
        noteWorkspace(ws, other.name, reason);
      }
    }
    if (changedEvents.size > 0) {
      for (const sub of other.declaration.subscriptions ?? []) {
        if (sub.machine !== undefined) continue;
        if (sub.source !== app.slug && sub.source !== app.id) continue;
        const state = changedEvents.get(sub.event);
        if (state === undefined) continue;
        const reason = `subscription to ${app.slug}.${sub.event} (${state})`;
        declared.push({
          kind: "app_subscription",
          workspace: ws,
          workspace_name: other.name,
          label: `${other.slug} subscribes to ${app.slug}.${sub.event}`,
          detail: reason,
        });
        noteWorkspace(ws, other.name, reason);
      }
    }
  }

  // 2. 활성 jobs의 tool_run(command) & local event trigger(event).
  for (const job of snapshot.jobs) {
    if (
      job.creator_workspace?.kind === "app" &&
      job.creator_workspace.id === app.id
    ) {
      continue;
    }
    const name = wsName(job.creator_workspace);
    if (
      changedCommands.size > 0 &&
      job.action.kind === "tool_run" &&
      job.action.app === app.id
    ) {
      const state = changedCommands.get(job.action.tool);
      if (state !== undefined) {
        const reason = `job "${job.title}" runs ${app.slug}.${job.action.tool} (${state})`;
        declared.push({
          kind: "job_action",
          workspace: job.creator_workspace,
          workspace_name: name,
          label: job.title,
          detail: reason,
        });
        noteWorkspace(job.creator_workspace, name, reason);
      }
    }
    if (
      changedEvents.size > 0 &&
      job.trigger !== null &&
      job.trigger.source_machine === undefined &&
      job.trigger.app === app.id
    ) {
      const state = changedEvents.get(job.trigger.event);
      if (state !== undefined) {
        const reason = `job "${job.title}" triggers on ${app.slug}.${job.trigger.event} (${state})`;
        declared.push({
          kind: "job_trigger",
          workspace: job.creator_workspace,
          workspace_name: name,
          label: job.title,
          detail: reason,
        });
        noteWorkspace(job.creator_workspace, name, reason);
      }
    }
  }

  // 3. public skill 변경 시 바뀐 skill을 배포받은 외부 자리(전역, harness, workspace, agent).
  if (changedSkills.size > 0) {
    const places = receiverPlaces(
      (await receivers?.(app.id, [...changedSkills.keys()]))?.found ?? [],
    );
    for (const place of places) {
      const changed = place.skills
        .map((name) => `${name} (${changedSkills.get(name)})`)
        .join(", ");
      const ref = skillDeploymentRef(place, app.slug, wsName);
      declared.push({ ...ref, detail: `${ref.detail} (changed: ${changed})` });
      // 전역과 harness는 인계할 workspace가 없다. 사람은 이 목록에서 본다.
      if (place.workspace !== undefined) {
        noteWorkspace(
          place.workspace,
          wsName(place.workspace),
          `${receiverLabel(place)} has skills of ${app.slug} deployed (changed: ${changed})`,
        );
      }
    }
  }

  // 4. 활성 project workflow의 flow.ts tool/onEvent 리터럴.
  for (const wf of snapshot.workflows) {
    if (wf.flow_source === null) continue;
    const ws: FollowUpWorkspace = { kind: "project", id: wf.project };
    const file = `workflows/${wf.name}/${WORKFLOW_FLOW_FILE}`;
    if (changedCommands.size > 0) {
      for (const call of extractFlowToolCalls(wf.flow_source)) {
        if (call.app !== app.slug && call.app !== app.id) continue;
        if (call.tool !== undefined && !changedCommands.has(call.tool)) {
          continue;
        }
        mentioned.push({
          kind: "flow_literal",
          workspace: ws,
          workspace_name: wf.project_name,
          file,
          excerpt: call.excerpt,
        });
        noteWorkspace(
          ws,
          wf.project_name,
          `workflow ${wf.name} calls ${app.slug}${call.tool ? `.${call.tool}` : ""}`,
        );
      }
    }
    if (changedEvents.size > 0) {
      for (const ev of extractFlowOnEventCalls(wf.flow_source)) {
        if (ev.source !== app.slug && ev.source !== app.id) continue;
        if (ev.event !== undefined && !changedEvents.has(ev.event)) continue;
        mentioned.push({
          kind: "flow_literal",
          workspace: ws,
          workspace_name: wf.project_name,
          file,
          excerpt: ev.excerpt,
        });
        noteWorkspace(
          ws,
          wf.project_name,
          `workflow ${wf.name} listens to ${app.slug}${ev.event ? `.${ev.event}` : ""}`,
        );
      }
    }
  }

  // 5. 활성 skill markdown 언급.
  const skillTerms = [
    ...[...changedCommands.keys()].flatMap((c) => [
      `${app.slug} ${c}`,
      `${app.slug}.${c}`,
    ]),
    ...[...changedSkills.keys()],
    ...[...changedEvents.keys()].flatMap((e) => [`${app.slug}.${e}`, e]),
  ];
  if (skillTerms.length > 0) {
    for (const doc of snapshot.skills) {
      if (doc.workspace?.kind === "app" && doc.workspace.id === app.id) {
        continue;
      }
      const excerpt = wordMentionExcerpt(doc.content, skillTerms);
      if (excerpt !== null) {
        mentioned.push({
          kind: "skill_mention",
          workspace: doc.workspace,
          workspace_name: doc.workspace_name,
          file: doc.file,
          excerpt,
        });
        noteWorkspace(
          doc.workspace,
          doc.workspace_name,
          `skill ${doc.file} mentions ${app.slug} contract`,
        );
      }
    }
  }

  const affected_workspaces = [...affected.values()].sort((a, b) =>
    workspaceKey(a.workspace).localeCompare(workspaceKey(b.workspace)),
  );

  return ok({
    app: app.id as Id<"app">,
    slug: app.slug,
    app_name: app.name,
    declared,
    mentioned,
    affected_workspaces,
  });
}

// P12 경계: impact.read는 user(UI)와 Home agent만 부른다.
function isImpactReaderAllowed(
  ledgerPath: string,
  actorHeader: string,
  conditions: Readonly<Record<string, unknown>>,
): Result<boolean> {
  const actor = parseActor(actorHeader);
  if (actor === undefined) return ok(false);
  if (actor.kind === "user") return ok(true);
  if (actor.kind !== "agent") return ok(false);
  if (conditions["project"] !== undefined || conditions["app"] !== undefined) {
    return ok(false);
  }
  const opened = openConnection(ledgerPath);
  if (!opened.ok) return opened;
  try {
    const row = loadSession({ sql: opened.value.sql }, actor.id);
    if (row === undefined) return ok(false);
    return ok(workspaceOf(row) === null);
  } finally {
    opened.value.close();
  }
}

export const workspaceReaderWiring: WiringFactory = () => ({
  name: "workspace-reader",
  build(ctx) {
    const routeKey = `${impactRead.resource}/${impactRead.method}`;
    return ok({
      memory: [
        [
          routeKey,
          async (auth, raw) => {
            const allowed = isImpactReaderAllowed(
              ctx.ledgerPath,
              auth.actor,
              auth.conditions,
            );
            if (!allowed.ok) return allowed;
            if (!allowed.value) {
              return err({
                code: "forbidden",
                message: "only user or Home agent reads workspace impact",
              });
            }
            const parsed = impactTargetSchema.safeParse(raw);
            if (!parsed.success) {
              return err({
                code: "invalid_input",
                message: "invalid impact read target",
              });
            }
            const opened = openConnection(ctx.ledgerPath);
            if (!opened.ok) {
              return err({
                code: "unavailable",
                message: "ledger is unavailable",
              });
            }
            try {
              return await scanImpact(
                {
                  sql: opened.value.sql,
                  dataRoot: ctx.root.path,
                  objects: ctx.objects,
                  receivers: receiversOf(ctx, (message) =>
                    ctx.telemetry.logger.warn({
                      component: "workspace-reader",
                      event: "receivers_not_read",
                      fields: { message },
                    }),
                  ),
                },
                parsed.data,
              );
            } finally {
              opened.value.close();
            }
          },
        ],
      ],
    });
  },
});
