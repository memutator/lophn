import type { EditorState } from "@codemirror/state";
import { useLayoutEffect, useMemo, useRef } from "react";
import type { Draft, DraftMention } from "../drafts.ts";
import {
  createMentionState,
  draftOfState,
  insertMentionSpec,
  type MentionTrigger,
  mentionTriggerOf,
} from "./mention-field.ts";
import type { MentionInputHandle, MentionKey } from "./mention-input.tsx";

type DraftText = Pick<Draft, "text" | "mentions" | "selection">;

interface TextareaOptions {
  draft: DraftText;
  readOnly: boolean;
  onChange: (draft: DraftText) => void;
  onTrigger: (trigger: MentionTrigger | null) => void;
}

function selectionOf(node: HTMLTextAreaElement): [number, number] {
  return [node.selectionStart, node.selectionEnd];
}

export function textareaDraft(
  draft: DraftText,
  text: string,
  selection: DraftText["selection"],
): DraftText {
  if (text === draft.text) return { text, mentions: draft.mentions, selection };
  let from = 0;
  while (
    from < draft.text.length &&
    from < text.length &&
    draft.text[from] === text[from]
  ) {
    from += 1;
  }
  let to = draft.text.length;
  let end = text.length;
  while (to > from && end > from && draft.text[to - 1] === text[end - 1]) {
    to -= 1;
    end -= 1;
  }
  // Repeated text can make several edits look the same. Prefer the edit that ends at the caret.
  const remove = to - from;
  const insert = end - from;
  const caretStart = selection[0] - insert;
  if (
    caretStart >= 0 &&
    caretStart < from &&
    draft.text.slice(caretStart + remove) === text.slice(caretStart + insert)
  ) {
    from = caretStart;
  }
  const { state } = createMentionState(draft.text, draft.mentions).update({
    changes: {
      from,
      to: from + remove,
      insert: text.slice(from, from + insert),
    },
  });
  return { ...draftOfState(state), selection };
}

const MENU_KEYS: ReadonlySet<string> = new Set<MentionKey>([
  "ArrowDown",
  "ArrowUp",
  "Alt-ArrowLeft",
  "Alt-ArrowRight",
  "Enter",
  "Shift-Enter",
  "Tab",
  "Escape",
  "Backspace",
]);

export function textareaMenuKey(event: KeyboardEvent): MentionKey | null {
  if (
    event.isComposing ||
    event.keyCode === 229 ||
    event.ctrlKey ||
    event.metaKey
  )
    return null;
  const key = event.altKey
    ? `Alt-${event.key}`
    : event.shiftKey && event.key === "Enter"
      ? "Shift-Enter"
      : event.key;
  return MENU_KEYS.has(key) ? (key as MentionKey) : null;
}

export function useComposerTextarea(options: TextareaOptions) {
  const node = useRef<HTMLTextAreaElement>(null);
  const composing = useRef(false);
  const scrollToEnd = useRef(false);
  const latest = useRef(options);
  latest.current = options;

  useLayoutEffect(() => {
    const field = node.current;
    const [from, to] = options.draft.selection;
    if (
      field !== null &&
      !composing.current &&
      (from !== field.selectionStart || to !== field.selectionEnd)
    ) {
      field.setSelectionRange(from, to);
    }
    if (field !== null && scrollToEnd.current) {
      scrollToEnd.current = false;
      if (to === field.value.length) {
        field.scrollTop = field.scrollHeight;
      }
    }
  }, [options.draft.text, options.draft.selection]);

  return useMemo(() => {
    const editable = () =>
      node.current !== null && !latest.current.readOnly && !composing.current;
    const stateOf = () => {
      const { text, mentions, selection } = latest.current.draft;
      return createMentionState(text, mentions, { selection });
    };
    const publish = (draft: DraftText) => {
      const current = latest.current;
      latest.current = { ...current, draft };
      current.onChange(draft);
      current.onTrigger(composing.current ? null : mentionTriggerOf(stateOf()));
    };
    const publishState = (state: EditorState) => {
      const { from, to } = state.selection.main;
      publish({ ...draftOfState(state), selection: [from, to] });
    };
    const replaceWithMention: MentionInputHandle["replaceWithMention"] = (
      from,
      to,
      mention,
    ) => {
      if (!editable()) return;
      const state = stateOf();
      if (from < 0 || to < from || to > state.doc.length) return;
      publishState(
        state.update(insertMentionSpec(state, from, to, mention)).state,
      );
      node.current?.focus();
    };
    const handle: MentionInputHandle = {
      focus(end) {
        const field = node.current;
        if (field === null) return;
        field.focus();
        if (end) {
          const position = field.value.length;
          field.setSelectionRange(position, position);
          field.scrollTop = field.scrollHeight;
          publish({ ...latest.current.draft, selection: [position, position] });
        }
      },
      focused: () =>
        node.current !== null &&
        node.current.ownerDocument.activeElement === node.current,
      selected: () =>
        node.current !== null &&
        node.current.selectionStart !== node.current.selectionEnd,
      onFirstLine: () =>
        !latest.current.draft.text
          .slice(0, latest.current.draft.selection[0])
          .includes("\n"),
      onLastLine: () =>
        !latest.current.draft.text
          .slice(latest.current.draft.selection[1])
          .includes("\n"),
      newline() {
        if (!editable()) return;
        const state = stateOf();
        const next = state.update(state.replaceSelection("\n")).state;
        if (next.selection.main.head === next.doc.length) {
          scrollToEnd.current = true;
        }
        publishState(next);
      },
      insertMention(mention) {
        const [from, to] = latest.current.draft.selection;
        replaceWithMention(from, to, mention);
      },
      replaceWithMention,
      caretRect: () => node.current?.getBoundingClientRect() ?? null,
      reserveMentionDrop() {
        const field = node.current;
        if (field === null || !editable()) return null;
        const {
          text,
          mentions,
          selection: [, to],
        } = latest.current.draft;
        let cancelled = false;
        // A native textarea cannot map a drop anchor through later edits.
        const active = () =>
          !cancelled &&
          editable() &&
          node.current === field &&
          latest.current.draft.text === text &&
          latest.current.draft.mentions === mentions;
        return {
          active,
          cancel() {
            cancelled = true;
          },
          insert(mention: Omit<DraftMention, "start" | "end">) {
            if (active()) replaceWithMention(to, to, mention);
            cancelled = true;
          },
        };
      },
    };
    return {
      editor: () => (node.current === null ? null : handle),
      isComposing: () => composing.current,
      bind(field: HTMLTextAreaElement | null) {
        node.current = field;
        composing.current = false;
        if (field !== null)
          field.setSelectionRange(...latest.current.draft.selection);
      },
      change(field: HTMLTextAreaElement) {
        if (field !== node.current) return;
        const draft = latest.current.draft;
        if (latest.current.readOnly && field.value !== draft.text) return;
        const selection = selectionOf(field);
        if (
          field.value === draft.text &&
          selection.every((value, i) => value === draft.selection[i])
        )
          return;
        publish(textareaDraft(draft, field.value, selection));
      },
      composition(active: boolean, field: HTMLTextAreaElement) {
        if (field !== node.current) return;
        composing.current = active;
        latest.current.onTrigger(active ? null : mentionTriggerOf(stateOf()));
      },
    };
  }, []);
}
