import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { err, ok, sha256Hex } from "../../../base/mod.ts";
import {
  createKnownSecretRegistry,
  REDACTION_REPLACEMENT,
} from "../../../base/redaction/mod.ts";
import { appCatalogId } from "../../../protocol/a2ui/mod.ts";
import {
  type AcpMessageItem,
  surfaceStates,
} from "../../../protocol/acp/mod.ts";
import {
  MESSAGE_IMAGE_FIELD,
  MESSAGE_IMAGE_PURPOSE,
  sendMessage,
  showSurface,
  updateSurface,
} from "../../../protocol/lophn-agent/mod.ts";
import type {
  AuthenticatedContext,
  Sql,
  Tx,
} from "../../../protocol/server/mod.ts";
import type { BlobRefRegistration } from "../../../protocol/storage/mod.ts";
import type { CommandEnvelope } from "../../storage/ledger/mod.ts";
import { turnSchemaSteps } from "../run-loop/schema.ts";
import { createMessageBodyPreparer } from "../session/message-body.ts";
import { createMessageCommands } from "../session/message-commands.ts";
import { revertSchemaSteps } from "../session/rewind/mod.ts";
import { conversationTestSteps } from "../session/test-steps.ts";
import { readSessionAppCatalogs } from "./catalogs.ts";
import { createSurfaceCommands } from "./commands.ts";
import { appCardSurface } from "./content.ts";
import type { GuiSurfaces } from "./ports.ts";
import { prepareSurface } from "./prepare.ts";

// 사용자 data(대화 기록의 판과 답), 사람이 agent의 대화에 agent 답을 꾸며 넣는 길, 알려진 secret의 저장을 지킨다.
// 바깥 결과(오류 code, messages·ui_surfaces 행, 준비한 본문 bytes)로만 판정한다.

const S = "ses_01hzzzzzzzzzzzzzzzzzzzzzza";
const OTHER = "ses_01hzzzzzzzzzzzzzzzzzzzzzzb";
// 접수하는 메시지 id는 ULID 꼴이다.
// agent 답의 id(1부터)와 겹치지 않게 사람 메시지는 1000부터다.
const mid = (n: number) => `msg_${String(1000 + n).padStart(26, "0")}`;
const KNOWN_SECRET = "known-secret-value-9f3d";

const ctxOf = (actor: string): AuthenticatedContext => ({
  principal: `${actor}:test`,
  actor,
  scope: { operations: [], targets: {} },
  conditions: {},
  credential_ref: `${actor}:test`,
});
const AGENT = ctxOf(`agent:${S}`);
const USER = ctxOf("user");

