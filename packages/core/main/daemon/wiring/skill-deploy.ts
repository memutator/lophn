// skill 배포의 조립. 배포 기록은 네 자리에 있다: 전역 설정, workspace `extensions.json`, agent 정의의 `deployed_skills`, 터미널 coding agent(harness)의 설정 `coding-agent.deployed_skills`.
// 앞의 셋은 lophn agent의 session에 닿는 `{app, skill}` 목록이다. harness 자리는 `{source, harness, scope, account}` 목록이고(앱 skill과 lophn 내장 skill이 같은 기록이다)
// harness의 skill 폴더로 복사된다(`lophn harness sync-skills`). 여기서 층(layer)은 받는 쪽(global|workspace|agent|harness)이고, harness 안의 user·project 구분은 scope라 부른다.
// 이 module이 층을 읽고 쓰고, 한 session에 닿는 배포를 합치고(Gate, 호출 판정, 앱 삭제가 같은 읽기를 쓴다), `lophn skill deploy|undeploy|deployments`의
// 규칙(누가 묻지 않고 하는가)을 건다. 표는 없다: skill 본문은 앱의 active release bundle이 봉한 사본이고 기록은 그것을 가리킨다.
// 앱을 지우면 설정 둘은 설정 참조(`lophn-agent/extensions/objects.ts`)가, file 둘은 정리 `apps.skill-deployments`(`stripFiles`)가 거둔다.
// 보관은 네 자리 모두 기록을 두고, 읽기(`entries`의 `archived`, `list`·`receivers`·`reaching`)가 보관한 앱을 빼서 아무에게도 닿지 않게 한다. 되살리면 다시 닿는다.

import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { err, ok, type Result } from "../../../../base/mod.ts";
import type { ToolGateResult } from "../../../../protocol/approvals/mod.ts";
import { appList } from "../../../../protocol/apps/apps.ts";
import {
  appSkills,
  appTools,
} from "../../../../protocol/apps/declaration/read.ts";
import { type Id, parseActor } from "../../../../protocol/base/mod.ts";
import {
  codingAgentsBuiltinSkills,
  codingAgentsSkillPlaces,
} from "../../../../protocol/coding-agent/coding-agents.ts";
import {
  HARNESS_IDS,
  pluginHarnessIdSchema,
} from "../../../../protocol/coding-agent/harness-id.ts";
import {
  type AgentId,
  type AgentWorkspace,
  BUILTIN_SKILLS,
  CODING_DEPLOYED_SKILLS_SETTING_KEY,
  codingDeployedSkillsSetting,
  type HarnessDeployment,
  isLophn,
  LOPHN_HOME_ID,
  lophnIdOf,
  type SkillDeployment,
  type SkillDeploymentRow,
  sameHarnessDeployment,
  skillsDeploy,
  skillsDeployments,
  skillsUndeploy,
  workspaceOfKey,
  workspaceOfLophn,
} from "../../../../protocol/lophn-agent/mod.ts";
import {
  type Requester,
  requesterName,
} from "../../../../protocol/machine/requester.ts";
import type {
  AuthenticatedContext,
  Output,
  Sql,
} from "../../../../protocol/server/mod.ts";
import { PROJECT_LAYER } from "../../../agent-workspaces/workspace/project-layer.ts";
import type { AppAccess } from "../../../approvals/approvals.ts";
import {
  appStatusOf,
  declaredPublicSkillsOf,
  publicSkillsOf,
} from "../../../apps/lookups.ts";
import { loadApp, loadApps } from "../../../apps/registration/store.ts";
import { accountFolder } from "../../../harness-accounts/layout.ts";
import { listHarnessAccounts } from "../../../harness-accounts/store.ts";
import { platformEntryUrl } from "../../../install-and-update/mod.ts";
import type { AgentFileSystem } from "../../../lophn-agent/agents/ports.ts";
import {
  createAgentStore,
  updateAgentDeployedSkills,
} from "../../../lophn-agent/agents/store.ts";
import {
  appReached,
  globalDeployedSkillsSetting,
  receivedFromLayers,
  skillsOffSetting,
} from "../../../lophn-agent/extensions/mod.ts";
import {
  checkProjectExtensionsHash,
  EMPTY_PROJECT_EXTENSIONS,
  type ProjectExtensions,
  parseProjectExtensions,
  serializeProjectExtensions,
} from "../../../lophn-agent/extensions/project-settings.ts";
import {
  type BuiltinSkillFiles,
  readBuiltinSkills,
} from "../../../lophn-agent/extensions/skills.ts";
import { fileHash } from "../../../lophn-agent/extensions/workspace-store.ts";
import { ledgerSnapshot } from "../../../lophn-agent/session/rewind/files.ts";
import { workspaceDepsOf } from "../../../lophn-agent/workspaces/mod.ts";
import {
  projectFolderPaths,
  projectIds,
  projectStatusOf,
} from "../../../projects/lookups.ts";
import { loadProjectWorktrees } from "../../../projects/worktrees/store.ts";
import {
  type FetchedRemoteSkill,
  readRemoteAppSkillMeta,
  writeRemoteAppSkillCache,
} from "../../../remote/remote-skills.ts";
import { turnOfCredential } from "../../../server/identity/model.ts";
import type { MemoryHandler } from "../../../server/mod.ts";
import type { WiringContext } from "./context.ts";
import { agentDirectory, workspaceNameOf } from "./lophn-agent-team.ts";

// 동기 file API는 core 프로세스의 module graph에 정적으로 두지 않는다. adapter는 URL로 연다.
const NODE_AGENT_FILES = platformEntryUrl(import.meta.url, "agentNodeFs").href;
const { createNodeAgentFiles } = (await import(NODE_AGENT_FILES)) as {
  createNodeAgentFiles(): AgentFileSystem;
};

type Query = Pick<Sql, "get" | "all">;

// `{app, skill}` 목록을 가진 자리다. harness 자리는 모양이 달라 따로 다룬다(`HarnessTarget`).
type Layer =
  | { layer: "global" }
  | { layer: "workspace"; workspace: AgentWorkspace | null }
  | { layer: "agent"; agent: AgentId };

// harness 자리 하나: 어느 harness의 어느 scope(user 또는 project 하나)·어느 계정인가. 어느 skill인가(source)는 부르는 쪽이 더한다.
type HarnessTarget = { layer: "harness" } & Pick<
  HarnessDeployment,
  "harness" | "scope" | "account"
>;
type Target = Layer | HarnessTarget;

export type DeployWho = { agent: AgentId; workspace: AgentWorkspace | null };

// 한 배포 기록과 그 자리다. `workspace`는 workspace 층이나 agent가 속한 workspace(undefined는 전역·harness)이고 null은 Home이다.
export type DeploymentEntry = {
  app: string;
  slug: string | null;
  skill: string;
  machine?: Id<"mch">;
  machineName?: string;
  // 그 앱의 active release가 그 skill을 public으로 내놓는가. 앱이 보관돼도 그대로다(`archived`가 따로 말한다).
  provided: boolean;
  layer: SkillDeploymentRow["layer"];
  at: string | null;
  workspace: AgentWorkspace | null | undefined;
  active: boolean;
};

// 목록은 그 앱이 보관됐는지도 싣는다. 보관한 앱의 기록은 그대로 두고 아무도 받지 않으며 되살리면 다시 닿는다.
// `detail`은 화면 한 줄에 쓰는 자리 이름이다(harness 기록은 `<harness>@<scope>#<account>`). 같은 층의 자리를 한 줄로 묶는 `at`과 다르다.
type HeldEntry = DeploymentEntry & { archived: boolean; detail: string | null };

type Ctx = Pick<
  WiringContext,
  "ledgerPath" | "root" | "settings" | "settingsUpdate"
> & {
  peek?: Partial<Pick<WiringContext["peek"], "machineLinks" | "remoteSkills">>;
  clock?: Pick<WiringContext["clock"], "now">;
};

const REMOTE_DEPLOY_DEADLINE_MS = 8000;

function unavailable(what: string): Result<never> {
  return err({ code: "unavailable", message: what });
}

function sameDeployment(a: SkillDeployment, b: SkillDeployment): boolean {
  return (
    (a.machine ?? undefined) === (b.machine ?? undefined) &&
    a.app === b.app &&
    a.skill === b.skill
  );
}

const harnessText = (
  place: Pick<HarnessDeployment, "harness" | "scope" | "account">,
  projectName: (id: string) => string,
): string =>
  `${place.harness}@${place.scope === "user" ? "user" : `project:${projectName(place.scope.project)}`}#${place.account}`;

