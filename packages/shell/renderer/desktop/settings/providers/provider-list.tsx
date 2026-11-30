import { type ReactNode, useState } from "react";
import { Button } from "@lophn/ui/primitives";
import { ErrorState, Loading, Skeleton } from "@lophn/ui/feedback";
import { Field, Input } from "@lophn/ui/input";
import { Dialog, MenuIcon, type MenuItem, Toast } from "@lophn/ui/overlay";
import { formatDate, LOPHN_LOCALE, t } from "@lophn/i18n";
import { actionIcons } from "../../../icons/mod.ts";
import { RowAction, RowMenu } from "../row-actions.tsx";

import {
  type ManageModelsApi,
  useManageModels,
} from "../../../conversation/model-picker/manage-context.ts";
import type { CleanUpMode } from "../../../../../protocol/base/follow-ups.ts";
import type { Id } from "../../../../../protocol/base/ids.ts";
import type { ImpactTarget } from "../../../../../protocol/lophn-agent/follow-ups.ts";
import { providerList } from "../../../../../protocol/lophn-agent/providers.ts";
import {
  CascadeDeleteActions,
  CascadeImpactDetails,
  useImpact,
  useOpenHandoffSession,
} from "../../../shell/cascade-delete-confirm.tsx";
import {
  readRoute,
  readsOf,
  useFollowedRead,
} from "../../connection/core-read.ts";
import { useScopeMachineItem } from "../../machines/context.tsx";
import { wayLabel, waysOf } from "../model.ts";
import { AvailableList, useAvailable } from "./available-list.tsx";
import {
  accountText,
  ConnectDialog,
  CREDENTIAL_LABEL_MAX,
  ReauthDialog,
} from "./connect-dialog.tsx";
import { type ListedModels, useAfterConnect } from "./connect-host.tsx";
import { providerOf } from "./core-source.ts";
import { ProviderName } from "./provider-name.tsx";
import type {
  CredentialRow,
  ProviderDefinitionRow,
  ProviderRow,
  ProviderSettingsSource,
  SignInDone,
} from "./settings-source.ts";
import settingsStyles from "../settings.module.css";
import styles from "./provider-list.module.css";

interface ProviderListProps {
  source: ProviderSettingsSource;
}

