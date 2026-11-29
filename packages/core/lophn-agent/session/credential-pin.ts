import { ok, type Result } from "../../../base/mod.ts";
import { pickAccount } from "../../../protocol/lophn-agent/account-ref.ts";
import type {
  SessionCredential,
  WorkspaceSession,
} from "../../../protocol/lophn-agent/mod.ts";
import type { SchemaStep, Sql } from "../../../protocol/server/mod.ts";

// session이 provider마다 고정한 credential과 harness 계정 칸이다. credentials는 `{ "<pvd>": { credential, source } }` JSON이다.
// 고정은 첫 turn 전까지만 정할 수 있고, 지정 없이 시작한 session은 첫 turn이 쓴 active를 StartTurn이 같은 transaction에서 잡는다.
// 도중에 바꾸지 않는다: prompt cache가 계정마다 따로라 바꾸면 지난 맥락 전부가 다시 비싸게 매겨진다.
export const SESSION_CREDENTIALS_SCHEMA_STEP: SchemaStep = {
  id: "lophn-agent.sessions.credentials",
  sql: `
alter table sessions add column credentials text
  check (credentials is null or json_valid(credentials));
alter table sessions add column harness_account text;`,
};

type Pins = Record<
  string,
  { credential: string; source: SessionCredential["source"] }
>;

export function pinsOf(text: string | null): Pins {
  if (text === null) return {};
  try {
    const value = JSON.parse(text) as unknown;
    return typeof value === "object" && value !== null ? (value as Pins) : {};
  } catch {
    return {};
  }
}

export function pinsText(pins: Pins): string | null {
  return Object.keys(pins).length === 0 ? null : JSON.stringify(pins);
}

export function sessionCredentialsOf(
  text: string | null,
): WorkspaceSession["credentials"] {
  return Object.entries(pinsOf(text))
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([provider, pin]) => ({
      provider,
      credential: pin.credential,
      source: pin.source,
    })) as WorkspaceSession["credentials"];
}

// provider credential 지정 값을 푼다. provider를 주면 그 provider 안에서만 찾는다.
export function resolveCredentialRef(
  sql: Pick<Sql, "all">,
  ref: string,
  provider?: string,
): Result<{ provider: string; credential: string }> {
  const rows = sql
    .all(
      `select id, provider, label, key_hint, account from provider_credentials
        ${provider === undefined ? "" : "where provider = ?"}
        order by logged_in_at asc, id asc`,
      provider === undefined ? [] : [provider],
    )
    .map((row) => {
      let email: string | null = null;
      try {
        const account =
          row["account"] === null
            ? null
            : (JSON.parse(String(row["account"])) as { email?: unknown });
        email = typeof account?.email === "string" ? account.email : null;
      } catch {
        email = null;
      }
      return {
        id: String(row["id"]),
        provider: String(row["provider"]),
        label: row["label"] === null ? null : String(row["label"]),
        email,
        hint:
          email ?? (row["key_hint"] === null ? null : String(row["key_hint"])),
      };
    });
  const picked = pickAccount(rows, ref, "credential");
  return picked.ok
    ? ok({ provider: picked.value.provider, credential: picked.value.id })
    : picked;
}
