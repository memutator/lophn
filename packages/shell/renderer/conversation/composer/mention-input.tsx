// CodeMirror 기반 대화 입력칸. AgentComposer와 줄에 선 말 고치기 칸이 같이 쓴다.
// 칩은 `mentionField`에서 만든 `Decoration.replace` + `EditorView.atomicRanges`라 한 덩어리로 지워진다.
// 한글 IME 규칙 여섯 가운데 1–4(칩 뒤부터 `@` 판정, 한글 뒤 `@`, 조합 중 menu·칩·key 고정, 조합 중 keyCode 13 Enter 차단)를 여기서 지킨다.
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import {
  Annotation,
  Compartment,
  EditorSelection,
  EditorState,
  type Extension,
  Prec,
  RangeSetBuilder,
  Transaction,
} from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  keymap,
  placeholder,
  WidgetType,
} from "@codemirror/view";
import { t } from "@lophn/i18n";
import { Tooltip } from "@lophn/ui/overlay";
import { FileIcon, fileIconName, Icon } from "@lophn/ui/primitives";
import { iconPixels } from "@lophn/ui/shared";
import {
  type ReactNode,
  type Ref,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { renderToStaticMarkup } from "react-dom/server";
import type { MentionKind } from "../../../../protocol/lophn-agent/content-block.ts";
import { ATTACHMENT_DRAG_TYPE } from "../../../../protocol/plugins/attachments.ts";
import type { PluginIcon } from "../../../../protocol/plugins/slots.ts";
import { adoptHeadStyles } from "../../editor/adopt-styles.ts";
import { conversationIcons, pluginIconOf } from "../../icons/mod.ts";
import { PATH_DRAG_TYPE } from "../../path-drag.ts";
import type { DraftMention } from "../drafts.ts";
import chipStyles from "../mentions/chip-content.module.css";
import { MentionChipContent } from "../mentions/chip-content.tsx";
import type { MentionContent } from "../mentions/source.ts";
import {
  createMentionState,
  draftOfState,
  insertMentionSpec,
  type MentionTrigger,
  mentionField,
  mentionTriggerOf,
  sameDraftMentions,
  setMentionsEffect,
} from "./mention-field.ts";
import styles from "./mention-input.module.css";

const externalSync = Annotation.define<boolean>();

/**
 * 줄바꿈 직후 빈 줄(`<br>`)이나 끝줄의 실제 `.cm-line` 상자가 `.cm-scroller` 아래로 밀렸을 때
 * 다음 글자를 치기 전에 바로 보이도록 보정한다. 이미 보이면 건드리지 않는다.
 */
function ensureCaretVisible(editor: EditorView): void {
  const scroller = editor.scrollDOM;
  if (scroller.scrollHeight <= scroller.clientHeight) return;
  const head = editor.state.selection.main.head;
  const line = editor.state.doc.lineAt(head);
  const scrollerRect = scroller.getBoundingClientRect();
  const viewTop = scrollerRect.top;
  const viewBottom = scrollerRect.top + scroller.clientHeight;
  const dom = editor.domAtPos(head).node;
  const lineEl =
    dom instanceof Element
      ? dom.closest(".cm-line")
      : (dom.parentElement?.closest(".cm-line") ?? null);
  const lineRect = lineEl?.getBoundingClientRect() ?? null;

  let top: number | null = null;
  let bottom: number | null = null;
  if (line.length === 0) {
    if (lineRect !== null && lineRect.height > 0) {
      top = lineRect.top;
      bottom = lineRect.bottom;
    }
  } else {
    const coords = editor.coordsAtPos(head, 1) ?? editor.coordsAtPos(head, -1);
    if (coords !== null) {
      top = coords.top;
      bottom = coords.bottom;
    }
    if (head === line.to && lineRect !== null && lineRect.height > 0) {
      bottom =
        bottom === null ? lineRect.bottom : Math.max(bottom, lineRect.bottom);
      if (top === null) top = lineRect.top;
    }
  }

  if (bottom !== null && bottom > viewBottom + 1) {
    scroller.scrollTop += bottom - viewBottom;
    return;
  }
  if (top !== null && top < viewTop - 1) {
    scroller.scrollTop -= viewTop - top;
    return;
  }
  if (top === null && bottom === null) {
    const block = editor.lineBlockAt(head);
    if (block.bottom > scroller.scrollTop + scroller.clientHeight + 1) {
      scroller.scrollTop = block.bottom - scroller.clientHeight;
    } else if (block.top < scroller.scrollTop - 1) {
      scroller.scrollTop = block.top;
    }
  }
}

const iconMarkupCache = new Map<string, string>();

function cachedMarkup(key: string, render: () => ReactNode): string {
  let html = iconMarkupCache.get(key);
  if (html === undefined) {
    html = renderToStaticMarkup(render());
    iconMarkupCache.set(key, html);
  }
  return html;
}

function basenameOf(name: string): string {
  const trimmed = name.replace(/\/+$/, "");
  const slash = trimmed.lastIndexOf("/");
  return slash === -1 ? trimmed || name : trimmed.slice(slash + 1);
}

function cliIconOf(kind: MentionKind | undefined) {
  switch (kind) {
    case "agent":
      return conversationIcons.taskAgent;
    case "skill":
      return conversationIcons.skill;
    case "resource":
      return pluginIconOf("link");
    case "app":
      return pluginIconOf("box");
    default:
      return pluginIconOf("sparkles");
  }
}

function chipIconHtml(
  mention: DraftMention,
  sourceIcons: ReadonlyMap<string, PluginIcon> | undefined,
): string {
  const size = iconPixels("small");
  if (mention.source === "file") {
    const folder = mention.kind === "folder";
    const base = basenameOf(mention.name);
    const iconName = fileIconName(base, folder);
    return cachedMarkup(`file:${iconName}:${folder ? 1 : 0}`, () => (
      <FileIcon name={base} folder={folder} size={size} />
    ));
  }
  if (mention.source === "cli") {
    const icon = cliIconOf(mention.kind);
    return cachedMarkup(`cli:${mention.kind ?? "default"}`, () => (
      <Icon icon={icon} pixels={size} />
    ));
  }
  const pluginIcon = sourceIcons?.get(mention.source);
  return cachedMarkup(`plugin:${pluginIcon ?? "default"}`, () => (
    <Icon icon={pluginIconOf(pluginIcon)} pixels={size} />
  ));
}

function removeIconHtml(): string {
  const size = iconPixels("small");
  return cachedMarkup("mention:remove", () => (
    <Icon icon={conversationIcons.removeAttachment} pixels={size} />
  ));
}

type ChipPortal = {
  key: string;
  target: HTMLElement;
  mention: DraftMention;
};

type ChipMount = {
  add(chip: HTMLElement, target: HTMLElement, mention: DraftMention): void;
  remove(chip: HTMLElement): void;
};

class MentionChipWidget extends WidgetType {
  readonly mention: DraftMention;
  readonly iconHtml: string;
  readonly removable: boolean;
  readonly onPreview: ((content: MentionContent) => void) | undefined;
  readonly chipMount: ChipMount;

  constructor(
    mention: DraftMention,
    iconHtml: string,
    removable: boolean,
    onPreview: ((content: MentionContent) => void) | undefined,
    chipMount: ChipMount,
  ) {
    super();
    this.mention = mention;
    this.iconHtml = iconHtml;
    this.removable = removable;
    this.onPreview = onPreview;
    this.chipMount = chipMount;
  }

  override eq(other: MentionChipWidget): boolean {
    return (
      other.mention.source === this.mention.source &&
      other.mention.id === this.mention.id &&
      other.mention.name === this.mention.name &&
      other.mention.kind === this.mention.kind &&
      other.mention.uri === this.mention.uri &&
      other.mention.truncated === this.mention.truncated &&
      other.mention.content?.uri === this.mention.content?.uri &&
      other.mention.content?.text === this.mention.content?.text &&
      other.mention.content?.title === this.mention.content?.title &&
      other.mention.content?.truncated === this.mention.content?.truncated &&
      other.iconHtml === this.iconHtml &&
      other.removable === this.removable &&
      Boolean(other.onPreview) === Boolean(this.onPreview)
    );
  }

  toDOM(view: EditorView): HTMLElement {
    const { mention } = this;
    const content = mention.content;
    const previewable = content !== undefined && this.onPreview !== undefined;
    const chip = document.createElement("span");
    chip.className = "cm-mention-chip";
    chip.dataset.mentionSource = mention.source;
    if (mention.kind !== undefined) chip.dataset.mentionKind = mention.kind;
    if (mention.truncated === true) chip.dataset.mentionTruncated = "";
    if (previewable) chip.dataset.mentionPreviewable = "";
    const label =
      mention.source === "file" ? basenameOf(mention.name) : mention.name;
    const tip = previewable
      ? t(
          mention.truncated === true
            ? "conversation.label.mention-chip-preview-truncated"
            : "conversation.label.mention-chip-preview",
          { source: mention.name },
        )
      : mention.truncated === true
        ? t("conversation.label.mention-chip-truncated-tooltip", {
            name: mention.name,
          })
        : mention.name;
    chip.setAttribute("aria-label", tip);
    chip.dataset.mentionTooltip = tip;

    const icon = document.createElement("span");
    icon.className = "cm-mention-icon";
    icon.setAttribute("aria-hidden", "true");
    icon.innerHTML = this.iconHtml;

    const text = document.createElement("span");
    text.className = "cm-mention-name";
    text.textContent = label;

    const badge =
      mention.truncated === true ? document.createElement("span") : null;
    if (badge !== null) {
      badge.className = "cm-mention-truncated";
      badge.textContent = t("conversation.label.mention-truncated");
    }

    let body: HTMLElement = chip;
    if (previewable) {
      const open = document.createElement("button");
      open.type = "button";
      open.className = "cm-mention-preview";
      open.setAttribute(
        "aria-label",
        t("conversation.button.mention-preview", { name: label }),
      );
      open.addEventListener("mousedown", (event) => {
        event.preventDefault();
        event.stopPropagation();
      });
      open.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        this.onPreview?.(content);
      });
      chip.appendChild(open);
      body = open;
    }

    if (mention.source === "file" || mention.source === "cli") {
      body.append(icon, text);
    } else {
      const custom = chip.ownerDocument.createElement("span");
      custom.className = chipStyles.custom;
      custom.inert = true;
      const fallback = chip.ownerDocument.createElement("span");
      fallback.className = chipStyles.fallback;
      fallback.append(icon, text);
      body.append(custom, fallback);
      this.chipMount.add(chip, custom, mention);
    }
    if (badge !== null) body.appendChild(badge);

    if (this.removable) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "cm-mention-remove";
      button.setAttribute(
        "aria-label",
        t("conversation.button.mention-remove", { name: label }),
      );
      button.innerHTML = removeIconHtml();
      button.addEventListener("mousedown", (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (view.state.readOnly) return;
        const pos = view.posAtDOM(chip);
        const found = view.state
          .field(mentionField)
          .find((one) => one.start <= pos && pos <= one.end);
        if (found === undefined) return;
        view.dispatch({
          changes: { from: found.start, to: found.end, insert: "" },
          selection: { anchor: found.start },
          userEvent: "delete",
        });
        view.focus();
      });
      chip.appendChild(button);
    }
    return chip;
  }

  override destroy(dom: HTMLElement): void {
    this.chipMount.remove(dom);
  }

  override ignoreEvent(event: Event): boolean {
    return (
      event.target instanceof Element &&
      event.target.closest(".cm-mention-remove, .cm-mention-preview") !== null
    );
  }
}

