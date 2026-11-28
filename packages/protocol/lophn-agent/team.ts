import { z } from "zod";

// 팀은 spawn tree다. `spawn`으로 연 session은 연 session의 자식이고 core가 session에 `spawned_by`를 남긴다. 닿는 범위(부모, 자식, 형제)와
// 자식 끝내기(자기 엄격한 자손만)는 `a2a.ts`의 route와 Router가 정한다. 여기는 상한과 core가 붙이는 고정 글만 둔다.

export const TEAM_SETTING_KEY = "lophn-agent.team";

// core는 desk를 모른다. 그래서 desk당 팀원 수는 root(조상 중 spawned_by가 없는 session) 아래 열린 자손 수로 센다.
export const teamLimitsSchema = z.strictObject({
  max_members: z.number().int().min(1),
  max_depth: z.number().int().min(1),
});
export type TeamLimits = z.infer<typeof teamLimitsSchema>;

export const DEFAULT_TEAM_LIMITS: TeamLimits = {
  max_members: 8,
  max_depth: 2,
};

// `spawn`의 첫 입력 본문 앞에 core가 붙이는 고정 글이다. system prompt에 넣지 않아 prompt cache를 깨지 않는다.
export const TEAM_MEMBER_PREAMBLE =
  "You were spawned by your parent session. Do the work yourself. Your final message of this turn returns to your parent automatically; do not open a session or send a message to report. If you are unsure or need approval, use `ask`; it goes to your parent. If you spawn sessions yourself, end your turn after spawning and do not poll; their results arrive as new input, and your own result goes back once they are in.";

// 팀이 바뀌었다고 다음 turn 끝에 붙는 고정 글이다. 연락처는 system prompt에 싣지 않는다.
export const TEAM_CHANGED_TEXT =
  "Your team changed. Run `lophn session list` to see it.";
