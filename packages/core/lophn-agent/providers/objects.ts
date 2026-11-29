import { ok } from "../../../base/mod.ts";
import type { ObjectDeclarations, Query } from "../../object-graph/declare.ts";

// 사람이 보는 이름이다: label, 없으면 계정 이메일, 없으면 key hint. 이름으로 가리키는 참조(workflow의 `credential`)가 이 값을 쓴다.
export function credentialName(credential: {
  label: string | null;
  account: { email?: string | null } | null;
  key_hint: string | null;
}): string | null {
  return (
    credential.label ?? credential.account?.email ?? credential.key_hint ?? null
  );
}

// 계정을 가리키는 값(id 앞머리, 이름, 이메일)이 이 계정으로 풀리는지 보는 데 쓰는 이름들이다. 없는 계정이면 null.
export function credentialNamesOf(
  q: Query,
  id: string,
): { id: string; names: readonly (string | null)[] } | null {
  const row = q.get(
    "select label, account from provider_credentials where id = ?",
    [id],
  );
  if (row === undefined) return null;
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
    id,
    names: [row["label"] === null ? null : String(row["label"]), email],
  };
}

// provider 계정(credential) 하나를 지운다. secret 값은 main thread의 commit 뒤 정리(`providerSecretsCleanup`)가 지운다.
// 이 선언의 id는 `crd_` credential id다.
export const PROVIDER_ACCOUNT_DECLARATIONS: ObjectDeclarations = {
  kinds: [
    {
      kind: "provider_account",
      lives: "ledger",
      lifecycle: ["delete", "rename"],
      label(q, id) {
        const row = q.get(
          "select label, account, key_hint from provider_credentials where id = ?",
          [id],
        );
        if (row === undefined) return null;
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
        return (
          credentialName({
            label: row["label"] === null ? null : String(row["label"]),
            account: { email },
            key_hint: row["key_hint"] === null ? null : String(row["key_hint"]),
          }) ?? id
        );
      },
      erase(tx, id) {
        tx.sql.run(
          "delete from provider_credential_model_blocks where credential = ?",
          [id],
        );
        tx.sql.run("delete from provider_credentials where id = ?", [id]);
        return ok(undefined);
      },
    },
  ],
};
