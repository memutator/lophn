// Settings › Coding agents의 계정 묶음. Claude Code와 Codex마다 "System default"(사람의 기본 로그인, 지울 수 없다)와 등록한 계정을
// 등록한 순서로 보인다. 지금 쓰는 계정에 Active가 붙고, 줄마다 [Use], … menu에 [Rename]·[Re-authenticate]·[Remove]가 있다.
// [Add account]는 이름(Label)과 "Use now"를 받고, 로그인을 기다리는 동안 Providers와 같은 화면(주소 복사, device code,
// 받은 code 붙여 넣기)을 보인다. 계정은 lophn이 띄우는 그 CLI에만 쓰이고 사람의 일반 터미널은 그대로다.
import { type ReactNode, useEffect, useRef, useState } from "react";
import { ErrorState } from "@lophn/ui/feedback";
import { Checkbox, Field, Input } from "@lophn/ui/input";
import { Dialog, MenuIcon, type MenuItem, Toast } from "@lophn/ui/overlay";
import { Button } from "@lophn/ui/primitives";
import { t } from "@lophn/i18n";

import type { Id } from "../../../../../protocol/base/ids.ts";
import { harnessAccountList } from "../../../../../protocol/coding-agent/harness-accounts.ts";
import type { HarnessId } from "../../../../../protocol/coding-agent/harness-id.ts";
import { actionIcons } from "../../../icons/mod.ts";
import {
  harnessVendorOf,
  VendorIcon,
} from "../../../parts/vendor-icon/vendor-icon.tsx";
import { useCoreRead } from "../../connection/core-read.ts";
import { useOptionalEventClient } from "../../connection/events/hooks.tsx";
import { accountText } from "../providers/connect-dialog.tsx";
import { RemoveAccountDialog } from "../providers/provider-list.tsx";
import rows from "../providers/provider-list.module.css";
import { RowAction, RowMenu } from "../row-actions.tsx";
import { SignInWait } from "../sign-in-wait.tsx";
import styles from "../settings.module.css";
import {
  ACCOUNT_HARNESS,
  accountDetail,
  accountTitle,
  type DefaultAccountLabels,
  type HarnessAccount,
  type HarnessAccountHarness,
} from "./harness-accounts.ts";
import { shown } from "./model.ts";
import type {
  CodingConnectionsSource,
  HarnessSettingsView,
  HarnessSignInResult,
  HarnessSignInTarget,
  HarnessSignInWaiting,
} from "./source.ts";

/** 이름의 길이 한도(protocol의 label schema). */
const LABEL_MAX = 64;

type Notice =
  | { readonly tone: "neutral"; readonly text: string }
  | { readonly tone: "error"; readonly text: string };

/** 로그인 창의 대상: 그 harness에 계정을 더하거나 계정 하나를 다시 로그인한다. */
type SignInTarget =
  | { readonly kind: "add"; readonly harness: HarnessSettingsView }
  | {
      readonly kind: "reauth";
      readonly harness: HarnessSettingsView;
      readonly account: HarnessAccount;
    };

type RenameTarget =
  | { readonly kind: "account"; readonly account: HarnessAccount }
  | {
      readonly kind: "default";
      readonly harness: HarnessAccountHarness;
      readonly label: string | null;
    };

