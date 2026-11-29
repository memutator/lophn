import { ok } from "../../base/mod.ts";
import type { ObjectDeclarations } from "../object-graph/declare.ts";

// 사람이 보는 이름이다: label, 없으면 이메일. 이름으로 가리키는 참조(workflow의 계정)가 이 값을 쓴다.
// 등록할 때 label이 없으면 빈 글자로 남으므로 빈 글자도 없는 것으로 본다.
export function harnessAccountName(account: {
  label: string | null;
  email: string;
}): string {
  return account.label === null || account.label === ""
    ? account.email
    : account.label;
}

// 계정 폴더·symlink·Keychain은 main thread의 commit 뒤 정리(`harness-accounts.folder`)가 다시 확인한다. 폴더를 지우는 것은 행보다 먼저다
// (writer 앞 처리기, `sign-in.ts`).
export const HARNESS_ACCOUNT_DECLARATIONS: ObjectDeclarations = {
  kinds: [
    {
      kind: "harness_account",
      lives: "ledger",
      lifecycle: ["delete", "rename"],
      label(q, id) {
        const row = q.get(
          "select label, email from harness_accounts where id = ?",
          [id],
        );
        return row === undefined
          ? null
          : harnessAccountName({
              label: row["label"] === null ? null : String(row["label"]),
              email: String(row["email"]),
            });
      },
      erase(tx, id) {
        tx.sql.run("delete from harness_accounts where id = ?", [id]);
        return ok(undefined);
      },
    },
  ],
};