function ledger() {
  const db = new DatabaseSync(":memory:");
  for (const step of [
    ...conversationTestSteps,
    ...revertSchemaSteps,
    ...turnSchemaSteps,
  ]) {
    db.exec(step.sql);
  }
  const sql: Sql = {
    run: (query, params) => db.prepare(query).run(...params),
    get: (query, params) => db.prepare(query).get(...params) as never,
    all: (query, params) => db.prepare(query).all(...params) as never,
  };
  for (const id of [S, OTHER]) {
    sql.run(
      `insert into sessions (id, agent, lifecycle, created_seq, state_seq)
       values (?, 'lophn', 'open', 1, 1)`,
      [id],
    );
  }
  sql.run(
    `insert into turns (id, session, input_message, state, basis, started_at, limits, mode, state_seq)
     values ('trn_1', ?, 'msg_start', 'running', '{}', '2026-10-17T00:00:00.000Z', '{}', 'attended', 1)`,
    [S],
  );

  // core가 준비한 본문 bytes(hash -> 글). 준비하지 않은 본문의 영구 참조 등록은 거절된다(writer와 같다).
  const prepared = new Map<string, string>();
  const relay = {
    live: (key: { hash: string }) => prepared.has(key.hash),
    async prepare(call: {
      bytes: ReadableStream<Uint8Array>;
      principal: string;
      purpose: string;
    }) {
      const bytes = new Uint8Array(
        await new Response(call.bytes).arrayBuffer(),
      );
      const hash = await sha256Hex(bytes);
      prepared.set(hash, new TextDecoder().decode(bytes));
      return ok({
        preparation: hash,
        principal: call.principal,
        purpose: call.purpose,
        hash,
        size_bytes: bytes.length,
      });
    },
  };
  const registrations: BlobRefRegistration[] = [];
  let ids = 0;
  const tx = {
    sql,
    now: () => "2026-10-17T00:00:00.000Z",
    newId: (prefix: string) =>
      `${prefix}_${String((ids += 1)).padStart(26, "0")}`,
    registerBlobRef(reference: BlobRefRegistration) {
      if (
        reference.source.kind !== "prepared" ||
        !prepared.has(reference.source.blob.hash)
      ) {
        return err({ code: "invalid_input", message: "not prepared" });
      }
      registrations.push(reference);
      return ok({} as never);
    },
  } as unknown as Tx;

  // writer처럼 실패하면 그 command가 쓴 것을 모두 되돌린다.
  const commit = <T extends { ok: boolean }>(run: () => T): T => {
    db.exec("savepoint command");
    const done = run();
    db.exec(done.ok ? "release command" : "rollback to command");
    return done;
  };
  // 이 test는 ledger session만 본다: GUI 탭 길은 handle이 없는 것으로 둔다.
  const noGui: GuiSurfaces = {
    latest: () => undefined,
    recordOf: () => null,
    allowed: () => false,
    hasImage: async () => false,
    post: () =>
      Promise.resolve({
        ok: false as const,
        error: { code: "unavailable" as const, message: "no GUI tab" },
      }),
  };
  const known = createKnownSecretRegistry();
  known.register([KNOWN_SECRET]);
  const deps = {
    snapshot: <T>(read: (lookup: { sql: Sql }) => T) => ok(read({ sql })),
    relay: () => relay,
    known: () => ({
      ready: true,
      match: (text: string) => known.match(text),
      prefixFrom: (text: string) => known.prefixFrom(text),
    }),
    gui: noGui,
    appCatalogs: async () => ok([]),
  };
  const surfaces = createSurfaceCommands();
  const messages = createMessageCommands({
    router: { route: () => ok({ session: S }) },
    directory: {
      find: () => ({ accepting: true, runs_on: null }) as never,
      app: () => null,
    },
  });

  // 준비 단계와 writer command를 차례로 지난다. 준비는 따로 부를 수 있다(두 요청이 같은 판에서 시작한 경우).
  const prepare = (ctx: AuthenticatedContext, envelope: CommandEnvelope) =>
    prepareSurface(deps, ctx, envelope);
  const envelopeOf = (
    route: typeof showSurface | typeof updateSurface,
    input: unknown,
  ) =>
    ({
      command: route.name,
      input,
      idempotency_key: "k",
      compare: {},
      prepared: [],
    }) satisfies CommandEnvelope;
  const write = (ctx: AuthenticatedContext, envelope: CommandEnvelope) => {
    const handler =
      envelope.command === showSurface.name ? surfaces.show : surfaces.update;
    return commit(() =>
      handler.handle(tx, ctx, envelope.input as never, {} as never),
    );
  };
  const post = async (
    ctx: AuthenticatedContext,
    route: typeof showSurface | typeof updateSurface,
    input: unknown,
  ) => {
    const ready = await prepare(ctx, envelopeOf(route, input));
    if (!ready.ok) return ready;
    if (ready.value.via !== "ledger")
      throw new Error("expected the ledger path");
    return write(ctx, ready.value.envelope);
  };
  // 사람의 단추 한 번: 본문을 준비한 뒤(wiring이 writer 앞에서 한다) command가 받는다.
  const preparer = createMessageBodyPreparer({
    relay: () => relay,
    known: () => deps.known(),
  });
  const act = async (
    id: string,
    action: { surface: string; revision: number },
  ) => {
    const ready = await preparer(USER, {
      command: sendMessage.name,
      input: {
        id,
        session: S,
        content: [{ type: "text", text: "Pick A" }],
        delivery: "next_turn",
        refs: [],
        ui_action: {
          ...action,
          component: "b",
          action: "pick",
          context: { n: 1 },
        },
      },
      idempotency_key: "k",
      compare: {},
      prepared: [],
    });
    if (!ready.ok) return ready;
    return commit(() =>
      messages.send.handle(tx, USER, ready.value.input as never, {} as never),
    );
  };
  const count = (table: string) =>
    Number(sql.get(`select count(*) as n from ${table}`, [])!["n"]);
  const answeredBy = (revision: number) =>
    sql.get(
      "select answered_by from ui_surfaces where surface_id = 's1' and revision = ?",
      [revision],
    )!["answered_by"];
  return {
    db,
    sql,
    prepared,
    registrations,
    deps,
    prepare,
    tx,
    messages,
    envelopeOf,
    write,
    post,
    act,
    count,
    answeredBy,
    commit,
  };
}

