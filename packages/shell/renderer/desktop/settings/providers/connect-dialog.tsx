import { type ReactNode, useEffect, useRef, useState } from "react";
import { Button } from "@lophn/ui/primitives";
import { Checkbox, Field, Input, Select } from "@lophn/ui/input";
import { Dialog } from "@lophn/ui/overlay";
import { t } from "@lophn/i18n";
import { actionIcons } from "../../../icons/mod.ts";

import {
  CUSTOM_ID_SHAPE,
  customBaseUrl,
  customNeedsKey,
} from "../../../../../protocol/lophn-agent/custom-provider.ts";
import { ProtectedKeyNote } from "../../../workspace/agents/editor/parts.tsx";
import { useOptionalEventClient } from "../../connection/events/hooks.tsx";
import { useScopeMachineItem } from "../../machines/context.tsx";
import { waysOf } from "../model.ts";
import type {
  ConnectOutcome,
  SignInAccount,
  SignInFailure,
  SignInProgress,
  SignInStarted,
} from "../sign-in.ts";
import { SignInWait } from "../sign-in-wait.tsx";
import { ProviderName } from "./provider-name.tsx";
import {
  type AuthWay,
  CUSTOM_PROTOCOLS,
  type CustomProtocol,
  type CustomProviderInput,
  type ProviderDefinitionRow,
  type ProviderSettingsSource,
  type SignInDone,
  type WindowOutcome,
} from "./settings-source.ts";
import styles from "./connect-dialog.module.css";

interface ConnectDialogProps {
  source: ProviderSettingsSource;
  /** 연결할 정의. null이면 닫혀 있다. */
  definition: ProviderDefinitionRow | null;
  /** 이미 연결된 provider에 credential을 추가할 때 그 provider id. */
  addingProviderId?: string | null;
  /** 그 provider에 구독 계정이 이미 있다. 로그인을 기다리는 동안 계정이 어디에 남는지 한 줄을 보인다. */
  secondAccount?: boolean;
  onClose: () => void;
  /**
   * 연결을 시작했거나 Custom provider를 등록한 뒤 부른다. 목록이 다시 읽는다. 구독 로그인이 끝났으면 확정된 계정이 온다
   * (key는 보호 창이 끝내므로 null이다).
   */
  onConnected: (done: SignInDone | null) => void;
}

// Connect dialog. 내장 정의는 "Connect <이름>" 제목 아래 그 정의가 지원하는 로그인 방법을 고르게 하고(model
// 단계는 없다), 구독 로그인을 고르면 browser에서 마칠 때까지 기다림을 보인다(device code면 그 code를 크게).
// 이미 연결된 provider에 더할 때는 방법 위에 이름(Label)과 "Use now"를 둔다: 둘째 이후 계정은 기본으로 지금 쓰는 계정을 바꾸지 않는다.
// 기다림에는 늘 [Copy sign-in link]와 돌아온 주소 붙여 넣기가 있다: 다른 계정은 다른 browser 프로필에서 열어야 한다.
// custom 정의는 "Custom provider" 제목의 form(Provider ID, Display name, API, Base URL)과
// [Cancel] [Connect]를 보인다. API key 값은 이 form이 받지 않는다: 웹 주소는 보호 창이 key를 받아 core가 잇고, 이 컴퓨터의
// 주소는 key 없이 바로 연결한다. 인증 없음은 고르는 방법이 아니다.
// 다른 기계의 범위에서는 device code 로그인만 단추다. 그 기계의 browser로 돌아와야 하는 로그인은 그 자리에 까닭 한 줄을 둔다.
export function ConnectDialog(props: ConnectDialogProps): ReactNode {
  // 정의나 추가 대상이 바뀌면 입력과 오류를 새로 시작하도록 key를 둔다.
  return props.definition === null ? null : (
    <OpenDialog
      key={`${props.addingProviderId ?? "new"}:${props.definition.key}`}
      {...props}
      definition={props.definition}
    />
  );
}

type Props = ConnectDialogProps & { definition: ProviderDefinitionRow };

function OpenDialog(props: Props): ReactNode {
  return props.definition.custom ? (
    <CustomDialog {...props} />
  ) : (
    <MethodDialog {...props} />
  );
}

