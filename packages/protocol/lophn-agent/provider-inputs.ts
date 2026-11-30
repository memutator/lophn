import { z } from "zod";
import { atSchema, durationMsSchema } from "../base/values.ts";
import { cleanUpModeSchema } from "../base/follow-ups.ts";
import { idSchema } from "../base/ids.ts";
import { secretNameSchema } from "../secrets/secrets.ts";
import { CUSTOM_ID_SHAPE, customProtocolSchema } from "./custom-provider.ts";
import { ERROR_CODES } from "../../base/mod.ts";
import {
  CREDENTIAL_STATES,
  modelBlockSchema,
  OAUTH_CALLBACK_MODES,
  OAUTH_FLOWS,
  providerAccountSchema,
  providerAuthKindSchema,
  providerDefinitionSchema,
  providerProtocolSchema,
  providerRecordSchema,
  reportedModelLimitsSchema,
  UNAVAILABLE_REASONS,
} from "./provider-values.ts";

const nonblankSchema = z.string().refine((value) => value.trim().length > 0, {
  message: "expected nonblank text",
});
// credential 이름. 앞뒤 공백을 떼고 64자까지다. 빈 값은 이름 없음(null)이다.
export const credentialLabelSchema = z
  .string()
  .max(1000)
  .transform((value) => (value.trim() === "" ? null : value.trim()))
  .pipe(z.string().max(64).nullable());
const positiveIntegerSchema = z
  .number()
  .int()
  .positive()
  .max(Number.MAX_SAFE_INTEGER);

function isUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

function loopback(value: string): boolean {
  if (!isUrl(value)) return false;
  const host = new URL(value).hostname;
  return host === "127.0.0.1" || host === "[::1]" || host === "localhost";
}

const providerTargetFields = {
  name: nonblankSchema,
  definition: providerDefinitionSchema,
  endpoint: z.string(),
  protocol: providerProtocolSchema,
};

function targetFits(
  value: {
    definition: { protocols: readonly string[]; auth_kinds: readonly string[] };
    endpoint: string;
    protocol: string;
  },
  authKind: string,
): boolean {
  const remote =
    isUrl(value.endpoint) && new URL(value.endpoint).protocol === "https:";
  return (
    value.definition.protocols.includes(value.protocol) &&
    (remote || loopback(value.endpoint)) &&
    value.definition.auth_kinds.includes(authKind) &&
    (!remote || authKind !== "none")
  );
}

// Connect: provider와 그 credential 하나를 함께 받는다. credential은 secret 이름 참조다: API key 값은 보호 입력 창을
// 거쳐 `secrets/put`으로 먼저 들어가 있고 여기에는 이름만 온다. OAuth는 core의 로그인 처리기가 token을 저장한 뒤
// 부르고 access token의 만료 시각을 같이 싣는다. 인증 없음(none)은 custom provider의 loopback 주소에만 있고
// credential이 null이다.
export const connectProviderInputSchema = z
  .strictObject({
    id: idSchema("pvd"),
    ...providerTargetFields,
    credential_id: idSchema("crd").optional(),
    auth_kind: providerAuthKindSchema,
    credential: z.strictObject({ secret: secretNameSchema }).nullable(),
    label: credentialLabelSchema.nullable().optional(),
    key_hint: nonblankSchema.nullable().optional(),
    expires_at: atSchema.optional(),
    // 구독 로그인이 확정한 계정이다. core의 로그인 처리기만 싣는다.
    account: providerAccountSchema.optional(),
  })
  .refine(
    (value) =>
      targetFits(value, value.auth_kind) &&
      (value.auth_kind === "none") === (value.credential === null) &&
      (value.auth_kind === "oauth") === (value.expires_at !== undefined) &&
      (value.auth_kind === "oauth" || value.account === undefined) &&
      (value.auth_kind === "api_key" ||
        value.key_hint === undefined ||
        value.key_hint === null),
    {
      message:
        "endpoint, protocol or credential is outside the provider definition",
    },
  );

// 이미 연결된 provider에 credential(API key 또는 OAuth 계정)을 추가한다.
export const addProviderCredentialInputSchema = z
  .strictObject({
    provider: idSchema("pvd"),
    credential_id: idSchema("crd"),
    auth_kind: providerAuthKindSchema,
    credential: z.strictObject({ secret: secretNameSchema }).nullable(),
    label: credentialLabelSchema.nullable().optional(),
    key_hint: nonblankSchema.nullable().optional(),
    expires_at: atSchema.optional(),
    account: providerAccountSchema.optional(),
    // 둘째 이후 계정은 기본으로 지금 쓰는 계정을 바꾸지 않는다. true면 추가와 함께 active로 둔다.
    activate: z.boolean().optional(),
  })
  .refine(
    (value) =>
      (value.auth_kind === "none") === (value.credential === null) &&
      (value.auth_kind === "oauth") === (value.expires_at !== undefined) &&
      (value.auth_kind === "oauth" || value.account === undefined) &&
      (value.auth_kind === "api_key" ||
        value.key_hint === undefined ||
        value.key_hint === null),
    {
      message: "credential fields do not agree with auth_kind",
    },
  );

