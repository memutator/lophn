// Settings › Providers의 가짜 통로. core를 부르지 않고 부른 것을 모두 기록한다. provider 하나에는 연결 하나다.
// 목록은 가짜 core의 `providers/list`·`providers/definitions` 답이라 끊으면 그 정의가 Add a provider 목록으로 돌아간다.
// secret 값은 이 통로에 없다.
import {
  providerDefinitions,
  providerList,
} from "../../../../../../protocol/lophn-agent/providers.ts";
import type {
  ProviderDefinition,
  ProviderRecord,
} from "../../../../../../protocol/lophn-agent/provider-values.ts";
import { fakeAnswer } from "../../../connection/events/fake-source.ts";
import { type FakeCore, fakeCore } from "../../testdata/fake-core.ts";
import type {
  AddCredentialOptions,
  ConnectOutcome,
  CustomProviderInput,
  ProviderRow,
  ProviderSettingsSource,
  SignInProgress,
  SourceResult,
} from "../settings-source.ts";
import type { AuthWay } from "../../source.ts";

const ANTHROPIC = "pvd_01h455vb4pex5v6nkc6gd5fd11";
export const OPENAI = "pvd_01h455vb4pex5v6nkc6gd5fd12";
const XAI = "pvd_01h455vb4pex5v6nkc6gd5fd13";

function connection(
  id: string,
  name: string,
  definition: string,
  way: AuthWay,
): ProviderRow {
  const credId = `crd_${id.replace(/^pvd_/, "")}`;
  return {
    id,
    name,
    definition,
    way,
    state: "available",
    reason: null,
    ways:
      definition === "openai" || definition === "xai"
        ? ["oauth", "api_key"]
        : [way],
    signIn:
      definition === "openai"
        ? { product: "ChatGPT", deviceCode: false }
        : definition === "xai"
          ? { product: "SuperGrok", deviceCode: true }
          : null,
    credentials: [
      {
        id: credId,
        way,
        active: true,
        state: "available",
        reason: null,
        until: null,
        label: null,
        keyHint: way === "api_key" ? "sk-…1234" : null,
        account:
          way === "oauth"
            ? {
                email: "user@example.com",
                organizationName: null,
                projectId: null,
              }
            : null,
      },
    ],
    revision: 1,
  };
}

/** OpenAI의 둘째 계정: 이름을 붙인 회사 계정이고 지금 쓰는 계정이 아니다. */
export const OPENAI_WORK_CREDENTIAL = "crd_01h455vb4pex5v6nkc6gd5fd1w";

function withWorkAccount(row: ProviderRow): ProviderRow {
  return {
    ...row,
    credentials: [
      ...row.credentials,
      {
        id: OPENAI_WORK_CREDENTIAL,
        way: "oauth",
        active: false,
        state: "usage_wait",
        reason: "quota",
        until: "2026-11-30T09:00:00.000Z",
        label: "Work",
        keyHint: null,
        account: {
          email: "user@acme.example",
          organizationName: "Acme",
          projectId: null,
        },
      },
    ],
  };
}

/** OpenAI: ChatGPT 로그인 둘(개인, 이름 붙인 회사 계정). Anthropic과 xAI: API key. */
const CONNECTED: readonly ProviderRow[] = [
  connection(ANTHROPIC, "Anthropic", "anthropic", "api_key"),
  withWorkAccount(connection(OPENAI, "OpenAI", "openai", "oauth")),
  connection(XAI, "xAI", "xai", "api_key"),
];

/** 화면 확인용 내장 정의. OpenAI와 xAI는 구독 로그인도 된다. Custom provider 줄은 화면이 덧붙인다. */
const DEFINITIONS: readonly ProviderDefinition[] = [
  definition("anthropic", "Anthropic", ["api_key"], null),
  definition("openai", "OpenAI", ["oauth", "api_key"], "chatgpt"),
  definition("xai", "xAI", ["oauth", "api_key"], "supergrok"),
  definition("google", "Google", ["api_key"], null),
  definition("openrouter", "OpenRouter", ["api_key"], null),
];

function definition(
  key: string,
  name: string,
  ways: readonly AuthWay[],
  product: string | null,
): ProviderDefinition {
  return {
    key,
    display_name: name,
    protocols: ["openai-chat"],
    auth_kinds: ways,
    models_endpoint: null,
    oauth: product === null ? null : { product },
    revision: "1",
  } as never;
}

type ProviderCall =
  | readonly ["disconnect", string]
  | readonly ["connect", string, Exclude<AuthWay, "none">]
  | readonly [
      "add-credential",
      string,
      Exclude<AuthWay, "none">,
      AddCredentialOptions,
    ]
  | readonly ["reauth-credential", string, string]
  | readonly ["rename-credential", string, string, string | null]
  | readonly ["activate-credential", string, string]
  | readonly ["remove-credential", string, string]
  | readonly ["custom", CustomProviderInput];