/** 고르기 화면 아래에 보일 실패 한 줄. */
function failureText(failed: SignInFailure): string {
  const account = accountText(failed.account ?? null, " · ");
  if (failed.reason === "duplicate_account") {
    return account === null
      ? t("settings.error.sign-in-duplicate-unknown")
      : t("settings.error.sign-in-duplicate", { account });
  }
  if (failed.reason === "account_mismatch") {
    return t("settings.error.sign-in-mismatch");
  }
  // 구독 로그인의 거절과 기한 지남은 따로 알린다.
  if (failed.code === "forbidden") return t("settings.error.sign-in-refused");
  if (failed.code === "not_found") return t("settings.error.sign-in-expired");
  return t("settings.error.connect-failed");
}

/** 계정을 한 줄로: 이메일과 조직. 둘 다 모르면 null이다. */
export function accountText(
  account: SignInAccount | null,
  separator: " · " | "paren" = "paren",
): string | null {
  if (account === null) return null;
  const { email, organizationName } = account;
  if (email === null) return organizationName;
  if (organizationName === null) return email;
  return separator === "paren"
    ? `${email} (${organizationName})`
    : `${email}${separator}${organizationName}`;
}

/** 구독 로그인 하나를 돌리고 기다림 화면이 보일 것을 쥔다. 창이 닫히면 기다리던 로그인을 그만둔다. */
function useSignIn(): {
  waiting: SignInStarted | undefined;
  /** 돌린다. 창이 닫혀 그만둔 것이면 null이다. */
  run(
    start: (progress: SignInProgress) => Promise<ConnectOutcome>,
  ): Promise<ConnectOutcome | null>;
  stop(): void;
} {
  const [waiting, setWaiting] = useState<SignInStarted>();
  const signIn = useRef<AbortController | null>(null);
  // core가 기다리는 로그인의 상태를 따라갈 event 연결이다.
  const events = useOptionalEventClient();
  useEffect(() => () => signIn.current?.abort(), []);
  return {
    waiting,
    async run(start) {
      const stop = new AbortController();
      signIn.current = stop;
      const done = await start({
        signal: stop.signal,
        started: setWaiting,
        events,
      });
      signIn.current = null;
      if (stop.signal.aborted) return null;
      setWaiting(undefined);
      return done;
    },
    stop() {
      signIn.current?.abort();
    },
  };
}

function MethodDialog({
  source,
  definition,
  addingProviderId,
  secondAccount = false,
  onClose,
  onConnected,
}: Props): ReactNode {
  const [failed, setFailed] = useState<SignInFailure | null>(null);
  const [busy, setBusy] = useState(false);
  const [label, setLabel] = useState("");
  const [activate, setActivate] = useState(false);
  const signIn = useSignIn();
  const adding = addingProviderId != null;

  async function choose(way: Exclude<AuthWay, "none">): Promise<void> {
    if (busy) return;
    setBusy(true);
    setFailed(null);
    const options = {
      label: label.trim() === "" ? null : label.trim(),
      activate,
    };
    const started = await signIn.run((progress) => {
      const follow = way === "oauth" ? progress : undefined;
      return addingProviderId != null
        ? source.addCredential(addingProviderId, way, options, follow)
        : source.connect(definition.key, way, follow);
    });
    if (started === null) return;
    setBusy(false);
    if (!started.ok) {
      if (started.code !== "cancelled") setFailed(started);
      return;
    }
    onConnected(started.value);
    onClose();
  }

  function close(): void {
    signIn.stop();
    onClose();
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
      title={t(
        adding
          ? "settings.title.add-credential"
          : "settings.title.connect-provider",
        { name: definition.name },
      )}
      actions={<Button onClick={close}>{t("settings.button.cancel")}</Button>}
    >
      {signIn.waiting === undefined ? (
        <MethodsBody
          definition={definition}
          busy={busy}
          failed={failed === null ? null : failureText(failed)}
          onChoose={(way) => void choose(way)}
          naming={
            adding
              ? {
                  label,
                  activate,
                  onLabel: setLabel,
                  onActivate: setActivate,
                }
              : undefined
          }
        />
      ) : (
        <WaitingBody
          definition={definition}
          waiting={signIn.waiting}
          secondAccount={secondAccount}
        />
      )}
    </Dialog>
  );
}