function layerName(layer: Layer): string {
  return layer.layer === "workspace"
    ? `workspace ${layer.workspace?.id ?? "home"}`
    : layer.layer === "agent"
      ? `agent ${layer.agent}`
      : layer.layer;
}

// 모든 workspace에 `lophn`이 있어서 handle만으로는 어느 것인지 모른다: `deployments`는 lophn 옆에 그 workspace를 적는다.
function agentLabel(
  info: { id: string; handle: string },
  deps: ReturnType<typeof workspaceDepsOf>,
  slugs: ReadonlyMap<string, string>,
): string {
  if (!isLophn(info.id)) return info.handle;
  return `${info.handle}@${placeName(workspaceOfLophn(info.id), deps, slugs)}`;
}

// workspace를 사람이 읽는 이름으로: `home`, project 이름, 앱 slug. 이름이 없으면 id다.
function placeName(
  workspace: AgentWorkspace | null,
  deps: ReturnType<typeof workspaceDepsOf>,
  slugs: ReadonlyMap<string, string>,
): string {
  if (workspace === null) return "home";
  return workspace.kind === "project"
    ? (deps.projects.project(workspace.id as never)?.name ?? workspace.id)
    : (slugs.get(workspace.id) ?? workspace.id);
}

// 층 하나의 읽기와 쓰기, 한 session에 닿는 배포 합치기, 앱 지움 때의 정리다. 상태가 없어 부르는 쪽이 ctx로 만든다.
export function createSkillDeployments(ctx: Ctx) {
  const root = ctx.root.path;
  const snapshot = <T>(read: (sql: Query) => T): Result<T> =>
    ledgerSnapshot(ctx.ledgerPath, (lookup) => read(lookup.sql));

  async function readWorkspaceRaw(
    workspace: AgentWorkspace | null,
  ): Promise<Result<string | null>> {
    try {
      return ok(
        await readFile(PROJECT_LAYER.extensionsFile(root, workspace), "utf8"),
      );
    } catch (thrown) {
      if ((thrown as { code?: string }).code === "ENOENT") return ok(null);
      return unavailable("the workspace settings file could not be read");
    }
  }

  async function readWorkspaceSnapshot(
    workspace: AgentWorkspace | null,
  ): Promise<Result<{ value: ProjectExtensions; hash: string | null }>> {
    const raw = await readWorkspaceRaw(workspace);
    if (!raw.ok) return raw;
    if (raw.value === null) {
      return ok({ value: EMPTY_PROJECT_EXTENSIONS, hash: null });
    }
    const parsed = parseProjectExtensions(raw.value);
    return parsed.ok
      ? ok({ value: parsed.value, hash: fileHash(raw.value) })
      : unavailable("the workspace settings file is invalid");
  }

  async function readWorkspace(
    workspace: AgentWorkspace | null,
  ): Promise<Result<ProjectExtensions>> {
    const found = await readWorkspaceSnapshot(workspace);
    return found.ok ? ok(found.value.value) : found;
  }

  async function writeWorkspaceCas(
    workspace: AgentWorkspace | null,
    expectedHash: string | null,
    value: ProjectExtensions,
  ): Promise<Result<void>> {
    const current = await readWorkspaceRaw(workspace);
    if (!current.ok) return current;
    const matched = checkProjectExtensionsHash(current.value, expectedHash);
    if (!matched.ok) return matched;
    const file = PROJECT_LAYER.extensionsFile(root, workspace);
    const tmp = `${file}.${crypto.randomUUID()}.tmp`;
    try {
      await mkdir(dirname(file), { recursive: true });
      await writeFile(tmp, serializeProjectExtensions(value), "utf8");
      await rename(tmp, file);
    } catch {
      await rm(tmp, { force: true }).catch(() => undefined);
      return unavailable("the workspace settings file could not be written");
    }
    return ok(undefined);
  }

  async function read(target: Layer): Promise<Result<SkillDeployment[]>> {
    if (target.layer === "global") {
      return ok([...(ctx.settings.get(globalDeployedSkillsSetting) ?? [])]);
    }
    if (target.layer === "workspace") {
      const found = await readWorkspace(target.workspace);
      return found.ok ? ok(found.value.deployed_skills) : found;
    }
    const info = snapshot((sql) => agentDirectory(sql).agent(target.agent));
    if (!info.ok) return info;
    return info.value === null
      ? err({ code: "not_found", message: "agent not found" })
      : ok([...info.value.deployedSkills]);
  }

  // 최신 내용을 읽고 transform을 적용한 뒤 hash CAS로 쓴다. 그 사이 사람이 저장해 conflict가 나면 한 번 다시 읽어 합친다.
  async function update(
    target: Layer,
    transform: (
      current: readonly SkillDeployment[],
    ) => SkillDeployment[] | null,
  ): Promise<Result<boolean>> {
    if (target.layer === "global") {
      const current = [
        ...(ctx.settings.get(globalDeployedSkillsSetting) ?? []),
      ];
      const next = transform(current);
      if (next === null) return ok(false);
      const written = ctx.settingsUpdate([
        { key: globalDeployedSkillsSetting.key, action: "set", value: next },
      ]);
      return !written.ok || written.value.rejected.length > 0
        ? unavailable("the global deployments could not be saved")
        : ok(true);
    }
    if (target.layer === "workspace") {
      for (let attempt = 0; attempt < 2; attempt++) {
        const current = await readWorkspaceSnapshot(target.workspace);
        if (!current.ok) return current;
        const next = transform(current.value.value.deployed_skills);
        if (next === null) return ok(false);
        const written = await writeWorkspaceCas(
          target.workspace,
          current.value.hash,
          { ...current.value.value, deployed_skills: next },
        );
        if (written.ok) return ok(true);
        if (written.error.code !== "conflict" || attempt === 1) return written;
      }
      return err({ code: "conflict", message: "extensions file hash changed" });
    }
    const workspace = isLophn(target.agent)
      ? workspaceOfLophn(target.agent)
      : null;
    const name =
      workspace === null
        ? ok(null)
        : snapshot((sql) => workspaceNameOf(sql, workspace));
    if (!name.ok) return name;
    return updateAgentDeployedSkills(
      createAgentStore(createNodeAgentFiles(), root),
      target.agent,
      transform,
      name.value ?? undefined,
    );
  }

  async function write(
    target: Layer,
    next: SkillDeployment[],
  ): Promise<Result<void>> {
    const written = await update(target, () => next);
    return written.ok ? ok(undefined) : written;
  }

  // coding agent(harness)에게 배포한 기록이다. 새 settings면 빈 목록이다.
  const readHarness = (): HarnessDeployment[] => [
    ...(ctx.settings.get(codingDeployedSkillsSetting) ?? []),
  ];

  function writeHarness(next: HarnessDeployment[]): Result<void> {
    const written = ctx.settingsUpdate([
      {
        key: CODING_DEPLOYED_SKILLS_SETTING_KEY,
        action: "set",
        value: next,
      },
    ]);
    return !written.ok || written.value.rejected.length > 0
      ? unavailable("the harness deployments could not be saved")
      : ok(undefined);
  }

  // 한 session이 받는 배포다. 세 층(전역, 그 workspace, 그 agent)을 `receivedFromLayers`로 모은다: turn 길(`deploymentsOf`)과 같은 한 규칙이고,
  // 한 층이라도 읽지 못하면 받는 배포가 없다(fails closed).
  async function reaching(who: DeployWho): Promise<SkillDeployment[]> {
    const workspace = await readWorkspace(who.workspace);
    const agent = snapshot((sql) => agentDirectory(sql).agent(who.agent));
    return receivedFromLayers({
      global: {
        deployed: ctx.settings.get(globalDeployedSkillsSetting) ?? [],
        off: ctx.settings.get(skillsOffSetting) ?? [],
      },
      workspace: workspace.ok
        ? {
            deployed: workspace.value.deployed_skills,
            off: workspace.value.skills_off,
          }
        : null,
      agent: agent.ok
        ? {
            deployed: [...(agent.value?.deployedSkills ?? [])],
            off: [...(agent.value?.skillsOff ?? [])],
          }
        : null,
    });
  }

  async function remoteCallTimed(
    device: string,
    call: { resource: string; method: string; body: unknown },
    by: Requester,
  ): Promise<Result<unknown>> {
    const links = ctx.peek?.machineLinks;
    if (links === undefined) {
      return unavailable("other computers are not reachable");
    }
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<Result<never>>((resolve) => {
      timer = setTimeout(
        () => resolve(unavailable("the other computer did not answer in time")),
        REMOTE_DEPLOY_DEADLINE_MS,
      );
    });
    try {
      return await Promise.race([
        links.call(
          device,
          { ...call, deadlineMs: REMOTE_DEPLOY_DEADLINE_MS },
          by,
        ),
        late,
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  // 앱 호출이 그 session에 닿는가. 이 컴퓨터 앱은 자기 workspace의 session이거나 받는 배포 가운데 그 앱의 지금 public skill이 하나라도 있으면 닿는다.
  // 다른 컴퓨터 앱은 받는 배포 가운데 그 (기계, 앱)의 public skill이 하나라도 있으면 닿는다(꺼진 컴퓨터는 캐시된 meta로 확인).
  // `mayDeploy`는 이 session의 agent가 묻지 않고 배포할 수 있는가다(거절 문장이 쓴다).
  async function appAccess(
    who: DeployWho,
    app: string,
    machine?: string,
  ): Promise<Result<AppAccess>> {
    if (machine !== undefined) {
      const links = ctx.peek?.machineLinks;
      const computer = links
        ?.computers()
        .find((one) => one.machine === machine);
      if (computer === undefined || computer.self) {
        return err({ code: "not_found", message: "computer not found" });
      }
      const agentInfo = snapshot((sql) => agentDirectory(sql).agent(who.agent));
      const agentName = agentInfo.ok ? agentInfo.value?.name : undefined;
      const by: Requester = {
        kind: "agent",
        agent: who.agent,
        session: null,
        name: requesterName(agentName ?? who.agent),
      };
      const read = await remoteCallTimed(
        computer.device,
        {
          resource: appTools.resource,
          method: appTools.method,
          body: { app },
        },
        by,
      );
      const parsed = read.ok
        ? appTools.output.safeParse(read.value)
        : undefined;
      const received = await reaching(who);
      if (parsed?.success) {
        const skills = parsed.data.public_skills ?? [];
        return ok({
          reached: appReached(received, app, skills, machine),
          slug: parsed.data.slug,
          ...(agentName === undefined ? {} : { agent: agentName }),
          machine,
          machineName: computer.name,
          skills,
          mayDeploy: mayDeployWithoutAsking(who, app, undefined, machine),
        });
      }
      // 다른 컴퓨터가 꺼져 있으면 캐시로 닿음 여부를 본다: 캐시에 그 skill이 있으면 닿은 것으로 보고 실제 호출에서 `unavailable`이 난다.
      const meta = await readRemoteAppSkillMeta(root, machine, app);
      if (meta !== null) {
        return ok({
          reached: appReached(received, app, meta.skills, machine),
          slug: meta.slug,
          ...(agentName === undefined ? {} : { agent: agentName }),
          machine,
          machineName: computer.name,
          skills: meta.skills,
          mayDeploy: mayDeployWithoutAsking(who, app, undefined, machine),
        });
      }
      return read.ok
        ? err({ code: "not_found", message: "app not found" })
        : read;
    }
    const found = snapshot((sql) => {
      const loaded = loadApp(sql, app);
      return loaded.ok && loaded.value !== null
        ? {
            id: loaded.value.id,
            slug: loaded.value.slug,
            skills: publicSkillsOf(sql, loaded.value.id),
            agent: agentDirectory(sql).agent(who.agent)?.name,
          }
        : null;
    });
    if (!found.ok) return found;
    if (found.value === null) {
      return err({ code: "not_found", message: "app not found" });
    }
    const { id, slug, skills, agent } = found.value;
    const own = who.workspace?.kind === "app" && who.workspace.id === id;
    const reached = own || appReached(await reaching(who), id, skills);
    return ok({
      reached,
      slug,
      ...(agent === undefined ? {} : { agent }),
      skills,
      mayDeploy: mayDeployWithoutAsking(who, id),
    });
  }

  // 앱 `app`(id, 다른 컴퓨터면 `machine`도)의 public skill 전부를 그 자리에 더한다. 이미 있는 것은 그대로다. 더한 skill 이름을 돌려준다.
  async function deployAll(
    target: Layer,
    app: string,
    machine?: string,
  ): Promise<Result<string[]>> {
    if (machine !== undefined) {
      const links = ctx.peek?.machineLinks;
      const computer = links
        ?.computers()
        .find((one) => one.machine === machine);
      if (computer === undefined || computer.self) {
        return err({ code: "not_found", message: "computer not found" });
      }
      const fetched = await remoteCallTimed(
        computer.device,
        {
          resource: appSkills.resource,
          method: appSkills.method,
          body: { apps: [app] },
        },
        { kind: "screen" },
      );
      if (!fetched.ok) return fetched;
      const parsed = appSkills.output.safeParse(fetched.value);
      if (!parsed.success) {
        return unavailable("invalid remote skills response");
      }
      const skills = parsed.data.skills.filter((one) => one.app === app);
      let added: SkillDeployment[] = [];
      const updated = await update(target, (current) => {
        added = skills
          .map((one) => ({
            app: app as Id<"app">,
            skill: one.name,
            machine: machine as Id<"mch">,
          }))
          .filter((one) => !current.some((have) => sameDeployment(have, one)));
        return added.length > 0 ? [...current, ...added] : null;
      });
      if (!updated.ok) return updated;
      if (skills.length > 0) {
        if (ctx.peek?.remoteSkills !== undefined) {
          await ctx.peek.remoteSkills.cacheApp({
            machine: machine as Id<"mch">,
            machineName: computer.name,
            app: app as Id<"app">,
            skills,
          });
        } else {
          await writeRemoteAppSkillCache(root, {
            machine: machine as Id<"mch">,
            machineName: computer.name,
            app: app as Id<"app">,
            skills,
            now: ctx.clock?.now() ?? new Date().toISOString(),
          });
        }
      }
      return ok(added.map((one) => one.skill));
    }
    const found = snapshot((sql) => {
      const loaded = loadApp(sql, app);
      return loaded.ok && loaded.value !== null
        ? { id: loaded.value.id, skills: publicSkillsOf(sql, loaded.value.id) }
        : null;
    });
    if (!found.ok) return found;
    if (found.value === null) {
      return err({ code: "not_found", message: "app not found" });
    }
    let added: SkillDeployment[] = [];
    const updated = await update(target, (current) => {
      added = found
        .value!.skills.map((skill) => ({ app: found.value!.id, skill }))
        .filter((one) => !current.some((have) => sameDeployment(have, one)));
      return added.length > 0 ? [...current, ...added] : null;
    });
    return updated.ok ? ok(added.map((one) => one.skill)) : updated;
  }

  // 모든 자리의 배포 기록이다(전역, harness, workspace, agent). 앱과 skill은 id와 이름을 같이 갖고, `provided`는 그 앱의 active release가 지금
  // 그 skill을 public으로 내놓는가다(앱을 보관해도 그대로고 `archived`가 따로 말한다). 내놓지 않는 기록(skill이 지워졌거나 비공개가 됐다)과 보관한 앱의 기록도 싣는다:
  // 읽는 쪽이 말없이 빼는 것을 여기서는 보인다. 앱을 읽는 쪽 모두가 이 한 목록을 쓴다.
  async function entries(): Promise<
    Result<{ found: HeldEntry[]; unreadable: number }>
  > {
    const places = snapshot((sql) => {
      const deps = workspaceDepsOf(sql);
      const apps = loadApps(sql, undefined);
      const slugs = new Map(
        (apps.ok ? apps.value : []).map((one) => [one.id, one.slug]),
      );
      // 연결이 닫히기 전에 다 읽는다.
      const provided = new Map<string, readonly string[]>(
        (apps.ok ? apps.value : []).map((one) => [
          one.id,
          declaredPublicSkillsOf(sql, one.id),
        ]),
      );
      const archivedIds = new Set(
        (apps.ok ? apps.value : [])
          .filter((one) => appStatusOf(sql, one.id) === "archived")
          .map((one) => one.id),
      );
      const activeIds = new Set([
        ...projectIds(sql).filter(
          (id) => projectStatusOf(sql, id) === "active",
        ),
        ...(apps.ok ? apps.value : [])
          .filter((one) => appStatusOf(sql, one.id) === "active")
          .map((one) => one.id),
      ]);
      const providedBy = (app: string): readonly string[] =>
        provided.get(app) ?? [];
      const projectNames = new Map(
        projectIds(sql).map((id) => [
          id,
          deps.projects.project(id as never)?.name ?? id,
        ]),
      );
      const active = (workspace: AgentWorkspace | null): boolean =>
        workspace === null || activeIds.has(workspace.id);
      return {
        slugs,
        providedBy,
        projectNames,
        archivedIds,
        active,
        projects: projectIds(sql).map((id) => ({
          workspace: { kind: "project", id } as AgentWorkspace,
          name: deps.projects.project(id as never)?.name ?? id,
        })),
        apps: (apps.ok ? apps.value : []).map((one) => ({
          workspace: { kind: "app", id: one.id } as AgentWorkspace,
          name: one.slug,
        })),
        agents: agentDirectory(sql)
          .agents()
          .map((one) => ({
            at: agentLabel(one, deps, slugs),
            workspace: one.workspace,
            deployed: one.deployedSkills,
          })),
      };
    });
    if (!places.ok) return places;
    const found: HeldEntry[] = [];
    // 읽지 못한 자리의 수다. 건너뛰되 센다: 목록이 모자란다는 것을 보이는 쪽이 알린다.
    let unreadable = 0;
    const computers = ctx.peek?.machineLinks?.computers() ?? [];
    const remoteMeta = new Map<
      string,
      Awaited<ReturnType<typeof readRemoteAppSkillMeta>>
    >();
    const metaOf = async (machine: string, app: string) => {
      const k = `${machine}\0${app}`;
      if (!remoteMeta.has(k)) {
        remoteMeta.set(k, await readRemoteAppSkillMeta(root, machine, app));
      }
      return remoteMeta.get(k) ?? null;
    };
    const add = async (
      layer: SkillDeploymentRow["layer"],
      at: string | null,
      workspace: AgentWorkspace | null | undefined,
      items: readonly SkillDeployment[],
    ) => {
      for (const item of items) {
        if (item.machine !== undefined) {
          const meta = await metaOf(item.machine, item.app);
          const machineName =
            computers.find((one) => one.machine === item.machine)?.name ??
            meta?.machine_name ??
            item.machine;
          found.push({
            app: item.app,
            slug: meta?.slug ?? null,
            skill: item.skill,
            machine: item.machine as Id<"mch">,
            machineName,
            provided: meta !== null && meta.skills.includes(item.skill),
            archived: false,
            layer,
            at,
            detail: null,
            workspace,
            active: places.value.active(workspace ?? null),
          });
          continue;
        }
        found.push({
          app: item.app,
          slug: places.value.slugs.get(item.app) ?? null,
          skill: item.skill,
          provided: places.value.providedBy(item.app).includes(item.skill),
          archived: places.value.archivedIds.has(item.app),
          layer,
          at,
          detail: null,
          workspace,
          active: places.value.active(workspace ?? null),
        });
      }
    };
    const global = await read({ layer: "global" });
    if (global.ok) await add("global", null, undefined, global.value);
    else unreadable += 1;
    for (const one of readHarness()) {
      const detail = harnessText(
        one,
        (id) => places.value.projectNames.get(id) ?? id,
      );
      const source = one.source;
      if (source.kind === "app" && source.machine !== undefined) {
        const meta = await metaOf(source.machine, source.app);
        found.push({
          app: source.app,
          slug: meta?.slug ?? null,
          skill: source.skill,
          machine: source.machine as Id<"mch">,
          machineName:
            computers.find((c) => c.machine === source.machine)?.name ??
            meta?.machine_name ??
            source.machine,
          provided: meta !== null && meta.skills.includes(source.skill),
          archived: false,
          layer: "harness",
          at: null,
          detail,
          workspace: undefined,
          active: true,
        });
        continue;
      }
      const app = one.source.kind === "app" ? one.source.app : null;
      found.push({
        app: app ?? "lophn",
        slug: app === null ? "lophn" : (places.value.slugs.get(app) ?? null),
        skill: one.source.skill,
        provided:
          app === null
            ? builtinSkillNames().includes(one.source.skill)
            : places.value.providedBy(app).includes(one.source.skill),
        archived: app !== null && places.value.archivedIds.has(app),
        layer: "harness",
        at: null,
        detail,
        workspace: undefined,
        active: true,
      });
    }
    const home = await read({ layer: "workspace", workspace: null });
    if (home.ok) await add("workspace", "home", null, home.value);
    else unreadable += 1;
    for (const place of [...places.value.projects, ...places.value.apps]) {
      const one = await read({
        layer: "workspace",
        workspace: place.workspace,
      });
      if (one.ok)
        await add("workspace", place.name, place.workspace, one.value);
      else unreadable += 1;
    }
    for (const agent of places.value.agents) {
      await add("agent", agent.at, agent.workspace, agent.deployed);
    }
    return ok({ found, unreadable });
  }

  // 모든 층에 배포된 다른 컴퓨터 앱 skill 기록만 모은다(캐시 동기화·정리용).
  async function allRemoteDeployments(): Promise<SkillDeployment[]> {
    const all = await entries();
    if (!all.ok) return [];
    const seen = new Map<string, SkillDeployment>();
    for (const one of all.value.found) {
      if (one.machine === undefined) continue;
      const key = `${one.machine}\0${one.app}\0${one.skill}`;
      if (!seen.has(key)) {
        seen.set(key, {
          app: one.app as Id<"app">,
          skill: one.skill,
          machine: one.machine,
        });
      }
    }
    return [...seen.values()];
  }

  // `lophn skill deployments`와 화면의 목록이다. 앱 slug를 주면 그 앱의 것만이다. `machineFilter`를 주면 그 컴퓨터의 것만이다.
  // `scope`가 있으면 그 agent에게 닿는 자리의 줄만 낸다(전역, harness, 자기 workspace, 자기 workspace의 agent). 자기 앱을 물으면 다른 자리는
  // 이름 없이 수만 `others`로 센다(P12: 앱 session은 다른 그릇이 무엇을 받는지 읽지 못한다). `unreadable`은 읽지 못한 자리 수다.
  async function list(
    slug?: string,
    scope?: { workspace: AgentWorkspace | null },
    machineFilter?: Id<"mch">,
  ): Promise<
    Result<{
      rows: SkillDeploymentRow[];
      others: number;
      unreadable: number;
    }>
  > {
    const all = await entries();
    if (!all.ok) return all;
    const matching = all.value.found.filter(
      (one) =>
        (slug === undefined || (one.slug ?? one.app) === slug) &&
        (machineFilter === undefined || one.machine === machineFilter),
    );
    const visible = (one: HeldEntry): boolean =>
      scope === undefined ||
      one.layer === "global" ||
      one.layer === "harness" ||
      sameWorkspace(one.workspace ?? null, scope.workspace);
    const shown = matching.filter(visible);
    const asksOwnApp =
      machineFilter === undefined &&
      scope?.workspace?.kind === "app" &&
      slug !== undefined &&
      matching.some(
        (one) => one.machine === undefined && one.app === scope.workspace?.id,
      );
    const others = !asksOwnApp
      ? 0
      : new Set(
          matching
            .filter((one) => one.machine === undefined && !visible(one))
            .map((one) => `${one.layer}\0${one.at ?? ""}`),
        ).size;
    return ok({
      rows: shown.map((one) => ({
        app: one.slug ?? one.app,
        skill: one.skill,
        ...(one.machine === undefined
          ? {}
          : {
              machine: one.machineName ?? one.machine,
              machine_id: one.machine,
            }),
        layer: one.layer,
        at: one.detail ?? one.at,
        provided: one.provided && !one.archived,
        archived: one.archived,
      })),
      others,
      unreadable: all.value.unreadable,
    });
  }

  // 그 앱(id, 이 컴퓨터의 앱)의 skill을 받는 바깥 자리다: 앱이 지금 내놓는 skill의 배포만(`provided`), 앱 자기 workspace와 그 workspace의 agent,
  // 보관된 workspace는 뺀다. 보관한 앱은 지금 아무도 받지 않지만 되살리면 받을 자리이므로 싣는다(지우기 창이 지울 기록을 보인다).
  // 의존 알림(release 준비, 동의 카드, 앱 삭제 창, 계약 변경 인계)이 모두 이 목록을 읽는다.
  // `skills`를 주면 그 이름의 배포만이다.
  async function receivers(
    app: string,
    skills?: readonly string[],
  ): Promise<Result<{ found: DeploymentEntry[]; unreadable: number }>> {
    const all = await entries();
    // 전체를 읽지 못하면 목록이 비는 것이 아니라 읽지 못한 것이다: 호출한 쪽이 "받는 곳 0"으로 보이지 않게 센다.
    if (!all.ok) return ok({ found: [], unreadable: 1 });
    return ok({
      found: all.value.found.filter(
        (one) =>
          one.machine === undefined &&
          one.app === app &&
          one.provided &&
          one.active &&
          !(one.workspace?.kind === "app" && one.workspace.id === app) &&
          (skills === undefined || skills.includes(one.skill)),
      ),
      unreadable: all.value.unreadable,
    });
  }

  // 앱을 지울 때 정리가 도는 file 자리다: Home, 모든 project와 앱의 `extensions.json`, 모든 agent 정의. 전역과 harness는 설정이라
  // 설정 참조가 거둔다(`lophn-agent/extensions/objects.ts`). 자리 목록을 읽지 못하면 그것을 `failed`에 싣는다.
  function fileLayers(): { layers: Layer[]; failed: string[] } {
    const places = snapshot((sql) => {
      const apps = loadApps(sql, undefined);
      return {
        workspaces: [
          ...projectIds(sql).map(
            (id) => ({ kind: "project", id }) as AgentWorkspace,
          ),
          ...(apps.ok ? apps.value : []).map(
            (one) => ({ kind: "app", id: one.id }) as AgentWorkspace,
          ),
        ],
        agents: agentDirectory(sql)
          .agents()
          .map((one) => one.id),
      };
    });
    return {
      layers: [
        { layer: "workspace", workspace: null },
        ...(places.ok
          ? [
              ...places.value.workspaces.map(
                (workspace): Layer => ({ layer: "workspace", workspace }),
              ),
              ...places.value.agents.map(
                (agent): Layer => ({ layer: "agent", agent }),
              ),
            ]
          : []),
      ],
      failed: places.ok ? [] : ["places not read"],
    };
  }

  // 그 앱(id, 이 컴퓨터의 앱)의 배포를 file 자리에서 거둔다(지울 때만이다. 보관은 기록을 그대로 둔다). 읽지 못하거나 쓰지 못한 자리는 `failed`에 싣고
  // 건너뛴다: 정리가 다시 하기에 올린다. 기록은 id로 앱을 가리키므로 남은 기록은 아무 앱에도 닿지 않는 찌꺼기다(id는 다시 쓰이지 않는다).
  async function stripFiles(app: string): Promise<{ failed: string[] }> {
    const { layers, failed } = fileLayers();
    for (const target of layers) {
      const name = layerName(target);
      const written = await update(target, (current) => {
        if (
          current.every((one) => one.machine !== undefined || one.app !== app)
        ) {
          return null;
        }
        return current.filter(
          (one) => one.machine !== undefined || one.app !== app,
        );
      });
      if (!written.ok) failed.push(`${name}: ${written.error.message}`);
    }
    return { failed };
  }

  // 그 앱(id, 이 컴퓨터의 앱)의 줄을 가진 file 자리의 수다(지우기 창의 미리 보기). 읽지 못한 자리는 세지 않는다.
  async function countFiles(app: string): Promise<number> {
    let count = 0;
    for (const target of fileLayers().layers) {
      const current = await read(target);
      if (
        current.ok &&
        current.value.some(
          (one) => one.machine === undefined && one.app === app,
        )
      ) {
        count += 1;
      }
    }
    return count;
  }

  return {
    read,
    write,
    update,
    readHarness,
    writeHarness,
    reaching,
    appAccess,
    deployAll,
    allRemoteDeployments,
    list,
    receivers,
    stripFiles,
    countFiles,
  };
}

export type SkillDeployments = ReturnType<typeof createSkillDeployments>;

// lophn 내장 skill 이름이다.
const builtinSkillNames = (): string[] =>
  BUILTIN_SKILLS.map((skill) => skill.name);

// 닿지 않은 앱의 호출이 막혔을 때 그 호출자가 읽는 말이다. 호출자가 실제로 할 수 있는 일만 쓴다: public skill이 없으면 배포할 것이 없고(앱 자기
// workspace의 agent가 써야 한다), agent는 묻지 않고 배포할 자격이 있을 때만 배포하라고 하고, flow는 사람이 없어 배포도 허락 받기도 못한다.
export function undeployedMessage(
  access: {
    reached: boolean;
    slug: string;
    machine?: string;
    machineName?: string;
    skills: readonly string[];
    mayDeploy: boolean;
  },
  kind: "agent" | "flow",
  command: { tool: string; public: boolean },
): string {
  const onWhere =
    access.machine === undefined
      ? ""
      : ` on ${access.machineName ?? access.machine}`;
  const onFlag =
    access.machine === undefined
      ? ""
      : ` --on ${access.machineName ?? access.machine}`;
  // 앱에는 닿았는데 command가 public이 아니면 배포 탓이 아니다: 비공개 command는 그 앱 workspace의 agent만 부른다.
  if (access.reached && !command.public) {
    return `the call is not granted: command ${command.tool} of app ${access.slug}${onWhere} is not public; only an agent in the app's own workspace calls a private command`;
  }
  const head = `the call is not granted: no skill of app ${access.slug}${onWhere} is deployed to this ${kind === "flow" ? "flow's workspace" : "agent"} (and received), and the person did not allow this call`;
  if (access.skills.length === 0) {
    return `${head}. The app has no public skill, so there is nothing to deploy; the agent in the app's own workspace has to write one`;
  }
  if (kind === "flow") {
    return `${head}. A flow has no person to ask: the person has to deploy a skill of this app to the flow's workspace (\`lophn skill deploy ${access.slug} <skill>${onFlag} --to workspace:<name>\`)`;
  }
  return access.mayDeploy
    ? `${head}. Deploy one of the app's public skills (\`lophn skill deploy ${access.slug} <skill>${onFlag} --to workspace\`, \`--to agent:<handle>\` or \`--to global\`)`
    : `${head}. This agent cannot deploy it: ask the person to deploy a skill of this app, or to allow the call in a session they are in`;
}

const DENIED_HINT =
  "only the person, an agent in the app's own workspace and the Home lophn deploy without asking (and nobody but the person deploys to harness without a card). Calling the app's command (`lophn <app> <command>`) asks the person to allow it, and allowing it always deploys the app's skills to that workspace.";

// workspace를 가리키는 말: `home`, project 이름이나 id, 앱 slug·이름이나 id. Home은 null이다.
function resolveWorkspace(
  sql: Query,
  ref: string,
): Result<AgentWorkspace | null> {
  if (ref === "home") return ok(null);
  const deps = workspaceDepsOf(sql);
  if (/^(prj|app)_/.test(ref)) {
    const keyed = workspaceOfKey(ref as never) as AgentWorkspace;
    const found =
      keyed.kind === "project"
        ? deps.projects.project(keyed.id as never)
        : deps.apps.app(keyed.id as never);
    if (found !== null) return ok(keyed);
  }
  const project = deps.projects.projectByName(ref);
  const slugged = loadApps(sql, undefined);
  const bySlug = slugged.ok
    ? slugged.value.find((one) => one.slug === ref)
    : undefined;
  const byName = bySlug === undefined ? deps.apps.appByName(ref) : undefined;
  const app =
    bySlug !== undefined
      ? bySlug.id
      : byName?.ok === true
        ? byName.value.id
        : undefined;
  // 프로젝트 이름과 앱 slug·이름이 같으면 어느 쪽인지 모른다: 후보를 id로 알린다.
  if (project !== null && app !== undefined) {
    return err({
      code: "invalid_input",
      message: `${ref} names both a project and an app; say which with workspace:${project.id} or workspace:${app}`,
    });
  }
  if (project !== null) return ok({ kind: "project", id: project.id });
  if (app !== undefined) return ok({ kind: "app", id: app });
  return err({ code: "not_found", message: `workspace ${ref} not found` });
}

const sameWorkspace = (
  a: AgentWorkspace | null,
  b: AgentWorkspace | null,
): boolean =>
  a === null ? b === null : b !== null && a.kind === b.kind && a.id === b.id;

// 모든 workspace에 `lophn`이 있다. `agents/card`와 같은 규칙으로 가린다: workspace가 있으면 그 workspace의 lophn, agent session이 주지 않으면
// 자기 workspace의 lophn, 사람이 주지 않으면 어느 것인지 모르므로 후보를 알리며 거절한다.
function lophnCandidates(sql: Query): string[] {
  const deps = workspaceDepsOf(sql);
  const apps = loadApps(sql, undefined);
  return [
    "agent:lophn@home",
    ...projectIds(sql).map(
      (id) => `agent:lophn@${deps.projects.project(id as never)?.name ?? id}`,
    ),
    ...(apps.ok ? apps.value : []).map((one) => `agent:lophn@${one.slug}`),
  ];
}

// project 이름이나 id를 project id로 푼다.
function resolveProject(sql: Query, ref: string): Result<string> {
  const deps = workspaceDepsOf(sql);
  const found = /^prj_/.test(ref)
    ? deps.projects.project(ref as never)
    : deps.projects.projectByName(ref);
  return found === null || found === undefined
    ? err({ code: "not_found", message: `project ${ref} not found` })
    : ok(found.id);
}

// `harness:<id>[@<scope>][#<account>]`다. scope는 `user`(기본)나 `project:<이름·id>`, account는 `all`(기본)·`default`·계정 id나 이름이다.
function parseHarnessTarget(sql: Query, text: string): Result<HarnessTarget> {
  const hash = text.indexOf("#");
  const head = hash === -1 ? text : text.slice(0, hash);
  const accountRef = hash === -1 ? "all" : text.slice(hash + 1).trim();
  const at = head.indexOf("@");
  const harness = (at === -1 ? head : head.slice(0, at)).trim();
  const scopeRef = at === -1 ? "user" : head.slice(at + 1).trim();
  if (
    !(HARNESS_IDS as readonly string[]).includes(harness) &&
    !pluginHarnessIdSchema.safeParse(harness).success
  ) {
    return err({
      code: "invalid_input",
      message: `harness ${harness === "" ? "(missing)" : harness} is not a coding agent lophn knows; say --to harness:<id>[@user|@project:<name>][#all|#default|#<account>]`,
    });
  }
  let scope: HarnessDeployment["scope"] = "user";
  if (scopeRef !== "user") {
    if (!scopeRef.startsWith("project:")) {
      return err({
        code: "invalid_input",
        message: "the scope is user or project:<project name or id>",
      });
    }
    const project = resolveProject(sql, scopeRef.slice("project:".length));
    if (!project.ok) return project;
    scope = { project: project.value as never };
  }
  let account: HarnessDeployment["account"] = "all";
  if (accountRef === "default" || accountRef === "all") account = accountRef;
  else {
    const accounts = listHarnessAccounts(sql);
    const found = accounts.find(
      (one) =>
        one.id === accountRef ||
        (one.label !== null &&
          one.label.toLowerCase() === accountRef.toLowerCase()),
    );
    if (found === undefined) {
      return err({
        code: "not_found",
        message: `account ${accountRef} not found; use all, default or the id or name of a Claude Code or Codex account`,
      });
    }
    account = found.id;
  }
  return ok({ layer: "harness", harness, scope, account });
}

// `to`는 `global`, `workspace`, `workspace:<ref>`, `agent:<handle>[@<workspace>]`, `harness:<id>[@<scope>][#<account>]`이다. workspace의 ref는 `home`, project 이름이나 id, 앱 slug·이름이나 id다.
function parseTarget(
  sql: Query,
  to: string,
  here: AgentWorkspace | null | undefined,
): Result<Target> {
  if (to === "global") return ok({ layer: "global" });
  if (to.startsWith("harness:")) {
    return parseHarnessTarget(sql, to.slice("harness:".length));
  }
  if (to === "workspace") {
    return here === undefined
      ? err({
          code: "invalid_input",
          message: "name the workspace: --to workspace:<project, app or home>",
        })
      : ok({ layer: "workspace", workspace: here });
  }
  if (to.startsWith("workspace:")) {
    const where = resolveWorkspace(sql, to.slice("workspace:".length));
    return where.ok
      ? ok({ layer: "workspace", workspace: where.value })
      : where;
  }
  if (to.startsWith("agent:")) {
    const rest = to.slice("agent:".length).trim();
    const at = rest.indexOf("@");
    const handle = (at === -1 ? rest : rest.slice(0, at)).trim().toLowerCase();
    const ref = at === -1 ? null : rest.slice(at + 1).trim();
    let narrowed: AgentWorkspace | null | undefined;
    if (ref !== null) {
      const where = resolveWorkspace(sql, ref);
      if (!where.ok) return where;
      narrowed = where.value;
    }
    if (handle === "lophn") {
      const where = narrowed !== undefined ? narrowed : here;
      if (where === undefined) {
        return err({
          code: "invalid_input",
          message: `every workspace has a lophn; say which: ${lophnCandidates(sql).join(", ")}`,
        });
      }
      return ok({ layer: "agent", agent: lophnIdOf(where) });
    }
    const found = agentDirectory(sql)
      .agents()
      .filter((one) => one.handle.trim().toLowerCase() === handle)
      .find(
        (one) =>
          narrowed === undefined ||
          one.workspace === null ||
          sameWorkspace(one.workspace, narrowed),
      );
    return found === undefined
      ? err({ code: "not_found", message: `agent ${handle} not found` })
      : ok({ layer: "agent", agent: found.id });
  }
  return err({
    code: "invalid_input",
    message:
      "--to is global, harness:<id>[@<scope>][#<account>], workspace, workspace:<name> or agent:<handle>[@<workspace>]",
  });
}

function describe(layer: Target, sql: Query): string {
  if (layer.layer === "global") return "every agent";
  if (layer.layer === "harness") {
    const names = new Map(
      projectIds(sql).map((id) => [
        id,
        workspaceDepsOf(sql).projects.project(id as never)?.name ?? id,
      ]),
    );
    return `the coding agent ${harnessText(layer, (id) => names.get(id) ?? id)}`;
  }
  if (layer.layer === "agent") {
    const info = agentDirectory(sql).agent(layer.agent);
    const apps = loadApps(sql, undefined);
    const slugs = new Map(
      (apps.ok ? apps.value : []).map((one) => [one.id, one.slug]),
    );
    return `agent ${info === null ? layer.agent : agentLabel(info, workspaceDepsOf(sql), slugs)}`;
  }
  if (layer.workspace === null) return "the Home workspace";
  const deps = workspaceDepsOf(sql);
  const name =
    layer.workspace.kind === "project"
      ? deps.projects.project(layer.workspace.id as never)?.name
      : deps.apps.app(layer.workspace.id as never)?.name;
  return `${layer.workspace.kind} ${name ?? layer.workspace.id}`;
}

// 묻지 않고 배포하는 자격이다: 이 컴퓨터 앱 자기 workspace의 agent(그 앱의 skill을 어느 층에든)와 Home의 lophn(어느 앱이든 어느 층에든).
// 그 밖의 agent는 사람에게 묻는다. 사람 자신은 여기를 거치지 않는다. 예외 하나: `harness`는 agent가 쓴 글을 사람의 coding agent의 전역 skill
// 폴더에 쓰고 그 agent들은 shell이 있고 Gate가 없으므로, 누구든 agent는 늘 사람에게 묻는다(사람이 없는 실행은 거절).
export function mayDeployWithoutAsking(
  who: DeployWho,
  app: string,
  layer?: Target["layer"],
  machine?: string,
): boolean {
  if (layer === "harness") return false;
  return (
    (machine === undefined &&
      who.workspace?.kind === "app" &&
      who.workspace.id === app) ||
    (who.workspace === null && who.agent === LOPHN_HOME_ID)
  );
}

export type SkillDeployHandlerDeps = {
  // 자격에 turn이 없는 harness가 부른 승인 gate가 쓴다: 그 session이 지금 도는 turn이다.
  sessionTurn(session: string): string | null;
  deployments: SkillDeployments;
  // agent가 부른 session의 agent와 workspace다. 사람 자격에는 없다.
  sessionOf(session: string): Result<DeployWho | null>;
  // 사람에게 묻는다. 조립이 `tool_gate/check`를 꽂는다.
  askPerson(
    who: AuthenticatedContext,
    input: {
      session: string;
      turn: string;
      tool_call: string;
      tool: string;
      call: { kind: "setting"; key: string; lines: string[] };
    },
  ): Promise<Result<ToolGateResult>>;
  ledgerPath: string;
  dataRoot?: string;
  machines?(): WiringContext["peek"]["machineLinks"];
  remoteSkills?(): WiringContext["peek"]["remoteSkills"];
  now?(): string;
};

// 앱 skill 배포의 명령 셋이다(`lophn skill deploy|undeploy|deployments`). 사람은 모두 한다. agent는 자기 앱 workspace의 이 컴퓨터 앱 skill과 Home lophn이면
// 묻지 않고 하고, 그 밖의 agent는 사람에게 묻는다(사람이 없는 실행은 거절).
export function createSkillDeployHandlers(
  deps: SkillDeployHandlerDeps,
): readonly [string, MemoryHandler][] {
  const key = (route: { resource: string; method: string }) =>
    `${route.resource}/${route.method}`;

  async function remoteCall(
    device: string,
    call: { resource: string; method: string; body: unknown },
    by: Requester,
  ): Promise<Result<unknown>> {
    const links = deps.machines?.();
    if (links === undefined) {
      return unavailable("other computers are not reachable");
    }
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<Result<never>>((resolve) => {
      timer = setTimeout(
        () => resolve(unavailable("the other computer did not answer in time")),
        REMOTE_DEPLOY_DEADLINE_MS,
      );
    });
    try {
      return await Promise.race([
        links.call(
          device,
          { ...call, deadlineMs: REMOTE_DEPLOY_DEADLINE_MS },
          by,
        ),
        late,
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  async function change(
    who: AuthenticatedContext,
    raw: unknown,
    mode: "deploy" | "undeploy",
  ): Promise<Result<{ changed: boolean }>> {
    const route = mode === "deploy" ? skillsDeploy : skillsUndeploy;
    const parsed = route.input.safeParse(raw);
    if (!parsed.success) {
      return err({ code: "invalid_input", message: "invalid input" });
    }
    const input = parsed.data;
    const actor = parseActor(who.actor);
    const caller =
      actor?.kind === "agent" ? deps.sessionOf(actor.id) : ok(null);
    if (!caller.ok) return caller;
    if (actor?.kind === "agent" && caller.value === null) {
      return err({ code: "forbidden", message: "unknown agent session" });
    }

    let target: Target;
    let app: string;
    let place: string;
    let machineId: Id<"mch"> | undefined;
    let machineName: string | undefined;
    let fetchedRemoteSkills: FetchedRemoteSkill[] | undefined;

    if (input.on !== undefined) {
      if (input.app === "lophn") {
        return err({
          code: "invalid_input",
          message: "a lophn skill is on this computer; leave out --on",
        });
      }
      const links = deps.machines?.();
      if (links === undefined) {
        return unavailable("other computers are not reachable");
      }
      const resolvedMachine = links.resolve(input.on);
      if (!resolvedMachine.ok) return resolvedMachine;
      if (resolvedMachine.value.self) {
        return err({
          code: "invalid_input",
          message: "that is this computer; leave out --on to deploy its apps",
        });
      }
      const computer = resolvedMachine.value;
      machineId = computer.machine as Id<"mch">;
      machineName = computer.name;
      const targetResolved = ledgerSnapshot<
        Result<{ target: Target; place: string; agentName?: string }>
      >(deps.ledgerPath, (lookup) => {
        const parsedTarget = parseTarget(
          lookup.sql,
          input.to,
          caller.value?.workspace,
        );
        if (!parsedTarget.ok) return parsedTarget;
        const agentName =
          caller.value === null
            ? undefined
            : agentDirectory(lookup.sql).agent(caller.value.agent)?.name;
        return ok({
          target: parsedTarget.value,
          place: describe(parsedTarget.value, lookup.sql),
          ...(agentName === undefined ? {} : { agentName }),
        });
      });
      if (!targetResolved.ok) return targetResolved;
      if (!targetResolved.value.ok) return targetResolved.value;
      target = targetResolved.value.value.target;
      place = targetResolved.value.value.place;
      const by: Requester =
        caller.value === null
          ? { kind: "terminal" }
          : {
              kind: "agent",
              agent: caller.value.agent,
              session: actor?.kind === "agent" ? actor.id : null,
              name: requesterName(
                targetResolved.value.value.agentName ?? caller.value.agent,
              ),
            };
      if (mode === "deploy") {
        const listed = await remoteCall(
          computer.device,
          {
            resource: appList.resource,
            method: appList.method,
            body: { status: "active" },
          },
          by,
        );
        if (!listed.ok) return listed;
        const parsedList = appList.output.safeParse(listed.value);
        if (!parsedList.success) {
          return unavailable("invalid app list from the other computer");
        }
        const remoteApp = parsedList.data.apps.find(
          (one) => one.slug === input.app,
        );
        if (remoteApp === undefined) {
          return err({
            code: "not_found",
            message: `app ${input.app} not found on ${computer.name}`,
          });
        }
        const readSkills = await remoteCall(
          computer.device,
          {
            resource: appSkills.resource,
            method: appSkills.method,
            body: { apps: [remoteApp.id] },
          },
          by,
        );
        if (!readSkills.ok) return readSkills;
        const parsedSkills = appSkills.output.safeParse(readSkills.value);
        if (!parsedSkills.success) {
          return unavailable("invalid skills response from the other computer");
        }
        const appPublicSkills = parsedSkills.data.skills.filter(
          (one) => one.app === remoteApp.id,
        );
        const skillNames = appPublicSkills.map((one) => one.name);
        if (!skillNames.includes(input.skill)) {
          return err({
            code: "invalid_input",
            message: `${input.skill} is not a public skill of the active release of app ${input.app} on ${computer.name}${skillNames.length === 0 ? " (it has no public skill)" : `; its public skills are ${skillNames.join(", ")}`}`,
          });
        }
        app = remoteApp.id;
        fetchedRemoteSkills = appPublicSkills;
      } else {
        // 거두기는 상대 컴퓨터가 꺼져 있거나 앱을 지운 뒤에도 되게 기존 배포 기록과 캐시에서 먼저 찾는다.
        let held: SkillDeployment[];
        const targetLayer = target;
        if (targetLayer.layer === "harness") {
          held = deps.deployments.readHarness().flatMap((one) =>
            one.source.kind === "app" &&
            one.source.machine !== undefined &&
            one.harness === targetLayer.harness
              ? [
                  {
                    app: one.source.app,
                    skill: one.source.skill,
                    machine: one.source.machine,
                  },
                ]
              : [],
          );
        } else {
          const current = await deps.deployments.read(targetLayer);
          if (!current.ok) return current;
          held = current.value;
        }
        let matchedApp: string | undefined;
        for (const entry of held) {
          if (entry.machine !== machineId || entry.skill !== input.skill) {
            continue;
          }
          if (entry.app === input.app) {
            matchedApp = entry.app;
            break;
          }
          if (deps.dataRoot !== undefined) {
            const meta = await readRemoteAppSkillMeta(
              deps.dataRoot,
              machineId,
              entry.app,
            );
            if (meta?.slug === input.app) {
              matchedApp = entry.app;
              break;
            }
          }
        }
        if (matchedApp === undefined) {
          const listed = await remoteCall(
            computer.device,
            {
              resource: appList.resource,
              method: appList.method,
              body: {},
            },
            by,
          );
          const parsedList = listed.ok
            ? appList.output.safeParse(listed.value)
            : undefined;
          const remoteApp = parsedList?.success
            ? parsedList.data.apps.find((one) => one.slug === input.app)
            : undefined;
          if (remoteApp === undefined) {
            return err({
              code: "not_found",
              message: `app ${input.app} not found on ${computer.name}`,
            });
          }
          matchedApp = remoteApp.id;
        }
        app = matchedApp;
      }
    } else {
      const resolved = ledgerSnapshot<
        Result<{ target: Target; app: string; place: string }>
      >(deps.ledgerPath, (lookup) => {
        const sql = lookup.sql;
        const parsedTarget = parseTarget(
          sql,
          input.to,
          caller.value?.workspace,
        );
        if (!parsedTarget.ok) return parsedTarget;
        // `lophn`은 예약 slug라 앱이 없다. lophn 내장 skill을 가리키고 coding agent(harness)만 받는다.
        if (input.app === "lophn") {
          if (parsedTarget.value.layer !== "harness") {
            return err({
              code: "invalid_input",
              message:
                "a lophn skill is deployed to a coding agent only: --to harness:<id>[@<scope>][#<account>]",
            });
          }
          // 지울 때는 이름을 가리지 않는다(내장 목록에서 빠진 skill의 기록도 거둘 수 있어야 한다).
          if (mode === "deploy" && !builtinSkillNames().includes(input.skill)) {
            return err({
              code: "invalid_input",
              message: `${input.skill} is not a built-in lophn skill`,
            });
          }
          return ok({
            target: parsedTarget.value,
            app: "lophn",
            place: describe(parsedTarget.value, sql),
          });
        }
        const apps = loadApps(sql, undefined);
        const foundApp = apps.ok
          ? apps.value.find((one) => one.slug === input.app)
          : undefined;
        if (foundApp === undefined) {
          return err({
            code: "not_found",
            message: `app ${input.app} not found`,
          });
        }
        // 보관한 앱의 기록은 그대로 두므로 거둘 수는 있다. 새로 배포하는 것은 앱을 되살린 뒤다.
        if (mode === "deploy" && appStatusOf(sql, foundApp.id) === "archived") {
          return err({
            code: "invalid_input",
            message: `app ${input.app} is archived; unarchive it before deploying its skills`,
          });
        }
        const skills = publicSkillsOf(sql, foundApp.id);
        // 배포는 public skill만 받는다. 지울 때는 사라졌거나 비공개가 된 기록도 거둘 수 있어야 한다.
        if (mode === "deploy" && !skills.includes(input.skill)) {
          return err({
            code: "invalid_input",
            message: `${input.skill} is not a public skill of the active release of app ${input.app}${skills.length === 0 ? " (it has no public skill)" : `; its public skills are ${skills.join(", ")}`}`,
          });
        }
        return ok({
          target: parsedTarget.value,
          app: foundApp.id,
          place: describe(parsedTarget.value, sql),
        });
      });
      if (!resolved.ok) return resolved;
      if (!resolved.value.ok) return resolved.value;
      target = resolved.value.value.target;
      app = resolved.value.value.app;
      place = resolved.value.value.place;
    }

    if (caller.value !== null) {
      if (!mayDeployWithoutAsking(caller.value, app, target.layer, machineId)) {
        const session = actor?.kind === "agent" ? actor.id : undefined;
        const conditions = who.conditions;
        const toolCall = (raw as { tool_call?: string }).tool_call;
        const turn = turnOfCredential(conditions, deps.sessionTurn);
        if (
          session === undefined ||
          conditions.session !== session ||
          turn === undefined ||
          toolCall === undefined
        ) {
          return err({ code: "forbidden", message: DENIED_HINT });
        }
        const onLabel = machineName === undefined ? "" : ` on ${machineName}`;
        const asked = await deps.askPerson(who, {
          session,
          turn,
          tool_call: toolCall,
          tool: "lophn",
          call: {
            kind: "setting",
            key: `skill ${mode} (${input.app}/${input.skill}${onLabel})`,
            lines: [
              `${mode === "deploy" ? "Deploy" : "Remove"} the ${input.app}${onLabel} skill ${input.skill} ${mode === "deploy" ? "to" : "from"} ${place}`,
            ],
          },
        });
        if (!asked.ok) return asked;
        if (asked.value.kind === "rejected") {
          return err({
            code: "forbidden",
            message: `the person rejected this ${mode}${asked.value.reason === null ? "" : `: ${asked.value.reason}`}`,
          });
        }
        if (asked.value.kind !== "run") {
          return err({
            code: "forbidden",
            message: `the person has to allow this and cannot be asked now; ${DENIED_HINT}`,
          });
        }
      }
    }

    // 다른 컴퓨터 앱의 skill 사본(읽기 전용 캐시)을 받은 최신으로 맞춘다. harness 자리도 이 캐시를 읽는다.
    const cacheFetched = async () => {
      if (machineId === undefined || fetchedRemoteSkills === undefined) return;
      if (deps.remoteSkills?.() !== undefined) {
        await deps.remoteSkills()!.cacheApp({
          machine: machineId,
          machineName,
          app: app as Id<"app">,
          skills: fetchedRemoteSkills,
        });
      } else if (deps.dataRoot !== undefined) {
        await writeRemoteAppSkillCache(deps.dataRoot, {
          machine: machineId,
          machineName,
          app: app as Id<"app">,
          skills: fetchedRemoteSkills,
          now: deps.now?.() ?? new Date().toISOString(),
        });
      }
    };

    if (target.layer === "harness") {
      const wantedRecord: HarnessDeployment = {
        source:
          app === "lophn"
            ? { kind: "lophn", skill: input.skill }
            : {
                kind: "app",
                app: app as never,
                skill: input.skill,
                ...(machineId === undefined ? {} : { machine: machineId }),
              },
        harness: target.harness,
        scope: target.scope,
        account: target.account,
      };
      const records = deps.deployments.readHarness();
      const holds = records.some((one) =>
        sameHarnessDeployment(one, wantedRecord),
      );
      if (mode === "deploy") await cacheFetched();
      if (mode === "deploy" ? holds : !holds) return ok({ changed: false });
      const saved = deps.deployments.writeHarness(
        mode === "deploy"
          ? [...records, wantedRecord]
          : records.filter((one) => !sameHarnessDeployment(one, wantedRecord)),
      );
      if (!saved.ok) return saved;
      if (mode === "undeploy" && machineId !== undefined) {
        await deps.remoteSkills?.()?.prune();
      }
      return ok({ changed: true });
    }
    const wanted: SkillDeployment = {
      app: app as Id<"app">,
      skill: input.skill,
      ...(machineId === undefined ? {} : { machine: machineId }),
    };
    const updated = await deps.deployments.update(target, (current) => {
      const has = current.some((one) => sameDeployment(one, wanted));
      if (mode === "deploy" ? has : !has) return null;
      return mode === "deploy"
        ? [...current, wanted]
        : current.filter((one) => !sameDeployment(one, wanted));
    });
    if (!updated.ok) return updated;
    if (!updated.value) {
      // 이미 배포돼 있어도 원격 skill 캐시는 최신으로 맞춘다.
      if (mode === "deploy") await cacheFetched();
      return ok({ changed: false });
    }
    if (machineId !== undefined) {
      if (mode === "deploy") await cacheFetched();
      else await deps.remoteSkills?.()?.prune();
    }
    return ok({ changed: true });
  }

  return [
    [
      key(skillsDeploy),
      async (who, raw) => {
        const done = await change(who, raw, "deploy");
        return done.ok ? ok({ deployed: done.value.changed }) : done;
      },
    ],
    [
      key(skillsUndeploy),
      async (who, raw) => {
        const done = await change(who, raw, "undeploy");
        return done.ok ? ok({ removed: done.value.changed }) : done;
      },
    ],
    [
      key(skillsDeployments),
      async (who, raw) => {
        const parsed = skillsDeployments.input.safeParse(raw);
        if (!parsed.success) {
          return err({ code: "invalid_input", message: "invalid input" });
        }
        // 누가 묻느냐에 따라 보이는 범위가 다르다: 사람과 Home의 lophn(session 행으로 확인)은 모두, 다른 agent는 자기에게 닿는 자리만이다.
        const actor = parseActor(who.actor);
        let scope: { workspace: AgentWorkspace | null } | undefined;
        if (actor?.kind === "agent") {
          const caller = deps.sessionOf(actor.id);
          if (!caller.ok) return caller;
          if (caller.value === null) {
            return err({ code: "forbidden", message: "unknown agent session" });
          }
          const home =
            caller.value.workspace === null &&
            caller.value.agent === LOPHN_HOME_ID;
          if (!home) scope = { workspace: caller.value.workspace };
        }
        let machineFilter: Id<"mch"> | undefined;
        if (parsed.data.on !== undefined) {
          const links = deps.machines?.();
          if (links === undefined) {
            return unavailable("other computers are not reachable");
          }
          const resolvedMachine = links.resolve(parsed.data.on);
          if (!resolvedMachine.ok) return resolvedMachine;
          if (resolvedMachine.value.self) {
            return err({
              code: "invalid_input",
              message: "that is this computer; leave out --on",
            });
          }
          machineFilter = resolvedMachine.value.machine as Id<"mch">;
        }
        const found = await deps.deployments.list(
          parsed.data.app,
          scope,
          machineFilter,
        );
        return found.ok
          ? ok({
              deployments: found.value.rows,
              others: found.value.others,
              unreadable: found.value.unreadable,
            })
          : found;
      },
    ],
  ];
}

// `harness sync-skills`가 core에서 읽는 두 가지다(route는 `protocol/coding-agent/coding-agents.ts`). 내장 skill의 글은 lophn agent의 `skill.read`가 읽는 같은 폴더에서 오고,
// 사본을 둘 자리(project 폴더·worktree, 계정 폴더, 앱 상태)는 ledger에서 온다.
export function createCodingSkillReads(deps: {
  ledgerPath: string;
  dataRoot: string;
  builtinRoot: string;
  files: BuiltinSkillFiles;
}) {
  return {
    async builtin(
      raw: unknown,
    ): Promise<Result<Output<typeof codingAgentsBuiltinSkills>>> {
      const parsed = codingAgentsBuiltinSkills.input.safeParse(raw);
      if (!parsed.success) {
        return err({ code: "invalid_input", message: "invalid input" });
      }
      const found = await readBuiltinSkills(
        deps.files,
        deps.builtinRoot,
        parsed.data.names,
      );
      return ok({
        skills: found.map((skill) => ({ ...skill, release: "built-in" })),
      });
    },
    places(): Result<Output<typeof codingAgentsSkillPlaces>> {
      return ledgerSnapshot(deps.ledgerPath, ({ sql }) => {
        const projects = projectIds(sql)
          .filter((id) => projectStatusOf(sql, id) === "active")
          .map((id) => {
            const worktrees = loadProjectWorktrees(sql, id);
            return {
              id,
              folders: [
                ...projectFolderPaths(sql, id),
                ...(worktrees.ok
                  ? worktrees.value
                      .filter((row) => row.status === "ready")
                      .map((row) => row.path)
                  : []),
              ],
            };
          });
        const apps = loadApps(sql, undefined);
        return {
          projects,
          accounts: listHarnessAccounts(sql).map((account) => ({
            id: account.id,
            harness: account.harness,
            folder: accountFolder(deps.dataRoot, account.harness, account.id),
          })),
          apps: (apps.ok ? apps.value : []).map((one) => ({
            id: one.id,
            archived: appStatusOf(sql, one.id) === "archived",
          })),
        };
      });
    },
  };
}
