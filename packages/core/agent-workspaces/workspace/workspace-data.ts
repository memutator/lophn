import { err, ok, type Result } from "../../../base/mod.ts";
import type { App } from "../../../protocol/apps/apps.ts";
import {
  appToolIndex,
  appTools,
} from "../../../protocol/apps/declaration/read.ts";
import {
  appGet,
  appList,
  appUsage,
  packagesList,
} from "../../../protocol/apps/mod.ts";
import { a2aSessionList } from "../../../protocol/lophn-agent/a2a.ts";
import {
  agentList,
  isLophn,
  workspaceKindOf,
} from "../../../protocol/lophn-agent/mod.ts";
import { projectApi, worktreesGet } from "../../../protocol/projects/mod.ts";
import type { ResolvedAgent } from "../../lophn-agent/agents/mod.ts";
import {
  type TurnPromptInput,
  type WorkspaceAgent,
} from "../../lophn-agent/prompt-assembly/mod.ts";
import { type CoreCall, readOf } from "../../lophn-agent/run-loop/core-call.ts";
import type { ArtifactEntry } from "./artifact-list.ts";
import {
  type FolderScope,
  type WorkspaceWorktreeFact,
  workspaceScope,
} from "./workspace-folders.ts";
import {
  type FolderRead,
  type WorkspaceAppItem,
  type WorkspaceData,
  type WorkspaceProject,
  type WorkspaceProjectItem,
  workspaceInfo,
} from "./workspace-info.ts";

// workspace 폴더를 data root에서 찾고 만드는 file system 접근이다. 조립(runtime entry)이 꽂는다.
export type WorkspaceFiles = {
  // workspace의 `skills/` 폴더. null은 Home이다. data root를 모르면 null.
  skillsFolder(
    workspace: { kind: "project" | "app"; id: string } | null,
  ): string | null;
  // 전역 개인 skill 보관소(`<LOPHN_HOME>/skills`). Home만 쓴다. data root를 모르면 null.
  globalSkillsFolder?(): string | null;
  // 기계의 plugin 폴더(`<LOPHN_HOME>/plugins`). Home만 쓴다. data root를 모르면 null.
  pluginsFolder?(): string | null;
  // workspace의 `tools/` 폴더. null은 Home이다. data root를 모르면 null.
  toolsFolder?(
    workspace: { kind: "project" | "app"; id: string } | null,
  ): string | null;
  // project·앱 workspace의 `artifacts/` 폴더. data root를 모르면 null.
  artifactsFolder(workspace: {
    kind: "project" | "app";
    id: string;
  }): string | null;
  // workspace의 data 폴더. 폴더 자체는 core가 workspace를 만들 때 이미 만든다.
  dataFolder(workspace: { kind: "project" | "app"; id: string }): string | null;
  // project의 `workflows/` 폴더. data root를 모르면 null.
  workflowsFolder(project: string): string | null;
  ensureDir(path: string): Promise<void>;
  listArtifacts(folder: string): Promise<readonly ArtifactEntry[]>;
};

// prompt의 workspace 정보 재료를 turn의 agent 자격으로 core 읽기에서 모은다. turn마다 한 번 읽는다.
// file tool이 닿는 폴더(scope)도 같은 읽기에서 나온다. 읽은 값만 모아 workspace-folders의 규칙(workspaceScope)에 넘긴다.

type WorkspaceRead = {
  workspace: WorkspaceData;
  scope: FolderScope;
  // 부모·형제·자식의 `ses_id handle` 줄. prompt 글이 아니라 판 비교(team_changed)만 쓴다.
  team: string[];
};

// workspace 정보의 앱 목록 예산(글자 수). 고정값이라 session을 시작할 때 정한 것과 같다.
const WORKSPACE_TEXT_BUDGET = 12000;

const MAX_PAGES = 50;

async function pages<T>(
  next: (
    cursor: string | undefined,
  ) => Promise<Result<{ items: T[]; next_cursor: string | null }>>,
): Promise<Result<T[]>> {
  const items: T[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const read = await next(cursor);
    if (!read.ok) return read;
    items.push(...read.value.items);
    if (read.value.next_cursor === null) return ok(items);
    cursor = read.value.next_cursor;
  }
  return err({ code: "unavailable", message: "the list is too long" });
}

type ProjectRecord = {
  id: string;
  name: string;
  title: string;
  purpose: string;
  folders: readonly FolderRead[];
};