// Settings › Providers. provider는 연결과 인증만 다룬다: model 고르기·기본값 칸이 없다.
// 위는 연결된 provider 목록으로, 각 provider 아래에 등록된 credential(OAuth 계정·API key)이 나열된다.
// 줄은 등록한 순서이고 Use를 눌러도 자리가 바뀌지 않는다. 각 줄의 제목은 이름(Label)이고 없으면 이메일(조직)·키 마스킹 힌트다.
// 이름이 있으면 둘째 줄에 이메일(조직)이나 키 힌트를 늘 함께 보인다. 방식·Active 표시가 붙고, 쓸 수 없는 상태는 아래 한 줄이다.
// 비활성 줄은 [Use], … menu에 [Rename], OAuth 줄의 [Re-authenticate], 2개 이상이면 [Remove]가 있다.
// provider마다 [+ Add account or key]로 연결을 끊지 않고 계정·키를 추가할 수 있고, [Disconnect]는 확인 창을 거쳐 전체를 끊는다.
// 구독 로그인이 끝나면 위쪽 toast가 "Added / Updated"와 그 계정을 말한다.
export function ProviderList({ source }: ProviderListProps): ReactNode {
  // 다른 창이나 core가 이은·끊은 provider도 바로 보인다. 다시 읽다 실패해도 보이던 목록은 그대로다.
  const { loaded: connected, reload: reloadConnected } = useFollowedRead(
    async (core) => {
      const listed = await readRoute(core, providerList, {});
      return listed.ok
        ? { ok: true as const, value: listed.value.providers.map(providerOf) }
        : listed;
    },
    readsOf(providerList, {}),
    "",
  );
  const { available, retry: retryAvailable } = useAvailable();
  const [failed, setFailed] = useState<"disconnect" | "credential" | null>(
    null,
  );
  const [target, setTarget] = useState<ProviderDefinitionRow | null>(null);
  const [adding, setAdding] = useState<{
    providerId: string;
    definition: ProviderDefinitionRow;
    secondAccount: boolean;
  } | null>(null);
  const [reauth, setReauth] = useState<{
    providerId: string;
    credentialId: string;
    definition: ProviderDefinitionRow;
  } | null>(null);
  const [renaming, setRenaming] = useState<{
    providerId: string;
    credential: CredentialRow;
  } | null>(null);
  // 끝난 구독 로그인. 위쪽 toast가 계정과 함께 말한다.
  const [signedIn, setSignedIn] = useState<SignInDone | null>(null);
  const [leaving, setLeaving] = useState<ProviderRow | null>(null);
  const [removing, setRemoving] = useState<{
    providerId: string;
    credential: CredentialRow;
    name: string;
  } | null>(null);
  const [busyCredential, setBusyCredential] = useState<string | null>(null);
  const afterConnect = useAfterConnect();
  const manage = useManageModels();
  // custom provider를 붙인 뒤 읽은 model 목록의 결과. 이 화면을 떠날 때까지 그 줄 아래에 둔다.
  const [listed, setListed] = useState<Readonly<Record<string, ListedModels>>>(
    {},
  );

  async function disconnect(row: ProviderRow): Promise<void> {
    setLeaving(null);
    setFailed(null);
    setListed(({ [row.id]: _, ...rest }) => rest);
    const done = await source.disconnect(row.id);
    if (!done.ok) setFailed("disconnect");
  }

  async function activateCredential(
    providerId: string,
    credentialId: string,
  ): Promise<void> {
    if (busyCredential !== null) return;
    setBusyCredential(credentialId);
    setFailed(null);
    const done = await source.activateCredential(providerId, credentialId);
    setBusyCredential(null);
    if (!done.ok) setFailed("credential");
  }

  async function renameCredential(label: string): Promise<void> {
    if (renaming === null) return;
    const { providerId, credential } = renaming;
    setRenaming(null);
    setFailed(null);
    const next = label.trim() === "" ? null : label.trim();
    if (next === credential.label) return;
    const done = await source.renameCredential(providerId, credential.id, next);
    if (!done.ok) setFailed("credential");
  }

  const definitionOf = (row: ProviderRow): ProviderDefinitionRow => ({
    key: row.definition,
    name: row.name,
    hint: null,
    ways: waysOf(row.ways),
    signIn: row.signIn,
    custom: false,
  });

  function startAddCredential(row: ProviderRow): void {
    if (waysOf(row.ways).length === 0) return;
    setSignedIn(null);
    setAdding({
      providerId: row.id,
      definition: definitionOf(row),
      secondAccount: row.credentials.some((cred) => cred.way === "oauth"),
    });
  }

  return (
    <div className={styles.page}>
      {signedIn === null ? null : (
        <div
          className={settingsStyles.toastSlot}
          data-sign-in-result={signedIn.outcome}
        >
          <Toast
            title={signedInText(signedIn)}
            onClose={() => setSignedIn(null)}
          />
        </div>
      )}
      <h1 className={styles.title}>{t("settings.label.tab-providers")}</h1>
      <p className={styles.lead}>{t("settings.notice.provider-lead")}</p>
      <section>
        <h2 className={styles.sectionTitle}>
          {t("settings.heading.connected")}
        </h2>
        {connected.state === "failed" ? (
          <ErrorState
            target={t("settings.label.providers-target")}
            onRetry={reloadConnected}
          />
        ) : (
          <Loading
            loading={connected.state === "loading"}
            placeholder={<Skeleton lines={3} />}
          >
            {connected.state === "ready" && connected.value.length === 0 ? (
              <p className={styles.empty}>
                {t("settings.notice.none-connected")}
              </p>
            ) : (
              <ul className={styles.group}>
                {(connected.state === "ready" ? connected.value : []).map(
                  (row) => (
                    <ConnectedItem
                      key={row.id}
                      row={row}
                      listed={listed[row.id]}
                      manage={manage}
                      busyCredential={busyCredential}
                      onAddCredential={() => startAddCredential(row)}
                      onUseCredential={(credentialId) =>
                        void activateCredential(row.id, credentialId)
                      }
                      onRemoveCredential={(credential, name) => {
                        setFailed(null);
                        setRemoving({ providerId: row.id, credential, name });
                      }}
                      onRenameCredential={(credential) =>
                        setRenaming({ providerId: row.id, credential })
                      }
                      onReauthCredential={(credentialId) => {
                        setSignedIn(null);
                        setReauth({
                          providerId: row.id,
                          credentialId,
                          definition: definitionOf(row),
                        });
                      }}
                      onDisconnect={() => setLeaving(row)}
                    />
                  ),
                )}
              </ul>
            )}
          </Loading>
        )}
        {failed !== null ? (
          <p className={styles.notice} role="status" data-notice="failed">
            {t(
              failed === "disconnect"
                ? "agents.notice.providers-disconnect-failed"
                : "settings.error.credential-action-failed",
            )}
          </p>
        ) : null}
      </section>
      <section className={styles.section}>
        <h2 className={styles.sectionTitle}>
          {t("settings.heading.add-provider")}
        </h2>
        <AvailableList
          available={available}
          onRetry={retryAvailable}
          onChoose={setTarget}
        />
      </section>
      <ConnectDialog
        source={source}
        definition={adding?.definition ?? target}
        addingProviderId={adding?.providerId ?? null}
        secondAccount={adding?.secondAccount ?? false}
        onClose={() => {
          setAdding(null);
          setTarget(null);
        }}
        onConnected={(done) => {
          setSignedIn(done);
          if (adding !== null) return;
          afterConnect(
            connected.state === "ready"
              ? connected.value.map((row) => row.id)
              : [],
            (id, result) => setListed((now) => ({ ...now, [id]: result })),
          );
        }}
      />
      <ReauthDialog
        source={source}
        target={reauth}
        onClose={() => setReauth(null)}
        onDone={setSignedIn}
      />
      {renaming === null ? null : (
        <RenameDialog
          key={renaming.credential.id}
          label={renaming.credential.label}
          onClose={() => setRenaming(null)}
          onSave={(label) => void renameCredential(label)}
        />
      )}
      {removing === null ? null : (
        <RemoveAccountDialog
          key={removing.credential.id}
          name={removing.name}
          target={{
            kind: "provider_account",
            credential: removing.credential.id as Id<"crd">,
          }}
          remove={(cleanUp) =>
            source.removeCredential(
              removing.providerId,
              removing.credential.id,
              cleanUp,
            )
          }
          failureText={() => t("settings.error.credential-action-failed")}
          onClose={() => setRemoving(null)}
        />
      )}
      <Dialog
        open={leaving !== null}
        onOpenChange={(open) => {
          if (!open) setLeaving(null);
        }}
        title={t("agents.title.providers-disconnect", {
          name: leaving?.name ?? "",
        })}
        actions={
          <>
            <Button onClick={() => setLeaving(null)}>
              {t("settings.button.cancel")}
            </Button>
            <Button
              variant="danger"
              icon={actionIcons.disconnect}
              data-action="confirm-disconnect"
              onClick={() => leaving !== null && void disconnect(leaving)}
            >
              {t("settings.button.disconnect")}
            </Button>
          </>
        }
      >
        <p>
          {t("agents.notice.providers-disconnect-body", {
            name: leaving?.name ?? "",
          })}
        </p>
      </Dialog>
    </div>
  );
}

