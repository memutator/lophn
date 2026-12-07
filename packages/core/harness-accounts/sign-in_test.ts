import assert from "node:assert/strict";
import {
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  readlink,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { err, ok } from "../../base/mod.ts";
import {
  type HarnessAccount,
  type HarnessAccountHarness,
  removeHarnessAccount,
  useHarnessAccount,
} from "../../protocol/coding-agent/harness-accounts.ts";
import type { AuthenticatedContext, Tx } from "../../protocol/server/mod.ts";
import { createObjectGraphMain } from "../object-graph/main.ts";
import { objectGraph } from "../object-graph/ports.ts";
import { createObjectRegistry } from "../object-graph/registry.ts";
import { createObjectGraphTx } from "../object-graph/remove.ts";
import { SESSION_ACCOUNT_REFERENCES } from "../lophn-agent/session/credential-pin.ts";
import { afterCommit } from "../storage/ledger/after-commit.ts";
import { createHarnessAccountCommands } from "./commands.ts";
import {
  accountFolder,
  prepareAccountFolder,
  removeAccountFolder,
} from "./layout.ts";
import { HARNESS_ACCOUNT_DECLARATIONS } from "./objects.ts";
import { HARNESS_ACCOUNTS_SCHEMA_STEP } from "./schema.ts";
import {
  type AccountLayout,
  type Identity,
  withHarnessAccounts,
} from "./sign-in.ts";
import { listHarnessAccounts } from "./store.ts";
import { OBJECT_REMOVALS_SCHEMA_STEP } from "../object-graph/schema.ts";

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
          pid: 1,
          onStdout: () => {},
          onStderr: () => {},
          write: () => {},
          end: () => {},
          kill: () => {},
          onExit: (listener) => queueMicrotask(() => listener(0)),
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

// 폴더 안의 모든 것을 link를 따라가지 않고 적는다.
async function snapshot(root: string): Promise<Record<string, string>> {
  const found: Record<string, string> = {};
  async function walk(path: string, name: string): Promise<void> {
    const info = await lstat(path);
    if (info.isSymbolicLink()) found[name] = `link:${await readlink(path)}`;
    else if (info.isDirectory()) {
      found[name] = "dir";
      for (const child of await readdir(path)) {
        await walk(join(path, child), `${name}/${child}`);
      }
    } else found[name] = await readFile(path, "utf8");
  }
  await walk(root, "");
  return found;
}

// 입력(writer 앞 처리기)부터 command, 그래프 실행, commit 뒤 정리까지 이어 본다. 준비는 SQLite 하나와 임시 폴더(가짜 기본 폴더 포함)다.
test("active 계정을 지우면 그 계정의 행과 폴더만 없어지고 기본 폴더와 다른 계정은 그대로이며 고정한 session은 남고 active는 기본 로그인이다", async () => {
  const root = await mkdtemp(join(tmpdir(), "lophn-harness-remove-"));
  try {
    const home = join(root, "home");
    const data = join(root, "data");
    const defaultFolder = join(home, ".claude");
    await mkdir(join(defaultFolder, "projects", "p"), { recursive: true });
    await writeFile(join(defaultFolder, "projects", "p", "a.jsonl"), "talk");
    await mkdir(data);
    const folderOf = (harness: HarnessAccountHarness, id: string) =>
      accountFolder(data, harness, id);
    const GONE = "hac_00000000000000000000000001";
    const KEPT = "hac_00000000000000000000000002";
    const db = new DatabaseSync(":memory:");
    db.exec(OBJECT_REMOVALS_SCHEMA_STEP.sql);
    db.exec(HARNESS_ACCOUNTS_SCHEMA_STEP.sql);
    db.exec(
      "create table sessions (id text primary key, title text, credentials text, harness_account text)",
    );
    for (const [id, active] of [
      [GONE, 1],
      [KEPT, 0],
    ] as const) {
      db.prepare(
        `insert into harness_accounts (id, harness, label, email, active, created_at, revision)
         values (?, 'claude-code', null, ?, ?, '2026-11-29T00:00:00.000Z', 1)`,
      ).run(id, `${id}@example.com`, active);
      const prepared = await prepareAccountFolder({
        harness: "claude-code",
        id,
        folder: folderOf("claude-code", id),
        defaultFolder,
        home,
        now: "2026-11-29T00:00:00.000Z",
      });
      assert.ok(prepared.ok);
    }
    db.prepare(
      "insert into sessions (id, title, harness_account) values ('ses_1', 'work', ?)",
    ).run(GONE);
    const rows = (text: string) =>
      db
        .prepare(text)
        .all()
        .map((row) => ({ ...row }));
    const defaultBefore = await snapshot(home);
    const keptBefore = await snapshot(folderOf("claude-code", KEPT));

    const layout = {
      folderOf,
      remove: (harness: HarnessAccountHarness, id: string) =>
        removeAccountFolder({ folder: folderOf(harness, id), harness, id }),
      inUse: async () => false,
    } as unknown as AccountLayout;
    const registry = createObjectRegistry([
      HARNESS_ACCOUNT_DECLARATIONS,
      SESSION_ACCOUNT_REFERENCES,
    ]);
    assert.ok(registry.ok);
    const graph = createObjectGraphMain({
      registry: registry.value,
      settings: () => ({ get: () => undefined }) as never,
      settingsUpdate: () => ok({ rejected: [] }),
      publish: () => {},
      clock: { now: () => "2026-11-29T00:00:00.000Z", nowMs: () => 0 },
      newKey: () => "k",
      context: {} as never,
      writer: () => {
        throw new Error("not used");
      },
      log: () => {},
      clearJournal: () => ok(undefined),
      schedule: () => () => {},
    });
    // wiring가 등록하는 정리와 같다: 행이 지워진 뒤라 harness를 모르므로 두 자리를 다 부른다.
    graph.main.cleanup({
      kind: "harness_account",
      name: "harness-accounts.folder",
      on: "removed",
      async run(id) {
        for (const harness of ["claude-code", "codex"] as const) {
          const removed = await layout.remove(harness, id);
          if (!removed.ok) return removed;
        }
        return ok(undefined);
      },
    });
    const commands = createHarnessAccountCommands();
    const handlers = {
      [removeHarnessAccount.name]: commands.remove,
      [useHarnessAccount.name]: commands.use,
    } as Record<string, (typeof commands)["remove"]>;
    const pushed: { topic: string; data: unknown }[] = [];
    const tx = {
      sql: {
        run: (text: string, params: never[]) => {
          const done = db.prepare(text).run(...params);
          return {
            changes: done.changes,
            lastInsertRowid: done.lastInsertRowid,
          };
        },
        get: (text: string, params: never[]) =>
          db.prepare(text).get(...params) as Record<string, never> | undefined,
        all: (text: string, params: never[]) =>
          db.prepare(text).all(...params) as Record<string, never>[],
      },
      now: () => "2026-11-29T00:00:00.000Z",
      port: (key: unknown) =>
        key === objectGraph
          ? createObjectGraphTx(tx, registry.value)
          : key === afterCommit
            ? {
                push: (topic: string, data: unknown) =>
                  pushed.push({ topic, data }),
              }
            : undefined,
    } as unknown as Tx;
    const inner = {
      command: async (
        ctx: AuthenticatedContext,
        envelope: { command: string; input: unknown },
      ) => {
        pushed.length = 0;
        const handler = handlers[envelope.command]!;
        const done = (handler.handle as (...a: unknown[]) => unknown)(
          tx,
          ctx,
          envelope.input,
          {},
        ) as ReturnType<typeof ok>;
        return done.ok
          ? ok({
              result: done.value,
              replayed: false,
              first_seq: null,
              last_seq: null,
              after_commit: [...pushed],
            })
          : done;
      },
    };
    const handler = withHarnessAccounts(graph.writer(inner as never), {
      layout,
      accounts: async () =>
        ok(
          listHarnessAccounts({ ...tx.sql, all: tx.sql.all, get: tx.sql.get }),
        ),
      newKey: () => "idk_1",
    } as never);

    const removed = await handler.command(USER, {
      command: removeHarnessAccount.name,
      input: { account: GONE },
      idempotency_key: "idk_0",
      compare: {},
      prepared: [],
    });
    assert.ok(removed.ok, JSON.stringify(!removed.ok && removed.error));

    await assert.rejects(lstat(folderOf("claude-code", GONE)), {
      code: "ENOENT",
    });
    assert.deepStrictEqual(await snapshot(home), defaultBefore);
    assert.deepStrictEqual(
      await snapshot(folderOf("claude-code", KEPT)),
      keptBefore,
    );
    assert.deepStrictEqual(rows("select id, active from harness_accounts"), [
      { id: KEPT, active: 0 },
    ]);
    assert.deepStrictEqual(rows("select id, harness_account from sessions"), [
      { id: "ses_1", harness_account: GONE },
    ]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
