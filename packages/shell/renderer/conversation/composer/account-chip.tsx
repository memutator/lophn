import { type ReactNode, useEffect, useState } from "react";
import { t } from "@lophn/i18n";
import { Popover, PopoverRow } from "@lophn/ui/overlay";
import { Button, Icon } from "@lophn/ui/primitives";
import { iconPixels } from "@lophn/ui/shared";

import {
  type HarnessAccountHarness,
  useHarnessAccount,
} from "../../../../protocol/coding-agent/harness-accounts.ts";
import { useStateChanged } from "../../desktop/connection/core-read.ts";
import { useOptionalEventClient } from "../../desktop/connection/events/hooks.tsx";
import {
  accountDetail,
  accountTitle,
  defaultAccountLabel,
  SYSTEM_DEFAULT_ACCOUNT,
  useHarnessAccountCatalog,
} from "../../desktop/settings/connections/harness-accounts.ts";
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

export interface HarnessAccountChipProps {
  readonly harness: HarnessAccountHarness;
  /** 이미 열린 session에 고정된 계정 id(`null`이면 시스템 기본 로그인, `undefined`면 현재 active 계정). */
  readonly pinnedAccount?: string | null;
  readonly disabled?: boolean;
  readonly onSelectAccount?: (account: string | null) => void;
  readonly onProblem?: () => void;
}

/**
 * Claude Code·Codex 세션을 위한 계정 선택·확인 칩. 메뉴 줄을 계정 수만큼 불리지 않고,
 * 등록된 추가 계정이 있을 때 한 자리에서 현재/고정 계정을 보고 다음 세션의 기본 계정을 바꾼다.
 */
export function HarnessAccountChip({
  harness,
  pinnedAccount,
  disabled = false,
  onSelectAccount,
  onProblem,
}: HarnessAccountChipProps): ReactNode {
  const [open, setOpen] = useState(false);
  const [changing, setChanging] = useState(false);
  const client = useOptionalEventClient();
  const catalog = useHarnessAccountCatalog();

  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);

  const accounts = catalog.accounts.filter((one) => one.harness === harness);
  if (accounts.length === 0 && pinnedAccount === undefined) return null;

  const systemLabel = defaultAccountLabel(harness, catalog.defaultLabels);
  const choices = [
    {
      id: SYSTEM_DEFAULT_ACCOUNT,
      title: systemLabel,
      detail: null as string | null,
    },
    ...accounts.map((acc) => ({
      id: acc.id,
      title: accountTitle(acc),
      detail: accountDetail(acc),
    })),
  ];

  const activeId =
    accounts.find((one) => one.active)?.id ?? SYSTEM_DEFAULT_ACCOUNT;
  const current =
    pinnedAccount === undefined
      ? activeId
      : pinnedAccount === null
        ? SYSTEM_DEFAULT_ACCOUNT
        : pinnedAccount;
  const label =
    choices.find((choice) => choice.id === current)?.title ??
    t("conversation.label.account-removed");
  const locked = disabled || pinnedAccount !== undefined;

  const choose = async (id: string) => {
    setOpen(false);
    if (id === current || locked || changing) return;
    const next = id === SYSTEM_DEFAULT_ACCOUNT ? null : id;
    if (onSelectAccount !== undefined) {
      onSelectAccount(next);
      return;
    }
    if (client === null) return;
    setChanging(true);
    try {
      const reply = await client.core.call({
        kind: "command",
        resource: useHarnessAccount.resource,
        method: useHarnessAccount.method,
        body: {
          key: `harness-account-${crypto.randomUUID()}`,
          input: { harness, account: next },
          compare: {},
        },
      });
      if (!reply.ok) onProblem?.();
    } finally {
      setChanging(false);
    }
  };

  return (
    <span
      className={styles.permission}
      data-account-chip=""
      data-harness-account-chip={harness}
    >
      <Popover
        open={open && !locked}
        onOpenChange={setOpen}
        side="top"
        trigger={
          <Button
            size="sm"
            variant="ghost"
            icon={conversationIcons.account}
            trailingIcon={locked ? undefined : conversationIcons.expand}
            disabled={locked || changing || choices.length === 0}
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

interface AccountChipProps extends ComposerAccount {
  provider: string;
  harness?: HarnessAccountHarness;
  pinnedHarnessAccount?: string | null;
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
  harness,
  pinnedHarnessAccount,
  session,
  working,
  disabled,
  changing,
  onChanging,
  pending,
  onPending,
  onProblem,
}: AccountChipProps): ReactNode {
  if (harness !== undefined) {
    return (
      <HarnessAccountChip
        harness={harness}
        pinnedAccount={pinnedHarnessAccount}
        disabled={disabled || working}
        onProblem={onProblem}
      />
    );
  }
  return (
    <ProviderAccountChip
      source={source}
      provider={provider}
      session={session}
      working={working}
      disabled={disabled}
      changing={changing}
      onChanging={onChanging}
      pending={pending}
      onPending={onPending}
      onProblem={onProblem}
    />
  );
}

function ProviderAccountChip({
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
}: Omit<AccountChipProps, "harness" | "pinnedHarnessAccount">): ReactNode {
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
