import { z } from "zod";
import { idSchema } from "./ids.ts";
import { atSchema } from "./values.ts";

// home·project·app 어디서나 쓰는 공통 follow-up·impact 값 schema.
// route 정의 없이 값 schema만 두므로 어느 최상위 protocol이든 순환 없이 가져다 쓴다.

export const followUpIdSchema = idSchema("fup");

export const followUpWorkspaceSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("project"), id: idSchema("prj") }),
  z.strictObject({ kind: z.literal("app"), id: idSchema("app") }),
]);
export type FollowUpWorkspace = z.infer<typeof followUpWorkspaceSchema>;

export const FOLLOW_UP_ORIGINS = [
  "app_sdk",
  "flow_sdk",
  "platform_note",
  "cascade",
  // 다른 컴퓨터가 낸 release를 이 컴퓨터가 켰을 때, 그 release가 컴퓨터마다 확인하라고 적은 것(`machine-steps.json`).
  "machine_step",
] as const;
export const followUpOriginSchema = z.enum(FOLLOW_UP_ORIGINS);
export type FollowUpOrigin = z.infer<typeof followUpOriginSchema>;

export const FOLLOW_UP_STATES = ["open", "done", "changed", "skipped"] as const;
export const followUpStateSchema = z.enum(FOLLOW_UP_STATES);
export type FollowUpState = z.infer<typeof followUpStateSchema>;

export const followUpItemSchema = z.object({
  id: followUpIdSchema,
  // null이면 Home이다.
  workspace: followUpWorkspaceSchema.nullable(),
  origin: followUpOriginSchema,
  source_ref: z.string().nullable(),
  title: z.string().min(1),
  body: z.string().min(1),
  state: followUpStateSchema,
  created_at: atSchema,
  updated_at: atSchema,
  outcome: z.string().nullable(),
  // 이 일을 맡아 열린 자식 session(`update.record`의 handoff). 없으면 null이다. 목록의 항목을 누르면 그 session으로 간다.
  session: idSchema("ses").nullable(),
});
export type FollowUpItem = z.infer<typeof followUpItemSchema>;

export const cleanUpModeSchema = z.enum(["none", "now", "later"]);
export type CleanUpMode = z.infer<typeof cleanUpModeSchema>;

export const DECLARED_REF_KINDS = [
  "app_connection",
  "app_subscription",
  "job_action",
  "job_trigger",
  "workflow_participant",
  "workflow_creator",
  "workflow_input",
  "workflow_account",
  "skill_deployment",
] as const;
export const declaredRefSchema = z.object({
  kind: z.enum(DECLARED_REF_KINDS),
  workspace: followUpWorkspaceSchema.nullable(),
  workspace_name: z.string().min(1),
  label: z.string().min(1),
  detail: z.string(),
});
export type DeclaredRef = z.infer<typeof declaredRefSchema>;

export const MENTIONED_REF_KINDS = ["flow_literal", "skill_mention"] as const;
export const mentionedRefSchema = z.object({
  kind: z.enum(MENTIONED_REF_KINDS),
  workspace: followUpWorkspaceSchema.nullable(),
  workspace_name: z.string().min(1),
  file: z.string().min(1),
  excerpt: z.string(),
});
export type MentionedRef = z.infer<typeof mentionedRefSchema>;

export const impactSummarySchema = z.object({
  declared: z.array(declaredRefSchema),
  mentioned: z.array(mentionedRefSchema),
  // 읽지 못해 위 목록에 없을 수 있는 skill 배포 자리의 수. 목록이 모자랄 수 있다는 알림이고 동작을 막지 않는다.
  unreadable: z.number().int().nonnegative().optional(),
});
export type ImpactSummary = z.infer<typeof impactSummarySchema>;

export const erasedJobSpecSchema = z.object({
  id: idSchema("job"),
  title: z.string(),
  summary: z.string(),
});
export type ErasedJobSpec = z.infer<typeof erasedJobSpecSchema>;