function buildChipDecorations(
  state: EditorState,
  sourceIcons: ReadonlyMap<string, PluginIcon> | undefined,
  onPreview: ((content: MentionContent) => void) | undefined,
  chipMount: ChipMount,
): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  const removable = !state.readOnly;
  for (const mention of state.field(mentionField)) {
    builder.add(
      mention.start,
      mention.end,
      Decoration.replace({
        widget: new MentionChipWidget(
          mention,
          chipIconHtml(mention, sourceIcons),
          removable,
          onPreview,
          chipMount,
        ),
      }),
    );
  }
  return builder.finish();
}

export type MentionKey =
  | "ArrowDown"
  | "ArrowUp"
  | "Alt-ArrowLeft"
  | "Alt-ArrowRight"
  | "Enter"
  | "Shift-Enter"
  | "Tab"
  | "Escape"
  | "Backspace";

type MentionDrop = {
  active(): boolean;
  insert(mention: Omit<DraftMention, "start" | "end">): void;
  cancel(): void;
};

export interface MentionInputHandle {
  focus(end?: boolean): void;
  focused(): boolean;
  selected(): boolean;
  onFirstLine(): boolean;
  onLastLine(): boolean;
  newline(): void;
  insertMention(mention: Omit<DraftMention, "start" | "end">): void;
  reserveMentionDrop(x: number, y: number): MentionDrop | null;
  replaceWithMention(
    from: number,
    to: number,
    mention: Omit<DraftMention, "start" | "end">,
  ): void;
  caretRect(
    pos?: number,
  ): { top: number; bottom: number; left: number; right: number } | null;
}

