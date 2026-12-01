import { z } from "zod";
import { ERROR_CODES } from "../../base/mod.ts";
import { cleanUpModeSchema, followUpItemSchema } from "../base/follow-ups.ts";
import { idSchema } from "../base/ids.ts";
import { withReadCommon } from "../base/envelope.ts";
import { defineCommand, defineMemory, defineRead } from "../base/route.ts";

// lophn이 띄우는 Claude Code·Codex의 계정이다. 사람의 기본 로그인(System default, `~/.claude`·`~/.codex`)은 늘 있고 id가 없다(null).
// 추가 계정은 lophn data 안의 계정 폴더를 그 CLI의 설정 폴더로 지정해(`CLAUDE_CONFIG_DIR`·`CODEX_HOME`) 띄운다. 로그인과 실행 상태만
// 계정마다 따로이고 skill·설정·MCP·대화 기록은 기본 폴더와 같이 쓴다. secret은 lophn이 갖지 않는다.
export const ACCOUNT_HARNESSES = ["claude-code", "codex"] as const;
export const harnessAccountHarnessSchema = z.enum(ACCOUNT_HARNESSES);
export type HarnessAccountHarness = z.infer<typeof harnessAccountHarnessSchema>;

export const harnessAccountSchema = z.object({
  id: idSchema("hac"),
  harness: harnessAccountHarnessSchema,
  label: z.string().nullable(),
  email: z.string(),
  // Claude는 조직, Codex는 ChatGPT 워크스페이스다.
  organization_id: z.string().nullable(),
  organization_name: z.string().nullable(),
  active: z.boolean(),
  created_at: z.string(),
  revision: z.number().int().positive(),
});
export type HarnessAccount = z.infer<typeof harnessAccountSchema>;

const label = z
  .string()
  .max(1000)
  .transform((value) => (value.trim() === "" ? null : value.trim()))
  .pipe(z.string().max(64).nullable());
const accountRef = z.string().trim().min(1).max(200);
const userErrors = [
  "invalid_input",
  "unauthorized",
  "forbidden",
  "not_found",
  "conflict",
  "unavailable",
] as const;

// 등록 순이다. 사람의 기본 로그인은 목록에 없고 active 행이 없으면 그것이 active다. 계정 폴더 상태(owned·untrusted·indeterminate)는
// core가 읽을 때 본다. secret은 없다.
export const harnessAccountList = defineRead({
  resource: "harness-accounts",
  method: "list",
  name: "ListHarnessAccounts",
  input: z.strictObject({ harness: harnessAccountHarnessSchema.optional() }),
  output: withReadCommon(
    z.object({
      accounts: z.array(harnessAccountSchema),
      default_labels: z
        .partialRecord(harnessAccountHarnessSchema, z.string())
        .optional(),
    }),
  ),
  reads: ["harness_accounts"],
  actors: ["user", "agent", "machine"],
  errors: ["invalid_input", "unauthorized", "forbidden", "unavailable"],
});

// 그 harness의 새 session이 쓸 계정을 바꾼다. 이미 열린 session은 그대로다. account가 null이면 사람의 기본 로그인이다.
// 사람이 workflow·agent로 계정을 돌려쓰게 agent도 부른다.
export const useHarnessAccount = defineCommand({
  resource: "harness-accounts",
  method: "use",
  name: "UseHarnessAccount",
  changes: ["harness_accounts"],
  // 같은 계정을 다시 골라도 낸다. account는 결과의 active(null은 사람의 기본 로그인)다.
  emits: [
    {
      event: "account.activated",
      payload: (_input, output) => ({
        kind: "harness",
        provider: null,
        harness: output.harness,
        account: output.active,
        workspace: null,
      }),
    },
  ],
  input: z.strictObject({
    harness: harnessAccountHarnessSchema,
    account: accountRef.nullable(),
  }),
  output: z.object({
    harness: harnessAccountHarnessSchema,
    active: idSchema("hac").nullable(),
  }),
  actors: ["user", "agent"],
  errors: [...userErrors],
});

export const renameHarnessAccount = defineCommand({
  resource: "harness-accounts",
  method: "rename",
  name: "RenameHarnessAccount",
  changes: ["harness_accounts"],
  input: z.strictObject({ account: accountRef, label }),
  output: z.object({ account: harnessAccountSchema }),
  actors: ["user"],
  errors: [...userErrors],
});

export const renameHarnessDefaultAccount = defineCommand({
  resource: "harness-accounts",
  method: "rename-default",
  name: "RenameHarnessDefaultAccount",
  changes: ["harness_accounts"],
  input: z.strictObject({ harness: harnessAccountHarnessSchema, label }),
  output: z.object({
    harness: harnessAccountHarnessSchema,
    label: z.string().nullable(),
  }),
  actors: ["user"],
  errors: [...userErrors],
});

// 로그인이 끝난 계정을 레지스트리에 둔다. core의 로그인 처리기가 사람의 context로 부른다. 같은 (이메일, 조직)이면
// conflict(duplicate_account)이고 행은 그대로다.
export const recordHarnessAccount = defineCommand({
  resource: "harness-accounts",
  method: "record",
  name: "RecordHarnessAccount",
  changes: ["harness_accounts"],
  input: z.strictObject({
    id: idSchema("hac"),
    harness: harnessAccountHarnessSchema,
    label,
    email: z.string().min(1).max(320),
    organization_id: z.string().min(1).max(200).nullable(),
    organization_name: z.string().min(1).max(200).nullable(),
    activate: z.boolean(),
  }),
  output: z.object({ account: harnessAccountSchema }),
  actors: ["user"],
  errors: [...userErrors],
});

