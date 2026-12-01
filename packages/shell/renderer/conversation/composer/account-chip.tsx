import { type ReactNode, useEffect, useState } from "react";
import { t } from "@lophn/i18n";
import { Popover, PopoverRow } from "@lophn/ui/overlay";
import { Button, Icon } from "@lophn/ui/primitives";
import { iconPixels } from "@lophn/ui/shared";

import { useStateChanged } from "../../desktop/connection/core-read.ts";
import { conversationIcons } from "../../icons/mod.ts";
import type {
  ProviderAccountView,
  SessionAccounts,
} from "../agent-tab-source.ts";
import styles from "./session-controls.module.css";

export interface ComposerAccount {
  readonly source: SessionAccounts;
  /** 아직 열지 않은 session에서 고른 계정. null이면 provider의 active 계정이다. */
  readonly pending: { provider: string; id: string } | null;
  readonly onPending: (credential: { provider: string; id: string }) => void;
}

interface AccountChipProps extends ComposerAccount {
  provider: string;
  session: string | null;
  working: boolean;
  disabled: boolean;
  changing: boolean;
  onChanging: (changing: boolean) => void;
  onProblem: () => void;
}

export function AccountChip({
  source,
  provider,
  session,
  working,
  disabled,
  changing,
  onChanging,
  pending,
  onPending,
  onProblem,
}: AccountChipProps): ReactNode {
  const [open, setOpen] = useState(false);
  const [changed, setChanged] = useState(0);
  const [listed, setListed] = useState<{
    readonly source: SessionAccounts;
    readonly provider: string;
    readonly items: readonly ProviderAccountView[];
  } | null>(null);
  const [pinned, setPinned] = useState<{
    readonly source: SessionAccounts;
    readonly session: string;
    readonly provider: string;
    readonly id: string | null;
  } | null>(null);

  useStateChanged(
    [
      { name: "providers", id: provider },
      ...(session === null ? [] : [{ name: "sessions" as const, id: session }]),
    ],
    () => setChanged((count) => count + 1),
  );

  // Settings에서도 계정이 바뀌므로 메뉴를 열 때 다시 읽는다.
  useEffect(() => {
    let live = true;
    void source.list(provider).then((read) => {
      if (live && read.ok) setListed({ source, provider, items: read.value });
    });
    return () => {
      live = false;
    };
  }, [source, provider, open, changed]);

  // 첫 turn이 사용한 계정도 ledger에 기록된다.
  useEffect(() => {
    if (session === null) return;
    let live = true;
    void source.pinned(session).then((read) => {
      if (!live || !read.ok) return;
      setPinned({
        source,
        session,
        provider,
        id:
          read.value.find((pin) => pin.provider === provider)?.credential ??
          null,
      });
    });
    return () => {
      live = false;
    };
  }, [source, session, provider, open, working, changed]);

  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);

  const choices =
    listed?.source === source && listed.provider === provider
      ? listed.items
      : null;

  const pinReady =
    pinned?.source === source &&
    pinned.session === session &&
    pinned.provider === provider;
  if (choices === null || (session !== null && !pinReady)) return null;
  const explicit =
    session === null
      ? pending?.provider === provider
        ? pending.id
        : null
      : pinned?.id;
  const current = explicit ?? choices.find((choice) => choice.active)?.id;
  if (current === undefined) return null;
  const label =
    choices.find((choice) => choice.id === current)?.title ??
    t("conversation.label.account-removed");

  const choose = async (id: string) => {
    setOpen(false);
    if (id === explicit || disabled || changing) return;
    if (session === null) {
      onPending({ provider, id });
      return;
    }
    onChanging(true);
    try {
      const done = await source.change(session, id);
      if (!done.ok) onProblem();
    } finally {
      setChanged((count) => count + 1);
      onChanging(false);
    }
  };

  return (
    <span className={styles.permission} data-account-chip="">
      <Popover
        open={open && !disabled}
        onOpenChange={setOpen}
        side="top"
        trigger={
          <Button
            size="sm"
            variant="ghost"
            icon={conversationIcons.account}
            trailingIcon={conversationIcons.expand}
            disabled={disabled || changing || choices.length === 0}
            data-composer-skip=""
            data-account={current}
          >
            {label}
          </Button>
        }
      >
        <div
          className={styles.menu}
          role="group"
          aria-label={t("conversation.label.account")}
        >
          {choices.map((choice) => (
            <PopoverRow key={choice.id} onSelect={() => void choose(choice.id)}>
              <span className={styles.check}>
                {choice.id === current ? (
                  <Icon
                    icon={conversationIcons.current}
                    pixels={iconPixels("base")}
                  />
                ) : null}
              </span>
              <span className={styles.account} data-account-choice={choice.id}>
                {choice.title}
                {choice.detail === null ? null : (
                  <span className={styles.accountDetail}>{choice.detail}</span>
                )}
              </span>
            </PopoverRow>
          ))}
        </div>
      </Popover>
    </span>
  );
}
