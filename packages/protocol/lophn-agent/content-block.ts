import { z } from "zod";
import { sha256Schema } from "../base/values.ts";
import { messageImageTypeSchema } from "./message-images.ts";

export const MENTION_KINDS = [
  "file",
  "folder",
  "agent",
  "resource",
  "skill",
  "app",
] as const;
export type MentionKind = (typeof MENTION_KINDS)[number];
// text block 하나의 언급 수 상한이다.
export const MENTIONS_MAX = 64;

export const mentionSchema = z.strictObject({
  // UTF-16 code unit 기준 위치다.
  start: z.number().int().min(0),
  end: z.number().int().min(1),
  // "file" | "cli" | "plugin.<plugin>.<기여 id>" | "app.<app>.<기여 id>"
  source: z.string().min(1).max(200),
  id: z.string().min(1).max(4096),
  // 범위 자리의 글 그대로다.
  name: z.string().min(1).max(1024),
  // file·cli만. plugin 언급에는 없다.
  kind: z.enum(MENTION_KINDS).optional(),
  uri: z.string().min(1).max(4096).optional(),
  // 내용 첨부가 잘렸다.
  truncated: z.literal(true).optional(),
});
export type Mention = z.infer<typeof mentionSchema>;

export function isAttachmentSource(source: string): boolean {
  return source.startsWith("plugin.") || source.startsWith("app.");
}

function checkTextMentions(
  block: { text: string; mentions?: readonly Mention[] },
  ctx: z.RefinementCtx,
): void {
  const { text, mentions } = block;
  if (mentions === undefined) return;
  let prevEnd = 0;
  for (let i = 0; i < mentions.length; i += 1) {
    const mention = mentions[i]!;
    const path = ["mentions", i];
    if (mention.start >= mention.end) {
      ctx.addIssue({
        code: "custom",
        path,
        message: "mention start must be less than end",
      });
      continue;
    }
    if (mention.end > text.length) {
      ctx.addIssue({
        code: "custom",
        path,
        message: "mention range exceeds text length",
      });
      continue;
    }
    if (mention.start < prevEnd) {
      ctx.addIssue({
        code: "custom",
        path,
        message: "mentions must be ordered and non-overlapping",
      });
      continue;
    }
    if (text.slice(mention.start, mention.end) !== mention.name) {
      ctx.addIssue({
        code: "custom",
        path,
        message: "mention name must match text slice",
      });
      continue;
    }
    prevEnd = mention.end;
  }
}

// 글에 맞는 언급만 순서대로 남긴다. 하나도 없으면 undefined다.
export function fitMentions(
  text: string,
  mentions: readonly Mention[] | undefined,
): Mention[] | undefined {
  if (mentions === undefined || mentions.length === 0) return undefined;
  const fitted: Mention[] = [];
  let prevEnd = 0;
  for (const mention of mentions) {
    if (
      !Number.isInteger(mention.start) ||
      !Number.isInteger(mention.end) ||
      mention.start < prevEnd ||
      mention.start >= mention.end ||
      mention.end > text.length ||
      text.slice(mention.start, mention.end) !== mention.name
    ) {
      continue;
    }
    fitted.push(mention);
    prevEnd = mention.end;
  }
  return fitted.length > 0 ? fitted : undefined;
}

// call 본문과 답, 사람 메시지가 오가는 단위다. MCP ContentBlock 꼴을 빌린다. 이미지는 bytes 대신 blob hash를
// 갖는다: 본문 상한(240 KiB)에 이미지가 안 들어가서이고, runtime이 model에 보낼 때 bytes를 읽는다.
export const contentBlockSchema = z.discriminatedUnion("type", [
  z
    .strictObject({
      type: z.literal("text"),
      text: z.string(),
      mentions: z.array(mentionSchema).min(1).max(MENTIONS_MAX).optional(),
    })
    .superRefine(checkTextMentions),
  z.strictObject({
    type: z.literal("image"),
    mimeType: messageImageTypeSchema,
    blob: sha256Schema,
  }),
  z.strictObject({
    type: z.literal("resource_link"),
    uri: z.string().min(1),
    name: z.string().min(1),
    mimeType: z.string().min(1).optional(),
    description: z.string().optional(),
  }),
  z.strictObject({
    type: z.literal("resource"),
    uri: z.string().min(1),
    mimeType: z.string().min(1).optional(),
    text: z.string(),
  }),
]);
export type ContentBlock = z.infer<typeof contentBlockSchema>;

export const contentBlocksSchema = z.array(contentBlockSchema).min(1);

export function textBlocks(text: string): ContentBlock[] {
  return [{ type: "text", text }];
}

// 이미지를 글로만 적어야 하는 곳(자동 제목, Compact 요약 재료)이 이미지 자리에 놓는 고정 글이다.
export const IMAGE_NOTE = "[image]";

// 글 block만 이어 붙인 글이다. 화면 event의 글 칸이 쓴다.
export function blocksText(blocks: readonly ContentBlock[]): string {
  return blocks
    .flatMap((block) => (block.type === "text" ? [block.text] : []))
    .join("\n");
}

// `blocksText`처럼 text block만 `"\n"`으로 잇고, 뒤 block의 언급 범위를 앞 글 길이+1만큼 민다.
export function blocksTextWithMentions(blocks: readonly ContentBlock[]): {
  text: string;
  mentions?: Mention[];
} {
  const parts: string[] = [];
  const mentions: Mention[] = [];
  let offset = 0;
  for (const block of blocks) {
    if (block.type !== "text") continue;
    if (parts.length > 0) offset += 1;
    if (block.mentions !== undefined) {
      for (const mention of block.mentions) {
        mentions.push({
          ...mention,
          start: mention.start + offset,
          end: mention.end + offset,
        });
      }
    }
    parts.push(block.text);
    offset += block.text.length;
  }
  const text = parts.join("\n");
  return mentions.length > 0 ? { text, mentions } : { text };
}

// 글 block, 이미지 자리의 고정 글, 링크의 이름을 이어 붙인 글이다. 자동 제목이 쓴다.
export function blocksSummary(blocks: readonly ContentBlock[]): string {
  return blocks
    .flatMap((block) =>
      block.type === "text"
        ? [block.text]
        : block.type === "image"
          ? [IMAGE_NOTE]
          : block.type === "resource_link"
            ? [block.name]
            : [],
    )
    .join("\n");
}