// 계정 [Remove] 확인 창이다(provider와 Coding agents 계정이 같이 쓴다). 영향(`impact.read`)을 보이고, 그 계정을 이름으로 가리키는 workflow가
// 있으면 지운 뒤 바로 agent에게 넘길지(`now`) 나중에 할지(`later`)를 고르게 한다. 지우지 못하면 까닭을 창 안에 보인다.
export function RemoveAccountDialog({
  name,
  target,
  remove,
  failureText,
  onClose,
}: {
  name: string;
  target: ImpactTarget;
  remove: (
    cleanUp: CleanUpMode,
  ) => Promise<
    | { ok: true; value: { handoffSession: string | null } | null }
    | { ok: false; code: string }
  >;
  failureText: (code: string) => string;
  onClose: () => void;
}): ReactNode {
  const { report, loading } = useImpact(target);
  const openHandoff = useOpenHandoffSession();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  async function confirm(cleanUp: CleanUpMode): Promise<void> {
    setBusy(true);
    setFailure(null);
    const done = await remove(cleanUp);
    if (done.ok) {
      onClose();
      openHandoff(done.value?.handoffSession);
      return;
    }
    setBusy(false);
    setFailure(failureText(done.code));
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
      title={t("settings.title.remove-account", { name })}
      actions={
        <CascadeDeleteActions
          report={report}
          loading={loading}
          busy={busy}
          confirmLabel={t("settings.button.remove")}
          confirmAction="confirm-remove-account"
          onCancel={onClose}
          onConfirm={(cleanUp) => void confirm(cleanUp)}
        />
      }
    >
      <div className={settingsStyles.dialogForm} data-remove-account="">
        <p>{t("settings.notice.remove-account")}</p>
        <CascadeImpactDetails report={report} loading={loading} />
        {failure === null ? null : (
          <p
            className={settingsStyles.notice}
            role="alert"
            data-remove-failure=""
          >
            {failure}
          </p>
        )}
      </div>
    </Dialog>
  );
}

