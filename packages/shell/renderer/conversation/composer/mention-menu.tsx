// `@`에서는 고른 source의 검색 결과만 펼친다. 다른 source의 query는 탭을 고를 때까지 보류한다.
import { t } from "@lophn/i18n";
import { FileIcon, Icon } from "@lophn/ui/primitives";
import { iconPixels } from "@lophn/ui/shared";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { MENTION_SEARCH_LIMIT_MAX } from "../../../../protocol/acp/mentions.ts";
import type { MentionKind } from "../../../../protocol/lophn-agent/content-block.ts";
import { conversationIcons, pluginIconOf } from "../../icons/mod.ts";
import type { DraftMention } from "../drafts.ts";
import {
  mentionOfChoice,
  resolveMentionChoice,
  resolveMentionError,
} from "../mentions/selection.ts";
import type {
  MentionChoice,
  MentionSourceContext,
  MentionSourceSpec,
} from "../mentions/source.ts";
import type { MentionTrigger } from "./mention-field.ts";
import type { MentionKey } from "./mention-input.tsx";
import styles from "./mention-menu.module.css";

const SEARCH_DEBOUNCE_MS = 120;

type SourceSearchState =
  | { readonly status: "ready"; readonly items: readonly MentionChoice[] }
  | { readonly status: "error"; readonly code: string };

type SearchAnswer = {
  readonly source: MentionSourceSpec;
  readonly query: string;
  readonly session: string | null;
  readonly state: SourceSearchState;
};

export function choiceIcon(
  source: MentionSourceSpec,
  choice: MentionChoice,
): ReactNode {
  const size = iconPixels("small");
  if (source.id === "file") {
    const folder = choice.kind === "folder";
    const trimmed = choice.name.replace(/\/+$/, "");
    const base = trimmed.slice(trimmed.lastIndexOf("/") + 1) || choice.name;
    return <FileIcon name={base} folder={folder} size={size} />;
  }
  if (source.id === "cli") {
    return <Icon icon={cliIcon(choice.kind)} pixels={size} />;
  }
  return <Icon icon={pluginIconOf(choice.icon ?? source.icon)} pixels={size} />;
}