interface ReauthDialogProps {
  source: ProviderSettingsSource;
  /** 다시 로그인할 계정. null이면 닫혀 있다. */
  target: {
    readonly providerId: string;
    readonly credentialId: string;
    readonly definition: ProviderDefinitionRow;
  } | null;
  onClose: () => void;
  onDone: (done: SignInDone | null) => void;
}

// 계정 하나의 다시 로그인. 방법을 고르지 않고 바로 browser를 열어 기다린다. 다른 계정으로 로그인하면 옛 로그인을 그대로 두고
// 그 까닭과 [Try again]을 보인다.
export function ReauthDialog(props: ReauthDialogProps): ReactNode {
  return props.target === null ? null : (
    <OpenReauthDialog
      key={props.target.credentialId}
      {...props}
      target={props.target}
    />
  );
}

function OpenReauthDialog({
  source,
  target,
  onClose,
  onDone,
}: ReauthDialogProps & {
  target: NonNullable<ReauthDialogProps["target"]>;
}): ReactNode {
  const [failed, setFailed] = useState<SignInFailure | null>(null);
  const [busy, setBusy] = useState(false);
  const signIn = useSignIn();
  const { definition } = target;

  async function start(): Promise<void> {
    setBusy(true);
    setFailed(null);
    const done = await signIn.run((progress) =>
      source.reauthenticateCredential(
        target.providerId,
        target.credentialId,
        progress,
      ),
    );
    if (done === null) return;
    setBusy(false);
    if (!done.ok) {
      if (done.code === "cancelled") onClose();
      else setFailed(done);
      return;
    }
    onDone(done.value);
    onClose();
  }
  // 열리면 바로 시작한다. key가 계정이라 계정마다 한 번이다.
  const begun = useRef(false);
  useEffect(() => {
    if (begun.current) return;
    begun.current = true;
    void start();
  });

  function close(): void {
    signIn.stop();
    onClose();
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
      title={t("settings.title.reauthenticate", { name: definition.name })}
      actions={
        <>
          <Button onClick={close}>{t("settings.button.cancel")}</Button>
          {failed === null ? null : (
            <Button
              variant="primary"
              icon={actionIcons.retry}
              disabled={busy}
              data-action="retry-sign-in"
              onClick={() => void start()}
            >
              {t("settings.button.try-again")}
            </Button>
          )}
        </>
      }
    >
      {signIn.waiting !== undefined ? (
        <WaitingBody definition={definition} waiting={signIn.waiting} />
      ) : (
        <div className={styles.stack}>
          <ProviderName name={definition.name} />
          {failed === null ? (
            <p className={styles.lead} role="status">
              {t("settings.status.sign-in-starting")}
            </p>
          ) : (
            <p className={styles.notice} role="status" data-notice="failed">
              {failureText(failed)}
            </p>
          )}
        </div>
      )}
    </Dialog>
  );
}

/** 구독 로그인을 기다리는 동안 보이는 본문. */
function WaitingBody({
  definition,
  waiting,
  secondAccount = false,
}: {
  definition: ProviderDefinitionRow;
  waiting: SignInStarted;
  secondAccount?: boolean;
}): ReactNode {
  const product = definition.signIn?.product ?? definition.name;
  const handoff = waiting.handoff ?? null;
  const submit = handoff?.submitCallback ?? waiting.submitCallback ?? null;
  return (
    <div className={styles.stack}>
      <ProviderName name={definition.name} />
      <SignInWait
        lead={
          waiting.userCode !== null
            ? t("settings.notice.sign-in-code")
            : handoff === null
              ? t("settings.notice.sign-in-browser", { product })
              : t(
                  handoff.autoListening
                    ? "settings.notice.sign-in-handoff-auto"
                    : "settings.notice.sign-in-handoff-paste",
                  { product },
                )
        }
        userCode={waiting.userCode}
        url={waiting.url ?? null}
        secondAccount={secondAccount}
        paste={
          submit === null
            ? null
            : {
                label: t("settings.label.sign-in-callback-url"),
                placeholder: t("settings.label.sign-in-callback-placeholder"),
                // 다른 컴퓨터의 로그인은 붙여 넣기가 주된 길이라 펴 둔다.
                toggle:
                  handoff === null
                    ? t("settings.label.sign-in-paste-toggle")
                    : undefined,
                invalid: t("settings.error.sign-in-callback-invalid"),
                submit,
              }
        }
      />
    </div>
  );
}

