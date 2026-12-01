import { err, ok, type Result } from "../../base/mod.ts";
import type {
  HarnessAccount,
  HarnessAccountHarness,
} from "../../protocol/coding-agent/harness-accounts.ts";
import type { Sql } from "../../protocol/server/mod.ts";
import { pickAccount } from "../../protocol/lophn-agent/account-ref.ts";

type Query = Pick<Sql, "all" | "get">;

// 계정을 둘 수 있는 harness다. OpenCode·omp·Antigravity는 사람의 기본 로그인 하나만 쓴다.
// session·계정 표는 runtime(`claude-code`)으로, 탭·hook 쪽은 adapter id(`claude`)로 적으므로 둘 다 받는다.
export function accountHarnessOf(
  runtime: string,
): HarnessAccountHarness | null {
  if (runtime === "claude" || runtime === "claude-code") return "claude-code";
  return runtime === "codex" ? "codex" : null;
}

function accountOf(row: Record<string, unknown>): HarnessAccount {
  const text = (value: unknown) =>
    value === null || value === undefined ? null : String(value);
  return {
    id: String(row["id"]) as HarnessAccount["id"],
    harness: String(row["harness"]) as HarnessAccountHarness,
    label: text(row["label"]),
    email: String(row["email"]),
    organization_id: text(row["organization_id"]),
    organization_name: text(row["organization_name"]),
    active: Number(row["active"]) === 1,
    created_at: String(row["created_at"]),
    revision: Number(row["revision"]),
  };
}

const COLUMNS =
  "id, harness, label, email, organization_id, organization_name, active, created_at, revision";

// 등록 순이다. Use를 눌러도 순서가 그대로다.
export function listHarnessAccounts(
  sql: Query,
  harness?: HarnessAccountHarness,
): HarnessAccount[] {
  return sql
    .all(
      `select ${COLUMNS} from harness_accounts
        ${harness === undefined ? "" : "where harness = ?"}
        order by harness, created_at asc, id asc`,
      harness === undefined ? [] : [harness],
    )
    .map(accountOf);
}

export function listDefaultAccountLabels(
  sql: Query,
  harness?: HarnessAccountHarness,
): Partial<Record<HarnessAccountHarness, string>> {
  const rows = sql.all(
    `select harness, label from harness_account_defaults
      ${harness === undefined ? "" : "where harness = ?"}`,
    harness === undefined ? [] : [harness],
  );
  const labels: Partial<Record<HarnessAccountHarness, string>> = {};
  for (const row of rows) {
    labels[String(row["harness"]) as HarnessAccountHarness] = String(
      row["label"],
    );
  }
  return labels;
}

export function loadHarnessAccount(
  sql: Query,
  id: string,
): HarnessAccount | undefined {
  const row = sql.get(`select ${COLUMNS} from harness_accounts where id = ?`, [
    id,
  ]);
  return row === undefined ? undefined : accountOf(row);
}

// 그 harness의 active 추가 계정. 없으면 null(사람의 기본 로그인)이다. 계정을 둘 수 없는 harness도 null이다.
export function activeHarnessAccount(
  sql: Query,
  runtime: string,
): string | null {
  const harness = accountHarnessOf(runtime);
  if (harness === null) return null;
  const row = sql.get(
    "select id from harness_accounts where harness = ? and active = 1",
    [harness],
  );
  return row === undefined ? null : String(row["id"]);
}

// 계정 지정 값을 그 harness의 계정 id로 푼다. `default`(또는 `system`)는 사람의 기본 로그인(null)이다.
export function resolveHarnessAccountRef(
  sql: Query,
  runtime: string,
  ref: string,
): Result<string | null> {
  const harness = accountHarnessOf(runtime);
  if (harness === null) {
    return err({
      code: "invalid_input",
      message: "only Claude Code and Codex sessions use a harness account",
    });
  }
  if (ref === "default" || ref === "system") return ok(null);
  const picked = pickAccount(
    listHarnessAccounts(sql, harness).map((account) => ({
      ...account,
      hint: account.email,
    })),
    ref,
    "account",
  );
  return picked.ok ? ok(picked.value.id) : picked;
}
