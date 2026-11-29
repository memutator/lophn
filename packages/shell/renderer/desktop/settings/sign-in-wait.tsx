// 로그인을 기다리는 동안의 본문. Settings › Providers의 구독 로그인과 Coding agents의 계정 로그인이 같이 쓴다.
// 다른 계정을 넣으려면 이미 로그인된 browser가 아닌 곳에서 열어야 해서, 주소 복사와 "돌아온 값 붙여 넣기"를 늘 같이 둔다.
import { type ReactNode, useState } from "react";
import { Button, CopyButton, useCopy } from "@lophn/ui/primitives";
import { Field, Input } from "@lophn/ui/input";
import { systemClipboard } from "@lophn/ui/shared";
import { t } from "@lophn/i18n";

import { actionIcons } from "../../icons/mod.ts";
import type { SourceResult } from "../../source-result.ts";
import styles from "./sign-in-wait.module.css";

export interface SignInPaste {
  readonly label: string;
  readonly placeholder?: string;
  /** 접어 둘 때 펴는 글. 없으면 칸이 늘 보인다. */
  readonly toggle?: string;
  /** 값이 이 로그인의 것이 아닐 때(`invalid_input`)의 한 줄. */
  readonly invalid: string;
  submit(value: string): Promise<SourceResult<unknown>>;
}

interface SignInWaitProps {
  /** 맨 위 안내 한 줄. */
  lead: string;
  /** device code. 있으면 크게 보이고 복사 단추를 단다. */
  userCode: string | null;
  /** 공식 로그인 주소. CLI가 아직 내놓지 않았으면 null이다. */
  url: string | null;
  /** 둘째 이후 구독 계정을 더하는 중이다. 계정이 어디에 남는지 한 줄을 보인다. */
  secondAccount?: boolean;
  /** 사람이 붙여 넣는 값(돌아온 주소나 code)을 받는 칸. 받을 것이 없으면 null이다. */
  paste: SignInPaste | null;
}

export function SignInWait({
  lead,
  userCode,
  url,
  secondAccount = false,
  paste,
}: SignInWaitProps): ReactNode {
  const link = useCopy(systemClipboard);
  return (
    <div className={styles.stack} data-sign-in-wait="">
      <p className={styles.lead}>{lead}</p>
      {userCode === null ? null : (
        <div className={styles.codeRow}>
          <p className={styles.code} data-user-code="">
            {userCode}
          </p>
          <CopyButton
            text={userCode}
            label={t("settings.button.copy-code")}
            clipboard={systemClipboard}
          />
        </div>
      )}
      {url === null ? null : (
        <div className={styles.link}>
          <Button
            size="sm"
            icon={link.copied ? actionIcons.confirm : actionIcons.copy}
            data-action="copy-sign-in-link"
            onClick={() => link.copy(url)}
          >
            {t(
              link.copied
                ? "settings.button.sign-in-link-copied"
                : "settings.button.copy-sign-in-link",
            )}
          </Button>
          {link.failed ? (
            <span className={styles.lead} role="status">
              {t("common.copy.failed")}
            </span>
          ) : null}
        </div>
      )}
      {url === null ? null : (
        <p className={styles.lead}>
          {t("settings.notice.sign-in-other-account")}
        </p>
      )}
      {secondAccount ? (
        <p className={styles.lead} data-notice="accounts-local">
          {t("settings.notice.accounts-local")}
        </p>
      ) : null}
      {paste === null ? null : paste.toggle === undefined ? (
        <PasteField paste={paste} />
      ) : (
        <details className={styles.fold} data-sign-in-paste="">
          <summary className={styles.foldHead}>{paste.toggle}</summary>
          <PasteField paste={paste} />
        </details>
      )}
      <p className={styles.lead} role="status">
        {t("settings.status.sign-in-waiting")}
      </p>
    </div>
  );
}

function PasteField({ paste }: { paste: SignInPaste }): ReactNode {
  const [value, setValue] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(): Promise<void> {
    const text = value.trim();
    if (sending || text === "") return;
    setSending(true);
    setError(null);
    const done = await paste.submit(text);
    setSending(false);
    if (done.ok) {
      setValue("");
      return;
    }
    setError(
      done.code === "invalid_input"
        ? paste.invalid
        : t("settings.error.connect-failed"),
    );
  }

  return (
    <div className={styles.paste} data-sign-in-handoff="">
      <Field label={paste.label} error={error ?? undefined}>
        <div className={styles.pasteRow}>
          <Input
            value={value}
            placeholder={paste.placeholder}
            autoComplete="off"
            data-callback-url=""
            onChange={(event) => {
              setValue(event.currentTarget.value);
              if (error !== null) setError(null);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") void submit();
            }}
          />
          <Button
            size="sm"
            variant="primary"
            icon={actionIcons.confirm}
            disabled={sending || value.trim() === ""}
            data-action="complete-sign-in"
            onClick={() => void submit()}
          >
            {t("settings.button.sign-in-complete")}
          </Button>
        </div>
      </Field>
    </div>
  );
}