const show = (surface: string, text = "hello") => ({
  session: S,
  messages: [
    {
      version: "1.0",
      createSurface: {
        surfaceId: surface,
        components: [{ id: "root", component: "Text", text }],
        dataModel: { note: "n" },
      },
    },
  ],
});
const update = (surface: string, note: string) => ({
  session: S,
  surface_id: surface,
  data: { path: "/note", value: note },
});

function code(result: { ok: boolean; error?: { code: string } }) {
  return result.ok ? "ok" : result.error!.code;
}

test("a surface image requires a prepared blob and is owned by the surface message", async () => {
  const t = ledger();
  const db = t.db;
  try {
    const hash = "a".repeat(64);
    const payload = {
      session: S,
      images: [hash],
      messages: [
        {
          version: "1.0",
          createSurface: {
            surfaceId: "photos",
            components: [
              { id: "root", component: "Image", url: "lophn-image:" + hash },
            ],
          },
        },
      ],
    };
    assert.equal(
      code(await t.post(AGENT, showSurface, payload)),
      "invalid_input",
    );
    assert.equal(t.count("messages"), 0);
    assert.equal(t.count("ui_surfaces"), 0);

    t.prepared.set(hash, "test image bytes");
    const result = await t.post(AGENT, showSurface, payload);
    assert.ok(result.ok);
    const reference = t.registrations.find(
      (ref) => ref.field === MESSAGE_IMAGE_FIELD,
    );
    assert.equal(reference?.owner_key, result.value.message);
    assert.equal(reference?.source.kind, "prepared");
    assert.equal(reference.source.blob.hash, hash);
    assert.equal(reference.source.blob.purpose, MESSAGE_IMAGE_PURPOSE);
    assert.equal(reference.source.blob.principal, AGENT.principal);
    assert.equal(t.count("ui_surfaces"), 1);
  } finally {
    db.close();
  }
});

