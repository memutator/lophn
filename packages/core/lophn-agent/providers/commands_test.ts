import assert from "node:assert/strict";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { err, ok } from "../../../base/mod.ts";
import {
  type AuthenticatedContext,
  type RequestContext,
  type Sql,
  type Tx,
} from "../../../protocol/server/mod.ts";
import { createObjectGraphMain } from "../../object-graph/main.ts";
import { objectGraph } from "../../object-graph/ports.ts";
import { createObjectRegistry } from "../../object-graph/registry.ts";
import { createObjectGraphTx } from "../../object-graph/remove.ts";
import { afterCommit } from "../../storage/ledger/after-commit.ts";
import { SESSION_ACCOUNT_REFERENCES } from "../session/credential-pin.ts";
import { createProviderCommands } from "./commands.ts";
import { builtinProviderDefinition } from "./definitions.ts";
import { providerSecretsCleanup } from "./login.ts";
import { PROVIDER_ACCOUNT_DECLARATIONS } from "./objects.ts";
import {
  providerCodexModelVersionSchemaSteps,
  providerMultiCredentialsSchemaSteps,
  providerReportedModelLimitsSchemaSteps,
  providerSchemaSteps,
} from "./schema.ts";
import { loadProvider } from "./store.ts";
import { OBJECT_REMOVALS_SCHEMA_STEP } from "../../object-graph/schema.ts";

const ID = "pvd_00000000000000000000000001";
const CRD_1 = "crd_00000000000000000000000001";
const CRD_2 = "crd_00000000000000000000000002";
const CRD_3 = "crd_00000000000000000000000003";
const user = { actor: "user" } as RequestContext;

function fakeTx(): { tx: Tx; inserts: unknown[][] } {
  const inserts: unknown[][] = [];
  const tx = {
    now: () => "2026-01-01T00:00:00.000Z",
    sql: {
      get: () => undefined,
      run: (_query: string, params: unknown[]) => inserts.push(params),
    },
  } as unknown as Tx;
  return { tx, inserts };
}

function connect(secret: string) {
  const definition = builtinProviderDefinition("anthropic");
  assert.ok(definition.ok);
  const { tx, inserts } = fakeTx();
  const result = createProviderCommands().connect.handle(
    tx,
    user,
    {
      id: ID,
      name: "Anthropic",
      definition: definition.value,
      endpoint: "https://api.anthropic.com",
      protocol: "anthropic-messages",
      auth_kind: "api_key",
      credential: { secret },
    } as never,
    undefined as never,
  );
  return { result, inserts };
}

test("Connect는 provider.<crd_id>가 아닌 secret 이름을 거절하고 row를 남기지 않는다", () => {
  for (const name of [
    "app.other.token",
    "provider.crd_00000000000000000000000002",
  ]) {
    const { result, inserts } = connect(name);
    assert.ok(!result.ok);
    assert.deepStrictEqual(result.error.code, "invalid_input");
    assert.deepStrictEqual(inserts, []);
  }
  const { result, inserts } = connect(`provider.${CRD_1}`);
  assert.ok(result.ok);
  assert.deepStrictEqual(result.value.provider.credential.secret_ref, {
    name: `provider.${CRD_1}`,
  });
  assert.deepStrictEqual(inserts.length, 2);
});

