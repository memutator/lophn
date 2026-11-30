// draft의 글과 언급 범위에서 보낼 content block 배열을 짓는다.
import {
  type ContentBlock,
  fitMentions,
  MENTIONS_MAX,
  type Mention,
} from "../../../../protocol/lophn-agent/content-block.ts";
import type { DraftMention } from "../drafts.ts";

function toMention(draft: DraftMention): Mention {
  return {
    start: draft.start,
    end: draft.end,
    source: draft.source,
    id: draft.id,
    name: draft.name,
    ...(draft.kind === undefined ? {} : { kind: draft.kind }),
    ...(draft.uri === undefined ? {} : { uri: draft.uri }),
    ...(draft.truncated === true ? { truncated: true as const } : {}),
  };
}

/**
 * 글 block 하나(유효한 언급 범위만 싣는다)와 내용 언급(`content`가 있는 것)의 `resource` block들을 만든다.
 * 같은 `uri`를 가리키는 내용 언급이 여럿이어도 `resource` block은 한 번만 싣는다.
 * 그림 block은 보내는 쪽이 올려 글 block과 `resource` block 사이에 끼운다.
 */
export function blocksOfDraft(
  text: string,
  mentions: readonly DraftMention[],
): ContentBlock[] {
  const fitted = fitMentions(text, mentions.map(toMention))?.slice(
    0,
    MENTIONS_MAX,
  );
  if (text.trim() === "" && fitted === undefined) return [];
  const blocks: ContentBlock[] = [
    {
      type: "text",
      text,
      ...(fitted === undefined ? {} : { mentions: fitted }),
    },
  ];
  if (fitted === undefined) return blocks;
  const contentBySpan = new Map<string, NonNullable<DraftMention["content"]>>();
  for (const mention of mentions) {
    if (mention.content !== undefined) {
      contentBySpan.set(`${mention.start}:${mention.end}`, mention.content);
    }
  }
  const emitted = new Set<string>();
  for (const mention of fitted) {
    const content = contentBySpan.get(`${mention.start}:${mention.end}`);
    if (content === undefined || emitted.has(content.uri)) continue;
    emitted.add(content.uri);
    blocks.push({
      type: "resource",
      uri: content.uri,
      mimeType: "text/plain",
      text: content.text,
    });
  }
  return blocks;
}

/**
 * 줄에 선 말 고치기의 block 배열을 만든다. 글이 아닌 block은 남기되, 고치기 전에 내용 언급이 가리키던
 * `resource` 가운데 새 범위가 더 가리키지 않는 것은 뺀다.
 */
export function editedQueuedBlocks(
  previous: readonly ContentBlock[],
  text: string,
  mentions?: readonly Mention[],
): ContentBlock[] {
  const fitted = fitMentions(text, mentions)?.slice(0, MENTIONS_MAX);
  const prevMentionUris = new Set<string>();
  for (const block of previous) {
    if (block.type !== "text" || block.mentions === undefined) continue;
    for (const mention of block.mentions) {
      if (mention.uri !== undefined) prevMentionUris.add(mention.uri);
    }
  }
  const nextMentionUris = new Set<string>();
  for (const mention of fitted ?? []) {
    if (mention.uri !== undefined) nextMentionUris.add(mention.uri);
  }
  const kept = previous.filter((block) => {
    if (block.type === "text") return false;
    if (
      block.type === "resource" &&
      prevMentionUris.has(block.uri) &&
      !nextMentionUris.has(block.uri)
    ) {
      return false;
    }
    return true;
  });
  return [
    {
      type: "text",
      text,
      ...(fitted === undefined ? {} : { mentions: fitted }),
    },
    ...kept,
  ];
}

/** 끌어다 놓기·붙여넣기·file 고르기로 온 OS file을 글 속 file 칩 값으로 바꾼다. */
export function fileMentionOfPath(
  path: string,
): Omit<DraftMention, "start" | "end"> {
  return {
    source: "file",
    id: path,
    name: path,
    kind: "file",
    uri: `file://${path}`,
  };
}