test("사람 action은 마지막 판의 첫 답만 받고, 없는 surface는 not_found, 옛 판·이미 답한 판·rewind가 숨긴 surface는 conflict이며 아무것도 쓰지 않는다", async () => {
  const t = ledger();
  assert.equal(code(await t.post(AGENT, showSurface, show("s1"))), "ok");
  assert.equal(
    code(await t.post(AGENT, updateSurface, update("s1", "x"))),
    "ok",
  );

  const rows: [string, { surface: string; revision: number }, string][] = [
    [
      "옛 앱 카드",
      {
        surface: appCardSurface("msg_legacy", 0, {
          app: "app_orders",
          view: "run",
        }).surface_id,
        revision: 1,
      },
      "not_found",
    ],
    ["없는 surface", { surface: "nope", revision: 1 }, "not_found"],
    ["옛 판", { surface: "s1", revision: 1 }, "conflict"],
  ];
  for (const [name, action, expected] of rows) {
    const before = t.count("messages");
    assert.equal(
      code(
        await t.act(
          mid(100 + rows.findIndex((row) => row[0] === name)),
          action,
        ),
      ),
      expected,
      name,
    );
    assert.equal(t.count("messages"), before, name);
    assert.equal(t.answeredBy(2), null, name);
  }

  // 마지막 판의 첫 action은 받고 같은 transaction에서 답으로 표시한다.
  const first = mid(1);
  assert.equal(code(await t.act(first, { surface: "s1", revision: 2 })), "ok");
  assert.equal(t.answeredBy(2), first);
  assert.ok(t.sql.get("select 1 as x from messages where id = ?", [first]));

  // 이미 답한 판은 다시 받지 않고, 같은 메시지의 재전송은 받는다.
  const before = t.count("messages");
  assert.equal(
    code(await t.act(mid(2), { surface: "s1", revision: 2 })),
    "conflict",
  );
  assert.equal(t.count("messages"), before);
  assert.equal(t.answeredBy(2), first);
  assert.equal(code(await t.act(first, { surface: "s1", revision: 2 })), "ok");

  // 답한 메시지를 줄에서 빼면(RemoveQueuedMessage가 하는 그대로, FK가 답을 비운다) 다시 답할 수 있다.
  t.sql.run("delete from checkpoints where message = ?", [first]);
  t.sql.run("delete from messages where id = ?", [first]);
  assert.equal(t.answeredBy(2), null);
  assert.equal(code(await t.act(mid(3), { surface: "s1", revision: 2 })), "ok");

  // rewind가 surface의 판을 숨기면 그 surface의 update와 action과 같은 id의 show는 conflict다.
  const seq = Number(
    t.sql.get("select max(created_seq) as n from messages", [])!["n"],
  );
  t.sql.run(
    `insert into reverts (id, session, choice, checkpoint, boundary_seq, outcome, preview_hash, result_seq)
     values ('rev_1', ?, 'messages_only', ?, 1, 'applied', ?, ?)`,
    [S, mid(3), "0".repeat(64), seq],
  );
  const hidden = t.count("messages");
  assert.equal(
    code(await t.act(mid(4), { surface: "s1", revision: 2 })),
    "conflict",
  );
  assert.equal(
    code(await t.post(AGENT, updateSurface, update("s1", "y"))),
    "conflict",
  );
  assert.equal(code(await t.post(AGENT, showSurface, show("s1"))), "conflict");
  assert.equal(t.count("messages"), hidden);
  assert.equal(t.count("ui_surfaces"), 2);
  // 새 surface_id로는 다시 보일 수 있다.
  assert.equal(code(await t.post(AGENT, showSurface, show("s2"))), "ok");
});

test("사람의 ShowSurface가 ledger session을 가리키거나 agent가 남의 session을 가리키면 forbidden이고 아무 행도 생기지 않는다", async () => {
  const t = ledger();
  const rows: [string, AuthenticatedContext, string][] = [
    ["사람", USER, S],
    ["남의 session의 agent", ctxOf(`agent:${OTHER}`), S],
    ["자기 session이 아닌 곳", AGENT, OTHER],
  ];
  for (const [name, ctx, session] of rows) {
    const input = { ...show("s1"), session };
    // 준비 단계도 writer command도 각자 거절한다.
    assert.equal(
      code(await t.prepare(ctx, t.envelopeOf(showSurface, input))),
      "forbidden",
      name,
    );
    assert.equal(
      code(t.write(ctx, t.envelopeOf(showSurface, input))),
      "forbidden",
      name,
    );
    assert.equal(t.count("messages"), 0, name);
    assert.equal(t.count("ui_surfaces"), 0, name);
  }
});

test("같은 마지막 판에서 시작한 두 UpdateSurface 가운데 하나만 새 판이 되고 다른 하나는 conflict다", async () => {
  const t = ledger();
  assert.equal(code(await t.post(AGENT, showSurface, show("s1"))), "ok");

  const a = await t.prepare(
    AGENT,
    t.envelopeOf(updateSurface, update("s1", "a")),
  );
  const b = await t.prepare(
    AGENT,
    t.envelopeOf(updateSurface, update("s1", "b")),
  );
  assert.ok(
    a.ok && b.ok && a.value.via === "ledger" && b.value.via === "ledger",
  );
  assert.equal(
    code(t.write(AGENT, (a.value as { envelope: CommandEnvelope }).envelope)),
    "ok",
  );
  assert.equal(
    code(t.write(AGENT, (b.value as { envelope: CommandEnvelope }).envelope)),
    "conflict",
  );

  const rows = t.sql.all(
    "select revision, messages from ui_surfaces order by revision",
    [],
  );
  assert.deepEqual(
    rows.map((row) => row["revision"]),
    [1, 2],
  );
  assert.ok(String(rows[1]!["messages"]).includes('"a"'));
  assert.equal(t.count("messages"), 2);
});

