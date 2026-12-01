import { err, ok, type Result } from "../../base/mod.ts";
import { parseActor } from "../../protocol/base/mod.ts";
import {
  harnessAccountList,
  type HarnessAccount,
  recordHarnessAccount,
  removeHarnessAccount,
  renameHarnessAccount,
  renameHarnessDefaultAccount,
  useHarnessAccount,
} from "../../protocol/coding-agent/harness-accounts.ts";
import type {
  CommandDefinition,
  ReadDefinition,
  RequestContext,
  Tx,
} from "../../protocol/server/mod.ts";
import { pickAccount } from "../../protocol/lophn-agent/account-ref.ts";
import { objectGraph } from "../object-graph/ports.ts";
import { harnessAccountName } from "./objects.ts";
import {
  listDefaultAccountLabels,
  listHarnessAccounts,
  loadHarnessAccount,
} from "./store.ts";

// 등록·이름·지우기는 사람만 한다. 쓸 계정 바꾸기(use)는 workflow·agent의 돌려쓰기 정책을 위해 agent도 한다.
function requireUser(ctx: RequestContext): Result<void> {
  return parseActor(ctx.actor)?.kind === "user"
    ? ok(undefined)
    : err({ code: "forbidden", message: "harness accounts are user only" });
}

function pick(tx: Pick<Tx, "sql">, ref: string): Result<HarnessAccount> {
  return pickAccount(
    listHarnessAccounts(tx.sql).map((account) => ({
      ...account,
      hint: account.email,
    })),
    ref,
    "account",
  );
}

// 같은 계정은 (이메일 소문자, 조직·워크스페이스 id)다. 같은 이메일이 개인·회사 조직에 따로 있다.
export function sameHarnessIdentity(
  a: { email: string; organization_id: string | null },
  b: { email: string; organization_id: string | null },
): boolean {
  return (
    a.email.toLowerCase() === b.email.toLowerCase() &&
    a.organization_id === b.organization_id
  );
}

export function createHarnessAccountCommands(): {
  use: CommandDefinition<typeof useHarnessAccount>;
  rename: CommandDefinition<typeof renameHarnessAccount>;
  renameDefault: CommandDefinition<typeof renameHarnessDefaultAccount>;
  record: CommandDefinition<typeof recordHarnessAccount>;
  remove: CommandDefinition<typeof removeHarnessAccount>;
} {
  return {
    use: {
      route: useHarnessAccount,
      handle(tx, _ctx, input) {
        let target: string | null = null;
        if (input.account !== null && input.account !== "default") {
          const found = pick(tx, input.account);
          if (!found.ok) return found;
          if (found.value.harness !== input.harness) {
            return err({
              code: "invalid_input",
              message: `the account is a ${found.value.harness} account`,
            });
          }
          target = found.value.id;
        }
        tx.sql.run(
          "update harness_accounts set active = 0, revision = revision + 1 where harness = ? and active = 1",
          [input.harness],
        );
        if (target !== null) {
          tx.sql.run(
            "update harness_accounts set active = 1, revision = revision + 1 where id = ?",
            [target],
          );
        }
        return ok({ harness: input.harness, active: target as never });
      },
    },
    rename: {
      route: renameHarnessAccount,
      handle(tx, ctx, input) {
        const person = requireUser(ctx);
        if (!person.ok) return person;
        const found = pick(tx, input.account);
        if (!found.ok) return found;
        tx.sql.run(
          "update harness_accounts set label = ?, revision = revision + 1 where id = ?",
          [input.label, found.value.id],
        );
        const from = harnessAccountName(found.value);
        const to = harnessAccountName({ ...found.value, label: input.label });
        if (from !== to) {
          const renamed = tx
            .port(objectGraph)
            .rename(
              { kind: "harness_account", id: found.value.id },
              { from, to },
            );
          if (!renamed.ok) return renamed;
        }
        return ok({ account: loadHarnessAccount(tx.sql, found.value.id)! });
      },
    },
    renameDefault: {
      route: renameHarnessDefaultAccount,
      handle(tx, ctx, input) {
        const person = requireUser(ctx);
        if (!person.ok) return person;
        if (input.label === null) {
          tx.sql.run("delete from harness_account_defaults where harness = ?", [
            input.harness,
          ]);
        } else {
          tx.sql.run(
            `insert into harness_account_defaults (harness, label) values (?, ?)
             on conflict(harness) do update set label = excluded.label`,
            [input.harness, input.label],
          );
        }
        return ok({ harness: input.harness, label: input.label });
      },
    },
    record: {
      route: recordHarnessAccount,
      handle(tx, ctx, input) {
        const person = requireUser(ctx);
        if (!person.ok) return person;
        const same = listHarnessAccounts(tx.sql, input.harness).find((one) =>
          sameHarnessIdentity(one, input),
        );
        if (same !== undefined) {
          return err({
            code: "conflict",
            message: "this account is already added",
            details: {
              reason: "duplicate_account",
              account: same.id,
              email: same.email,
              organization_name: same.organization_name,
            },
          });
        }
        if (loadHarnessAccount(tx.sql, input.id) !== undefined) {
          return err({ code: "conflict", message: "account id already used" });
        }
        if (input.activate) {
          tx.sql.run(
            "update harness_accounts set active = 0, revision = revision + 1 where harness = ? and active = 1",
            [input.harness],
          );
        }
        tx.sql.run(
          `insert into harness_accounts
             (id, harness, label, email, organization_id, organization_name, active, created_at, revision)
           values (?, ?, ?, ?, ?, ?, ?, ?, 1)`,
          [
            input.id,
            input.harness,
            input.label,
            input.email,
            input.organization_id,
            input.organization_name,
            input.activate ? 1 : 0,
            tx.now(),
          ],
        );
        return ok({ account: loadHarnessAccount(tx.sql, input.id)! });
      },
    },
    // 계정 폴더는 writer 앞 처리기가 먼저 지운다. 여기서는 그래프로 레지스트리 행만 지운다. 그 계정으로 연 session은 남고(`keep`) 다음에
    // 띄울 때 계정이 없다는 오류로 멈춘다(사람의 기본 로그인으로 조용히 넘어가지 않는다).
    remove: {
      route: removeHarnessAccount,
      handle(tx, ctx, input) {
        const person = requireUser(ctx);
        if (!person.ok) return person;
        const found = pick(tx, input.account);
        if (!found.ok) return found;
        const removed = tx
          .port(objectGraph)
          .remove({ kind: "harness_account", id: found.value.id });
        if (!removed.ok) return removed;
        return ok({ removed: found.value.id });
      },
    },
  };
}

export function createHarnessAccountReads(): {
  list: ReadDefinition<typeof harnessAccountList>;
} {
  return {
    list: {
      route: harnessAccountList,
      handle(snapshot, _ctx, input) {
        return ok({
          accounts: listHarnessAccounts(snapshot.sql, input.harness),
          default_labels: listDefaultAccountLabels(snapshot.sql, input.harness),
          as_of_seq: snapshot.as_of_seq,
          next_cursor: null,
        });
      },
    },
  };
}