export const activateProviderCredentialInputSchema = z.strictObject({
  provider: idSchema("pvd"),
  credential: idSchema("crd"),
});

// 이름만 바꾼다. null이면 이름을 지운다. secret·상태·세션은 그대로다.
export const renameProviderCredentialInputSchema = z.strictObject({
  provider: idSchema("pvd"),
  credential: idSchema("crd"),
  label: credentialLabelSchema.nullable(),
});

// 다시 로그인한 token의 만료와 계정이다. 계정이 그 행의 계정과 다르면 conflict(account_mismatch)이고 행은 그대로다.
export const reauthenticateProviderCredentialInputSchema = z.strictObject({
  provider: idSchema("pvd"),
  credential: idSchema("crd"),
  expires_at: atSchema,
  account: providerAccountSchema.nullable(),
});

export const removeProviderCredentialInputSchema = z.strictObject({
  provider: idSchema("pvd"),
  credential: idSchema("crd"),
  clean_up: cleanUpModeSchema.optional(),
});

export const providerRevisionCompareSchema = z.strictObject({
  revision: positiveIntegerSchema,
});

// Disconnect: provider와 그 credential(secret)을 함께 지운다. 확인 창을 거친다.
export const disconnectProviderInputSchema = z.strictObject({
  provider: idSchema("pvd"),
});

export const refreshProviderCredentialInputSchema = z
  .strictObject({
    provider: idSchema("pvd"),
    credential: idSchema("crd").optional(),
    expires_at: atSchema.nullable(),
    unavailable_reason: z
      .enum(["authentication", "refresh_revoked"])
      .nullable(),
  })
  .refine(
    (value) =>
      (value.expires_at === null) === (value.unavailable_reason !== null),
    { message: "refresh stores a new expiry or a safe unavailable state" },
  );

export const recordProviderModelsInputSchema = z
  .strictObject({
    provider: idSchema("pvd"),
    credential: idSchema("crd").optional(),
    models: z.array(nonblankSchema).min(1).max(2000),
    // 목록과 함께 읽은 model별 한도다. 없으면 앞서 저장한 한도를 지운다(목록처럼 통째로 바꾼다).
    model_limits: reportedModelLimitsSchema.optional(),
  })
  .refine(
    (value) =>
      Object.keys(value.model_limits ?? {}).every((name) =>
        value.models.includes(name),
      ),
    { message: "model limits name a model that the list does not report" },
  );

export const refreshProviderModelsInputSchema = z.strictObject({
  provider: idSchema("pvd"),
});

export const recordProviderAvailabilityInputSchema = z
  .strictObject({
    provider: idSchema("pvd"),
    credential: idSchema("crd").optional(),
    state: z.enum(CREDENTIAL_STATES),
    unavailable_reason: z.enum(UNAVAILABLE_REASONS).nullable(),
    until: atSchema.nullable(),
    model_block: modelBlockSchema.nullable(),
  })
  .refine(
    (value) => {
      const waiting = value.state === "usage_wait";
      const reason =
        value.state === "available"
          ? value.unavailable_reason === null
          : value.unavailable_reason !== null;
      return reason && waiting === (value.until !== null);
    },
    { message: "availability state and until do not agree" },
  );

export const providerReadInputSchema = z.strictObject({
  provider: idSchema("pvd"),
});
export const providerListInputSchema = z.strictObject({
  cursor: z.string().min(1).optional(),
});

// 구독 로그인 하나의 대상이다. 로그인은 provider가 등록되기 전에 시작한다: 끝나면 core가 token을 저장하고 Connect까지 부르기
// 때문이다. 만들 provider의 ID와 Connect에 실을 정의·endpoint·protocol이다. 발급자 주소는 정의 data다. agent의 sign_in 요청
// view가 이 모양을 싣고, `providers/sign-in {request}`가 그 요청에서 읽는다.
export const providerSignInTargetSchema = z
  .strictObject({
    provider: idSchema("pvd"),
    ...providerTargetFields,
  })
  .refine(
    (value) => value.definition.oauth !== null && targetFits(value, "oauth"),
    { message: "the provider definition has no OAuth login for this endpoint" },
  );