test("알려진 secret 값이 든 surface 글·data model 값과 action context는 저장되는 본문 bytes에 없다", async () => {
  const t = ledger();
  const ready = await t.prepare(
    AGENT,
    t.envelopeOf(showSurface, {
      session: S,
      messages: [
        {
          version: "1.0",
          createSurface: {
            surfaceId: "s1",
            components: [
              { id: "root", component: "Text", text: `key ${KNOWN_SECRET}` },
            ],
            dataModel: { note: KNOWN_SECRET },
          },
        },
      ],
    }),
  );
  assert.ok(ready.ok && ready.value.via === "ledger");
  const stored = [...t.prepared.values()].join("\n");
  assert.ok(stored.includes(REDACTION_REPLACEMENT));
  assert.ok(!stored.includes(KNOWN_SECRET));
  // writer가 같은 bytes를 다시 만들어 등록한다(redaction을 거친 입력으로).
  assert.equal(
    code(
      t.write(AGENT, (ready.value as { envelope: CommandEnvelope }).envelope),
    ),
    "ok",
  );
  const row = t.sql.get("select messages from ui_surfaces", [])!;
  assert.ok(!String(row["messages"]).includes(KNOWN_SECRET));

  // action context(사람이 칸에 친 값)도 저장 전에 가려진다.
  const prepare = createMessageBodyPreparer({
    relay: () => t.deps.relay(),
    known: () => t.deps.known(),
  });
  t.prepared.clear();
  const sent = await prepare(USER, {
    command: sendMessage.name,
    input: {
      id: mid(5),
      session: S,
      content: [{ type: "text", text: "Pick" }],
      delivery: "next_turn",
      refs: [],
      ui_action: {
        surface: "s1",
        revision: 1,
        component: "b",
        action: "pick",
        context: { token: KNOWN_SECRET },
      },
    },
    idempotency_key: "k",
    compare: {},
    prepared: [],
  });
  assert.ok(sent.ok);
  const body = [...t.prepared.values()].join("\n");
  assert.ok(body.includes(REDACTION_REPLACEMENT));
  assert.ok(!body.includes(KNOWN_SECRET));
  assert.ok(!JSON.stringify(sent.value.input).includes(KNOWN_SECRET));
  // writer는 redaction을 거친 입력에서 같은 bytes를 만들어 받는다.
  assert.equal(
    code(
      t.commit(() =>
        t.messages.send.handle(
          t.tx,
          USER,
          sent.value.input as never,
          {} as never,
        ),
      ),
    ),
    "ok",
  );
});

