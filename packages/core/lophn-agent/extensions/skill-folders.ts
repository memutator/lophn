import { isAbsolute } from "node:path";
import process from "node:process";
import { homeOf } from "../../../base/mod.ts";
import type {
  AgentWorkspace,
  SkillDeployment,
  WorkspaceKind,
} from "../../../protocol/lophn-agent/mod.ts";
import { appSkills } from "../../../protocol/apps/declaration/read.ts";
import { gatherDeployments } from "./deployments.ts";
import {
  globalDeployedSkillsSetting,
  skillFoldersSetting,
  skillsOffSetting,
} from "./settings.ts";
import { createListSettingsReader } from "../../config/mod.ts";
import { settingsList } from "../../../protocol/config/mod.ts";
import {
  discoverSkills,
  type WorkspaceSkills,
  SKILL_BODY_MAX_BYTES,
  sharedFor,
  type SharedSkill,
  type SkillEntry,
  type SkillFiles,
} from "./skills.ts";
import { createNodeSkillFiles } from "./adapters/node-fs.ts";
import type { SkillSnapshotDeps } from "./skill-read.ts";
import {
  EMPTY_PROJECT_EXTENSIONS,
  parseProjectExtensions,
  type ProjectExtensions,
  workspaceSkillsOf,
  type ProjectLayer,
} from "./project-settings.ts";
import { type CoreCall, readOf } from "../run-loop/core-call.ts";

// 제품 runtime의 skill 발견이다. 파일 출처는 내장 skill 폴더, 등록 순서의 설정
// `lophn-agent.extensions.skill_folders`, data root의 개인 보관소(`<LOPHN_HOME>/skills`), agent workspace의 첫 폴더나 앱 source의
// `.lophn/skills`, agent workspace 그릇 자리의 `skills/`(workspace-data 층 규칙이 정한다, Home 포함) 다섯뿐이다. 다른 workspace의 폴더,
// 상위 폴더, 다른 harness 보관소(`.agents/skills` 포함), 원격은 열지 않는다. 배포한 앱 skill(공유 층)은 파일을 열지 않고 core의
// `app.skills`가 bundle에서 읽어 준 본문을 쓴다. 층은 내장, 공유, 전역(등록 폴더와 개인 보관소), project·app, workspace-data 순이다.

// 내장, 개인 보관소의 위치와 agent가 놓인 workspace다. null은 그 출처가 없는 것이다. 테스트는 temp 폴더를 끼운다.
type SkillStores = {
  bundled: string | null;
  personal: string | null;
  // 층을 읽을 그릇이다. null은 Home이다.
  workspace: AgentWorkspace | null;
  // 이 workspace에서 끈 이름이 든 파일이다. data root를 모르면 null이다.
  extensions_file: string | null;
  // data root다. workspace-data 폴더와 설정 파일을 여는 허락이 이 아래로 좁다.
  root: string | null;
  layer: ProjectLayer;
  sourceFolder: SkillStoreDeps["sourceFolder"];
};

// 내장 skill 폴더와 project 층 규칙은 workspace 층의 값이라 조립이 넘긴다.
type SkillStoreDeps = {
  projectLayer: ProjectLayer;
  bundledSkillsRoot: string;
  // project의 첫 등록 폴더나 앱 source 폴더를 core에 물어 안다. 읽지 못하거나 폴더가 없으면 null이다.
  sourceFolder(
    machine: CoreCall,
    workspace: AgentWorkspace,
  ): Promise<string | null>;
};

function dataRootOfEnv(): string | null {
  const home = process.env.LOPHN_HOME;
  return home !== undefined && isAbsolute(home)
    ? home.replace(/[\\/]+$/, "")
    : null;
}

export function productSkillStores(
  workspace: AgentWorkspace | null,
  deps: SkillStoreDeps,
): SkillStores {
  const root = dataRootOfEnv();
  return {
    bundled: deps.bundledSkillsRoot,
    personal: root === null ? null : `${root}/skills`,
    workspace,
    extensions_file:
      root === null ? null : deps.projectLayer.extensionsFile(root, workspace),
    root,
    layer: deps.projectLayer,
    sourceFolder: deps.sourceFolder,
  };
}

// workspace 층 설정이다(끈 skill 이름, 배포한 앱 skill 같은). 파일이 없거나 틀렸거나 읽다 던지면 빈 설정이다.
function workspaceExtensions(
  port: SkillFiles,
  file: string | null,
): ProjectExtensions {
  if (file === null) return EMPTY_PROJECT_EXTENSIONS;
  try {
    const read = port.read(file, SKILL_BODY_MAX_BYTES);
    if (read === null || !read.complete) return EMPTY_PROJECT_EXTENSIONS;
    const parsed = parseProjectExtensions(read.text);
    return parsed.ok ? parsed.value : EMPTY_PROJECT_EXTENSIONS;
  } catch {
    return EMPTY_PROJECT_EXTENSIONS;
  }
}

