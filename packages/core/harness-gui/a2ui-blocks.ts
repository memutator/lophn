import type { z } from "zod";
// harness GUI 다섯 adapter가 같이 쓰는 surface 규칙이다. 순수 함수이고 IO가 없다(시각은 인자).
// - 답 글의 `<a2ui>…</a2ui>` 블록을 `checkSurface`(core와 같은 검사)를 지난 surface로 바꾼다. 못 지나면 글에 남긴다.
// - core가 CLI `lophn ui show|update`를 handle로 넘긴 `post_surface`를 책과 이어 본다.
// - 화면의 `send.ui_action`이 마지막 판이고 아직 답하지 않았을 때만 CLI에 보낼 글로 바꾼다.
// harness 대화는 ledger에 없어 판 번호와 "답했나"는 run마다 하나인 책(`SurfaceBook`)이 쥔다.
import {
  type A2uiAction,
  checkSurface,
  foldSurface,
  KIT_CATALOG,
  normalizeSurface,
  type SurfaceState,
} from "../../protocol/a2ui/mod.ts";
import type { AcpInput } from "../../protocol/acp/input.ts";
import type { AcpSurface } from "../../protocol/acp/items.ts";
import { APP_CARD_SURFACE_PREFIX } from "../../protocol/acp/items.ts";
import type { AcpUpdate } from "../../protocol/acp/state.ts";
import type { ContentBlock } from "../../protocol/lophn-agent/content-block.ts";
import {
  INPUT_TAGS,
  renderTag,
} from "../../protocol/lophn-agent/input-tags.ts";
import type { uiActionRefSchema } from "../../protocol/lophn-agent/message-content.ts";

export type UiActionRef = z.infer<typeof uiActionRefSchema>;
type UiActionInput = NonNullable<
  Extract<AcpInput, { type: "send" }>["ui_action"]
>;

export type SurfaceBook = {
  /** surface마다 마지막 판. */
  latest: Map<string, { revision: number; state: SurfaceState }>;
  /** 답한 판(`<surface>:<revision>`). */
  answered: Set<string>;
};

export const createSurfaceBook = (): SurfaceBook => ({
  latest: new Map(),
  answered: new Set(),
});

const catalogs = [KIT_CATALOG];
const answerKey = (surface: string, revision: number) =>
  `${surface}:${revision}`;

