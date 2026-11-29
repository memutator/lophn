// composer의 계정 chip. model 단추 옆에서 이 session이 쓰는 provider 계정을 보이고, 첫 말 전까지만 고르게 한다.
// 고른 model의 provider에 계정이 둘 미만이면 그리지 않는다. 시작한 session은 계정이 고정되어 읽기만 한다:
// prompt cache가 계정마다 따로라 도중에 바꾸면 지난 맥락 전부를 다시 비싸게 보낸다.
import { type ReactNode, useEffect, useState } from "react";
import { t } from "@lophn/i18n";
import { Popover, PopoverRow, Tooltip } from "@lophn/ui/overlay";
import { Button, Icon } from "@lophn/ui/primitives";
import { iconPixels } from "@lophn/ui/shared";

import { conversationIcons } from "../../icons/mod.ts";
import type {
  ProviderAccountView,
  SessionAccounts,
} from "../agent-tab-source.ts";
import styles from "./session-controls.module.css";

export interface ComposerAccount {
  readonly source: SessionAccounts;
  /** 첫 말을 보냈다. 계정이 고정되어 chip은 읽기만 한다. */
  readonly started: boolean;
  /** 아직 만들지 않은 새 session에서 고른 계정. null이면 기본(그 provider에서 지금 쓰는 계정)이다. */
  readonly pending: string | null;
  readonly onPending: (credential: string | null) => void;
}

interface AccountChipProps extends ComposerAccount {
  /** 고른 model의 provider id. */
  provider: string;
  /** null이면 아직 만들지 않은 새 session이다. */
  session: string | null;
  /** turn이 돈다. 끝나고 시작할 때 고정된 계정을 다시 읽는다. */
  working: boolean;
  /** 계정을 바꾸지 못했다. */
  onProblem: () => void;
}

export function AccountChip({
  source,
  provider,
  session,
  started,
  working,
  pending,
  onPending,
  onProblem,
}: AccountChipProps): ReactNode {
  const [open, setOpen] = useState(false);
  // 어느 provider의 목록인지 같이 쥔다: model을 바꾼 직후에는 옛 provider의 목록이다.
  const [listed, setListed] = useState<{
    readonly provider: string;
    readonly items: readonly ProviderAccountView[];
  } | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);
  // 사람이 바꾼 뒤 고정된 계정을 다시 읽게 한다.
  const [changed, setChanged] = useState(0);

  // 계정은 Settings나 agent가 더하고 지운다. provider가 바뀔 때와 menu를 열 때 다시 읽는다.
  useEffect(() => {
    let live = true;
    void source.list(provider).then((read) => {
      if (live) setListed({ provider, items: read.ok ? read.value : [] });
    });
    return () => {
      live = false;
    };
  }, [source, provider, open]);

  // 지정하지 않은 session은 첫 turn 때 그때의 계정으로 고정된다. 시작·turn의 끝·사람이 바꾼 뒤에 다시 읽는다.
  useEffect(() => {
    if (session === null) {
      setPinned(null);
      return;
    }
    let live = true;
    void source.pinned(session).then((read) => {
      if (!live || !read.ok) return;
      setPinned(
        read.value.find((pin) => pin.provider === provider)?.credential ?? null,
      );
    });
    return () => {
      live = false;
    };
  }, [source, session, provider, started, working, changed]);

  const choices = listed?.provider === provider ? listed.items : null;
  // 새 session에서 고른 계정이 이 provider의 것이 아니면(model을 다른 provider로 바꿨다) 기본으로 돌린다.
  const stray =
    session === null &&
    pending !== null &&
    choices !== null &&
    !choices.some((choice) => choice.id === pending);
  useEffect(() => {
    if (stray) onPending(null);
  }, [stray, onPending]);

  if (choices === null || choices.length < 2) return null;
  const current = session === null ? pending : pinned;
  const shown = choices.find((choice) => choice.id === current);
  const label =
    shown?.title ??
    // 지운 계정이면 이름을 모른다. 고정하지 않았으면 기본이다.
    t(
      current === null
        ? "conversation.label.account-default"
        : "conversation.label.account-removed",
    );

  if (started) {
    return (
      <Tooltip content={t("conversation.notice.account-fixed")}>
        <span
          className={styles.fixedAccount}
          data-account-chip="fixed"
          data-account={current ?? undefined}
        >
          <Icon icon={conversationIcons.account} pixels={iconPixels("base")} />
          <span>{label}</span>
        </span>
      </Tooltip>
    );
  }

  const choose = async (id: string | null) => {
    setOpen(false);
    if (id === current) return;
    if (session === null) {
      onPending(id);
      return;
    }
    // 연 session은 계정을 기본으로 되돌리는 길이 없다. 기본 줄은 고정 전에만 보인다.
    if (id === null) return;
    const done = await source.change(session, id);
    setChanged((count) => count + 1);
    if (!done.ok) onProblem();
  };

  const active = choices.find((choice) => choice.active);
  return (
    <span className={styles.permission} data-account-chip="open">
      <Popover
        open={open}
        onOpenChange={setOpen}
        trigger={
          <Button
            size="sm"
            variant="ghost"
            icon={conversationIcons.account}
            trailingIcon={conversationIcons.expand}
            data-composer-skip=""
            data-account={current ?? undefined}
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
          {current === null ? (
            <PopoverRow onSelect={() => void choose(null)}>
              <span className={styles.check}>
                <Icon
                  icon={conversationIcons.current}
                  pixels={iconPixels("base")}
                />
              </span>
              <span className={styles.account}>
                {t("conversation.label.account-default")}
                {active === undefined ? null : (
                  <span className={styles.accountDetail}>
                    {t("conversation.label.account-default-now", {
                      account: active.title,
                    })}
                  </span>
                )}
              </span>
            </PopoverRow>
          ) : session === null ? (
            <PopoverRow onSelect={() => void choose(null)}>
              <span className={styles.check} />
              <span className={styles.account}>
                {t("conversation.label.account-default")}
              </span>
            </PopoverRow>
          ) : null}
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