interface MentionInputProps {
  text: string;
  mentions: readonly DraftMention[];
  selection?: readonly [number, number];
  placeholder?: string;
  readOnly?: boolean;
  ariaLabel: string;
  className?: string;
  contentAttributes?: Readonly<Record<string, string>>;
  sourceIcons?: ReadonlyMap<string, PluginIcon>;
  onKey?: (key: MentionKey) => boolean;
  onChange: (
    text: string,
    mentions: readonly DraftMention[],
    selection: [number, number],
  ) => void;
  onTrigger?: (trigger: MentionTrigger | null) => void;
  onPasteFiles?: (files: readonly File[]) => void;
  onPreviewContent?: (content: MentionContent) => void;
  ref?: Ref<MentionInputHandle>;
}

export function MentionInput(props: MentionInputProps): ReactNode {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const scrollFrame = useRef<{ win: Window; id: number } | null>(null);
  const pendingDrops = useRef(new Set<{ position: number }>());
  const latest = useRef(props);
  latest.current = props;
  const lockedSlot = useRef(new Compartment());
  const placeholderSlot = useRef(new Compartment());
  const attrsSlot = useRef(new Compartment());
  const iconsSlot = useRef(new Compartment());

  const cancelCaretScroll = () => {
    const pending = scrollFrame.current;
    if (pending === null) return;
    pending.win.cancelAnimationFrame(pending.id);
    scrollFrame.current = null;
  };

  const scheduleCaretScroll = (editor: EditorView) => {
    cancelCaretScroll();
    const win = editor.dom.ownerDocument.defaultView ?? window;
    const id = win.requestAnimationFrame(() => {
      scrollFrame.current = null;
      if (view.current !== editor) return;
      ensureCaretVisible(editor);
    });
    scrollFrame.current = { win, id };
  };

  // CodeMirror의 widget 안에서도 plugin은 창의 registry와 React context를 쓴다.
  const [chipPortals, setChipPortals] = useState<ChipPortal[]>([]);
  const chipMount = useMemo<ChipMount>(() => {
    const mounted = new Map<HTMLElement, ChipPortal>();
    let key = 0;
    let scheduled = false;
    const publish = () => {
      if (scheduled) return;
      scheduled = true;
      queueMicrotask(() => {
        scheduled = false;
        if (host.current !== null) setChipPortals([...mounted.values()]);
      });
    };
    return {
      add(chip, target, mention) {
        mounted.set(chip, { key: String(++key), target, mention });
        publish();
      },
      remove(chip) {
        if (mounted.delete(chip)) publish();
      },
    };
  }, []);

  const previewDispatcher = (
    enabled: boolean,
  ): ((content: MentionContent) => void) | undefined =>
    enabled
      ? (content) => latest.current.onPreviewContent?.(content)
      : undefined;

  const chipExtension = (
    icons: ReadonlyMap<string, PluginIcon> | undefined,
    previewEnabled: boolean,
  ): Extension => {
    const onPreview = previewDispatcher(previewEnabled);
    return [
      EditorView.decorations.of((editor) =>
        buildChipDecorations(editor.state, icons, onPreview, chipMount),
      ),
      EditorView.atomicRanges.of((editor) =>
        buildChipDecorations(editor.state, icons, onPreview, chipMount),
      ),
    ];
  };

  const attrsOf = (current: MentionInputProps) =>
    EditorView.contentAttributes.of({
      "aria-label": current.ariaLabel,
      "aria-multiline": "true",
      ...(current.contentAttributes ?? {}),
    });

  // `EditorView.editable.of(false)`는 contenteditable을 꺼서 보내는 잠깐 동안 focus를 잃는다.
  // `EditorState.readOnly`만 켜면 textarea readOnly처럼 focus를 지킨 채 편집만 막는다.
  const lockedOf = (readOnly: boolean): Extension =>
    EditorState.readOnly.of(readOnly);

  useEffect(() => {
    const parent = host.current;
    if (parent === null) return;
    adoptHeadStyles(parent.ownerDocument);
    const runKey = (key: MentionKey) => (editor: EditorView) => {
      if (editor.compositionStarted) return false;
      return latest.current.onKey?.(key) ?? false;
    };
    const extensions: Extension[] = [
      Prec.highest(
        keymap.of([
          { key: "ArrowDown", run: runKey("ArrowDown") },
          { key: "ArrowUp", run: runKey("ArrowUp") },
          { key: "Alt-ArrowLeft", run: runKey("Alt-ArrowLeft") },
          { key: "Alt-ArrowRight", run: runKey("Alt-ArrowRight") },
          { key: "Enter", run: runKey("Enter") },
          { key: "Shift-Enter", run: runKey("Shift-Enter") },
          { key: "Tab", run: runKey("Tab") },
          { key: "Escape", run: runKey("Escape") },
          { key: "Backspace", run: runKey("Backspace") },
        ]),
      ),
      // 보내기·줄바꿈은 창 key service(agent.send/newline)나 고치기 칸의 onKey가 맡는다.
      // CM이 Enter로 줄을 넣지 않게 막는다.
      Prec.high(
        keymap.of([
          { key: "Enter", run: () => true },
          { key: "Shift-Enter", run: () => true },
        ]),
      ),
      history(),
      keymap.of([
        ...historyKeymap,
        ...defaultKeymap.filter(
          (binding) => binding.key !== "Enter" && binding.key !== "Mod-Enter",
        ),
      ]),
      EditorView.lineWrapping,
      iconsSlot.current.of(
        chipExtension(
          latest.current.sourceIcons,
          latest.current.onPreviewContent !== undefined,
        ),
      ),
      lockedSlot.current.of(lockedOf(latest.current.readOnly === true)),
      placeholderSlot.current.of(
        latest.current.placeholder === undefined
          ? []
          : placeholder(latest.current.placeholder),
      ),
      attrsSlot.current.of(attrsOf(latest.current)),
      EditorView.updateListener.of((update) => {
        if (update.docChanged) {
          const isExternal = update.transactions.some((tr) =>
            tr.annotation(externalSync),
          );
          if (isExternal) {
            pendingDrops.current.clear();
          } else {
            for (const anchor of pendingDrops.current) {
              anchor.position = update.changes.mapPos(anchor.position, -1);
            }
            scheduleCaretScroll(update.view);
          }
        }
        if (
          !update.view.compositionStarted &&
          (update.docChanged || update.selectionSet)
        ) {
          latest.current.onTrigger?.(mentionTriggerOf(update.state));
        }
        if (
          (update.docChanged || update.selectionSet) &&
          !update.transactions.some((tr) => tr.annotation(externalSync))
        ) {
          const sel = update.state.selection.main;
          const next = draftOfState(update.state);
          latest.current.onChange(next.text, next.mentions, [sel.from, sel.to]);
        }
      }),
      EditorView.domEventHandlers({
        paste(event) {
          const files = [...(event.clipboardData?.files ?? [])];
          if (
            files.length === 0 ||
            latest.current.readOnly === true ||
            latest.current.onPasteFiles === undefined
          ) {
            return false;
          }
          event.preventDefault();
          latest.current.onPasteFiles(files);
          return true;
        },
        // CM 기본 drop은 끌어 놓은 file을 FileReader.readAsText로 doc에 넣는다.
        // 첨부 drop은 CM 처리를 막고 바깥 상자의 drop handler가 칩으로 붙이게 둔다.
        dragover(event) {
          const types = event.dataTransfer?.types;
          if (
            types !== undefined &&
            (types.includes(PATH_DRAG_TYPE) ||
              types.includes("Files") ||
              types.includes(ATTACHMENT_DRAG_TYPE))
          ) {
            event.preventDefault();
            return true;
          }
          return false;
        },
        drop(event) {
          const hasPath =
            (event.dataTransfer?.getData(PATH_DRAG_TYPE) ?? "") !== "";
          const hasFiles = (event.dataTransfer?.files.length ?? 0) > 0;
          const hasAttachment =
            event.dataTransfer?.types.includes(ATTACHMENT_DRAG_TYPE) ?? false;
          if (hasPath || hasFiles || hasAttachment) {
            event.preventDefault();
            return true;
          }
          return false;
        },
        // 조합 끝 handler 안에서는 view.composing이 아직 true일 수 있어 다음 tick에 menu 판정을 다시 한다.
        compositionend(_event, editor) {
          setTimeout(() => {
            if (view.current !== editor || editor.compositionStarted) return;
            latest.current.onTrigger?.(mentionTriggerOf(editor.state));
          }, 0);
          return false;
        },
      }),
    ];

    const state = createMentionState(
      latest.current.text,
      latest.current.mentions,
      {
        selection: latest.current.selection,
        extensions,
      },
    );
    const created = new EditorView({ parent, state });
    view.current = created;

    // 조합 중 IME가 먹지 않은 keyCode 13 Enter는 CM이 keymap에 넘기지 않아 contenteditable에 줄바꿈이 둘 들어간다.
    // contentDOM의 원본 listener에서 막는다.
    const blockComposingEnter = (event: KeyboardEvent) => {
      if (
        (event.isComposing || created.compositionStarted) &&
        event.keyCode !== 229 &&
        event.key === "Enter"
      ) {
        event.preventDefault();
      }
    };
    created.contentDOM.addEventListener("keydown", blockComposingEnter);

    return () => {
      cancelCaretScroll();
      pendingDrops.current.clear();
      created.contentDOM.removeEventListener("keydown", blockComposingEnter);
      created.destroy();
      view.current = null;
    };
  }, []);

  useEffect(() => {
    view.current?.dispatch({
      effects: lockedSlot.current.reconfigure(
        lockedOf(props.readOnly === true),
      ),
    });
  }, [props.readOnly]);

  useEffect(() => {
    view.current?.dispatch({
      effects: placeholderSlot.current.reconfigure(
        props.placeholder === undefined ? [] : placeholder(props.placeholder),
      ),
    });
  }, [props.placeholder]);

  useEffect(() => {
    view.current?.dispatch({
      effects: attrsSlot.current.reconfigure(attrsOf(props)),
    });
  }, [props.ariaLabel, props.contentAttributes]);

  const hasPreview = props.onPreviewContent !== undefined;
  useEffect(() => {
    view.current?.dispatch({
      effects: iconsSlot.current.reconfigure(
        chipExtension(props.sourceIcons, hasPreview),
      ),
    });
  }, [props.sourceIcons, hasPreview]);

  useEffect(() => {
    if (chipPortals.length === 0) return;
    const observer = new ResizeObserver(() => view.current?.requestMeasure());
    for (const { target } of chipPortals) observer.observe(target);
    return () => observer.disconnect();
  }, [chipPortals]);

  // 바깥(draft 되살리기, history, `/` 메뉴, 보낸 뒤 비우기)이 바꾼 글과 범위를 편집기에 민다.
  // 조합 중에는 돌지 않고, 편집기 상태와 같을 때도 건드리지 않는다.
  useLayoutEffect(() => {
    const editor = view.current;
    if (editor === null || editor.compositionStarted) return;
    const current = draftOfState(editor.state);
    if (
      current.text === props.text &&
      sameDraftMentions(current.mentions, props.mentions)
    ) {
      return;
    }
    const [a, b] = props.selection ?? [props.text.length, props.text.length];
    editor.dispatch({
      changes: { from: 0, to: editor.state.doc.length, insert: props.text },
      selection: EditorSelection.single(
        Math.max(0, Math.min(a, props.text.length)),
        Math.max(0, Math.min(b, props.text.length)),
      ),
      effects: setMentionsEffect.of(props.mentions),
      annotations: [externalSync.of(true), Transaction.addToHistory.of(false)],
    });
  }, [props.text, props.mentions]);

  useImperativeHandle(props.ref, () => ({
    focus(end) {
      const editor = view.current;
      if (editor === null) return;
      editor.focus();
      if (end) {
        editor.dispatch({
          selection: { anchor: editor.state.doc.length },
          scrollIntoView: true,
        });
        scheduleCaretScroll(editor);
      }
    },
    focused: () => view.current?.hasFocus === true,
    selected: () => view.current?.state.selection.main.empty === false,
    onFirstLine() {
      const editor = view.current;
      if (editor === null) return false;
      const sel = editor.state.selection.main;
      return editor.state.doc.lineAt(sel.from).number === 1;
    },
    onLastLine() {
      const editor = view.current;
      if (editor === null) return false;
      const sel = editor.state.selection.main;
      return editor.state.doc.lineAt(sel.to).number === editor.state.doc.lines;
    },
    newline() {
      const editor = view.current;
      if (
        editor === null ||
        editor.compositionStarted ||
        editor.state.readOnly
      ) {
        return;
      }
      editor.dispatch(editor.state.replaceSelection("\n"), {
        scrollIntoView: true,
        userEvent: "input",
      });
      scheduleCaretScroll(editor);
    },
    insertMention(mention) {
      const editor = view.current;
      if (
        editor === null ||
        editor.compositionStarted ||
        editor.state.readOnly
      ) {
        return;
      }
      const sel = editor.state.selection.main;
      editor.dispatch(
        insertMentionSpec(editor.state, sel.from, sel.to, mention),
      );
      editor.focus();
    },
    reserveMentionDrop(x, y) {
      const editor = view.current;
      if (
        editor === null ||
        editor.compositionStarted ||
        editor.state.readOnly
      ) {
        return null;
      }
      const target =
        editor.posAtCoords({ x, y }) ?? editor.state.selection.main.head;
      const chip = editor.state
        .field(mentionField)
        .find((mention) => mention.start < target && target < mention.end);
      const position = chip?.end ?? target;
      const anchor = { position };
      pendingDrops.current.add(anchor);
      editor.focus();
      editor.dispatch({ selection: { anchor: position } });
      return {
        active: () => pendingDrops.current.has(anchor),
        insert(mention) {
          if (
            !pendingDrops.current.delete(anchor) ||
            view.current !== editor ||
            editor.compositionStarted ||
            editor.state.readOnly
          ) {
            return;
          }
          const spec = insertMentionSpec(
            editor.state,
            anchor.position,
            anchor.position,
            mention,
          );
          const selection = editor.state.selection.main;
          const keepCaret =
            !selection.empty || selection.head !== anchor.position;
          editor.dispatch(
            keepCaret
              ? { ...spec, selection: undefined, scrollIntoView: false }
              : spec,
          );
        },
        cancel: () => pendingDrops.current.delete(anchor),
      };
    },
    replaceWithMention(from, to, mention) {
      const editor = view.current;
      if (
        editor === null ||
        editor.compositionStarted ||
        editor.state.readOnly
      ) {
        return;
      }
      const safeFrom = Math.max(0, Math.min(from, editor.state.doc.length));
      const safeTo = Math.max(safeFrom, Math.min(to, editor.state.doc.length));
      editor.dispatch(
        insertMentionSpec(editor.state, safeFrom, safeTo, mention),
      );
      editor.focus();
    },
    caretRect(pos) {
      const editor = view.current;
      if (editor === null) return null;
      const at =
        pos === undefined
          ? editor.state.selection.main.head
          : Math.max(0, Math.min(pos, editor.state.doc.length));
      return editor.coordsAtPos(at);
    },
  }));

  const [hoveredTip, setHoveredTip] = useState<{
    readonly text: string;
    readonly top: number;
    readonly left: number;
    readonly width: number;
    readonly height: number;
  } | null>(null);

  return (
    <>
      <div
        ref={host}
        className={
          props.className === undefined
            ? styles.host
            : `${styles.host} ${props.className}`
        }
        onPointerOver={(event) => {
          const chip = (
            event.target as HTMLElement | null
          )?.closest<HTMLElement>("[data-mention-tooltip]");
          const text = chip?.dataset.mentionTooltip;
          if (!chip || !text) {
            setHoveredTip(null);
            return;
          }
          const box = chip.getBoundingClientRect();
          setHoveredTip({
            text,
            top: box.top,
            left: box.left,
            width: box.width,
            height: box.height,
          });
        }}
        onPointerOut={(event) => {
          const next = (
            event.relatedTarget as HTMLElement | null
          )?.closest<HTMLElement>("[data-mention-tooltip]");
          if (!next) setHoveredTip(null);
        }}
      />
      {chipPortals.map(({ key, target, mention }) =>
        createPortal(
          <MentionChipContent mention={mention} surface="composer" />,
          target,
          key,
        ),
      )}
      {hoveredTip !== null && (
        <Tooltip open content={hoveredTip.text}>
          <span
            className={styles.tipAnchor}
            style={{
              top: hoveredTip.top,
              left: hoveredTip.left,
              width: hoveredTip.width,
              height: hoveredTip.height,
            }}
          />
        </Tooltip>
      )}
    </>
  );
}

/** DOM 요소가 CodeMirror 안이면 글을 바꾸고 contentDOM을 돌려준다. 아니면 null. */
export function setCodeMirrorDomText(
  element: HTMLElement,
  text: string,
): HTMLElement | null {
  const cm = EditorView.findFromDOM(element);
  if (cm === null) return null;
  cm.focus();
  cm.dispatch({
    changes: { from: 0, to: cm.state.doc.length, insert: text },
    selection: { anchor: text.length },
  });
  return cm.contentDOM;
}