// fence(```) 밖의 구간이다: 예를 보인 글의 `<a2ui>`는 화면이 아니라 글이다. 닫히지 않은 fence는 끝까지 fence다.
function plainRanges(text: string): { start: number; end: number }[] {
  const ranges: { start: number; end: number }[] = [];
  let start = 0;
  let inFence = false;
  let offset = 0;
  for (const line of text.split("\n")) {
    const next = offset + line.length + 1;
    if (/^\s*```/.test(line)) {
      if (!inFence) ranges.push({ start, end: offset });
      else start = next;
      inFence = !inFence;
    }
    offset = next;
  }
  if (!inFence) ranges.push({ start, end: text.length });
  return ranges;
}

// 블록 안 글은 메시지의 JSON 배열(또는 객체 하나)이거나 한 줄에 메시지 하나(JSONL)다.
function messagesOf(body: string): unknown[] | null {
  const trimmed = body.trim();
  if (trimmed === "") return null;
  try {
    const whole: unknown = JSON.parse(trimmed);
    return Array.isArray(whole) ? whole : [whole];
  } catch {
    // JSONL로 읽는다.
  }
  try {
    return trimmed
      .split("\n")
      .filter((line) => line.trim() !== "")
      .map((line): unknown => JSON.parse(line));
  } catch {
    return null;
  }
}

function surfaceIdOf(message: unknown): string | undefined {
  if (typeof message !== "object" || message === null) return undefined;
  for (const inner of Object.values(message)) {
    if (typeof inner === "object" && inner !== null && "surfaceId" in inner) {
      const id = (inner as { surfaceId: unknown }).surfaceId;
      return typeof id === "string" ? id : undefined;
    }
  }
  return undefined;
}

// 첫 메시지가 가리키는 surface가 책에 있으면 그 마지막 판에 접는다(이미 있는 id의 createSurface는 검사가 거절한다).
function accept(messages: unknown[], book: SurfaceBook): AcpSurface | null {
  const id = surfaceIdOf(messages[0]);
  if (id?.startsWith(APP_CARD_SURFACE_PREFIX)) return null;
  const base = id === undefined ? undefined : book.latest.get(id);
  const checked = checkSurface(messages, {
    catalogs,
    ...(base === undefined ? {} : { base: base.state }),
  });
  if (!checked.ok) return null;
  const state = checked.value;
  const revision = (book.latest.get(state.surfaceId)?.revision ?? 0) + 1;
  book.latest.set(state.surfaceId, { revision, state });
  return {
    surface_id: state.surfaceId,
    revision,
    messages: normalizeSurface(state),
  };
}

/** 답 글의 `<a2ui>` 블록 가운데 검사를 지난 것을 surface로 바꾸고 글에서 뺀다. 못 지난 블록은 글에 그대로 둔다. */
export function takeBlocks(
  text: string,
  book: SurfaceBook,
): { text: string; surfaces: AcpSurface[] } {
  const surfaces: AcpSurface[] = [];
  const cuts: { start: number; end: number }[] = [];
  for (const range of plainRanges(text)) {
    const pattern = /<a2ui>([\s\S]*?)<\/a2ui>/g;
    const part = text.slice(range.start, range.end);
    for (const match of part.matchAll(pattern)) {
      const messages = messagesOf(match[1] ?? "");
      const surface = messages === null ? null : accept(messages, book);
      if (surface === null) continue;
      surfaces.push(surface);
      const start = range.start + match.index;
      cuts.push({ start, end: start + match[0].length });
    }
  }
  if (cuts.length === 0) return { text, surfaces };
  let rest = "";
  let at = 0;
  for (const cut of cuts) {
    rest += text.slice(at, cut.start);
    at = cut.end;
  }
  rest += text.slice(at);
  return { text: rest.replace(/\n{3,}/g, "\n\n").trim(), surfaces };
}

/**
 * `post_surface`의 판이 검사를 지나면 책에 적고 돌려준다. 마지막 판 + 1이면 이어진 판이고, 1판이면 새 surface로 그 id의
 * 책 항목을 바꾼다(rewind가 옛 판을 숨기면 core는 그 id를 1판으로 다시 받는다. 올릴 수 있는지는 core가 정했다).
 */
export function takePosted(
  surface: AcpSurface,
  book: SurfaceBook,
): AcpSurface | null {
  const last = book.latest.get(surface.surface_id);
  if (
    surface.revision !== 1 &&
    surface.revision !== (last?.revision ?? 0) + 1
  ) {
    return null;
  }
  // Core has already validated the normalized revision against the session catalogs.
  const checked = foldSurface(surface.messages);
  if (!checked.ok || checked.value.surfaceId !== surface.surface_id) {
    return null;
  }
  book.latest.set(surface.surface_id, {
    revision: surface.revision,
    state: checked.value,
  });
  return {
    surface_id: surface.surface_id,
    revision: surface.revision,
    messages: normalizeSurface(checked.value),
  };
}

const textOf = (blocks: readonly ContentBlock[]) =>
  blocks.flatMap((one) => (one.type === "text" ? [one.text] : [])).join("\n");

/**
 * 화면이 보낸 단추 입력이 마지막 판이고 아직 답하지 않았으면 답한 판으로 적고 CLI에 보낼 글과 항목 칸을 낸다. 아니면 null이다
 * (그 입력은 버려진다). 글은 화면이 만든 한 줄 뒤에 lophn agent와 같은 tag이고, tag 안은 A2UI의 `A2uiAction`이다.
 */
export function takeAction(
  input: { content: readonly ContentBlock[]; ui_action: UiActionInput },
  book: SurfaceBook,
  at: string,
): { cliText: string; ui_action: UiActionRef } | null {
  const { surface, revision, component, action, context } = input.ui_action;
  const last = book.latest.get(surface);
  if (last === undefined || last.revision !== revision) return null;
  if (book.answered.has(answerKey(surface, revision))) return null;
  book.answered.add(answerKey(surface, revision));
  const body: A2uiAction = {
    name: action,
    surfaceId: surface,
    sourceComponentId: component,
    timestamp: at,
    context,
  };
  const tag = renderTag(
    "ui_action",
    { surface, revision, action },
    JSON.stringify(body),
  );
  return {
    cliText: `${textOf(input.content)}\n${tag}`,
    ui_action: { surface, revision, component, action },
  };
}

const TAG = INPUT_TAGS.ui_action;
const tagAtEnd = new RegExp(
  `\\n?<${TAG} surface="[^"]*" revision="(\\d+)" action="[^"]*">\\n([\\s\\S]*?)\\n</${TAG}>\\s*$`,
);

/** 지난 대화의 사람 글 끝에 `takeAction`이 붙인 tag가 있으면 떼어 한 줄과 항목 칸으로 되돌리고 그 판을 답한 판으로 적는다. */
export function readAction(
  text: string,
  book: SurfaceBook,
): { text: string; ui_action: UiActionRef } | null {
  const match = tagAtEnd.exec(text);
  if (match === null) return null;
  let body: Partial<A2uiAction>;
  try {
    body = JSON.parse(match[2] ?? "") as Partial<A2uiAction>;
  } catch {
    return null;
  }
  const revision = Number(match[1]);
  if (
    typeof body.surfaceId !== "string" ||
    typeof body.sourceComponentId !== "string" ||
    typeof body.name !== "string"
  ) {
    return null;
  }
  book.answered.add(answerKey(body.surfaceId, revision));
  return {
    text: text.slice(0, match.index),
    ui_action: {
      surface: body.surfaceId,
      revision,
      component: body.sourceComponentId,
      action: body.name,
    },
  };
}

/** `readAction`을 content block 목록의 마지막 글 block에 건다. 한 줄이 비면 그 block을 뺀다. */
export function readActionBlocks(
  content: readonly ContentBlock[],
  book: SurfaceBook,
): { content: ContentBlock[]; ui_action: UiActionRef } | null {
  const at = content.findLastIndex((one) => one.type === "text");
  const block = content[at];
  if (block?.type !== "text") return null;
  const acted = readAction(block.text, book);
  if (acted === null) return null;
  return {
    content: content.flatMap((one, index) =>
      index !== at
        ? [one]
        : acted.text === ""
          ? []
          : [{ type: "text" as const, text: acted.text }],
    ),
    ui_action: acted.ui_action,
  };
}

/** `resendQueue`(queue.ts)가 줄 항목을 다시 낼 때 단추로 보낸 메시지의 표시(`ui_action`)를 되돌려 주는 publish. */
export const keepActions =
  (
    publish: (update: AcpUpdate) => void,
    refOf: (message: string) => UiActionRef | undefined,
  ) =>
  (update: AcpUpdate): void => {
    const ref =
      update.type === "message_queued" ? refOf(update.queued.id) : undefined;
    publish(
      update.type === "message_queued" && ref !== undefined
        ? { ...update, queued: { ...update.queued, ui_action: ref } }
        : update,
    );
  };

/** 글(`takeBlocks`의 남은 글)을 답 항목의 content로. */
export const textBlocks = (text: string): ContentBlock[] =>
  text === "" ? [] : [{ type: "text", text }];