/** 로그인 방법 고르기. 연결 창과 gallery의 정적 창이 같이 쓴다. */
function MethodsBody({
  definition,
  busy = false,
  failed = null,
  onChoose = () => {},
  naming,
}: {
  definition: ProviderDefinitionRow;
  busy?: boolean;
  /** 실패 한 줄. */
  failed?: string | null;
  onChoose?: (way: Exclude<AuthWay, "none">) => void;
  /** 이미 연결된 provider에 더할 때만: 이름과 "Use now". */
  naming?: {
    label: string;
    activate: boolean;
    onLabel: (label: string) => void;
    onActivate: (activate: boolean) => void;
  };
}): ReactNode {
  return (
    <div className={styles.stack}>
      <ProviderName name={definition.name} />
      {naming === undefined ? null : (
        <>
          <Field
            label={t("settings.label.credential-label")}
            help={t("settings.notice.credential-label-help")}
          >
            <Input
              value={naming.label}
              maxLength={CREDENTIAL_LABEL_MAX}
              autoComplete="off"
              disabled={busy}
              data-credential-label=""
              onChange={(event) => naming.onLabel(event.currentTarget.value)}
            />
          </Field>
          <Checkbox
            label={t("settings.label.use-now")}
            checked={naming.activate}
            disabled={busy}
            onCheckedChange={naming.onActivate}
          />
        </>
      )}
      <p className={styles.lead}>
        {t("settings.label.sign-in-how", { name: definition.name })}
      </p>
      <ul className={styles.methods}>
        {waysOf(definition.ways).map((way) => (
          <li key={way}>
            <MethodButton
              definition={definition}
              way={way}
              busy={busy}
              onChoose={() => onChoose(way)}
            />
          </li>
        ))}
      </ul>
      {failed === null ? null : (
        <p className={styles.notice} role="status" data-notice="failed">
          {failed}
        </p>
      )}
    </div>
  );
}

function MethodButton({
  definition,
  way,
  busy,
  onChoose,
}: {
  definition: ProviderDefinitionRow;
  way: Exclude<AuthWay, "none">;
  busy: boolean;
  onChoose: () => void;
}): ReactNode {
  return (
    <button
      type="button"
      className={styles.method}
      data-method={way}
      disabled={busy}
      onClick={onChoose}
    >
      <span data-method-name="">{methodName(definition, way)}</span>
      <span className={styles.methodHint} data-method-hint="">
        {methodHint(way)}
      </span>
    </button>
  );
}

function methodName(
  definition: ProviderDefinitionRow,
  way: Exclude<AuthWay, "none">,
): string {
  switch (way) {
    case "oauth":
      return t("settings.label.method-sign-in", {
        product: definition.signIn?.product ?? definition.name,
      });
    case "api_key":
      return t("settings.label.way-api-key");
  }
}

function methodHint(way: Exclude<AuthWay, "none">): string {
  switch (way) {
    case "oauth":
      return t("settings.label.method-opens-browser");
    case "api_key":
      return t("agents.label.providers-key-hint");
  }
}

/** credential 이름의 길이 한도(protocol의 credentialLabelSchema). */
export const CREDENTIAL_LABEL_MAX = 64;

const baseUrlOk = (value: string): boolean => customBaseUrl(value) !== null;
const needsKey = (value: string): boolean => customNeedsKey(value.trim());

/** Custom provider form의 값. API key는 여기 없다. */
interface CustomFields {
  readonly id: string;
  readonly name: string;
  readonly protocol: CustomProtocol;
  readonly baseUrl: string;
}