function ConnectedItem({
  row,
  listed,
  manage,
  busyCredential,
  onAddCredential,
  onUseCredential,
  onRemoveCredential,
  onRenameCredential,
  onReauthCredential,
  onDisconnect,
}: {
  row: ProviderRow;
  listed: ListedModels | undefined;
  manage: ManageModelsApi | null;
  busyCredential: string | null;
  onAddCredential: () => void;
  onUseCredential: (credentialId: string) => void;
  onRemoveCredential: (credential: CredentialRow, name: string) => void;
  onRenameCredential: (credential: CredentialRow) => void;
  onReauthCredential: (credentialId: string) => void;
  onDisconnect: () => void;
}): ReactNode {
  const machine = useScopeMachineItem();
  const canAdd = waysOf(row.ways).length > 0;
  const canRemove = row.credentials.length > 1;
  return (
    <li className={styles.item} data-provider={row.id}>
      <div className={styles.header}>
        <span className={styles.identity}>
          <ProviderName name={row.name} />
        </span>
        <span className={styles.headerActions}>
          {canAdd ? (
            <RowAction
              icon={actionIcons.add}
              label={t("settings.button.add-credential")}
              data-action="add-credential"
              onClick={onAddCredential}
            />
          ) : null}
          <RowAction
            icon={actionIcons.disconnect}
            label={t("settings.button.disconnect")}
            data-action="disconnect"
            onClick={onDisconnect}
          />
        </span>
      </div>
      <ul className={styles.credentials} data-credentials="">
        {row.credentials.map((cred) => {
          const status = statusOf(cred);
          const way = credentialWayLabel(row, cred, machine?.name);
          const identity = credentialIdentity(cred);
          const title = cred.label ?? identity ?? credentialFallback(cred, way);
          const actions: MenuItem[] = [
            {
              id: "rename",
              label: t("settings.button.rename"),
              leading: <MenuIcon icon={actionIcons.edit} />,
              data: { "data-action": "rename-credential" },
            },
            ...(cred.way === "oauth"
              ? [
                  {
                    id: "reauth",
                    label: t("settings.button.reauthenticate"),
                    leading: <MenuIcon icon={actionIcons.refresh} />,
                    data: { "data-action": "reauth-credential" },
                  } satisfies MenuItem,
                ]
              : []),
            ...(canRemove
              ? [
                  {
                    id: "remove",
                    label: t("settings.button.remove"),
                    leading: <MenuIcon icon={actionIcons.remove} />,
                    data: { "data-action": "remove-credential" },
                    disabled: busyCredential !== null,
                    separatorBefore: true,
                  } satisfies MenuItem,
                ]
              : []),
          ];
          return (
            <li
              key={cred.id}
              className={styles.credentialRow}
              data-credential={cred.id}
              data-active={cred.active ? "true" : "false"}
            >
              <span className={styles.credentialInfo}>
                <span className={styles.credentialName}>
                  <span
                    className={styles.credentialTitle}
                    data-credential-title=""
                  >
                    {title}
                  </span>
                  <span className={styles.badge} data-login-methods="">
                    {way}
                  </span>
                  {cred.active ? (
                    <span
                      className={styles.activeBadge}
                      data-credential-active=""
                    >
                      {t("settings.label.active")}
                    </span>
                  ) : null}
                </span>
                {cred.label === null || identity === null ? null : (
                  <span
                    className={styles.credentialDetail}
                    data-credential-detail=""
                  >
                    {identity}
                  </span>
                )}
              </span>
              <span className={styles.credentialActions}>
                {!cred.active ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={actionIcons.confirm}
                    disabled={busyCredential !== null}
                    data-action="use-credential"
                    onClick={() => onUseCredential(cred.id)}
                  >
                    {t("settings.button.use")}
                  </Button>
                ) : null}
                <RowMenu
                  label={t("settings.label.credential-actions")}
                  items={actions}
                  data-action="credential-menu"
                  onSelect={(id) => {
                    if (id === "rename") onRenameCredential(cred);
                    if (id === "reauth") onReauthCredential(cred.id);
                    if (id === "remove") onRemoveCredential(cred, title);
                  }}
                />
              </span>
              {status === null ? null : (
                <p className={styles.status} data-status={status.kind}>
                  {status.text}
                </p>
              )}
            </li>
          );
        })}
      </ul>
      {listed === undefined ? null : (
        <div
          className={styles.result}
          data-models-result={listed.count > 0 ? "found" : "empty"}
        >
          <p className={styles.resultText}>
            {listed.count > 0
              ? t("conversation.notice.models-found", {
                  count: listed.count,
                  provider: listed.name,
                })
              : t("conversation.notice.models-not-listed", {
                  provider: listed.name,
                })}
          </p>
          {manage === null ? null : (
            <Button
              size="sm"
              icon={listed.count > 0 ? undefined : actionIcons.add}
              trailingIcon={listed.count > 0 ? actionIcons.open : undefined}
              data-action={listed.count > 0 ? "manage-models" : "add-model"}
              onClick={() =>
                manage.open(
                  listed.count > 0
                    ? { first: row.id }
                    : {
                        first: row.id,
                        addModel: {
                          provider: row.id,
                          lead: t("conversation.notice.models-not-listed", {
                            provider: listed.name,
                          }),
                        },
                      },
                )
              }
            >
              {listed.count > 0
                ? t("conversation.button.manage-models")
                : t("conversation.button.add-model")}
            </Button>
          )}
        </div>
      )}
    </li>
  );
}