test("session command scope filters catalogs before surface preparation", async () => {
  const t = ledger();
  const own = "app_01hzzzzzzzzzzzzzzzzzzzzzza";
  const reached = "app_01hzzzzzzzzzzzzzzzzzzzzzzb";
  const inaccessible = "app_01hzzzzzzzzzzzzzzzzzzzzzzc";
  const deployments = [
    { app: reached, skill: "published" },
    { app: inaccessible, skill: "old-skill" },
  ];
  const read = async () =>
    ok({
      public_skills: ["published"],
      components: [{ name: "run", description: "Show a run" }],
    });
  try {
    for (const [workspace, visible, hidden] of [
      [{ kind: "app", id: own } as const, own, reached],
      [null, reached, inaccessible],
    ] as const) {
      const deps = {
        ...t.deps,
        appCatalogs: () => readSessionAppCatalogs(workspace, deployments, read),
      };
      for (const app of [visible, hidden]) {
        for (const override of [false, true]) {
          const catalogId = appCatalogId(app);
          const input = {
            session: S,
            messages: [
              {
                version: "1.0",
                createSurface: {
                  surfaceId: "scoped",
                  ...(override ? {} : { catalogId }),
                  components: [
                    {
                      id: "root",
                      component: "run",
                      ...(override ? { "@catalogId": catalogId } : {}),
                    },
                  ],
                },
              },
            ],
          };
          const envelope = t.envelopeOf(showSurface, input);
          assert.equal(
            code(await prepareSurface(deps, USER, envelope)),
            "forbidden",
          );
          const prepared = await prepareSurface(deps, AGENT, envelope);
          if (app === visible) assert.ok(prepared.ok, JSON.stringify(prepared));
          else {
            assert.ok(!prepared.ok);
            assert.equal(prepared.error.code, "invalid_input");
            assert.match(
              JSON.stringify(prepared.error.details),
              /unknown catalog/,
            );
          }
        }
      }
    }
    const reserved = await t.prepare(
      AGENT,
      t.envelopeOf(showSurface, show("app-card-msg-0")),
    );
    assert.ok(!reserved.ok);
    assert.equal(reserved.error.code, "invalid_input");
    assert.match(
      JSON.stringify(reserved.error.details),
      /createSurface.surfaceId/,
    );
  } finally {
    t.db.close();
  }
});

test("projected app cards keep only app props and are locked when read", () => {
  const app = "app_01hzzzzzzzzzzzzzzzzzzzzzza";
  const surface = appCardSurface("msg_legacy", 2, {
    app,
    view: "run",
    params: {
      id: "bad",
      component: "wrong",
      "@catalogId": "bad",
      "@other": false,
      status: "ready",
    },
  });
  assert.deepEqual(surface, {
    surface_id: "app-card-msg_legacy-2",
    revision: 1,
    messages: [
      {
        version: "1.0",
        createSurface: {
          surfaceId: "app-card-msg_legacy-2",
          catalogId: appCatalogId(app),
          components: [{ id: "root", component: "run", status: "ready" }],
          dataModel: {},
        },
      },
    ],
  });
  const item = {
    kind: "message",
    id: "msg_legacy",
    seq: 1,
    at: "2026-10-17T00:00:00.000Z",
    actor: "agent",
    sender: null,
    call: null,
    reply_to: null,
    delivery: "next_turn",
    origin: null,
    turn: null,
    content: [],
    reasoning: null,
    complete: true,
    surfaces: [surface],
  } satisfies AcpMessageItem;
  assert.deepEqual(
    surfaceStates([item], []).get(surface.surface_id)?.answered,
    new Set([1]),
  );
});

test("실패한 surface action turn을 새 메시지로 retry하면 같은 판을 다시 답할 수 있고 완료된 turn은 conflict다", async () => {
  const t = ledger();
  assert.equal(code(await t.post(AGENT, showSurface, show("s1"))), "ok");
  const first = mid(1);
  assert.equal(code(await t.act(first, { surface: "s1", revision: 1 })), "ok");
  assert.equal(t.answeredBy(1), first);

  // turn이 아직 실패하지 않았으면 conflict다.
  assert.equal(
    code(await t.act(mid(2), { surface: "s1", revision: 1 })),
    "conflict",
  );

  // 그 메시지의 turn이 실패로 끝나면 새 메시지로 retry(재답변)가 허용된다.
  t.sql.run(
    `insert into turns (id, session, input_message, state, basis, started_at, limits, mode, finished_at, outcome_kind, outcome_reason, result, state_seq)
     values ('trn_fail', ?, ?, 'finished', '{}', '2026-10-17T00:00:00Z', '{}', 'attended', '2026-10-17T00:00:01Z', 'failed', 'boom', '{}', 1)`,
    [S, first],
  );
  const retried = mid(3);
  assert.equal(
    code(await t.act(retried, { surface: "s1", revision: 1 })),
    "ok",
  );
  assert.equal(t.answeredBy(1), retried);
});