/** Custom provider form. 연결 창과 gallery의 정적 창이 같이 쓴다. 오류는 사람이 그 칸에 무언가 쓴 뒤에만 보인다. */
function CustomProviderBody({
  fields,
  failed = false,
  onChange = () => {},
}: {
  fields: CustomFields;
  failed?: boolean;
  onChange?: (fields: CustomFields) => void;
}): ReactNode {
  const idOk = CUSTOM_ID_SHAPE.test(fields.id);
  const urlOk = baseUrlOk(fields.baseUrl);
  // http는 core가 있는 기계 자신의 주소만 된다. 다른 기계의 범위에서는 그 기계다.
  const machine = useScopeMachineItem();
  return (
    <div className={styles.form}>
      <p className={styles.formLead}>{t("settings.notice.custom-lead")}</p>
      <Field
        label={t("settings.label.custom-id")}
        help={t("settings.notice.custom-id-help")}
        error={
          fields.id !== "" && !idOk ? t("settings.error.custom-id") : undefined
        }
      >
        <Input
          value={fields.id}
          data-custom-field="id"
          autoComplete="off"
          onChange={(event) =>
            onChange({ ...fields, id: event.currentTarget.value })
          }
        />
      </Field>
      <Field
        label={t("settings.label.custom-name")}
        error={
          fields.name !== "" && fields.name.trim() === ""
            ? t("settings.error.custom-name")
            : undefined
        }
      >
        <Input
          value={fields.name}
          data-custom-field="name"
          autoComplete="off"
          onChange={(event) =>
            onChange({ ...fields, name: event.currentTarget.value })
          }
        />
      </Field>
      <Field label={t("settings.label.custom-api")}>
        <Select
          value={fields.protocol}
          onValueChange={(value) =>
            onChange({ ...fields, protocol: value as CustomProtocol })
          }
          options={CUSTOM_PROTOCOLS.map((protocol) => ({
            value: protocol,
            label: t(`settings.label.api-${protocol}`),
          }))}
        />
      </Field>
      <Field
        label={t("settings.label.custom-url")}
        help={t("settings.notice.custom-url-help")}
        error={
          fields.baseUrl !== "" && !urlOk
            ? machine === null
              ? t("settings.error.custom-url")
              : t("machines.error.custom-url", { name: machine.name })
            : undefined
        }
      >
        <Input
          value={fields.baseUrl}
          data-custom-field="url"
          autoComplete="off"
          onChange={(event) =>
            onChange({ ...fields, baseUrl: event.currentTarget.value })
          }
        />
      </Field>
      {needsKey(fields.baseUrl) ? (
        <ProtectedKeyNote
          title={t("agents.label.providers-custom-key-title")}
          text={t("agents.notice.providers-custom-key")}
        />
      ) : null}
      {failed ? (
        <p className={styles.notice} role="status" data-notice="connect-failed">
          {t("settings.error.connect-failed")}
        </p>
      ) : null}
    </div>
  );
}

function CustomDialog({ source, onClose, onConnected }: Props): ReactNode {
  const [fields, setFields] = useState<CustomFields>({
    id: "",
    name: "",
    protocol: "openai-chat-completions",
    baseUrl: "",
  });
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  const valid =
    CUSTOM_ID_SHAPE.test(fields.id) &&
    fields.name.trim() !== "" &&
    baseUrlOk(fields.baseUrl);

  async function connect(): Promise<void> {
    if (!valid || busy) return;
    setBusy(true);
    setFailed(false);
    const input: CustomProviderInput = {
      id: fields.id,
      name: fields.name.trim(),
      baseUrl: fields.baseUrl.trim(),
      protocol: fields.protocol,
      // 웹 주소는 key 없이 연결할 수 없다. key는 연결한 뒤 보호 창이 받는다.
      withKey: needsKey(fields.baseUrl),
    };
    const registered: WindowOutcome = await source.registerCustom(input);
    setBusy(false);
    if (!registered.ok) {
      setFailed(true);
      return;
    }
    onConnected(null);
    onClose();
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={t("settings.title.custom-provider")}
      width="wide"
      actions={
        <>
          <Button onClick={onClose}>{t("settings.button.cancel")}</Button>
          <Button
            variant="primary"
            icon={actionIcons.connect}
            disabled={!valid || busy}
            onClick={() => void connect()}
          >
            {t("settings.button.connect")}
          </Button>
        </>
      }
    >
      <CustomProviderBody
        fields={fields}
        failed={failed}
        onChange={setFields}
      />
    </Dialog>
  );
}