// workspace 그릇 자리의 `skills/` 폴더다. 아직 없는 폴더는 발견이 skill이 없는 것으로 넘긴다.
function workspaceDataSkills(stores: SkillStores): string | null {
  return stores.root === null
    ? null
    : stores.layer.workspaceDataSkillsFolder(stores.root, stores.workspace);
}

// 읽지 못하거나 폴더가 없으면 그 층이 없는 것이다.
async function workspaceSkillsOfStores(
  machine: CoreCall,
  stores: SkillStores,
): Promise<WorkspaceSkills | null> {
  if (stores.workspace === null) return null;
  return workspaceSkillsOf(
    stores.layer,
    stores.workspace,
    await stores.sourceFolder(machine, stores.workspace),
  );
}

// 배포 기록이 가리킨 앱 skill이다: 그 앱(id)의 active release가 내놓은 public skill 가운데 배포한 이름만이다. 다른 컴퓨터의 앱이면
// 캐시에서 읽는다. 같은 이름은 이 컴퓨터 앱이 먼저고 slug 앞선 앱의 것만 남긴다. 앱 자기 workspace에서는 이 컴퓨터 자기 앱이 `app` 층으로
// 이미 보이므로 싣지 않는다. 읽지 못하면 공유 skill이 없는 것으로 본다.
export async function sharedSkillsOf(
  machine: CoreCall,
  deployed: readonly SkillDeployment[],
  workspace: AgentWorkspace | null,
): Promise<readonly SharedSkill[]> {
  if (deployed.length === 0) return [];
  const localApps = [
    ...new Set(
      deployed
        .filter((entry) => entry.machine === undefined)
        .map((entry) => entry.app),
    ),
  ];
  const remoteSeen = new Set<string>();
  const remote: { machine: string; app: string }[] = [];
  for (const entry of deployed) {
    if (entry.machine === undefined) continue;
    const key = `${entry.machine}\0${entry.app}`;
    if (remoteSeen.has(key)) continue;
    remoteSeen.add(key);
    remote.push({ machine: entry.machine, app: entry.app });
  }
  const read = await readOf(machine, appSkills, {
    apps: localApps.slice(0, 64),
    ...(remote.length === 0 ? {} : { remote: remote.slice(0, 64) as never }),
  });
  if (!read.ok) return [];
  const named = new Set(
    deployed.map(
      (entry) => `${entry.machine ?? ""}\0${entry.app}\0${entry.skill}`,
    ),
  );
  return sharedFor(
    read.value.skills
      .filter((skill) =>
        named.has(`${skill.machine ?? ""}\0${skill.app}\0${skill.name}`),
      )
      .map((skill) => {
        if (skill.machine === undefined) return skill;
        const where = skill.machine_name ?? skill.machine;
        return {
          ...skill,
          description: `(on ${where}) ${skill.description}`.slice(0, 1024),
        };
      }),
    workspace,
  );
}

// 층을 합친 목록이다. 내장 skill은 그 workspace 종류에 선언된 것만이다. 전역과 project에서 끈 것이 enabled false다.
// `agent`는 그 agent 정의가 배포받은 앱 skill이다.
export async function registeredSkillEntries(
  machine: CoreCall,
  stores: SkillStores,
  kind: WorkspaceKind,
  agent: readonly SkillDeployment[],
): Promise<readonly SkillEntry[]> {
  const { roots, off, deployed } = await globalSkillSettings(machine);
  const workspace = await workspaceSkillsOfStores(machine, stores);
  const port = productFiles(roots, stores, workspace);
  const own = workspaceExtensions(port, stores.extensions_file);
  return discoverSkills(
    port,
    {
      bundled: stores.bundled,
      registered: roots,
      personal: stores.personal,
      workspace,
      workspaceData: workspaceDataSkills(stores),
      shared: await sharedSkillsOf(
        machine,
        gatherDeployments({
          global: deployed,
          workspace: own.deployed_skills,
          agent,
        }),
        stores.workspace,
      ),
    },
    {
      kind,
      off: [...new Set([...off, ...own.skills_off])],
    },
  ).entries;
}

// turn 시작에 skill 판을 고정하는 재료다(`createSkillSnapshot`). workspace마다 폴더가 달라 port는 data root 아래
// 모든 workspace-data·project 폴더를 열 수 있다.
export function productSkillSnapshotDeps(
  machine: CoreCall,
  deps: SkillStoreDeps,
): SkillSnapshotDeps {
  const base = productSkillStores(null, deps);
  return {
    port: productFiles([], base, null),
    builtin_root: base.bundled,
    personal_store: base.personal,
    global: () => globalSkillSettings(machine),
    shared: (deployed, workspace) =>
      sharedSkillsOf(machine, deployed, workspace),
    workspace: async (workspace) => {
      const where = productSkillStores(workspace, deps);
      const workspace_skills = await workspaceSkillsOfStores(machine, where);
      const port = productFiles([], where, workspace_skills);
      const own = workspaceExtensions(port, where.extensions_file);
      return {
        workspace_skills,
        workspace_data: workspaceDataSkills(where),
        off: own.skills_off,
        deployed: own.deployed_skills,
      };
    },
  };
}

