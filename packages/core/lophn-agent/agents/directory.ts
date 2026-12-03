import type { Result } from "../../../base/mod.ts";
import {
  type AgentCard,
  type AgentId,
  type AgentRuntime,
  type HarnessChoices,
  type HarnessConfig,
  harnessLaunchOf,
  type PermissionMode,
  type SessionOpenMode,
  type SkillDeployment,
  type Workspace,
} from "../../../protocol/lophn-agent/mod.ts";
import { cardByHandle } from "./card.ts";
import {
  type AgentContext,
  handleOf,
  type Loaded,
  listAgents,
  loadAgent,
  nameOf,
  workspaceOfAgent,
} from "./inspect.ts";
import type { ReadSql } from "./ports.ts";

export type AgentInfo = {
  id: AgentId;
  // 주소다. 틀린 정의 file은 handle을 알 수 없어 id다.
  handle: string;
  // 보이는 이름이다.
  name: string;
  description?: string;
  // 범위 workspace. 없으면 전역이다.
  workspace: Workspace | null;
  // 정의 file이 실제로 있는지. lophn은 file이 없어도 agent라 이것으로 가른다.
  defined: boolean;
  // agent 정의의 기본 권한 단계. 비어 있으면 전역 기본(approvals.default_mode)을 따른다.
  permissionMode?: PermissionMode;
  // 정의의 runtime. 없으면 lophn이다.
  runtime: AgentRuntime;
  // 이 agent에게 배포한 앱 skill(agent 층의 배포 기록).
  deployedSkills: readonly SkillDeployment[];
  // 이 agent가 끈 skill 이름(정의의 `skills_off`). 앱 skill이 닿는지도 이것을 따른다.
  skillsOff?: readonly string[];
  /** harness runtime의 model·option 설정. 없거나 비면 CLI 기본이다. */
  harnessConfig?: HarnessConfig;
  /** harness runtime이 기본으로 쓸 계정 참조(`default` 또는 계정 id·이름·이메일). 없으면 active 계정이다. */
  harnessAccount?: string;
  harnessChoices?: HarnessChoices;
  defaultHarnessChoice?: string;
  /** session을 여는 기본 방식(tab | background). 없으면 내장 규칙을 따른다. */
  open?: SessionOpenMode;
  // 정의의 browser profile id 그대로다(지운 profile일 수 있다). null은 기본 profile이고, 정의 file이 틀려 읽지 못하면
  // undefined다(어느 profile인지 모른다). 사람만 쓰는 칸이다.
  browserProfile: string | null | undefined;
};

export function launchOfAgent(agent: AgentInfo, key?: string) {
  return harnessLaunchOf(
    {
      runtime: agent.runtime,
      harness_config: agent.harnessConfig,
      harness_choices: agent.harnessChoices,
      default_harness_choice: agent.defaultHarnessChoice,
    },
    key,
  );
}

export interface AgentDirectory {
  agent(id: AgentId): AgentInfo | null;
  agents(): readonly AgentInfo[];
  // handle로 찾은 명함. 그 workspace에서 보이는 agent만이다(lophn은 그 workspace의 것). 없는 handle과 틀린 정의 file은 null이다.
  cardOf(handle: string, workspace: Workspace | null): AgentCard | null;
}

function infoOf(loaded: Loaded): AgentInfo {
  return {
    id: loaded.agent,
    handle: handleOf(loaded),
    name: nameOf(loaded),
    ...(loaded.definition?.description === undefined
      ? {}
      : { description: loaded.definition.description }),
    workspace: workspaceOfAgent(loaded),
    defined: loaded.file !== null,
    ...(loaded.definition?.permission_mode === undefined
      ? {}
      : { permissionMode: loaded.definition.permission_mode }),
    runtime: loaded.definition?.runtime ?? "lophn",
    deployedSkills: loaded.definition?.deployed_skills ?? [],
    skillsOff: loaded.definition?.skills_off ?? [],
    ...(loaded.definition?.harness_config === undefined
      ? {}
      : { harnessConfig: loaded.definition.harness_config }),
    ...(loaded.definition?.harness_account === undefined
      ? {}
      : { harnessAccount: loaded.definition.harness_account }),
    ...(loaded.definition?.harness_choices === undefined
      ? {}
      : { harnessChoices: loaded.definition.harness_choices }),
    ...(loaded.definition?.default_harness_choice === undefined
      ? {}
      : { defaultHarnessChoice: loaded.definition.default_harness_choice }),
    ...(loaded.definition?.open === undefined
      ? {}
      : { open: loaded.definition.open }),
    browserProfile:
      loaded.definition === null
        ? undefined
        : (loaded.definition.browser_profile ?? null),
  };
}

// 정의 파일을 열어 id와 handle·이름을 푸는 조회다. 틀린 file은 알 수 없어 id가 handle이다.
export function createAgentDirectory(
  open: (sql: ReadSql) => Result<AgentContext>,
): (sql: ReadSql) => AgentDirectory {
  return (sql) => {
    const opened = open(sql);
    return {
      agent(id) {
        if (!opened.ok) return null;
        const loaded = loadAgent(opened.value, id);
        return loaded.ok && loaded.value !== null ? infoOf(loaded.value) : null;
      },
      cardOf(handle, workspace) {
        if (!opened.ok) return null;
        const card = cardByHandle(opened.value, handle, { workspace });
        return card.ok ? card.value : null;
      },
      agents() {
        if (!opened.ok) return [];
        const listed = listAgents(opened.value);
        return listed.ok ? listed.value.map(infoOf) : [];
      },
    };
  };
}