// 계정을 지운다. writer 앞 처리기가 먼저 계정 폴더를 지운다(사람의 기본 폴더와 공유 대화 기록은 그대로). 그 계정으로 도는
// process가 있으면 conflict(profile_in_use)이고 레지스트리는 그대로다. active였으면 사람의 기본 로그인으로 돌아간다.
export const removeHarnessAccount = defineCommand({
  resource: "harness-accounts",
  method: "remove",
  name: "RemoveHarnessAccount",
  changes: ["harness_accounts"],
  input: z.strictObject({
    account: accountRef,
    clean_up: cleanUpModeSchema.optional(),
  }),
  output: z.object({
    removed: idSchema("hac"),
    follow_ups: z.array(followUpItemSchema).optional(),
    handoff_session: idSchema("ses").nullable().optional(),
  }),
  actors: ["user"],
  errors: [...userErrors],
});

export const HARNESS_SIGN_IN_FLOWS = ["browser", "code", "device"] as const;

// 계정 추가(harness·label·activate) 또는 한 계정 다시 로그인(account)을 시작한다. core가 그 CLI의 로그인 명령을 계정 폴더로
// 띄운다. browser는 링크를 열고 돌아오기를 기다리고, code는 사람이 붙여 넣는 code를 받고(Claude, 다른 기기), device는
// device code다(Codex, 다른 기기).
export const harnessAccountSignIn = defineMemory({
  resource: "harness-accounts",
  method: "sign-in",
  name: "SignInHarnessAccount",
  changes: ["harness_accounts"],
  input: z.union([
    z.strictObject({
      harness: harnessAccountHarnessSchema,
      label: label.optional(),
      activate: z.boolean().optional(),
    }),
    z.strictObject({ account: accountRef }),
  ]),
  output: z.object({ login: z.string() }),
  actors: ["user"],
  errors: [...userErrors],
});

export const harnessSignInStateSchema = z.discriminatedUnion("state", [
  z.object({
    state: z.literal("waiting"),
    harness: harnessAccountHarnessSchema,
    flow: z.enum(HARNESS_SIGN_IN_FLOWS),
    // 사람이 열 공식 로그인 주소와 device code. 아직 CLI가 내놓지 않았으면 null이다.
    url: z.string().nullable(),
    user_code: z.string().nullable(),
  }),
  z.object({
    state: z.literal("connected"),
    harness: harnessAccountHarnessSchema,
    outcome: z.enum(["added", "updated"]),
    account: harnessAccountSchema,
  }),
  z.object({
    state: z.literal("failed"),
    harness: harnessAccountHarnessSchema,
    code: z.enum(ERROR_CODES),
    message: z.string(),
    reason: z.enum(["duplicate_account", "account_mismatch"]).nullable(),
    // 중복이면 이미 있는 계정, 불일치면 로그인한 계정이다. 다른 까닭이면 null이다.
    account: z
      .object({
        email: z.string().nullable(),
        organization_name: z.string().nullable(),
      })
      .nullable(),
  }),
  z.object({
    state: z.literal("cancelled"),
    harness: harnessAccountHarnessSchema,
  }),
]);
export type HarnessSignInState = z.infer<typeof harnessSignInStateSchema>;

export const harnessAccountSignInState = defineMemory({
  resource: "harness-accounts",
  method: "sign-in-state",
  name: "ReadHarnessAccountSignIn",
  input: z.strictObject({ login: z.string().min(1).max(200) }),
  output: harnessSignInStateSchema,
  reads: ["harness_accounts"],
  actors: ["user"],
  errors: ["invalid_input", "unauthorized", "forbidden", "not_found"],
});

// 사람이 browser에서 받은 code(Claude의 붙여 넣기 code)를 기다리는 로그인에 건넨다.
export const harnessAccountSignInCode = defineMemory({
  resource: "harness-accounts",
  method: "sign-in-code",
  name: "DeliverHarnessAccountSignInCode",
  changes: ["harness_accounts"],
  input: z.strictObject({
    login: z.string().min(1).max(200),
    code: z.string().trim().min(1).max(4096),
  }),
  output: z.strictObject({ accepted: z.literal(true) }),
  actors: ["user"],
  errors: [...userErrors],
});

export const harnessAccountSignInCancel = defineMemory({
  resource: "harness-accounts",
  method: "sign-in-cancel",
  name: "CancelHarnessAccountSignIn",
  changes: ["harness_accounts"],
  input: z.strictObject({ login: z.string().min(1).max(200) }),
  output: z.object({ cancelled: z.boolean() }),
  actors: ["user"],
  errors: ["invalid_input", "unauthorized", "forbidden", "not_found"],
});

// 등록한 계정 폴더를 지금 기본 폴더에 맞춘다(link, 병합한 설정). `lophn harness install|uninstall|sync-skills`가 기본 폴더를
// 고친 뒤 부른다. 띄우기 전에도 늘 맞추므로 core가 꺼져 있어 못 불러도 다음 기동에 맞는다.
export const harnessAccountSync = defineMemory({
  resource: "harness-accounts",
  method: "sync",
  name: "SyncHarnessAccountFolders",
  input: z.strictObject({ harness: harnessAccountHarnessSchema.optional() }),
  output: z.object({ synced: z.number().int().nonnegative() }),
  actors: ["user", "machine"],
  errors: ["invalid_input", "unauthorized", "forbidden", "unavailable"],
});

export const HARNESS_ACCOUNT_ROUTES = [
  harnessAccountList,
  useHarnessAccount,
  renameHarnessAccount,
  renameHarnessDefaultAccount,
  recordHarnessAccount,
  removeHarnessAccount,
  harnessAccountSignIn,
  harnessAccountSignInState,
  harnessAccountSignInCode,
  harnessAccountSignInCancel,
] as const;
