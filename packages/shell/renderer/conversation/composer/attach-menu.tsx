// composer 아래 줄의 `+` Popover menu: file 고르기, 그림 고르기, 그리고 `picked` source 줄들.
// `picked` source를 고르면 같은 popover 안에 그 source 찾기 칸이 서고, 고른 항목을 caret 자리에 칩으로 넣는다.
import { t } from "@lophn/i18n";
import { Popover, PopoverRow } from "@lophn/ui/overlay";
import { Icon, IconButton } from "@lophn/ui/primitives";
import { iconPixels } from "@lophn/ui/shared";
import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { MENTION_SEARCH_LIMIT_MAX } from "../../../../protocol/acp/mentions.ts";
import {
  conversationIcons,
  modelIcons,
  pluginIconOf,
} from "../../icons/mod.ts";
import type { DraftMention } from "../drafts.ts";
import type {
  MentionChoice,
  MentionSourceContext,
  MentionSourceSpec,
} from "../mentions/source.ts";
import styles from "./mention-menu.module.css";
import { choiceIcon, errorLineOf } from "./mention-menu.tsx";

const IMAGE_ACCEPT = "image/png,image/jpeg,image/gif,image/webp";
const SEARCH_DEBOUNCE_MS = 120;

interface AttachMenuProps {
  readonly disabled: boolean;
  readonly canImages: boolean;
  readonly sources: readonly MentionSourceSpec[];
  readonly ctx: MentionSourceContext;
  readonly onPickFiles: (files: readonly File[]) => void;
  readonly onPickMention: (
    mention: Omit<DraftMention, "start" | "end">,
  ) => void;
}

export function AttachMenu({
  disabled,
  canImages,
  sources,
  ctx,
  onPickFiles,
  onPickMention,
}: AttachMenuProps): ReactNode {
  const [open, setOpen] = useState(false);
  const [activeSourceId, setActiveSourceId] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const imageInput = useRef<HTMLInputElement>(null);

  const pickedSources = useMemo(
    () =>
      sources.filter(
        (source) => source.menu === "picked" && source.available(ctx),
      ),
    [sources, ctx],
  );
  const activeSource =
    activeSourceId === null
      ? null
      : (pickedSources.find((one) => one.id === activeSourceId) ?? null);

  useEffect(() => {
    if (disabled && open) setOpen(false);
  }, [disabled, open]);

  const handleOpenChange = (next: boolean) => {
    if (disabled && next) return;
    setOpen(next);
    if (!next) setActiveSourceId(null);
  };

  return (
    <>
      <Popover
        open={open}
        onOpenChange={handleOpenChange}
        placement="beside"
        trigger={
          <IconButton
            icon={conversationIcons.attach}
            label={t("conversation.button.attach")}
            variant="ghost"
            size="sm"
            data-attach=""
            disabled={disabled}
          />
        }
      >
        {activeSource !== null ? (
          <SourceSearchPanel
            source={activeSource}
            ctx={ctx}
            onBack={() => setActiveSourceId(null)}
            onPick={(mention) => {
              onPickMention(mention);
              handleOpenChange(false);
            }}
          />
        ) : (
          <div
            className={styles.attachMenu}
            role="menu"
            aria-label={t("conversation.button.attach")}
            data-attach-menu=""
          >
            <PopoverRow
              onSelect={() => {
                handleOpenChange(false);
                fileInput.current?.click();
              }}
            >
              <Icon
                icon={pluginIconOf("file-text")}
                pixels={iconPixels("small")}
              />
              {t("conversation.button.attach-file")}
            </PopoverRow>
            {canImages ? (
              <PopoverRow
                onSelect={() => {
                  handleOpenChange(false);
                  imageInput.current?.click();
                }}
              >
                <Icon icon={modelIcons.image} pixels={iconPixels("small")} />
                {t("conversation.button.attach-image")}
              </PopoverRow>
            ) : null}
            {pickedSources.length === 0 ? null : (
              <>
                <hr className={styles.rule} />
                {pickedSources.map((source) => (
                  <PopoverRow
                    key={source.id}
                    onSelect={() => setActiveSourceId(source.id)}
                  >
                    <Icon
                      icon={pluginIconOf(source.icon)}
                      pixels={iconPixels("small")}
                    />
                    <span>{source.title}</span>
                    <span className={styles.trailing}>
                      <Icon
                        icon={conversationIcons.collapsed}
                        pixels={iconPixels("small")}
                      />
                    </span>
                  </PopoverRow>
                ))}
              </>
            )}
          </div>
        )}
      </Popover>
      <input
        ref={fileInput}
        type="file"
        multiple
        hidden
        onChange={(event) => {
          onPickFiles([...(event.currentTarget.files ?? [])]);
          event.currentTarget.value = "";
        }}
      />
      <input
        ref={imageInput}
        type="file"
        multiple
        accept={IMAGE_ACCEPT}
        hidden
        onChange={(event) => {
          onPickFiles([...(event.currentTarget.files ?? [])]);
          event.currentTarget.value = "";
        }}
      />
    </>
  );
}

