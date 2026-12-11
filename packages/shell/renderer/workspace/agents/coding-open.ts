import type { z } from "zod";

import type { codingSessionsOpen } from "../../../../protocol/coding-agent/relay.ts";
import { codingBuiltinOf } from "../../../../protocol/lophn-agent/workspaces.ts";

/** harness runtime agent를 project(내장 coding agent는 home 포함)의 harness-gui 탭으로 여는 `coding_sessions/open` 입력. */
export function codingOpenInput(input: {
  readonly project: string;
  readonly harness: string;
  readonly agent: string;
  readonly harnessAccount?: string;
  readonly worktree?: string;
  readonly key: string;
}): z.input<(typeof codingSessionsOpen)["input"]> {
  const isBuiltin = codingBuiltinOf(input.agent) !== null;
  return {
    project: input.project,
    harness: input.harness,
    // 내장 coding agent(`coding_<harness>`)는 프로필이 없어 그 harness를 그냥 연다. agent는 직접 만든 프로필(`agt_`)만 받는다.
    ...(isBuiltin ? {} : { agent: input.agent }),
    ...(isBuiltin && input.harnessAccount !== undefined
      ? { harness_account: input.harnessAccount }
      : {}),
    ...(input.worktree === undefined ? {} : { worktree_id: input.worktree }),
    key: input.key,
  };
}
