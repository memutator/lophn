// `@` 언급 menu의 상태(debounce, AbortController, 앞선 요청 버리기, inline·picked source)와 그림.
// `picked` source는 사람이 그 줄을 고른 뒤에만 `search`를 부른다.
import { t } from "@lophn/i18n";
import { FileIcon, Icon } from "@lophn/ui/primitives";
import { iconPixels } from "@lophn/ui/shared";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { MENTION_SEARCH_LIMIT_MAX } from "../../../../protocol/acp/mentions.ts";
import type { MentionKind } from "../../../../protocol/lophn-agent/content-block.ts";
import { conversationIcons, pluginIconOf } from "../../icons/mod.ts";
import type { DraftMention } from "../drafts.ts";
import type {
  MentionChoice,
  MentionSourceContext,
  MentionSourceSpec,
} from "../mentions/source.ts";
import type { MentionTrigger } from "./mention-field.ts";
import type { MentionKey } from "./mention-input.tsx";
import styles from "./mention-menu.module.css";

const SEARCH_DEBOUNCE_MS = 120;

interface SourceSearchState {
  readonly status: "idle" | "loading" | "ready" | "error";
  readonly items: readonly MentionChoice[];
  readonly errorCode?: string;
}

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

type MenuEntry =
  | {
      readonly kind: "choice";
      readonly source: MentionSourceSpec;
      readonly choice: MentionChoice;
    }
  | {
      readonly kind: "source";
      readonly source: MentionSourceSpec;
    };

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

  // Esc로 닫은 trigger 자리. trigger 위치나 query가 바뀌면 다시 열린다.
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);
  const [pickedSourceId, setPickedSourceId] = useState<string | null>(null);
  const [highlight, setHighlight] = useState(0);
  const [results, setResults] = useState<
    Readonly<Record<string, SourceSearchState>>
  >({});
  const [resolving, setResolving] = useState(false);
  const [resolveError, setResolveError] = useState<string | null>(null);
  const resolveAbort = useRef<AbortController | null>(null);
  const tokens = useRef<Record<string, number>>({});

  const triggerKey =
    trigger === null ? null : `${trigger.from}:${trigger.query}`;
  const open = enabled && trigger !== null && dismissedKey !== triggerKey;

  const available = useMemo(
    () => sources.filter((source) => source.available(ctx)),
    [sources, ctx],
  );
  const inlineSources = useMemo(
    () => available.filter((source) => source.menu === "inline"),
    [available],
  );
  const pickedSources = useMemo(
    () => available.filter((source) => source.menu === "picked"),
    [available],
  );
  const pickedSource =
    pickedSourceId === null
      ? null
      : (pickedSources.find((one) => one.id === pickedSourceId) ?? null);

  // menu가 닫히면 안쪽 상태와 진행 중인 resolve를 정리한다.
  useEffect(() => {
    if (!open) {
      setPickedSourceId(null);
      setHighlight(0);
      setResolving(false);
      setResolveError(null);
      resolveAbort.current?.abort();
      resolveAbort.current = null;
    }
  }, [open]);

  // query가 바뀌면 고른 줄과 resolve 오류를 처음으로 돌린다.
  useEffect(() => {
    setHighlight(0);
    setResolveError(null);
  }, [trigger?.query, pickedSourceId]);

  // 어떤 source들을 지금 찾을지: picked source를 골랐으면 그것만, 아니면 inline source(Home의 file 제외)만.
  const activeSearchSources = useMemo(() => {
    if (!open) return [];
    if (pickedSource !== null) return [pickedSource];
    return inlineSources.filter((source) => !(isHome && source.id === "file"));
  }, [open, pickedSource, inlineSources, isHome]);
  const activeSearchRef = useRef(activeSearchSources);
  activeSearchRef.current = activeSearchSources;
  const activeSearchKey = activeSearchSources.map((s) => s.id).join("\0");

  const query = trigger?.query ?? "";
  // debounce + AbortController + 앞선 요청 답 버리기.
  useEffect(() => {
    const targets = activeSearchRef.current;
    if (!open || targets.length === 0) return;
    const controllers: AbortController[] = [];
    const timers: ReturnType<typeof setTimeout>[] = [];
    // 첫 `@` 열기(빈 query)는 지체 없이 바로 묻고, 글자를 치는 동안은 debounce한다.
    const delay = query === "" ? 0 : SEARCH_DEBOUNCE_MS;

    for (const source of targets) {
      const token = (tokens.current[source.id] ?? 0) + 1;
      tokens.current[source.id] = token;
      const controller = new AbortController();
      controllers.push(controller);
      setResults((prev) =>
        prev[source.id]?.status === "loading"
          ? prev
          : {
              ...prev,
              [source.id]: {
                status: "loading",
                items: prev[source.id]?.items ?? [],
              },
            },
      );
      const timer = setTimeout(() => {
        void source
          .search(
            latest.current.ctx,
            query,
            MENTION_SEARCH_LIMIT_MAX,
            controller.signal,
          )
          .then((res) => {
            if (
              controller.signal.aborted ||
              tokens.current[source.id] !== token
            ) {
              return;
            }
            setResults((prev) => ({
              ...prev,
              [source.id]: res.ok
                ? { status: "ready", items: res.value }
                : { status: "error", items: [], errorCode: res.code },
            }));
          })
          .catch(() => {
            if (
              controller.signal.aborted ||
              tokens.current[source.id] !== token
            ) {
              return;
            }
            setResults((prev) => ({
              ...prev,
              [source.id]: {
                status: "error",
                items: [],
                errorCode: "unavailable",
              },
            }));
          });
      }, delay);
      timers.push(timer);
    }

    return () => {
      for (const timer of timers) clearTimeout(timer);
      for (const controller of controllers) controller.abort();
    };
  }, [open, query, activeSearchKey]);

  const entries = useMemo<readonly MenuEntry[]>(() => {
    if (!open) return [];
    const list: MenuEntry[] = [];
    if (pickedSource !== null) {
      const state = results[pickedSource.id];
      for (const choice of state?.items ?? []) {
        list.push({ kind: "choice", source: pickedSource, choice });
      }
      return list;
    }
    for (const source of inlineSources) {
      if (isHome && source.id === "file") continue;
      const state = results[source.id];
      for (const choice of state?.items ?? []) {
        list.push({ kind: "choice", source, choice });
      }
    }
    for (const source of pickedSources) {
      list.push({ kind: "source", source });
    }
    return list;
  }, [open, pickedSource, inlineSources, pickedSources, results, isHome]);

  const clampedHighlight =
    entries.length === 0 ? 0 : Math.min(highlight, entries.length - 1);

  const close = useCallback(() => {
    if (triggerKey !== null) setDismissedKey(triggerKey);
    setPickedSourceId(null);
    resolveAbort.current?.abort();
    resolveAbort.current = null;
    setResolving(false);
    setResolveError(null);
  }, [triggerKey]);

  const selectEntry = useCallback((entry: MenuEntry) => {
    const currentTrigger = latest.current.trigger;
    if (currentTrigger === null) return;
    if (entry.kind === "source") {
      setPickedSourceId(entry.source.id);
      setHighlight(0);
      setResolveError(null);
      return;
    }
    const { source, choice } = entry;
    if (source.way === "content" && source.resolve !== undefined) {
      resolveAbort.current?.abort();
      const controller = new AbortController();
      resolveAbort.current = controller;
      setResolving(true);
      setResolveError(null);
      void source
        .resolve(latest.current.ctx, choice, controller.signal)
        .then((res) => {
          if (controller.signal.aborted) return;
          setResolving(false);
          if (!res.ok) {
            setResolveError(
              res.code === "timeout"
                ? t("conversation.error.mention-search-timeout")
                : res.code === "unavailable"
                  ? t("conversation.error.mention-source-unavailable", {
                      source: source.title,
                    })
                  : t("conversation.error.mention-resolve-failed"),
            );
            return;
          }
          const trig = latest.current.trigger ?? currentTrigger;
          latest.current.onInsert(trig.from, trig.to, {
            source: source.id,
            id: choice.id,
            name: choice.name,
            uri: res.value.uri,
            ...(res.value.truncated ? { truncated: true as const } : {}),
            content: res.value,
          });
          setPickedSourceId(null);
        })
        .catch(() => {
          if (controller.signal.aborted) return;
          setResolving(false);
          setResolveError(t("conversation.error.mention-resolve-failed"));
        });
      return;
    }
    latest.current.onInsert(currentTrigger.from, currentTrigger.to, {
      source: source.id,
      id: choice.id,
      name: choice.name,
      ...(choice.kind === undefined ? {} : { kind: choice.kind }),
      ...(choice.uri === undefined ? {} : { uri: choice.uri }),
    });
    setPickedSourceId(null);
  }, []);

  const onKey = useCallback(
    (key: MentionKey): boolean => {
      if (!open) return false;
      if (key === "Escape") {
        if (pickedSource !== null) {
          setPickedSourceId(null);
          setResolveError(null);
          return true;
        }
        close();
        return true;
      }
      if (resolving) return key === "Enter" || key === "Tab";
      if (key === "ArrowDown" || key === "ArrowUp") {
        if (entries.length === 0) return false;
        const step = key === "ArrowDown" ? 1 : -1;
        setHighlight(
          (current) => (current + step + entries.length) % entries.length,
        );
        return true;
      }
      if (key === "Enter" || key === "Tab") {
        const chosen = entries[clampedHighlight];
        if (chosen === undefined) return false;
        selectEntry(chosen);
        return true;
      }
      return false;
    },
    [
      open,
      pickedSource,
      resolving,
      entries,
      clampedHighlight,
      close,
      selectEntry,
    ],
  );

  const menu = !open ? null : (
    <MentionMenuBody
      isHome={isHome}
      inlineSources={inlineSources}
      pickedSources={pickedSources}
      pickedSource={pickedSource}
      results={results}
      entries={entries}
      highlightedIndex={clampedHighlight}
      resolving={resolving}
      resolveError={resolveError}
      onBack={() => {
        setPickedSourceId(null);
        setResolveError(null);
      }}
      onPick={selectEntry}
    />
  );

  return { open, menu, onKey, close };
}