function workspaceProject(project: ProjectRecord): WorkspaceProject {
  return {
    id: project.id,
    name: project.name,
    title: project.title,
    purpose: project.purpose,
    folders: project.folders.map((f) => ({
      path: f.path,
      description: f.description,
    })),
  };
}

async function readWorkspaceData(
  call: CoreCall,
  agent: ResolvedAgent,
  files: WorkspaceFiles,
  deployed: ReadonlySet<string>,
  worktreeId?: string | null,
): Promise<Result<WorkspaceRead>> {
  const { workspace } = agent;
  const projects = new Map<string, ProjectRecord>();
  const projectOf = async (id: string): Promise<Result<ProjectRecord>> => {
    const known = projects.get(id);
    if (known !== undefined) return ok(known);
    const read = await readOf(call, projectApi.get, { project: id });
    if (!read.ok) return read;
    projects.set(id, read.value.project);
    return ok(read.value.project);
  };
  const appRecords = new Map<string, App>();
  const appOf = async (id: string): Promise<Result<App>> => {
    const known = appRecords.get(id);
    if (known !== undefined) return ok(known);
    const read = await readOf(call, appGet, { app: id });
    if (!read.ok) return read;
    appRecords.set(id, read.value.app);
    return ok(read.value.app);
  };
  // active 앱 전체. home의 앱 목록이 쓴다.
  let activeApps: Promise<Result<App[]>> | undefined;
  const readActiveApps = () =>
    (activeApps ??= pages(async (cursor) => {
      const read = await readOf(call, appList, {
        status: "active",
        ...(cursor === undefined ? {} : { cursor }),
      });
      return read.ok
        ? ok({ items: read.value.apps, next_cursor: read.value.next_cursor })
        : read;
    }).then((read) => {
      if (read.ok) {
        for (const a of read.value) appRecords.set(a.id, a);
      }
      return read;
    }));

  let project: WorkspaceProject | null = null;
  let app: WorkspaceData["app"] = null;
  let release: WorkspaceData["release"] = null;
  let projectFolders: string[] = [];
  let worktree: WorkspaceWorktreeFact | null = null;
  let appSource: string | null = null;
  let appFolders: string[] = [];

  if (workspace?.kind === "project") {
    const read = await projectOf(workspace.id);
    if (!read.ok) return read;
    project = workspaceProject(read.value);
    projectFolders = read.value.folders.map((f) => f.path);
    if (worktreeId !== undefined && worktreeId !== null) {
      const wtRead = await readOf(call, worktreesGet, { worktree: worktreeId });
      if (!wtRead.ok) return wtRead;
      const rec = wtRead.value.record;
      if (rec.project_id !== workspace.id) {
        return err({
          code: "not_found",
          message: "worktree not found in this project",
        });
      }
      if (rec.status !== "ready") {
        return err({
          code: "conflict",
          message: `worktree "${rec.label}" is ${rec.status} and cannot be used`,
          details: { reason: `worktree_${rec.status}` },
        });
      }
      worktree = {
        id: rec.id,
        repoRoot: rec.repo_root,
        path: rec.path,
        branch: rec.branch,
      };
      project = {
        ...project,
        folders: [
          {
            path: rec.path,
            description: rec.branch
              ? `git worktree (${rec.branch})`
              : "git worktree",
          },
          ...project.folders.filter(
            (f) => f.path !== rec.repo_root && f.path !== rec.path,
          ),
        ],
      };
    }
  } else if (workspace?.kind === "app") {
    const read = await appOf(workspace.id);
    if (!read.ok) return read;
    const found = read.value;
    appSource = found.source_path;
    appFolders = found.folders.map((f) => f.path);
    app = {
      id: found.id,
      name: found.name,
      slug: found.slug,
      purpose: found.description,
      source: appSource,
      folders: found.folders.map((f) => ({
        path: f.path,
        description: f.description,
      })),
      declaration: appSource === null ? "lophn.ts" : `${appSource}/lophn.ts`,
    };
    if (found.active_release !== null) {
      const tools = await readOf(call, appTools, { app: found.id });
      if (tools.ok) {
        release = {
          version: tools.value.release,
          command_names: tools.value.tools.map((tool) => tool.name),
        };
      }
    }
  }

  // home: 모든 project와 앱의 목록(앱마다 공개 command와 쓰는 곳). 폴더는 읽기만 열린다.
  const projectList: WorkspaceProjectItem[] = [];
  const appItems: WorkspaceAppItem[] = [];
  const allProjectFolders: string[] = [];
  if (workspace === null) {
    const listed = await pages(async (cursor) => {
      const read = await readOf(call, projectApi.list, {
        status: "active",
        ...(cursor === undefined ? {} : { cursor }),
      });
      return read.ok
        ? ok({
            items: read.value.projects,
            next_cursor: read.value.next_cursor,
          })
        : read;
    });
    if (!listed.ok) return listed;
    const apps = await readActiveApps();
    if (!apps.ok) return apps;
    for (const record of listed.value) {
      projects.set(record.id, record);
      projectList.push({
        id: record.id,
        name: record.name,
        title: record.title,
        purpose: record.purpose,
      });
      allProjectFolders.push(...record.folders.map((f) => f.path));
    }
    // 읽기 오류는 그 덩어리만 비우고 간다.
    const index = await readOf(call, appToolIndex, {});
    const toolsOf = new Map(
      (index.ok ? index.value.apps : []).map((a) => [a.app, a.tools]),
    );
    const usage = await readOf(call, appUsage, {});
    const catalog = await pages(async (cursor) => {
      const read = await readOf(call, packagesList, {
        limit: 200,
        ...(cursor === undefined ? {} : { cursor }),
      });
      return read.ok
        ? ok({
            items: read.value.packages,
            next_cursor: read.value.next_cursor,
          })
        : read;
    });
    // package는 주인 앱의 줄에 싣는다.
    const packagesOf = new Map<string, string[]>();
    for (const pkg of catalog.ok ? catalog.value : []) {
      if (pkg.owner_app === null) continue;
      const list = packagesOf.get(pkg.owner_app) ?? [];
      list.push(...pkg.versions.map((v) => `${pkg.name}@${v.version}`));
      packagesOf.set(pkg.owner_app, list);
    }
    for (const a of apps.value) {
      const tools = (toolsOf.get(a.id) ?? []).filter((t) => t.public);
      const toolNames = new Set(tools.map((t) => t.name));
      const uses = !usage.ok
        ? []
        : usage.value.uses.filter(
            (u) => u.app === a.id && toolNames.has(u.tool),
          );
      appItems.push({
        id: a.id,
        name: a.name,
        slug: a.slug,
        purpose: a.description,
        packages: packagesOf.get(a.id) ?? [],
        // 앱의 command는 그 skill이 이 session에 닿을 때만 싣는다(배포). 닿지 않은 앱은 이름만 있고 command는 부를 때 푼다.
        commands: deployed.has(a.id)
          ? tools.map((t) => ({
              key: t.name,
              effect: t.effect,
              description: t.description,
            }))
          : [],
        usedBy: uses.map((u) => ({
          tool: u.tool,
          workspace:
            (u.workspace.kind === "project"
              ? projects.get(u.workspace.id)?.name
              : appRecords.get(u.workspace.id)?.name) ?? u.workspace.id,
        })),
      });
    }
  }

  // 부를 수 있는 agent는 정의 목록(전역과 이 workspace의 범위 agent, 이 workspace의 lophn)의 handle·이름과 한 줄 목적이다. 자기 자신도 넣는다: 다른 workspace의 자기에게 call할 수 있다.
  const listed = await readOf(call, agentList, {});
  if (!listed.ok) return listed;
  const agents: WorkspaceAgent[] = listed.value.agents
    .filter((row) => row.issues.length === 0)
    .map((row) => ({
      handle: row.handle,
      name: row.name,
      ...(isLophn(row.agent) ? {} : { id: row.agent }),
      // lophn은 workspace마다 하나이고 workspace를 빼면 부른 쪽의 것이라 범위 표시를 달지 않는다.
      ...(row.workspace === null || isLophn(row.agent) ? {} : { scoped: true }),
      ...(row.description === undefined
        ? {}
        : { description: row.description }),
    }));

  // custom은 agents처럼 팀도 보지 않는다. 읽지 못하면 팀 밖과 같다.
  const team: string[] = [];
  if (agent.runtime !== "custom") {
    const read = await readOf(call, a2aSessionList, {});
    if (read.ok) {
      // root의 형제(사람이 연 session끼리)는 팀이 아니다. 열고 닫을 때마다 모든 root session의 prompt가 달라지지 않게 한다.
      const spawned = read.value.sessions.some(
        (one) => one.relation === "parent",
      );
      for (const member of read.value.sessions) {
        if (member.state === "dead") continue;
        if (member.relation === "sibling" && !spawned) continue;
        team.push(`${member.session} ${member.agent}`);
      }
    }
  }

  // project workspace의 turn 시작에 workflows 폴더를 만든다(없는 허용 폴더는 file scope가 건너뛴다). 만들지 못하면 범위에서 빠진 채 간다.
  let workflowsFolder: string | null = null;
  if (workspace?.kind === "project") {
    const folder = files.workflowsFolder(workspace.id);
    if (folder !== null) {
      try {
        await files.ensureDir(folder);
        workflowsFolder = folder;
      } catch {
        /* 폴더가 없으면 범위에서 빠진다 */
      }
    }
  }

  // Home·project·앱 workspace의 turn 시작에 skills 폴더를 만든다(workflows와 같다).
  let skillsFolder: string | null = null;
  {
    const folder = files.skillsFolder(workspace);
    if (folder !== null) {
      try {
        await files.ensureDir(folder);
        skillsFolder = folder;
      } catch {
        /* 폴더가 없으면 범위에서 빠진다 */
      }
    }
  }

  // Home workspace의 turn 시작에 전역 개인 skill 폴더를 만든다(skills와 같다).
  let globalSkillsFolder: string | null = null;
  if (workspace === null) {
    const folder = files.globalSkillsFolder?.() ?? null;
    if (folder !== null) {
      try {
        await files.ensureDir(folder);
        globalSkillsFolder = folder;
      } catch {
        /* 폴더가 없으면 범위에서 빠진다 */
      }
    }
  }

  // Home workspace의 turn 시작에 plugin 폴더를 만든다(skills와 같다).
  let pluginsFolder: string | null = null;
  if (workspace === null) {
    const folder = files.pluginsFolder?.() ?? null;
    if (folder !== null) {
      try {
        await files.ensureDir(folder);
        pluginsFolder = folder;
      } catch {
        /* 폴더가 없으면 범위에서 빠진다 */
      }
    }
  }

  // Home·project·앱 workspace의 turn 시작에 tools 폴더를 만든다(skills와 같다).
  let toolsFolder: string | null = null;
  {
    const folder = files.toolsFolder?.(workspace) ?? null;
    if (folder !== null) {
      try {
        await files.ensureDir(folder);
        toolsFolder = folder;
      } catch {
        /* 폴더가 없으면 범위에서 빠진다 */
      }
    }
  }

  // project·앱 workspace의 turn 시작에 artifacts 폴더를 만든다(workflows와 같다).
  let artifacts: WorkspaceData["artifacts"] = null;
  if (workspace !== null) {
    const folder = files.artifactsFolder(workspace);
    if (folder !== null) {
      try {
        await files.ensureDir(folder);
        artifacts = {
          folder,
          items: await files.listArtifacts(folder).catch(() => []),
        };
      } catch {
        /* 폴더가 없으면 범위에서 빠진다 */
      }
    }
  }

  const scope = workspaceScope({
    workspace,
    projectFolders,
    worktree,
    appSource,
    appFolders,
    dataFolder: workspace === null ? null : files.dataFolder(workspace),
    allProjectFolders,
    calledFromWorkspace: agent.called_from !== null,
    workflowsFolder,
    skillsFolder,
    globalSkillsFolder,
    pluginsFolder,
    toolsFolder,
    artifactsFolder: artifacts?.folder ?? null,
  });
  return ok({
    workspace: {
      self: { name: agent.name },
      project,
      app,
      agents,
      apps: appItems,
      projects: projectList,
      release,
      workflowsFolder,
      skillsFolder,
      globalSkillsFolder,
      pluginsFolder,
      artifacts,
    },
    scope,
    team,
  });
}

// prompt가 받는 workspace 값과 file 범위다. 글은 여기서 정해 harness는 workspace 종류만 안다.
export async function workspaceData(
  call: CoreCall,
  agent: ResolvedAgent,
  files: WorkspaceFiles,
  // 이 session에 닿는 앱(id)이다(`reachedAppIds`: 받는 배포 가운데 그 앱의 지금 public skill이 있다).
  deployedApps: ReadonlySet<string>,
  worktreeId?: string | null,
): Promise<
  Result<{
    workspace: TurnPromptInput["workspace"];
    scope: WorkspaceRead["scope"];
  }>
> {
  const read = await readWorkspaceData(
    call,
    agent,
    files,
    deployedApps,
    worktreeId,
  );
  if (!read.ok) return read;
  const { workspace, scope, team } = read.value;
  return ok({
    workspace: {
      text: workspaceInfo(
        workspaceKindOf(agent.workspace),
        workspace,
        WORKSPACE_TEXT_BUDGET,
      ),
      agents: workspace.agents,
      team,
    },
    scope,
  });
}