export function HarnessAccountsSection({
  source,
  harnesses,
}: {
  source: CodingConnectionsSource;
  harnesses: readonly HarnessSettingsView[];
}): ReactNode {
  const { loaded, reload } = useCoreRead(harnessAccountList, {});
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [signingIn, setSigningIn] = useState<SignInTarget | null>(null);
  const [renaming, setRenaming] = useState<RenameTarget | null>(null);
  const [removing, setRemoving] = useState<HarnessAccount | null>(null);
  // 계정을 둘 수 있고 이 기계에서 찾은 제품만.
  const products = harnesses.filter(
    (harness) =>
      shown(harness) &&
      ACCOUNT_HARNESS[harness.harness_id as HarnessId] !== undefined,
  );
  if (products.length === 0) return null;

  async function change(
    run: () => Promise<{ ok: true } | { ok: false; code: string }>,
  ): Promise<void> {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    const done = await run();
    setBusy(false);
    if (done.ok) return;
    setNotice({
      tone: "error",
      text: t(
        done.code === "profile_in_use"
          ? "settings.error.coding-account-in-use"
          : "settings.error.coding-account",
      ),
    });
  }

  return (
    <section className={styles.groupBlock} data-harness-accounts="">
      {notice === null ? null : (
        <div className={styles.toastSlot} data-account-notice={notice.tone}>
          <Toast
            tone={notice.tone}
            title={notice.text}
            onClose={() => setNotice(null)}
          />
        </div>
      )}
      <h2 className={styles.groupTitle}>
        {t("settings.label.coding-accounts")}
      </h2>
      <p className={styles.lineHelp}>{t("settings.note.coding-accounts")}</p>
      {loaded.state === "failed" ? (
        <ErrorState
          target={t("settings.label.coding-accounts-target")}
          onRetry={reload}
        />
      ) : (
        <ul className={`${rows.group} ${styles.groupBlock}`}>
          {products.map((harness) => {
            const name = ACCOUNT_HARNESS[harness.harness_id as HarnessId]!;
            const accounts =
              loaded.state === "ready"
                ? loaded.value.accounts.filter(
                    (account) => account.harness === name,
                  )
                : [];
            const defaultLabels: DefaultAccountLabels =
              loaded.state === "ready"
                ? (loaded.value.default_labels ?? {})
                : {};
            return (
              <HarnessAccounts
                key={harness.harness_id}
                harness={harness}
                accounts={accounts}
                defaultLabel={defaultLabels[name] ?? null}
                busy={busy || loaded.state !== "ready"}
                onAdd={() => {
                  setNotice(null);
                  setSigningIn({ kind: "add", harness });
                }}
                onUse={(account) =>
                  void change(() => source.useAccount(name, account))
                }
                onRename={(account) =>
                  setRenaming({ kind: "account", account })
                }
                onRenameDefault={(label) =>
                  setRenaming({ kind: "default", harness: name, label })
                }
                onReauth={(account) => {
                  setNotice(null);
                  setSigningIn({ kind: "reauth", harness, account });
                }}
                onRemove={(account) => {
                  setNotice(null);
                  setRemoving(account);
                }}
              />
            );
          })}
        </ul>
      )}
      {signingIn === null ? null : (
        <AccountSignInDialog
          key={
            signingIn.kind === "add"
              ? `add:${signingIn.harness.harness_id}`
              : signingIn.account.id
          }
          source={source}
          target={signingIn}
          onClose={() => setSigningIn(null)}
          onDone={(done) =>
            setNotice({
              tone: "neutral",
              text: t(
                done.outcome === "added"
                  ? "settings.notice.account-added"
                  : "settings.notice.account-updated",
                { account: signedInText(done.account) },
              ),
            })
          }
        />
      )}
      {removing === null ? null : (
        <RemoveAccountDialog
          key={removing.id}
          name={accountTitle(removing)}
          target={{
            kind: "harness_account",
            account: removing.id as Id<"hac">,
          }}
          remove={(cleanUp) => source.removeAccount(removing.id, cleanUp)}
          failureText={(code) =>
            t(
              code === "profile_in_use"
                ? "settings.error.coding-account-in-use"
                : "settings.error.coding-account",
            )
          }
          onClose={() => setRemoving(null)}
        />
      )}
      {renaming === null ? null : (
        <RenameAccountDialog
          key={
            renaming.kind === "account"
              ? renaming.account.id
              : `default:${renaming.harness}`
          }
          label={
            renaming.kind === "account"
              ? renaming.account.label
              : renaming.label
          }
          onClose={() => setRenaming(null)}
          onSave={(label) => {
            const target = renaming;
            setRenaming(null);
            const next = label.trim() === "" ? null : label.trim();
            if (target.kind === "default") {
              if (next === target.label) return;
              void change(() =>
                source.renameDefaultAccount(target.harness, next),
              );
              return;
            }
            if (next === target.account.label) return;
            void change(() => source.renameAccount(target.account.id, next));
          }}
        />
      )}
    </section>
  );
}

/** "email (org)". 이름이 아니라 로그인이 확정한 계정을 말한다. */
function signedInText(account: HarnessAccount): string {
  return account.organization_name === null
    ? account.email
    : `${account.email} (${account.organization_name})`;
}

function HarnessAccounts({
  harness,
  accounts,
  defaultLabel,
  busy,
  onAdd,
  onUse,
  onRename,
  onRenameDefault,
  onReauth,
  onRemove,
}: {
  harness: HarnessSettingsView;
  accounts: readonly HarnessAccount[];
  defaultLabel: string | null;
  busy: boolean;
  onAdd: () => void;
  /** null은 사람의 기본 로그인이다. */
  onUse: (account: string | null) => void;
  onRename: (account: HarnessAccount) => void;
  onRenameDefault: (label: string | null) => void;
  onReauth: (account: HarnessAccount) => void;
  onRemove: (account: HarnessAccount) => void;
}): ReactNode {
  const vendor = harnessVendorOf(harness.harness_id);
  // active 행이 없으면 사람의 기본 로그인이 쓰인다.
  const defaultActive = !accounts.some((account) => account.active);
  return (
    <li className={rows.item} data-harness-account-group={harness.harness_id}>
      <div className={rows.header}>
        <span className={styles.productName}>
          {vendor === undefined ? null : <VendorIcon vendor={vendor} />}
          {harness.label}
        </span>
        <span className={rows.headerActions}>
          <RowAction
            icon={actionIcons.add}
            label={t("settings.button.coding-add-account")}
            data-action="add-account"
            onClick={onAdd}
          />
        </span>
      </div>
      <ul className={rows.credentials}>
        <AccountRow
          id="default"
          title={defaultLabel ?? t("settings.label.coding-account-default")}
          detail={t("settings.note.coding-account-default")}
          active={defaultActive}
          busy={busy}
          onUse={() => onUse(null)}
          menu={{
            onRename: () => onRenameDefault(defaultLabel),
          }}
        />
        {accounts.map((account) => (
          <AccountRow
            key={account.id}
            id={account.id}
            title={accountTitle(account)}
            detail={accountDetail(account)}
            active={account.active}
            busy={busy}
            onUse={() => onUse(account.id)}
            menu={{
              onRename: () => onRename(account),
              onReauth: () => onReauth(account),
              onRemove: () => onRemove(account),
            }}
          />
        ))}
      </ul>
    </li>
  );
}

