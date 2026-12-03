// editor의 순수 부분: 편집 중인 값(Ready), 칸 이름과 오류 분류, 저장하지 않은 변경 판정.
// Lophn Agent 시트와 Coding Preset 시트 두 종류가 같은 모델 모양을 쓴다.
import type { AgentDefinitionIssue } from "../../../../../protocol/lophn-agent/agent-definitions.ts";
import {
  type AgentRuntime,
  isHarnessRuntime,
} from "../../../../../protocol/lophn-agent/agent-values.ts";
import {
  isCodingBuiltin,
  isLophn,
} from "../../../../../protocol/lophn-agent/workspaces.ts";
import type { AgentDetail, AgentDraft } from "../source.ts";

/** 두 종류의 단일 시트 편집기. */
export type EditorKind = "lophn" | "coding";

export type FieldName =
  | "avatar"
  | "handle"
  | "workspace"
  | "name"
  | "description"
  | "runtime"
  | "harness_account"
  | "open"
  | "modality"
  | "tools"
  | "instructions"
  | "memory"
  | "model"
  | "skills"
  | "mcp"
  | "deployed_skills"
  | "extensions"
  | "permission_mode"
  | "browser_profile"
  | "card";

// 거절된 항목의 점 경로 첫 구간이 어느 칸에 속하는지. 칸에 없는 경로(frontmatter 등)는 맨 위 머리에 보인다.
const FIELD_OF: Readonly<Record<string, FieldName>> = {
  handle: "handle",
  workspace: "workspace",
  name: "name",
  avatar: "avatar",
  description: "description",
  runtime: "runtime",
  modality: "modality",
  tools: "tools",
  skills: "skills",
  body: "instructions",
  model: "model",
  harness_config: "model",
  harness_account: "harness_account",
  harness_choices: "runtime",
  default_harness_choice: "runtime",
  open: "open",
  skills_off: "skills",
  mcp_off: "mcp",
  mcp_servers: "mcp",
  deployed_skills: "deployed_skills",
  extensions: "extensions",
  permission_mode: "permission_mode",
  browser_profile: "browser_profile",
};

export const fieldOf = (issue: AgentDefinitionIssue): FieldName | null =>
  FIELD_OF[issue.field.split(".")[0] ?? ""] ?? null;

/** 어느 칸에도 속하지 않은 항목(frontmatter 등). 머리 아래에 보인다. */
export const looseIssues = (issues: readonly AgentDefinitionIssue[]) =>
  issues.filter((issue) => fieldOf(issue) === null);

export const issuesOf = (
  issues: readonly AgentDefinitionIssue[],
  name: FieldName,
) => issues.filter((issue) => fieldOf(issue) === name);

/** editor가 쥔 값. base는 마지막으로 읽거나 저장한 정의이고 definition은 편집 중인 값이다. */
export interface Ready {
  readonly kind: "ready";
  readonly detail: AgentDetail;
  readonly base: AgentDraft;
  readonly definition: AgentDraft;
  readonly issues: readonly AgentDefinitionIssue[];
  /** 복제로 연 새 agent면 원래 agent 정보. */
  readonly copyOf?: {
    readonly from?: string;
    readonly name: string;
    readonly imageDropped: boolean;
  };
}

// 키 순서와 상관없이 같은 값이면 같은 글이다(칸을 지웠다 다시 넣으면 순서가 바뀐다).
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (typeof value === "object" && value !== null) {
    const entries = Object.entries(value)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries
      .map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value) ?? "undefined";
}

/** 읽거나 저장한 값에서 사람이 바꾼 것이 있는가. */
export const isDirty = (ready: Ready): boolean =>
  canonical(ready.definition) !== canonical(ready.base);

/** 정의와 detail이 가르는 agent의 종류와 runtime. */
export interface AgentFacts {
  readonly fresh: boolean;
  readonly lophn: boolean;
  /** 내장 coding agent는 handle·runtime·범위가 고정이다. */
  readonly coding: boolean;
  readonly runtime: AgentRuntime;
  readonly custom: boolean;
  /** harness(third-party CLI) preset은 5칸 전용 시트를 쓴다. */
  readonly harness: boolean;
}

export function factsOf(
  detail: AgentDetail,
  definition: AgentDraft,
): AgentFacts {
  const runtime = definition.runtime ?? "lophn";
  return {
    fresh: detail.assignment === null,
    lophn: detail.assignment !== null && isLophn(detail.assignment),
    coding: detail.assignment !== null && isCodingBuiltin(detail.assignment),
    runtime,
    custom: runtime === "custom",
    harness: isHarnessRuntime(runtime),
  };
}

// 비어 가는 칸은 정의에서 뺀다: 파일에는 사람이 바꾼 칸만 둔다.
export function withField(
  definition: AgentDraft,
  key: Exclude<keyof AgentDraft, "body">,
  value: unknown,
): AgentDraft {
  const next: Record<string, unknown> = { ...definition };
  if (value === undefined || (Array.isArray(value) && value.length === 0)) {
    delete next[key];
  } else next[key] = value;
  return next as unknown as AgentDraft;
}

/** 시트 컴포넌트가 공통으로 받는 입력. */
export interface FormProps {
  readonly detail: AgentDetail;
  readonly definition: AgentDraft;
  readonly issues: readonly AgentDefinitionIssue[];
  /** agent가 놓인 곳의 이름(Agents 탭이 열린 project나 앱). */
  readonly workspaceName: string;
  readonly onChange: (definition: AgentDraft) => void;
}
