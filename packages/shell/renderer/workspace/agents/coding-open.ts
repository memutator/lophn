import type { z } from "zod";

import type { codingSessionsOpen } from "../../../../protocol/coding-agent/relay.ts";
import { codingBuiltinOf } from "../../../../protocol/lophn-agent/workspaces.ts";

/** harness runtime agent를 project의 harness-gui 탭으로 여는 `coding_sessions/open` 입력. */
export function codingOpenInput(input: {
  readonly project: string;
  readonly harness: string;
  readonly agent: string;
  readonly worktree?: string;
  readonly key: string;
}): z.input<(typeof codingSessionsOpen)["input"]> {
  return {
    project: input.project,
    harness: input.harness,
    // 내장 coding agent(`coding_<harness>`)는 프로필이 없어 그 harness를 그냥 연다. agent는 직접 만든 프로필(`agt_`)만 받는다.
    ...(codingBuiltinOf(input.agent) === null ? { agent: input.agent } : {}),
    ...(input.worktree === undefined ? {} : { worktree_id: input.worktree }),
    key: input.key,
  };
}