function AccountRow({
  id,
  title,
  detail,
  active,
  busy,
  onUse,
  menu,
}: {
  id: string;
  title: string;
  detail: string | null;
  active: boolean;
  busy: boolean;
  onUse: () => void;
  /** 사람의 기본 로그인은 이름 바꾸기만 있다. */
  menu?: {
    onRename: () => void;
    onReauth?: () => void;
    onRemove?: () => void;
  };
}): ReactNode {
  const items: MenuItem[] = [
    {
      id: "rename",
      label: t("settings.button.rename"),
      leading: <MenuIcon icon={actionIcons.edit} />,
      data: { "data-action": "rename-account" },
    },
    ...(menu?.onReauth === undefined
      ? []
      : [
          {
            id: "reauth",
            label: t("settings.button.reauthenticate"),
            leading: <MenuIcon icon={actionIcons.refresh} />,
            data: { "data-action": "reauth-account" },
          },
        ]),
    ...(menu?.onRemove === undefined
      ? []
      : [
          {
            id: "remove",
            label: t("settings.button.remove"),
            leading: <MenuIcon icon={actionIcons.remove} />,
            data: { "data-action": "remove-account" },
            disabled: busy,
            separatorBefore: true,
          },
        ]),
  ];
  return (
    <li
      className={rows.credentialRow}
      data-harness-account={id}
      data-active={active ? "true" : "false"}
    >
      <span className={rows.credentialInfo}>
        <span className={rows.credentialName}>
          <span className={rows.credentialTitle}>{title}</span>
          {active ? (
            <span className={rows.activeBadge} data-account-active="">
              {t("settings.label.active")}
            </span>
          ) : null}
        </span>
        {detail === null ? null : (
          <span className={rows.credentialDetail}>{detail}</span>
        )}
      </span>
      <span className={rows.credentialActions}>
        {active ? null : (
          <Button
            size="sm"
            variant="ghost"
            icon={actionIcons.confirm}
            disabled={busy}
            data-action="use-account"
            onClick={onUse}
          >
            {t("settings.button.use")}
          </Button>
        )}
        {menu === undefined ? null : (
          <RowMenu
            label={t("settings.label.credential-actions")}
            items={items}
            data-action="account-menu"
            onSelect={(item) => {
              if (item === "rename") menu.onRename();
              if (item === "reauth") menu.onReauth?.();
              if (item === "remove") menu.onRemove?.();
            }}
          />
        )}
      </span>
    </li>
  );
}

function failureText(failed: Extract<HarnessSignInResult, { ok: false }>) {
  if (failed.reason === "duplicate_account") {
    const account = accountText(failed.account ?? null, " · ");
    return account === null
      ? t("settings.error.sign-in-duplicate-unknown")
      : t("settings.error.sign-in-duplicate", { account });
  }
  if (failed.reason === "account_mismatch") {
    return t("settings.error.sign-in-mismatch");
  }
  return t("settings.error.coding-sign-in");
}