function cliIcon(kind: MentionKind | undefined) {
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

export function errorLineOf(
  code: string | undefined,
  sourceTitle?: string,
): string {
  if (code === "timeout" || code === "deadline_exceeded") {
    return t("conversation.error.mention-search-timeout");
  }
  if (code === "unavailable" && sourceTitle !== undefined) {
    return t("conversation.error.mention-source-unavailable", {
      source: sourceTitle,
    });
  }
  return t("conversation.error.mention-search-failed");
}

interface UseMentionMenuInput {
  readonly trigger: MentionTrigger | null;
  readonly enabled: boolean;
  readonly isHome: boolean;
  readonly sources: readonly MentionSourceSpec[];
  readonly ctx: MentionSourceContext;
  readonly onInsert: (
    from: number,
    to: number,
    mention: Omit<DraftMention, "start" | "end">,
  ) => void;
}

interface UseMentionMenuResult {
  readonly open: boolean;
  readonly menu: ReactNode | null;
  readonly onKey: (key: MentionKey) => boolean;
  readonly close: () => void;
}

export function useMentionMenu(
  input: UseMentionMenuInput,
): UseMentionMenuResult {
  const { trigger, enabled, isHome, sources, ctx } = input;
  const latest = useRef(input);
  latest.current = input;

  const [dismissedKey, setDismissedKey] = useState<string | null>(null);
  const [selectedSourceId, setSelectedSourceId] = useState<string | null>(null);
  const [highlight, setHighlight] = useState(0);
  const [answer, setAnswer] = useState<SearchAnswer | null>(null);
  const [resolving, setResolving] = useState(false);
  const [resolveError, setResolveError] = useState<string | null>(null);
  const resolveAbort = useRef<AbortController | null>(null);

  const triggerKey =
    trigger === null ? null : `${trigger.from}:${trigger.query}`;
  const open = enabled && trigger !== null && dismissedKey !== triggerKey;
  const available = useMemo(
    () => sources.filter((source) => source.available(ctx)),
    [sources, ctx],
  );
  const activeSource =
    available.find((source) => source.id === selectedSourceId) ??
    available.find((source) => source.id === "file") ??
    available[0];
  const canSearch =
    activeSource !== undefined && !(isHome && activeSource.id === "file");
  const query = trigger?.query ?? "";
  const result =
    answer?.source === activeSource &&
    answer?.query === query &&
    answer?.session === ctx.session
      ? answer.state
      : undefined;

  const cancelResolution = useCallback(() => {
    resolveAbort.current?.abort();
    resolveAbort.current = null;
    setResolving(false);
    setResolveError(null);
  }, []);

  useEffect(() => {
    if (!open) {
      setSelectedSourceId(null);
      setAnswer(null);
    }
  }, [open]);

  useEffect(() => {
    setHighlight(0);
    cancelResolution();
  }, [triggerKey, activeSource, open, ctx.session, cancelResolution]);

  useEffect(() => () => resolveAbort.current?.abort(), []);

  useEffect(() => {
    if (!open || !canSearch || activeSource === undefined) return;
    const controller = new AbortController();
    const session = ctx.session;
    const timer = setTimeout(
      () => {
        const settle = (state: SourceSearchState) => {
          if (!controller.signal.aborted)
            setAnswer({ source: activeSource, query, session, state });
        };
        void activeSource
          .search(
            latest.current.ctx,
            query,
            MENTION_SEARCH_LIMIT_MAX,
            controller.signal,
          )
          .then((res) =>
            settle(
              res.ok
                ? { status: "ready", items: res.value }
                : { status: "error", code: res.code },
            ),
          )
          .catch(() => settle({ status: "error", code: "unavailable" }));
      },
      query === "" ? 0 : SEARCH_DEBOUNCE_MS,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, canSearch, activeSource, query, ctx.session]);

  const choices = result?.status === "ready" && canSearch ? result.items : [];
  const clampedHighlight = Math.min(highlight, Math.max(0, choices.length - 1));

  const close = useCallback(() => {
    if (triggerKey !== null) setDismissedKey(triggerKey);
    cancelResolution();
  }, [triggerKey, cancelResolution]);

  const selectSource = (source: MentionSourceSpec) => {
    if (source === activeSource) return;
    cancelResolution();
    setAnswer(null);
    setHighlight(0);
    setSelectedSourceId(source.id);
  };

  const selectChoice = (choice: MentionChoice) => {
    const current = latest.current;
    const selectedTrigger = current.trigger;
    if (
      activeSource === undefined ||
      selectedTrigger === null ||
      resolveAbort.current !== null
    )
      return;
    if (activeSource.way === "reference") {
      current.onInsert(
        selectedTrigger.from,
        selectedTrigger.to,
        mentionOfChoice(activeSource, choice),
      );
      return;
    }
    const controller = new AbortController();
    resolveAbort.current = controller;
    setResolving(true);
    setResolveError(null);
    void resolveMentionChoice(
      activeSource,
      current.ctx,
      choice,
      controller.signal,
    ).then((resolved) => {
      if (controller.signal.aborted) return;
      resolveAbort.current = null;
      setResolving(false);
      const now = latest.current;
      if (
        now.ctx.session !== current.ctx.session ||
        now.trigger?.from !== selectedTrigger.from ||
        now.trigger.to !== selectedTrigger.to ||
        now.trigger.query !== selectedTrigger.query
      )
        return;
      if (!resolved.ok) {
        setResolveError(resolveMentionError(resolved.code, activeSource.title));
        return;
      }
      now.onInsert(selectedTrigger.from, selectedTrigger.to, resolved.value);
    });
  };

  const onKey = (key: MentionKey): boolean => {
    if (!open) return false;
    if (key === "Escape") {
      close();
      return true;
    }
    if (key === "Alt-ArrowLeft" || key === "Alt-ArrowRight") {
      if (available.length < 2) return false;
      const current = available.findIndex((source) => source === activeSource);
      const step = key === "Alt-ArrowRight" ? 1 : -1;
      const next =
        available[(current + step + available.length) % available.length];
      if (next !== undefined) selectSource(next);
      return true;
    }
    if (resolving) return key === "Enter" || key === "Tab";
    if (key === "ArrowDown" || key === "ArrowUp") {
      if (choices.length === 0) return false;
      const step = key === "ArrowDown" ? 1 : -1;
      setHighlight(
        (current) => (current + step + choices.length) % choices.length,
      );
      return true;
    }
    if (key === "Enter" || key === "Tab") {
      const choice = choices[clampedHighlight];
      if (choice === undefined) return false;
      selectChoice(choice);
      return true;
    }
    return false;
  };

  return {
    open,
    menu: open ? (
      <MentionMenuBody
        sources={available}
        activeSource={activeSource}
        noFiles={!canSearch && activeSource?.id === "file"}
        result={result}
        highlightedIndex={clampedHighlight}
        resolving={resolving}
        resolveError={resolveError}
        onSource={selectSource}
        onChoice={selectChoice}
      />
    ) : null,
    onKey,
    close,
  };
}

function MenuRow({
  icon,
  name,
  detail,
  selected,
  dataSource,
  dataKind,
  onPick,
}: {
  icon: ReactNode;
  name: string;
  detail?: string;
  selected: boolean;
  dataSource: string;
  dataKind?: string;
  onPick: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (selected) ref.current?.scrollIntoView({ block: "nearest" });
  }, [selected]);
  return (
    <div
      ref={ref}
      role="option"
      className={styles.row}
      aria-selected={selected}
      data-highlighted={selected ? "" : undefined}
      data-mention-option-source={dataSource}
      data-mention-option-kind={dataKind}
      // mousedown을 막아 편집기에서 focus가 빠지지 않게 한다.
      onMouseDown={(event) => {
        event.preventDefault();
        onPick();
      }}
    >
      <span className={styles.icon}>{icon}</span>
      <span className={styles.name}>{name}</span>
      {detail === undefined || detail === "" ? null : (
        <span className={styles.detail}>{detail}</span>
      )}
    </div>
  );
}

function MentionMenuBody({
  sources,
  activeSource,
  noFiles,
  result,
  highlightedIndex,
  resolving,
  resolveError,
  onSource,
  onChoice,
}: {
  sources: readonly MentionSourceSpec[];
  activeSource: MentionSourceSpec | undefined;
  noFiles: boolean;
  result: SourceSearchState | undefined;
  highlightedIndex: number;
  resolving: boolean;
  resolveError: string | null;
  onSource: (source: MentionSourceSpec) => void;
  onChoice: (choice: MentionChoice) => void;
}) {
  const id = useId();
  const selectedTab = useRef<HTMLButtonElement>(null);
  const tabId = (source: MentionSourceSpec) => `${id}-${source.id}`;
  const panelId = `${id}-choices`;

  useEffect(() => {
    selectedTab.current?.scrollIntoView({
      block: "nearest",
      inline: "nearest",
    });
  }, [activeSource]);

  return (
    <div
      className={styles.menu}
      data-mention-menu=""
      data-mention-source-view={activeSource?.id}
    >
      <div
        className={styles.tabs}
        role="tablist"
        aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight"
        aria-label={t("conversation.label.mention-menu")}
      >
        {sources.map((source) => (
          <button
            key={source.id}
            id={tabId(source)}
            ref={source === activeSource ? selectedTab : undefined}
            type="button"
            role="tab"
            className={styles.sourceTab}
            aria-controls={panelId}
            aria-selected={source === activeSource}
            tabIndex={-1}
            data-mention-source-tab={source.id}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onSource(source)}
          >
            <Icon
              icon={pluginIconOf(source.icon)}
              pixels={iconPixels("small")}
            />
            <span>{source.title}</span>
          </button>
        ))}
      </div>
      <div
        id={panelId}
        role="tabpanel"
        aria-labelledby={
          activeSource === undefined ? undefined : tabId(activeSource)
        }
        className={styles.choices}
      >
        {resolving ? (
          <p className={styles.notice} role="status">
            {t("conversation.notice.mention-resolving")}
          </p>
        ) : null}
        {resolveError !== null ? (
          <p className={styles.error} role="status">
            {resolveError}
          </p>
        ) : null}
        {noFiles ? (
          <p className={styles.notice} data-mention-home-notice="">
            {t("conversation.notice.mention-home-no-files")}
          </p>
        ) : activeSource === undefined ? null : result === undefined ? (
          <p className={styles.notice} role="status">
            {t("conversation.notice.mention-searching")}
          </p>
        ) : result.status === "error" ? (
          <p className={styles.error} role="status">
            {errorLineOf(result.code, activeSource.title)}
          </p>
        ) : result.items.length === 0 ? (
          <p className={styles.notice}>
            {t("conversation.notice.mention-no-match")}
          </p>
        ) : (
          <div role="listbox" aria-label={activeSource.title}>
            {result.items.map((choice, index) => (
              <MenuRow
                key={choice.id}
                icon={choiceIcon(activeSource, choice)}
                name={choice.name}
                detail={choice.detail}
                selected={index === highlightedIndex}
                dataSource={activeSource.id}
                dataKind={choice.kind}
                onPick={() => onChoice(choice)}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
