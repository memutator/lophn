import { z } from "zod";
import { idSchema } from "../base/ids.ts";
import { defineRead } from "../base/route.ts";
import { MENTION_KINDS } from "../lophn-agent/content-block.ts";
import { workspaceSchema } from "../lophn-agent/workspaces.ts";

export const MENTION_SEARCH_LIMIT_MAX = 20;

export const mentionCandidateSchema = z.strictObject({
  id: z.string().min(1).max(4096),
  name: z.string().min(1).max(1024),
  kind: z.enum(MENTION_KINDS),
  uri: z.string().min(1).max(4096).optional(),
  // 한 줄: file의 폴더, CLI 항목의 설명.
  detail: z.string().max(200).optional(),
});
export type MentionCandidate = z.infer<typeof mentionCandidateSchema>;

const querySchema = z.string().max(200);
const limitSchema = z.number().int().min(1).max(MENTION_SEARCH_LIMIT_MAX);

// 그 session(또는 아직 session이 없는 새 대화의 workspace)에서 `@` 후보를 찾는다.
// `file`은 core의 이름 찾기, `cli`는 그 탭 run의 `mentionItems`(없으면 빈 목록)다.
export const mentionsSearch = defineRead({
  resource: "mentions",
  method: "search",
  name: "SearchMentions",
  input: z.union([
    z.strictObject({
      session: idSchema("ses"),
      source: z.enum(["file", "cli"]),
      query: querySchema,
      limit: limitSchema,
    }),
    z.strictObject({
      workspace: workspaceSchema.nullable(),
      source: z.literal("file"),
      query: querySchema,
      limit: limitSchema,
    }),
  ]),
  output: z.strictObject({
    candidates: z.array(mentionCandidateSchema).max(MENTION_SEARCH_LIMIT_MAX),
  }),
  actors: ["user"],
  errors: [
    "invalid_input",
    "unauthorized",
    "forbidden",
    "not_found",
    "unavailable",
  ],
});
