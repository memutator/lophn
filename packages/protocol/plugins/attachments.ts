import { z } from "zod";
import { pluginIconSchema } from "./slots.ts";

// `attachment_source` 기여의 찾기·풀기 기한과 상한, backend가 돌려주는 답의 꼴이다.
// core가 backend 답을 아래 schema로 검사하고 틀리면 `contract`/`result_invalid`를 남긴다.
export const ATTACHMENT_SEARCH_MS = 5_000;
export const ATTACHMENT_RESOLVE_MS = 10_000;
export const ATTACHMENT_TEXT_MAX_BYTES = 16_384;
export const ATTACHMENT_ITEMS_MAX = 20;

export const attachmentItemSchema = z.strictObject({
  id: z.string().min(1).max(512),
  title: z.string().min(1).max(200),
  description: z.string().max(500).optional(),
  icon: pluginIconSchema.optional(),
});
export type AttachmentItem = z.infer<typeof attachmentItemSchema>;

export const attachmentSearchAnswerSchema = z.strictObject({
  items: z.array(attachmentItemSchema).max(ATTACHMENT_ITEMS_MAX),
});
export type AttachmentSearchAnswer = z.infer<
  typeof attachmentSearchAnswerSchema
>;

const httpUrlSchema = z
  .string()
  .min(1)
  .max(4096)
  .refine(
    (value) => {
      try {
        const parsed = new URL(value);
        return parsed.protocol === "http:" || parsed.protocol === "https:";
      } catch {
        return false;
      }
    },
    { message: "url must be http or https" },
  );

export const attachmentResolveAnswerSchema = z.strictObject({
  text: z.string(),
  title: z.string().min(1).max(200),
  url: httpUrlSchema.optional(),
  truncated: z.boolean().optional(),
});
export type AttachmentResolveAnswer = z.infer<
  typeof attachmentResolveAnswerSchema
>;