test("같은 이메일의 두 조직은 두 행이고, 같은 계정 추가는 duplicate_account, 다른 계정으로 다시 로그인은 account_mismatch다", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(OBJECT_REMOVALS_SCHEMA_STEP.sql);
  for (const step of [
    ...providerSchemaSteps,
    ...providerReportedModelLimitsSchemaSteps,
    ...providerMultiCredentialsSchemaSteps,
    ...providerCodexModelVersionSchemaSteps,
  ]) {
    db.exec(step.sql);
  }
  const sql: Sql = {
    run: (query, params) => db.prepare(query).run(...params),
    get: (query, params) => db.prepare(query).get(...params) as never,
    all: (query, params) => db.prepare(query).all(...params) as never,
  };
  let tick = 0;
  const tx = {
    now: () => `2026-11-21T00:00:0${++tick}.000Z`,
    sql,
  } as unknown as Tx;
  const commands = createProviderCommands();
  const anthropic = builtinProviderDefinition("anthropic");
  assert.ok(anthropic.ok);
  const account = (organization: string) => ({
    id: "acct-a",
    email: "A@example.com",
    organization_id: organization,
    organization_name: organization,
    project_id: null,
  });
  const c1 = commands.connect.handle(
    tx,
    user,
    {
      id: ID,
      name: "Anthropic",
      definition: anthropic.value,
      endpoint: "https://api.anthropic.com",
      protocol: "anthropic-messages",
      credential_id: CRD_1,
      auth_kind: "oauth",
      credential: { secret: `provider.${CRD_1}` },
      expires_at: "2026-11-21T01:00:00.000Z",
      account: account("org-personal"),
    } as never,
    undefined as never,
  );
  assert.ok(c1.ok);
  const add = (id: string, org: string, revision: number) =>
    commands.addCredential.handle(
      tx,
      user,
      {
        provider: ID,
        credential_id: id,
        auth_kind: "oauth",
        credential: { secret: `provider.${id}` },
        expires_at: "2026-11-21T02:00:00.000Z",
        account: { ...account(org), email: "a@example.com" },
      } as never,
      { revision },
    );
  // 같은 이메일·계정의 다른 조직은 새 행이고, 기본으로 active를 바꾸지 않는다.
  const second = add(CRD_2, "org-work", c1.value.provider.revision);
  assert.ok(second.ok);
  assert.equal(second.value.outcome, "added");
  assert.equal(second.value.provider.credential.id, CRD_1);
  assert.deepEqual(
    second.value.provider.credentials.map((item) => item.id),
    [CRD_1, CRD_2],
  );
  // 같은 계정·조직을 다시 넣으면 거절하고 행은 그대로다.
  const again = add(CRD_3, "org-personal", second.value.provider.revision);
  assert.ok(!again.ok);
  assert.equal(again.error.code, "conflict");
  assert.equal(
    (again.error.details as { reason: string }).reason,
    "duplicate_account",
  );
  // Use를 눌러도 순서는 등록 순이다.
  const used = commands.activateCredential.handle(
    tx,
    { actor: "agent" } as RequestContext,
    { provider: ID, credential: CRD_2 } as never,
    { revision: second.value.provider.revision },
  );
  assert.ok(used.ok);
  assert.equal(used.value.provider.credential.id, CRD_2);
  assert.deepEqual(
    used.value.provider.credentials.map((item) => item.id),
    [CRD_1, CRD_2],
  );
  // CRD_1을 다른 조직 계정으로 다시 로그인하면 거절하고 그 행은 그대로다.
  const before = loadProvider(sql, ID);
  assert.ok(before.ok && before.value !== null);
  const mismatch = commands.reauthenticateCredential.handle(
    tx,
    user,
    {
      provider: ID,
      credential: CRD_1,
      expires_at: "2026-11-21T03:00:00.000Z",
      account: account("org-work"),
    } as never,
    { revision: used.value.provider.revision },
  );
  assert.ok(!mismatch.ok);
  assert.equal(
    (mismatch.error.details as { reason: string }).reason,
    "account_mismatch",
  );
  const after = loadProvider(sql, ID);
  assert.ok(after.ok);
  assert.deepEqual(after.value, before.value);
});