// 계정 하나의 로그인 창. 더할 때는 이름과 "Use now"를 먼저 받고, 다시 로그인은 바로 시작한다. 다른 계정으로 로그인했거나
// 이미 있는 계정이면 그 까닭과 [Try again]을 보인다. 창을 닫으면 기다리던 로그인을 그만둔다.
function AccountSignInDialog({
  source,
  target,
  onClose,
  onDone,
}: {
  source: CodingConnectionsSource;
  target: SignInTarget;
  onClose: () => void;
  onDone: (done: Extract<HarnessSignInResult, { ok: true }>["value"]) => void;
}): ReactNode {
  const events = useOptionalEventClient();
  const [label, setLabel] = useState("");
  const [activate, setActivate] = useState(false);
  const [running, setRunning] = useState(false);
  const [waiting, setWaiting] = useState<HarnessSignInWaiting>();
  const [failed, setFailed] = useState<Extract<
    HarnessSignInResult,
    { ok: false }
  > | null>(null);
  const stop = useRef<AbortController | null>(null);
  useEffect(() => () => stop.current?.abort(), []);
  const name = ACCOUNT_HARNESS[target.harness.harness_id as HarnessId]!;

  async function start(): Promise<void> {
    if (running) return;
    setRunning(true);
    setFailed(null);
    const abort = new AbortController();
    stop.current = abort;
    const input: HarnessSignInTarget =
      target.kind === "reauth"
        ? { account: target.account.id }
        : {
            harness: name,
            label: label.trim() === "" ? null : label.trim(),
            activate,
          };
    const done = await source.signInAccount(input, {
      signal: abort.signal,
      waiting: setWaiting,
      events,
    });
    stop.current = null;
    if (abort.signal.aborted) return;
    setRunning(false);
    setWaiting(undefined);
    if (!done.ok) {
      if (done.code === "cancelled") onClose();
      else setFailed(done);
      return;
    }
    onDone(done.value);
    onClose();
  }
  // 다시 로그인은 열리면 바로 시작한다.
  const begun = useRef(false);
  useEffect(() => {
    if (target.kind !== "reauth" || begun.current) return;
    begun.current = true;
    void start();
  });

  function close(): void {
    stop.current?.abort();
    onClose();
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
      title={t(
        target.kind === "add"
          ? "settings.title.coding-add-account"
          : "settings.title.reauthenticate",
        { name: target.harness.label },
      )}
      actions={
        <>
          <Button onClick={close}>{t("settings.button.cancel")}</Button>
          {running ? null : (
            <Button
              variant="primary"
              icon={failed === null ? actionIcons.connect : actionIcons.retry}
              data-action="account-sign-in"
              onClick={() => void start()}
            >
              {t(
                failed === null
                  ? "agents.button.sign-in"
                  : "settings.button.try-again",
              )}
            </Button>
          )}
        </>
      }
    >
      {waiting !== undefined ? (
        <SignInWait
          lead={leadOf(waiting, target.harness.label)}
          userCode={waiting.userCode}
          url={waiting.url}
          secondAccount={target.kind === "add"}
          paste={
            waiting.flow === "code"
              ? {
                  label: t("settings.label.coding-sign-in-code"),
                  invalid: t("settings.error.coding-sign-in-code"),
                  submit: waiting.submitCode,
                }
              : null
          }
        />
      ) : running ? (
        <p className={styles.lineHelp} role="status">
          {t("settings.status.coding-sign-in-starting")}
        </p>
      ) : (
        <div className={styles.dialogForm}>
          {target.kind === "add" ? (
            <>
              <Field
                label={t("settings.label.credential-label")}
                help={t("settings.notice.credential-label-help")}
              >
                <Input
                  value={label}
                  maxLength={LABEL_MAX}
                  autoComplete="off"
                  data-account-label=""
                  onChange={(event) => setLabel(event.currentTarget.value)}
                />
              </Field>
              <Checkbox
                label={t("settings.label.use-now")}
                checked={activate}
                onCheckedChange={setActivate}
              />
            </>
          ) : null}
          {failed === null ? null : (
            <p className={styles.notice} role="status" data-notice="failed">
              {failureText(failed)}
            </p>
          )}
        </div>
      )}
    </Dialog>
  );
}

function leadOf(waiting: HarnessSignInWaiting, product: string): string {
  switch (waiting.flow) {
    case "device":
      return t("settings.notice.sign-in-code");
    case "code":
      return t("settings.notice.coding-sign-in-code", { product });
    default:
      return t("settings.notice.sign-in-browser", { product });
  }
}

/** 이름 바꾸기. 비우고 저장하면 이름을 지운다. */
function RenameAccountDialog({
  label,
  onClose,
  onSave,
}: {
  label: string | null;
  onClose: () => void;
  onSave: (label: string) => void;
}): ReactNode {
  const [value, setValue] = useState(label ?? "");
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={t("settings.title.coding-rename-account")}
      actions={
        <>
          <Button onClick={onClose}>{t("settings.button.cancel")}</Button>
          <Button
            variant="primary"
            icon={actionIcons.save}
            data-action="save-account-label"
            onClick={() => onSave(value)}
          >
            {t("settings.button.save")}
          </Button>
        </>
      }
    >
      <Field
        label={t("settings.label.credential-label")}
        help={t("settings.notice.credential-label-help")}
      >
        <Input
          value={value}
          maxLength={LABEL_MAX}
          autoComplete="off"
          autoFocus
          data-account-label=""
          onChange={(event) => setValue(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") onSave(value);
          }}
        />
      </Field>
    </Dialog>
  );
}