export const providerSignInOutputSchema = z.object({
  provider: idSchema("pvd"),
  login: nonblankSchema,
  flow: z.enum(OAUTH_FLOWS),
  interval_ms: durationMsSchema,
  expires_at: atSchema,
  // 사람이 OS browser에서 열 공식 로그인 주소(auth_url)와 device code. 값 없는 안내라 secret이 아니다.
  sign_in: z.object({
    url: z.string(),
    user_code: nonblankSchema.nullable(),
  }),
  // remote_handoff면 발급자가 돌려보낼 loopback 주소(`redirect_uri`)다. 시작한 기기가 그 port를 듣거나, 사람이 돌아온 주소를
  // 붙여 넣어 `providers/sign-in-callback`으로 건넨다. 그 밖에는 null이다.
  callback_mode: z.enum(OAUTH_CALLBACK_MODES),
  redirect_uri: z.string().nullable(),
});

// 다른 기기가 사람이 돌아온 주소(전체 URL 또는 `code=...&state=...`)를 시작한 기계의 core에 건넨다.
export const providerSignInCallbackInputSchema = z.strictObject({
  provider: idSchema("pvd"),
  login: nonblankSchema,
  callback_url: z.string().min(1).max(4096),
});

export const loginCancelInputSchema = z.strictObject({
  provider: idSchema("pvd"),
  login: nonblankSchema,
});

// 연결할 대상이다. 내장 정의 key이거나 사람이 만드는 Custom provider(key·이름·주소·API)다. id와 endpoint는 core가 정한다.
const customTargetSchema = z.strictObject({
  key: z.string().max(64).regex(CUSTOM_ID_SHAPE),
  name: z.string().max(100).regex(/\S/),
  base_url: z.string().min(1).max(300),
  protocol: customProtocolSchema,
});
export const providerConnectTargetSchema = z.union([
  z.strictObject({ definition: z.string().min(1).max(64) }),
  z.strictObject({ custom: customTargetSchema }),
  // 이미 연결된 provider에 API key credential을 하나 더 붙인다.
  z.strictObject({
    provider: idSchema("pvd"),
    label: credentialLabelSchema.optional(),
    activate: z.boolean().optional(),
  }),
]);
export type ProviderConnectTarget = z.infer<typeof providerConnectTargetSchema>;

export const connectLocalProviderInputSchema = z.strictObject({
  custom: customTargetSchema,
});

// 로그인 시작: 내장 정의 key, 이미 연결된 provider에 계정 추가(label·activate), 그 provider의 계정 하나 다시 로그인
// (credential), 또는 agent의 sign_in 요청.
export const providerSignInInputSchema = z.union([
  z.strictObject({ definition: z.string().min(1).max(64) }),
  z.strictObject({
    provider: idSchema("pvd"),
    label: credentialLabelSchema.optional(),
    activate: z.boolean().optional(),
  }),
  z.strictObject({ provider: idSchema("pvd"), credential: idSchema("crd") }),
  z.strictObject({
    request: z.strictObject({
      session: idSchema("ses"),
      tool_call: idSchema("tcl"),
    }),
  }),
]);

export const SIGN_IN_OUTCOMES = ["added", "updated"] as const;
export const SIGN_IN_FAILURE_REASONS = [
  "duplicate_account",
  "account_mismatch",
] as const;
// 화면이 "추가됨 / 갱신됨"과 함께 보이는 계정이다. 비밀이 아니다.
const signInAccountSchema = z.object({
  email: z.string().nullable(),
  organization_name: z.string().nullable(),
});

// 로그인 하나의 상태다. 기다림은 core가 한다. 끝난 상태는 같은 정의로 새 로그인을 시작할 때까지 남는다.
export const providerSignInStateSchema = z.discriminatedUnion("state", [
  z.object({
    state: z.literal("waiting"),
    provider: idSchema("pvd"),
    flow: z.enum(OAUTH_FLOWS),
    expires_at: atSchema,
    sign_in: providerSignInOutputSchema.shape.sign_in,
    callback_mode: providerSignInOutputSchema.shape.callback_mode,
    redirect_uri: providerSignInOutputSchema.shape.redirect_uri,
  }),
  // added는 새 행, updated는 기존 행(다시 로그인, 또는 회수·거절된 같은 계정)을 갱신했다. 화면은 계정을 함께 보인다.
  z.object({
    state: z.literal("connected"),
    provider: idSchema("pvd"),
    outcome: z.enum(SIGN_IN_OUTCOMES),
    credential: idSchema("crd"),
    account: signInAccountSchema.nullable(),
  }),
  // reason: 같은 계정이 이미 있다(duplicate_account), 다시 로그인한 계정이 다르다(account_mismatch). account는 그 계정이다.
  z.object({
    state: z.literal("failed"),
    provider: idSchema("pvd"),
    code: z.enum(ERROR_CODES),
    reason: z.enum(SIGN_IN_FAILURE_REASONS).nullable(),
    account: signInAccountSchema.nullable(),
  }),
  z.object({ state: z.literal("cancelled"), provider: idSchema("pvd") }),
]);
export type ProviderSignInState = z.infer<typeof providerSignInStateSchema>;