function SourceSearchPanel({
  source,
  ctx,
  onBack,
  onPick,
}: {
  source: MentionSourceSpec;
  ctx: MentionSourceContext;
  onBack: () => void;
  onPick: (mention: Omit<DraftMention, "start" | "end">) => void;
}) {
  const [query, setQuery] = useState("");
  const [highlight, setHighlight] = useState(0);
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const [items, setItems] = useState<readonly MentionChoice[]>([]);
  const [errorCode, setErrorCode] = useState<string | undefined>(undefined);
  const [resolving, setResolving] = useState(false);
  const [resolveError, setResolveError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const seq = useRef(0);
  const resolveAbort = useRef<AbortController | null>(null);
  const ctxRef = useRef(ctx);
  ctxRef.current = ctx;

  useEffect(() => {
    inputRef.current?.focus();
    return () => {
      resolveAbort.current?.abort();
    };
  }, []);

  useEffect(() => {
    const token = (seq.current += 1);
    const controller = new AbortController();
    setStatus("loading");
    const delay = query === "" ? 0 : SEARCH_DEBOUNCE_MS;
    const timer = setTimeout(() => {
      void source
        .search(
          ctxRef.current,
          query,
          MENTION_SEARCH_LIMIT_MAX,
          controller.signal,
        )
        .then((res) => {
          if (controller.signal.aborted || seq.current !== token) return;
          if (res.ok) {
            setItems(res.value);
            setStatus("ready");
            setErrorCode(undefined);
            setHighlight(0);
          } else {
            setItems([]);
            setStatus("error");
            setErrorCode(res.code);
          }
        })
        .catch(() => {
          if (controller.signal.aborted || seq.current !== token) return;
          setItems([]);
          setStatus("error");
          setErrorCode("unavailable");
        });
    }, delay);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [source, query]);

  const choose = (choice: MentionChoice) => {
    if (resolving) return;
    if (source.way === "content" && source.resolve !== undefined) {
      resolveAbort.current?.abort();
      const controller = new AbortController();
      resolveAbort.current = controller;
      setResolving(true);
      setResolveError(null);
      void source
        .resolve(ctxRef.current, choice, controller.signal)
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
          onPick({
            source: source.id,
            id: choice.id,
            name: choice.name,
            uri: res.value.uri,
            ...(res.value.truncated ? { truncated: true as const } : {}),
            content: res.value,
          });
        })
        .catch(() => {
          if (controller.signal.aborted) return;
          setResolving(false);
          setResolveError(t("conversation.error.mention-resolve-failed"));
        });
      return;
    }
    onPick({
      source: source.id,
      id: choice.id,
      name: choice.name,
      ...(choice.kind === undefined ? {} : { kind: choice.kind }),
      ...(choice.uri === undefined ? {} : { uri: choice.uri }),
    });
  };

  const keyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onBack();
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (items.length === 0) return;
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setHighlight((current) => (current + step + items.length) % items.length);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      const picked = items[highlight];
      if (picked !== undefined) choose(picked);
    }
  };

  return (
    <div
      className={styles.attachSearchPanel}
      data-attach-source={source.id}
      data-key-context="modal"
    >
      <div className={styles.header}>
        <button
          type="button"
          className={styles.back}
          aria-label={t("conversation.button.mention-back")}
          onClick={onBack}
        >
          <Icon icon={conversationIcons.back} pixels={iconPixels("small")} />
        </button>
        <span className={styles.headerTitle}>
          <Icon icon={pluginIconOf(source.icon)} pixels={iconPixels("small")} />
          {source.title}
        </span>
      </div>
      <input
        ref={inputRef}
        className={styles.searchInput}
        value={query}
        placeholder={
          source.hint ??
          t("conversation.label.mention-search-placeholder", {
            source: source.title,
          })
        }
        aria-label={source.title}
        onChange={(event) => {
          setQuery(event.currentTarget.value);
          setResolveError(null);
        }}
        onKeyDown={keyDown}
      />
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
      <div className={styles.searchList} role="listbox">
        {status === "error" ? (
          <p className={styles.error} role="status">
            {errorLineOf(errorCode, source.title)}
          </p>
        ) : status === "loading" && items.length === 0 ? (
          <p className={styles.notice} role="status">
            {t("conversation.notice.mention-searching")}
          </p>
        ) : items.length === 0 ? (
          <p className={styles.notice}>
            {t("conversation.notice.mention-no-match")}
          </p>
        ) : (
          items.map((choice, index) => (
            <div
              key={choice.id}
              role="option"
              className={styles.row}
              aria-selected={index === highlight}
              data-highlighted={index === highlight ? "" : undefined}
              onClick={() => choose(choice)}
            >
              <span className={styles.icon}>{choiceIcon(source, choice)}</span>
              <span className={styles.name}>{choice.name}</span>
              {choice.detail === undefined || choice.detail === "" ? null : (
                <span className={styles.detail}>{choice.detail}</span>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
