import { sha256Hex } from "../../../base/mod.ts";
import { PROMPT_INSTRUCTION_LAYERS } from "../../../protocol/lophn-agent/mod.ts";
import type { WorkspaceAgent } from "./model.ts";

// 지난 turn이 본 prompt의 판이다. turn이 시작할 때 지금 판과 비교해 바뀐 것마다 notice를 만든다.
// 이름 목록은 "무엇이 더해지고 빠졌는지"를 쓰려고 hash가 아니라 목록으로 둔다. 긴 글(지침, 용어집)은 hash다.
// session 기록에 쓰는 일은 호출하는 쪽이 한다.

// 층 목록은 protocol의 PROMPT_INSTRUCTION_LAYERS 하나다(읽기, 조립, 판 비교가 같은 순서를 쓴다).
export type InstructionLayerName = (typeof PROMPT_INSTRUCTION_LAYERS)[number];

// 층별 지침 전문. 없는 층은 빈 문자열이다.
export type InstructionTexts = Record<InstructionLayerName, string>;

export function noInstructions(): InstructionTexts {
  return Object.fromEntries(
    PROMPT_INSTRUCTION_LAYERS.map((layer) => [layer, ""]),
  ) as InstructionTexts;
}

export type SeenBasis = {
  instructions: Record<InstructionLayerName, string>;
  // 정본 tool 이름, 이름 순
  tools: string[];
  // `handle: 목적` 줄, 정렬
  agents: string[];
  // 부모·형제·자식의 `ses_id handle` 줄, 정렬. 상태는 넣지 않아 깜빡이지 않는다.
  team: string[];
  // 이 session이 든 탭의 `tab_id kind [handed]` 줄, 정렬. 제목·주소(page가 정한 글)는 넣지 않는다.
  tabs: string[];
};

function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

// workspace 정보의 목록 줄과 판 비교가 같은 글을 쓴다. 목적이 바뀌면 system 글이 바뀌므로 notice도 가야 한다.
export function agentLine(agent: WorkspaceAgent): string {
  const extra = [
    ...(agent.name === agent.handle ? [] : [agent.name]),
    ...(agent.id === undefined ? [] : [agent.id]),
  ];
  const label =
    extra.length === 0 ? agent.handle : `${agent.handle} (${extra.join(", ")})`;
  const scope = agent.scoped === true ? " [this workspace only]" : "";
  return agent.description === undefined
    ? `${label}${scope}`
    : `${label}${scope}: ${agent.description}`;
}

export async function basisOf(input: {
  instructions: InstructionTexts;
  tool_names: readonly string[];
  agents: readonly WorkspaceAgent[];
  team: readonly string[];
  tabs: readonly string[];
}): Promise<SeenBasis> {
  const instructions = {} as SeenBasis["instructions"];
  for (const layer of PROMPT_INSTRUCTION_LAYERS) {
    instructions[layer] = await sha256Hex(input.instructions[layer]);
  }
  return {
    instructions,
    tools: [...input.tool_names].sort(cmp),
    agents: input.agents.map(agentLine).sort(cmp),
    team: [...input.team].sort(cmp),
    tabs: [...input.tabs].sort(cmp),
  };
}

type ListChange = { added: string[]; removed: string[] };

export type BasisDiff = {
  instructions: InstructionLayerName[];
  tools: ListChange | null;
  agents: ListChange | null;
  // 누가 들고 나갔는지는 notice에 싣지 않는다(`session list`가 답한다).
  team: boolean;
  // 든 탭이 더해지고 빠진 줄. 제목과 주소는 `tab list`가 답한다.
  tabs: ListChange | null;
};

function listChange(
  before: readonly string[],
  after: readonly string[],
): ListChange | null {
  const was = new Set(before);
  const now = new Set(after);
  const added = after.filter((x) => !was.has(x));
  const removed = before.filter((x) => !now.has(x));
  return added.length === 0 && removed.length === 0 ? null : { added, removed };
}

// 순수 함수다. 바뀐 것이 없으면 모든 칸이 비어 있다.
export function diffBasis(seen: SeenBasis, now: SeenBasis): BasisDiff {
  return {
    instructions: PROMPT_INSTRUCTION_LAYERS.filter(
      (layer) => seen.instructions[layer] !== now.instructions[layer],
    ),
    tools: listChange(seen.tools, now.tools),
    agents: listChange(seen.agents, now.agents),
    team: listChange(seen.team, now.team) !== null,
    tabs: listChange(seen.tabs, now.tabs),
  };
}
