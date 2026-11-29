import assert from "node:assert/strict";
import { test } from "node:test";
import { err, ok } from "../../base/mod.ts";
import type { HarnessAccount } from "../../protocol/coding-agent/harness-accounts.ts";
import type { AuthenticatedContext } from "../../protocol/server/mod.ts";
import {
  type AccountLayout,
  type Identity,
  withHarnessAccounts,
} from "./sign-in.ts";

const USER = { principal: "user:local", actor: "user" } as AuthenticatedContext;
const EXISTING: HarnessAccount = {
  id: "hac_00000000000000000000000001" as HarnessAccount["id"],
  harness: "codex",
  label: null,
  email: "me@example.com",
  organization_id: "ws-1",
  organization_name: "Team",
  active: false,
  created_at: "2026-11-29T00:00:00.000Z",
  revision: 1,
};

function kit(signedInAs: Identity) {
  const events: string[] = [];
  const layout: AccountLayout = {
    folderOf: (_harness, id) => `/data/harness-accounts/codex/${id}`,
    prepare: async (_harness, id) => {
      events.push(`prepare ${id}`);
      return ok(undefined);
    },
    remove: async (_harness, id) => {
      events.push(`remove ${id}`);
      return ok(undefined);
    },
    identity: async () => signedInAs,
    reauth: async () =>
      ok({
        folder: "/staging",
        commit: async () => {
          events.push("commit");
          return ok(undefined);
        },
        undo: async () => {
          events.push("undo");
        },
      }),
    blocked: async () => null,
    loginEnv: async () => ({ env: {}, urlFile: null }),
    readText: async () => null,
    inUse: async () => false,
  };
  const handler = withHarnessAccounts(
    {
      // 레지스트리는 같은 (이메일, 워크스페이스)를 거절한다.
      command: async (_ctx, envelope) => {
        const input = envelope.input as Identity & { id: string };
        if (
          input.email.toLowerCase() === EXISTING.email &&
          input.organization_id === EXISTING.organization_id
        ) {
          return err({
            code: "conflict",
            message: "this account is already added",
            details: {
              reason: "duplicate_account",
              email: EXISTING.email,
              organization_name: EXISTING.organization_name,
            },
          });
        }
        return ok({
          result: { account: { ...EXISTING, id: input.id } },
          replayed: false,
          first_seq: null,
          last_seq: null,
        });
      },
      readResult: async () => ok(null),
      close: async () => {},
    },
    {
      layout,
      spawn: () =>
        ok({
          onOutput: () => {},
          write: () => {},
          kill: () => {},
          exited: Promise.resolve(0),
        }),
      accounts: async () => ok([EXISTING]),
      newId: () => "hac_00000000000000000000000002",
      newKey: () => "idk_1",
      changed: () => {},
      wait: async () => {},
    },
  );
  const settle = async (login: string) => {
    for (;;) {
      const state = handler.signInState({ login });
      assert.ok(state.ok);
      const value = state.value as { state: string };
      if (value.state !== "waiting") return value;
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  };
  return { handler, events, settle };
}

// 같은 계정을 또 넣거나 다른 계정으로 다시 로그인하면 기존 로그인이 덮이거나 반쯤 만든 폴더가 남으면 안 된다.
test("같은 계정 추가는 새 폴더를 지우고 duplicate_account, 다른 계정으로 다시 로그인하면 옛 로그인을 되돌리고 account_mismatch다", async () => {
  const dup = kit({
    email: "Me@Example.com",
    organization_id: "ws-1",
    organization_name: "Team",
  });
  const added = await dup.handler.signIn(USER, { harness: "codex" });
  assert.ok(added.ok);
  const failed = (await dup.settle(
    (added.value as { login: string }).login,
  )) as { state: string; reason: string | null };
  assert.deepStrictEqual(
    [failed.state, failed.reason, dup.events],
    [
      "failed",
      "duplicate_account",
      [
        "prepare hac_00000000000000000000000002",
        "remove hac_00000000000000000000000002",
      ],
    ],
  );

  const other = kit({
    email: "me@example.com",
    organization_id: "ws-2",
    organization_name: "Other team",
  });
  const again = await other.handler.signIn(USER, { account: EXISTING.id });
  assert.ok(again.ok);
  const mismatch = (await other.settle(
    (again.value as { login: string }).login,
  )) as { state: string; reason: string | null };
  assert.deepStrictEqual(
    [mismatch.state, mismatch.reason, other.events],
    ["failed", "account_mismatch", ["undo"]],
  );
});
