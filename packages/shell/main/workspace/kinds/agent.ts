// layout 파일의 agent 탭 값. 이미 만들어진 session(`ses_`)이나 작성 중인 초안이 있는 탭만 저장하고,
// 아무 말도 쓰지 않은 빈 "New session" 탭은 거절해 재시작 때 빈 탭이 쌓이지 않게 한다.
import { z } from "zod";
import { defineTabKind } from "./kind.ts";
import { idOf, tabKey } from "./values.ts";

const agentLayoutSchema = z
  .strictObject({
    kind: z.literal("agent"),
    key: tabKey,
    session: z
      .string()
      .refine((value) => idOf("ses", value) !== null)
      .optional(),
    agent: z.string().min(1).max(128).optional(),
    workspace: z.string().min(1).max(128).optional(),
    worktree: z
      .string()
      .refine((value) => idOf("wkt", value) !== null)
      .optional(),
    title: z.string().min(1).max(400).optional(),
    draft_key: z.string().min(1).max(256).optional(),
    draft_text: z.string().min(1).max(65536).optional(),
  })
  .refine((tab) => tab.session !== undefined || tab.draft_text !== undefined, {
    message: "agent tab requires an established session or non-empty draft",
  });

export const agentKind = defineTabKind({
  kind: "agent",
  layout: agentLayoutSchema,
  restore: (tab) => Promise.resolve({ kind: "tab", tab }),
});