/** gallery와 mock이 고르는 연결 상태. "none"은 하나도 연결하지 않았고 "some"은 Anthropic만 연결했다. 기본은 셋이 연결된 모양이다. */
type Preset = "none" | "some";

const PRESETS: Record<Preset, readonly ProviderRow[]> = {
  none: [],
  some: [CONNECTED[0]!],
};

interface FakeProvidersOptions {
  preset?: Preset;
  connected?: readonly ProviderRow[];
  /** 구독 로그인을 고르면 이 code로 기다림을 보이고 그만둘 때까지 끝나지 않는다(gallery가 기다림 화면을 고정한다). */
  signInWaits?: { userCode: string | null };
  /** registerCustom이 만드는 provider의 id. agents fake가 같은 id의 custom provider를 알게 해, 연결 뒤 목록 읽기를 gallery가 보인다. */
  customId?: string;
  /** 이 이름의 호출은 이 code로 실패한다. */
  failing?: Partial<Record<"disconnect" | "connect" | "custom", string>>;
  /** 목록 답을 둘 가짜 core. 없으면 새로 만든다. */
  core?: FakeCore;
}

/** 화면의 줄을 `providers/list`의 provider로 되돌린다. 화면이 읽는 칸만 채운다. */
function recordOf(row: ProviderRow): ProviderRecord {
  const credentials = row.credentials.map((cred) => ({
    id: cred.id,
    active: cred.active,
    kind: cred.way,
    state: cred.state,
    unavailable_reason: cred.reason,
    until: cred.until,
    label: cred.label,
    key_hint: cred.keyHint,
    account:
      cred.account === null
        ? null
        : {
            id: null,
            email: cred.account.email,
            organization_id: null,
            organization_name: cred.account.organizationName,
            project_id: cred.account.projectId,
          },
  }));
  const active = credentials.find((c) => c.active) ?? credentials[0];
  return {
    id: row.id,
    name: row.name,
    endpoint: "https://api.example.com/v1",
    revision: row.revision,
    definition: {
      key: row.definition,
      auth_kinds: [...row.ways],
      oauth:
        row.signIn === null
          ? null
          : {
              product:
                row.definition === "openai"
                  ? "chatgpt"
                  : row.definition === "xai"
                    ? "supergrok"
                    : "claude",
            },
    },
    credential: active,
    credentials,
  } as never;
}