function MenuRow({
  icon,
  name,
  detail,
  trailing,
  selected,
  dataSource,
  dataKind,
  onPick,
}: {
  icon: ReactNode;
  name: string;
  detail?: string;
  trailing?: ReactNode;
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
      {trailing === undefined ? null : (
        <span className={styles.trailing}>{trailing}</span>
      )}
    </div>
  );
}

function MentionMenuBody({
  isHome,
  inlineSources,
  pickedSources,
  pickedSource,
  results,
  entries,
  highlightedIndex,
  resolving,
  resolveError,
  onBack,
  onPick,
}: {
  isHome: boolean;
  inlineSources: readonly MentionSourceSpec[];
  pickedSources: readonly MentionSourceSpec[];
  pickedSource: MentionSourceSpec | null;
  results: Readonly<Record<string, SourceSearchState>>;
  entries: readonly MenuEntry[];
  highlightedIndex: number;
  resolving: boolean;
  resolveError: string | null;
  onBack: () => void;
  onPick: (entry: MenuEntry) => void;
}) {
  let cursor = 0;

  if (pickedSource !== null) {
    const state = results[pickedSource.id];
    return (
      <div
        className={styles.menu}
        role="listbox"
        aria-label={pickedSource.title}
        data-mention-menu=""
        data-mention-source-view={pickedSource.id}
      >
        <div className={styles.header}>
          <button
            type="button"
            className={styles.back}
            aria-label={t("conversation.button.mention-back")}
            onMouseDown={(event) => {
              event.preventDefault();
              onBack();
            }}
          >
            <Icon icon={conversationIcons.back} pixels={iconPixels("small")} />
          </button>
          <span className={styles.headerTitle}>
            <Icon
              icon={pluginIconOf(pickedSource.icon)}
              pixels={iconPixels("small")}
            />
            {pickedSource.title}
          </span>
        </div>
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
        {state?.status === "error" ? (
          <p className={styles.error} role="status">
            {errorLineOf(state.errorCode, pickedSource.title)}
          </p>
        ) : state?.status === "loading" && state.items.length === 0 ? (
          <p className={styles.notice} role="status">
            {t("conversation.notice.mention-searching")}
          </p>
        ) : entries.length === 0 ? (
          <p className={styles.notice}>
            {t("conversation.notice.mention-no-match")}
          </p>
        ) : (
          entries.map((entry, index) =>
            entry.kind === "choice" ? (
              <MenuRow
                key={`${entry.source.id}:${entry.choice.id}`}
                icon={choiceIcon(entry.source, entry.choice)}
                name={entry.choice.name}
                detail={entry.choice.detail}
                selected={index === highlightedIndex}
                dataSource={entry.source.id}
                dataKind={entry.choice.kind}
                onPick={() => onPick(entry)}
              />
            ) : null,
          )
        )}
      </div>
    );
  }

  const anyInlineShown = inlineSources.some((source) => {
    if (isHome && source.id === "file") return true;
    const state = results[source.id];
    return (
      state?.status === "error" ||
      state?.status === "loading" ||
      (state?.items.length ?? 0) > 0
    );
  });

  return (
    <div
      className={styles.menu}
      role="listbox"
      aria-label={t("conversation.label.mention-menu")}
      data-mention-menu=""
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
      {inlineSources.map((source) => {
        if (isHome && source.id === "file") {
          return (
            <div key={source.id} data-mention-group={source.id}>
              <div className={styles.groupHead}>{source.title}</div>
              <p className={styles.notice} data-mention-home-notice="">
                {t("conversation.notice.mention-home-no-files")}
              </p>
            </div>
          );
        }
        const state = results[source.id];
        if (state?.status === "error") {
          return (
            <div key={source.id} data-mention-group={source.id}>
              <div className={styles.groupHead}>{source.title}</div>
              <p className={styles.error} role="status">
                {errorLineOf(state.errorCode)}
              </p>
            </div>
          );
        }
        if (state?.status === "loading" && state.items.length === 0) {
          return (
            <div key={source.id} data-mention-group={source.id}>
              <div className={styles.groupHead}>{source.title}</div>
              <p className={styles.notice} role="status">
                {t("conversation.notice.mention-searching")}
              </p>
            </div>
          );
        }
        const items = state?.items ?? [];
        if (items.length === 0) return null;
        return (
          <div key={source.id} data-mention-group={source.id}>
            <div className={styles.groupHead}>{source.title}</div>
            {items.map((choice) => {
              const index = cursor;
              cursor += 1;
              return (
                <MenuRow
                  key={`${source.id}:${choice.id}`}
                  icon={choiceIcon(source, choice)}
                  name={choice.name}
                  detail={choice.detail}
                  selected={index === highlightedIndex}
                  dataSource={source.id}
                  dataKind={choice.kind}
                  onPick={() => onPick({ kind: "choice", source, choice })}
                />
              );
            })}
          </div>
        );
      })}
      {!anyInlineShown && pickedSources.length === 0 ? (
        <p className={styles.notice}>
          {t("conversation.notice.mention-no-match")}
        </p>
      ) : null}
      {pickedSources.length === 0 ? null : (
        <div data-mention-group="picked">
          {anyInlineShown ? <hr className={styles.rule} /> : null}
          <div className={styles.groupHead}>
            {t("conversation.label.mention-sources")}
          </div>
          {pickedSources.map((source) => {
            const index = cursor;
            cursor += 1;
            return (
              <MenuRow
                key={source.id}
                icon={
                  <Icon
                    icon={pluginIconOf(source.icon)}
                    pixels={iconPixels("small")}
                  />
                }
                name={source.title}
                detail={source.hint ?? undefined}
                trailing={
                  <Icon
                    icon={conversationIcons.collapsed}
                    pixels={iconPixels("small")}
                  />
                }
                selected={index === highlightedIndex}
                dataSource={source.id}
                onPick={() => onPick({ kind: "source", source })}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}