/** credential의 인증 방식 이름. OAuth는 제품명(예: Claude OAuth, ChatGPT OAuth)을 함께 보인다. */
function credentialWayLabel(
  row: ProviderRow,
  cred: CredentialRow,
  machine: string | undefined,
): string {
  if (cred.way === "oauth") {
    return row.signIn !== null
      ? t("settings.label.login-oauth", { product: row.signIn.product })
      : t("settings.label.login-signed-in");
  }
  return wayLabel(cred.way, machine);
}

/** credential을 가리키는 값: OAuth는 이메일(조직), API key는 마스킹 힌트. 없으면 null이다. */
function credentialIdentity(cred: CredentialRow): string | null {
  if (cred.way === "oauth") return accountText(cred.account);
  return cred.way === "api_key" ? cred.keyHint : null;
}

/** 이름도 가리킬 값도 없는 줄의 제목. */
function credentialFallback(cred: CredentialRow, way: string): string {
  if (cred.way === "oauth") return t("settings.label.oauth-account");
  return cred.way === "api_key" ? t("settings.label.way-api-key") : way;
}

function signedInText(done: SignInDone): string {
  const account = accountText(done.account);
  if (account === null) {
    return t(
      done.outcome === "added"
        ? "settings.notice.account-added-unknown"
        : "settings.notice.account-updated-unknown",
    );
  }
  return t(
    done.outcome === "added"
      ? "settings.notice.account-added"
      : "settings.notice.account-updated",
    { account },
  );
}

/**
 * 쓸 수 없을 때만 그 상태와 다음 행동 한 줄을 말한다. 사용량 대기는 풀리는 때를, 요금제 제한은 요금제를
 * 확인하라고, 회수·거절된 로그인은 그 줄을 다시 로그인하라고 한다(key는 지우고 다시 더한다).
 */
function statusOf(
  cred: Pick<CredentialRow, "state" | "reason" | "until" | "way">,
): { kind: string; text: string } | null {
  if (cred.state === "available") return null;
  if (cred.state === "usage_wait") {
    return {
      kind: "usage-limit",
      text:
        cred.until === null
          ? t("settings.status.usage-limit")
          : t("settings.status.usage-limit-until", {
              until: formatDate(new Date(cred.until), LOPHN_LOCALE, {
                month: "short",
                day: "numeric",
                hour: "numeric",
                minute: "2-digit",
              }),
            }),
    };
  }
  if (cred.reason === "plan_access") {
    return { kind: "plan-access", text: t("settings.status.plan-access") };
  }
  if (cred.way !== "oauth") {
    return { kind: "rejected", text: t("settings.status.key-rejected") };
  }
  return cred.state === "revoked"
    ? { kind: "revoked", text: t("settings.status.sign-in-revoked") }
    : { kind: "rejected", text: t("settings.status.sign-in-rejected") };
}

/** 이름 바꾸기. 비우고 저장하면 이름을 지운다. */
function RenameDialog({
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
      title={t("settings.title.rename-credential")}
      actions={
        <>
          <Button onClick={onClose}>{t("settings.button.cancel")}</Button>
          <Button
            variant="primary"
            icon={actionIcons.save}
            data-action="save-credential-label"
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
          maxLength={CREDENTIAL_LABEL_MAX}
          autoComplete="off"
          autoFocus
          data-credential-label=""
          onChange={(event) => setValue(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") onSave(value);
          }}
        />
      </Field>
    </Dialog>
  );
}