// 입력(command)부터 그래프 실행과 commit 뒤 정리까지 이어 본다. 지운 credential의 secret 셋만 지워지고, 그 credential을 고정한 session 행은
// 남아 다음 turn이 다른 계정으로 넘어가지 않는다(읽는 쪽이 멈춘다).
test("credential을 지우면 그 credential의 secret 셋만 지워지고 고정한 session 행은 남는다", async () => {
  const db = new DatabaseSync(":memory:");
  db.exec(OBJECT_REMOVALS_SCHEMA_STEP.sql);
  for (const step of [
    ...providerSchemaSteps,
    ...providerReportedModelLimitsSchemaSteps,
    ...providerMultiCredentialsSchemaSteps,
    ...providerCodexModelVersionSchemaSteps,
  ]) {
    db.exec(step.sql);
  }
  db.exec(
    "create table sessions (id text primary key, title text, credentials text)",
  );
  const sql: Sql = {
    run: (query, params) => db.prepare(query).run(...params),
    get: (query, params) => db.prepare(query).get(...params) as never,
    all: (query, params) => db.prepare(query).all(...params) as never,
  };
  const registry = createObjectRegistry([
    PROVIDER_ACCOUNT_DECLARATIONS,
    SESSION_ACCOUNT_REFERENCES,
  ]);
  assert.ok(registry.ok);
  const pushed: { topic: string; data: unknown }[] = [];
  const tx = {
    now: () => "2026-11-21T00:00:00.000Z",
    sql,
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
  const commands = createProviderCommands();
  const definition = builtinProviderDefinition("anthropic");
  assert.ok(definition.ok);
  const connected = commands.connect.handle(
    tx,
    user,
    {
      id: ID,
      name: "Anthropic",
      definition: definition.value,
      endpoint: "https://api.anthropic.com",
      protocol: "anthropic-messages",
      credential_id: CRD_1,
      auth_kind: "api_key",
      credential: { secret: `provider.${CRD_1}` },
    } as never,
    undefined as never,
  );
  assert.ok(connected.ok);
  const added = commands.addCredential.handle(
    tx,
    user,
    {
      provider: ID,
      credential_id: CRD_2,
      auth_kind: "api_key",
      credential: { secret: `provider.${CRD_2}` },
    } as never,
    { revision: connected.value.provider.revision },
  );
  assert.ok(added.ok);
  db.prepare(
    "insert into sessions (id, title, credentials) values ('ses_1', 'work', ?)",
  ).run(JSON.stringify({ [ID]: { credential: CRD_2, source: "explicit" } }));
  // 계정마다 막힌 model 줄이 있다. 지운 계정의 줄만 가야 한다(FK가 있어 지우는 순서도 틀리면 실패한다).
  for (const crd of [CRD_1, CRD_2]) {
    db.prepare(
      "insert into provider_credential_model_blocks (credential, model_name, reason) values (?, 'm', 'retired')",
    ).run(crd);
  }
  assert.deepStrictEqual(
    registry.value.others("provider_account").map((one) => one.name),
    ["lophn-agent.sessions.credentials"],
  );
  assert.deepStrictEqual(
    SESSION_ACCOUNT_REFERENCES.references![0]!.find(sql, CRD_2),
    [{ id: "ses_1", label: "work" }],
  );

  const secrets = new Map<string, string>();
  for (const crd of [CRD_1, CRD_2]) {
    for (const suffix of ["", ".refresh", ".meta"]) {
      secrets.set(`provider.${crd}${suffix}`, "x");
    }
  }
  const graph = createObjectGraphMain({
    registry: registry.value,
    settings: () => ({ get: () => undefined }) as never,
    settingsUpdate: () => ok({ rejected: [] }),
    publish: () => {},
    clock: { now: () => "2026-11-21T00:00:00.000Z", nowMs: () => 0 },
    newKey: () => "k",
    context: {} as never,
    writer: () => {
      throw new Error("not used");
    },
    log: () => {},
    clearJournal: () => ok(undefined),
    schedule: () => () => {},
  });
  graph.main.cleanup(
    providerSecretsCleanup({
      get: (name) =>
        secrets.has(name)
          ? ok(secrets.get(name)!)
          : err({ code: "not_found", message: "no secret" }),
      put: async () => ok({} as never),
      delete: async (name) => {
        secrets.delete(name);
        return ok({} as never);
      },
    }),
  );
  const writer = graph.writer({
    command: async () => {
      pushed.length = 0;
      const removed = commands.removeCredential.handle(
        tx,
        user,
        { provider: ID, credential: CRD_2 },
        { revision: added.value.provider.revision },
      );
      return removed.ok
        ? ok({
            result: removed.value,
            replayed: false,
            first_seq: null,
            last_seq: null,
            after_commit: [...pushed],
          })
        : removed;
    },
  } as never);
  const done = await writer.command({} as AuthenticatedContext, {} as never);
  assert.ok(done.ok);

  assert.deepStrictEqual(
    db
      .prepare("select id from provider_credentials")
      .all()
      .map((r) => r["id"]),
    [CRD_1],
  );
  assert.deepStrictEqual(
    db
      .prepare("select credential from provider_credential_model_blocks")
      .all()
      .map((r) => r["credential"]),
    [CRD_1],
  );
  assert.deepStrictEqual([...secrets.keys()].sort(), [
    `provider.${CRD_1}`,
    `provider.${CRD_1}.meta`,
    `provider.${CRD_1}.refresh`,
  ]);
  assert.strictEqual(
    db.prepare("select count(*) as n from sessions").get()!["n"],
    1,
  );
});