// 등록 폴더(순서대로), 전역에서 끈 skill 이름, 모든 agent에게 배포한 앱 skill이다. 읽지 못하거나 값이 틀리면 모두 없는 것으로 본다.
async function globalSkillSettings(machine: CoreCall): Promise<{
  roots: readonly string[];
  off: readonly string[];
  deployed: readonly SkillDeployment[];
}> {
  const read = await readOf(machine, settingsList, {
    keys: [
      skillFoldersSetting.key,
      skillsOffSetting.key,
      globalDeployedSkillsSetting.key,
    ],
  });
  if (!read.ok) return { roots: [], off: [], deployed: [] };
  const settings = createListSettingsReader(read.value.settings);
  return {
    roots: settings.get(skillFoldersSetting) ?? [],
    off: settings.get(skillsOffSetting) ?? [],
    deployed: settings.get(globalDeployedSkillsSetting) ?? [],
  };
}

// 등록 root·내장 폴더·개인 보관소·workspace의 `.lophn/skills`·workspace-data skill 폴더와 그 아래만 연다. symlink는 lstat로 보고 따라가지 않는다.
// ~/.lophn, ~/.config/lophn, home 자체는 등록돼 있어도 열지 않는다. 개인 보관소와 workspace-data의 skill 폴더, workspace의
// 끈 이름 파일은 data root 안의 정해진 곳만 예외로 연다.
function productFiles(
  roots: readonly string[],
  stores: SkillStores,
  workspace: WorkspaceSkills | null,
): SkillFiles {
  // data root 아래 workspace-data skill 폴더와 workspace의 설정 파일만이다.
  const projectPath = (path: string): boolean => {
    if (stores.root === null) return false;
    const { layer } = stores;
    const root = stores.root;
    const target = lexical(path);
    if (target === null) return false;
    const base = lexical(root) ?? root;
    return (
      layer.isWorkspaceDataSkills(base, target) ||
      layer.isExtensionsFile(base, target)
    );
  };
  const allowed = (path: string): boolean =>
    projectPath(path) ||
    (stores.personal !== null && under(stores.personal, path)) ||
    (!privateRoot(path) &&
      (roots.some((root) => under(root, path)) ||
        (workspace !== null && under(workspace.folder, path)) ||
        (stores.bundled !== null && under(stores.bundled, path))));

  // 허락 밖 path는 던진다. 읽기는 node adapter가 한다(symlink는 lstat로 보고 따라가지 않는다).
  const node = createNodeSkillFiles();
  const guard = (path: string): void => {
    if (!allowed(path)) {
      throw new Error("skill path is outside the registered folder");
    }
  };
  return {
    list(dir) {
      guard(dir);
      const kind = node.kind(dir);
      if (kind === null) return null;
      if (kind !== "dir") {
        throw new Error("skill folder is not a plain directory");
      }
      return node.list(dir);
    },
    kind(path) {
      guard(path);
      return node.kind(path);
    },
    read(path, maxBytes) {
      guard(path);
      return node.read(path, maxBytes);
    },
  };
}

function under(root: string, path: string): boolean {
  const base = lexical(root);
  const target = lexical(path);
  if (base === null || target === null) return false;
  const separator = base.includes("\\") ? "\\" : "/";
  return target === base || target.startsWith(`${base}${separator}`);
}

function privateRoot(path: string): boolean {
  const home = homeOf(process.env, process.platform);
  if (home === undefined) return false;
  const base = lexical(home);
  const target = lexical(path);
  if (base === null || target === null) return false;
  if (target === base) return true;
  // lexical은 Windows 경로를 `\`로 잇는다.
  const separator = base.includes("\\") ? "\\" : "/";
  for (const suffix of [".lophn", `.config${separator}lophn`] as const) {
    const root = `${base}${separator}${suffix}`;
    if (target === root || target.startsWith(`${root}${separator}`)) {
      return true;
    }
  }
  return false;
}

// `.`와 `..`만 접고 symlink는 풀지 않는다. 절대 경로가 아니면 null이다.
function lexical(path: string): string | null {
  const windows = /^[A-Za-z]:[\\/]/.test(path);
  if (!windows && !path.startsWith("/")) return null;
  const drive = windows ? path.slice(0, 2) : "";
  const body = windows ? path.slice(2) : path;
  const kept: string[] = [];
  for (const piece of body.split(/[\\/]+/)) {
    if (piece === "" || piece === ".") continue;
    if (piece === "..") {
      if (kept.length === 0) return null;
      kept.pop();
      continue;
    }
    kept.push(piece);
  }
  return windows ? `${drive}\\${kept.join("\\")}` : `/${kept.join("/")}`;
}
