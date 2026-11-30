// 입력칸 글 속 칩 범위를 쥐는 CodeMirror 상태(DOM 없음).
// 문서가 바뀔 때마다 `tr.changes.mapPos`로 범위를 옮기고, 범위 안 글이 `name`과 어긋난 언급은 뺀다.
import {
  EditorSelection,
  EditorState,
  type Extension,
  StateEffect,
  StateField,
  type TransactionSpec,
} from "@codemirror/state";
import { MENTIONS_MAX } from "../../../../protocol/lophn-agent/content-block.ts";
import type { DraftMention } from "../drafts.ts";

export interface MentionTrigger {
  readonly from: number;
  readonly to: number;
  readonly query: string;
}

export const addMentionEffect = StateEffect.define<DraftMention>();
export const setMentionsEffect = StateEffect.define<readonly DraftMention[]>();

function fitToSlice(
  length: number,
  slice: (from: number, to: number) => string,
  mentions: readonly DraftMention[],
): readonly DraftMention[] {
  if (mentions.length === 0) return [];
  const sorted = [...mentions].sort(
    (a, b) => a.start - b.start || a.end - b.end,
  );
  const kept: DraftMention[] = [];
  let prevEnd = 0;
  for (const mention of sorted) {
    if (kept.length >= MENTIONS_MAX) break;
    if (
      !Number.isInteger(mention.start) ||
      !Number.isInteger(mention.end) ||
      mention.start < prevEnd ||
      mention.start >= mention.end ||
      mention.end > length ||
      slice(mention.start, mention.end) !== mention.name
    ) {
      continue;
    }
    kept.push(mention);
    prevEnd = mention.end;
  }
  return kept;
}

export const mentionField = StateField.define<readonly DraftMention[]>({
  create: () => [],
  update(mentions, tr) {
    let base: readonly DraftMention[] = mentions;
    let replaced = false;
    const added: DraftMention[] = [];
    for (const effect of tr.effects) {
      if (effect.is(setMentionsEffect)) {
        base = effect.value;
        replaced = true;
      } else if (effect.is(addMentionEffect)) {
        added.push(effect.value);
      }
    }
    if (!tr.docChanged && !replaced && added.length === 0) return mentions;
    const mapped: DraftMention[] = replaced
      ? [...base]
      : base.map((mention) => ({
          ...mention,
          // 칩 앞 삽입은 start를 뒤로 밀고(1), 칩 뒤 삽입은 end를 그 자리에 둔다(-1).
          start: tr.changes.mapPos(mention.start, 1),
          end: tr.changes.mapPos(mention.end, -1),
        }));
    if (added.length > 0) mapped.push(...added);
    return fitToSlice(
      tr.state.doc.length,
      (from, to) => tr.state.sliceDoc(from, to),
      mapped,
    );
  },
});

/** draft의 글과 범위로 CodeMirror state를 만든다(draft 되살리기와 DOM 없는 test가 쓴다). */
export function createMentionState(
  text: string,
  mentions: readonly DraftMention[],
  options: {
    selection?: readonly [number, number];
    extensions?: readonly Extension[];
  } = {},
): EditorState {
  const initial = fitToSlice(
    text.length,
    (from, to) => text.slice(from, to),
    mentions,
  );
  const [a, b] = options.selection ?? [text.length, text.length];
  return EditorState.create({
    doc: text,
    selection: EditorSelection.single(
      Math.max(0, Math.min(a, text.length)),
      Math.max(0, Math.min(b, text.length)),
    ),
    extensions: [
      mentionField.init(() => initial),
      ...(options.extensions ?? []),
    ],
  });
}

/** 현재 state에서 draft의 글과 칩 범위를 읽는다. */
export function draftOfState(state: EditorState): {
  text: string;
  mentions: readonly DraftMention[];
} {
  return {
    text: state.doc.toString(),
    mentions: state.field(mentionField),
  };
}

/**
 * caret 앞 같은 줄에서 `@` menu를 열 범위를 찾는다.
 * caret 앞 마지막 칩 끝부터만 보아 칩 이름 안의 `@`나 칩 옆 조합 취소 뒤 다시 열리지 않게 하고,
 * ASCII 글자·숫자 바로 뒤(`a@b`)만 막아 한글 바로 뒤("안@")에서도 연다.
 */
export function mentionTriggerOf(state: EditorState): MentionTrigger | null {
  const sel = state.selection.main;
  if (!sel.empty) return null;
  const line = state.doc.lineAt(sel.head);
  let start = line.from;
  for (const mention of state.field(mentionField)) {
    if (mention.start < sel.head && sel.head < mention.end) return null;
    if (mention.end <= sel.head && mention.end > start) start = mention.end;
  }
  const before = state.sliceDoc(start, sel.head);
  const match = /(^|[^A-Za-z0-9._+-])@([^\s@]*)$/.exec(before);
  if (match === null) return null;
  const query = match[2] ?? "";
  return {
    from: sel.head - query.length - 1,
    to: sel.head,
    query,
  };
}

/** `[from, to]`를 언급 칩으로 바꾸는 transaction spec. 뒤에 빈칸이 없으면 한 칸을 붙여 이어 치게 한다. */
export function insertMentionSpec(
  state: EditorState,
  from: number,
  to: number,
  mention: Omit<DraftMention, "start" | "end">,
): TransactionSpec {
  const hasTrailingSpace =
    to < state.doc.length && /\s/.test(state.sliceDoc(to, to + 1));
  const insert = hasTrailingSpace ? mention.name : `${mention.name} `;
  const end = from + mention.name.length;
  return {
    changes: { from, to, insert },
    selection: { anchor: from + insert.length },
    effects: addMentionEffect.of({ ...mention, start: from, end }),
    scrollIntoView: true,
    userEvent: "input",
  };
}

export function sameDraftMentions(
  a: readonly DraftMention[],
  b: readonly DraftMention[],
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const x = a[i]!;
    const y = b[i]!;
    if (
      x.start !== y.start ||
      x.end !== y.end ||
      x.source !== y.source ||
      x.id !== y.id ||
      x.name !== y.name ||
      x.kind !== y.kind ||
      x.uri !== y.uri ||
      x.truncated !== y.truncated ||
      x.content?.uri !== y.content?.uri ||
      x.content?.text !== y.content?.text
    ) {
      return false;
    }
  }
  return true;
}