export function fakeProviders(options: FakeProvidersOptions = {}) {
  const core = options.core ?? fakeCore();
  let connected = [
    ...(options.connected ??
      (options.preset === undefined ? CONNECTED : PRESETS[options.preset])),
  ];
  let created = 0;
  const calls: ProviderCall[] = [];
  const failing = options.failing ?? {};
  const ok = <T>(value: T): SourceResult<T> => ({ ok: true, value });
  const fail = (name: keyof typeof failing): SourceResult<never> | null =>
    failing[name] === undefined ? null : { ok: false, code: failing[name]! };
  core.answers.push(
    fakeAnswer(providerList, () => ({
      as_of_seq: "0",
      next_cursor: null,
      providers: connected.map(recordOf),
    })),
    fakeAnswer(providerDefinitions, { definitions: [...DEFINITIONS] }),
  );
  const add = (row: ProviderRow) => {
    connected = [...connected, row];
    core.changed("providers", "models");
  };
  /** 기다림을 고정한다: 주소와 붙여 넣기 칸을 보이고 그만둘 때까지 끝나지 않는다. */
  const wait = (
    waits: { userCode: string | null },
    progress: SignInProgress,
  ): Promise<ConnectOutcome> => {
    progress.started({
      ...waits,
      url: "https://auth.example.com/authorize?state=fake",
      submitCallback:
        waits.userCode === null
          ? () => Promise.resolve({ ok: false, code: "invalid_input" })
          : null,
    });
    return new Promise((resolve) =>
      progress.signal.addEventListener(
        "abort",
        () => resolve({ ok: false, code: "cancelled" }),
        { once: true },
      ),
    );
  };

  const source: ProviderSettingsSource = {
    connected() {
      return Promise.resolve(ok([...connected]));
    },
    disconnect(id) {
      calls.push(["disconnect", id]);
      const failed = fail("disconnect");
      if (failed) return Promise.resolve(failed);
      connected = connected.filter((row) => row.id !== id);
      core.changed("providers", "models");
      return Promise.resolve(ok(null));
    },
    connect(key, way, progress) {
      calls.push(["connect", key, way]);
      const waits = options.signInWaits;
      if (way === "oauth" && waits !== undefined && progress !== undefined) {
        return wait(waits, progress);
      }
      const failed = fail("connect");
      if (failed) return Promise.resolve(failed);
      // 연결이 되면 그 정의는 연결된 목록으로 옮겨 간다(host가 새 provider를 찾는다).
      const chosen = DEFINITIONS.find((item) => item.key === key);
      if (
        chosen !== undefined &&
        !connected.some((row) => row.definition === key)
      ) {
        add(connection(`pvd_fake_${++created}`, chosen.display_name, key, way));
      }
      return Promise.resolve(ok(null));
    },
    addCredential(providerId, way, added, progress) {
      calls.push(["add-credential", providerId, way, added]);
      const waits = options.signInWaits;
      if (way === "oauth" && waits !== undefined && progress !== undefined) {
        return wait(waits, progress);
      }
      const failed = fail("connect");
      if (failed) return Promise.resolve(failed);
      const email = `user${created + 1}@example.com`;
      connected = connected.map((row) => {
        if (row.id !== providerId) return row;
        const newId = `crd_fake_${++created}`;
        const nextCred = {
          id: newId,
          way,
          active: added.activate,
          state: "available" as const,
          reason: null,
          until: null,
          label: added.label,
          keyHint: way === "api_key" ? "sk-…9999" : null,
          account:
            way === "oauth"
              ? { email, organizationName: null, projectId: null }
              : null,
        };
        // 등록한 순서라 끝에 붙는다. "Use now"일 때만 지금 쓰는 계정이 바뀐다.
        return {
          ...row,
          way: added.activate ? way : row.way,
          credentials: [
            ...row.credentials.map((c) =>
              added.activate ? { ...c, active: false } : c,
            ),
            nextCred,
          ],
          revision: row.revision + 1,
        };
      });
      core.changed("providers", "models");
      return Promise.resolve(
        ok(
          way === "oauth"
            ? {
                outcome: "added" as const,
                account: { email, organizationName: null },
              }
            : null,
        ),
      );
    },
    reauthenticateCredential(providerId, credentialId, progress) {
      calls.push(["reauth-credential", providerId, credentialId]);
      const waits = options.signInWaits;
      if (waits !== undefined && progress !== undefined) {
        return wait(waits, progress);
      }
      const failed = fail("connect");
      if (failed) return Promise.resolve(failed);
      const cred = connected
        .find((row) => row.id === providerId)
        ?.credentials.find((item) => item.id === credentialId);
      connected = connected.map((row) =>
        row.id !== providerId
          ? row
          : {
              ...row,
              credentials: row.credentials.map((item) =>
                item.id === credentialId
                  ? { ...item, state: "available", reason: null, until: null }
                  : item,
              ),
              revision: row.revision + 1,
            },
      );
      core.changed("providers", "models");
      return Promise.resolve(
        ok({
          outcome: "updated" as const,
          account:
            cred?.account == null
              ? null
              : {
                  email: cred.account.email,
                  organizationName: cred.account.organizationName,
                },
        }),
      );
    },
    renameCredential(providerId, credentialId, label) {
      calls.push(["rename-credential", providerId, credentialId, label]);
      connected = connected.map((row) =>
        row.id !== providerId
          ? row
          : {
              ...row,
              credentials: row.credentials.map((item) =>
                item.id === credentialId ? { ...item, label } : item,
              ),
              revision: row.revision + 1,
            },
      );
      core.changed("providers");
      return Promise.resolve(ok(null));
    },
    activateCredential(providerId, credentialId) {
      calls.push(["activate-credential", providerId, credentialId]);
      connected = connected.map((row) => {
        if (row.id !== providerId) return row;
        const target = row.credentials.find((c) => c.id === credentialId);
        if (target === undefined) return row;
        return {
          ...row,
          way: target.way,
          state: target.state,
          reason: target.reason,
          credentials: row.credentials.map((c) => ({
            ...c,
            active: c.id === credentialId,
          })),
          revision: row.revision + 1,
        };
      });
      core.changed("providers", "models");
      return Promise.resolve(ok(null));
    },
    removeCredential(providerId, credentialId) {
      calls.push(["remove-credential", providerId, credentialId]);
      connected = connected.map((row) => {
        if (row.id !== providerId || row.credentials.length <= 1) return row;
        const kept = row.credentials.filter((c) => c.id !== credentialId);
        const hasActive = kept.some((c) => c.active);
        const next = hasActive
          ? kept
          : kept.map((c, idx) => ({ ...c, active: idx === 0 }));
        const active = next.find((c) => c.active) ?? next[0]!;
        return {
          ...row,
          way: active.way,
          state: active.state,
          reason: active.reason,
          credentials: next,
          revision: row.revision + 1,
        };
      });
      core.changed("providers", "models");
      return Promise.resolve(ok(null));
    },
    registerCustom(input) {
      calls.push(["custom", input]);
      const failed = fail("custom");
      if (failed) return Promise.resolve(failed);
      add(
        connection(
          options.customId ?? `pvd_fake_${++created}`,
          input.name,
          input.id,
          input.withKey ? "api_key" : "none",
        ),
      );
      return Promise.resolve(ok(null));
    },
  };
  return { source, calls, core };
}
