// 세 질문
// - contract: boundary `sdk`·`app-runtime`(`update.decide`는 home lophn의 결정을 review·follow_up_items로 남기고 update면 같은 동작으로
//   대상 workspace의 lophn을 그 home session의 자식으로 열어 handoff를 맡기며 그 응답이 home session에 돌아온다. `follow_up.report`는 대상
//   workspace lophn이 자기 workspace의 항목 결과만 낸다).
// - 현실적 회귀: handoff 글에 판·메모·follow-up ID·ownership-split 안내가 빠지는 것, handoff가 자식이 아니라 팀 밖 session을 열어 결과가 home에
//   돌아오지 않는 것, 앱 lophn이 남의 앱 follow-up 결과를 쓰는 것, 그대로 두기로 한 앱의 `unreviewed`가 남는 것.
// - 왜 지금 test로 못 잡나: unit은 fake router와 sqlite만 본다. 메인 스레드 handler가 설치 사본과 메모 file을 읽고, 쓰기 앞
//   처리기와 machine 자격, call 본문 준비, Router(spawn)를 지나 받는 앱 session의 첫 입력이 되고 그 응답이 home session의 새 입력으로 돌아오는
//   길은 process를 건너야 보인다.
//
// 앱은 셋이다: Masup(update, 항목 하나), Mahas(leave), Other(update). 앞서 깐 설치 사본의
// 지금 판을 지원 하한 판 이름으로 복사해 세 앱이 그 판을 고정한다(하한 아래면 required라 하한이 가장 옛 `available`이다).
import assert from "node:assert/strict";
import { chmod, cp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { workspaceUpdateStatus } from "../../packages/protocol/apps/updates.ts";
import {
  lophnIdOf,
  receivedMessageList,
  workspaceSessionList,
  workspaceSessionRead,
} from "../../packages/protocol/lophn-agent/mod.ts";
import {
  approveActivation,
  deliverRelease,
  startTestApp,
  type TestApp,
  waitRunning,
} from "../support/app/activate.ts";
import { appCoreEnv } from "../support/app/deps.ts";
import {
  connectFakeProvider,
  openLophnSession,
  say,
  until,
  waitTurnEnd,
} from "../support/core/human.ts";
import { bootCore, type Core, createRun } from "../support/core/mod.ts";
import { lophnCall, lophnCommands } from "../support/fake-server/lophn.ts";
import {
  type JournalEntry,
  type Step,
  startFakeServer,
} from "../support/fake-server/mod.ts";
import { idIn, lastToolResult } from "../support/fake-server/probe.ts";

// 설치된 `@lophn/agent`의 지금 판과 지원 하한이다. 앱은 하한 판을 고정하고 지금 판의 메모가 `unreviewed`로 나온다.
async function agentVersions(core: Core) {
  const root = `${core.run.home}/sdk/agent`;
  const current = (await readdir(root))
    .filter((name) => /^\d+\.\d+\.\d+$/.test(name))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    .at(-1)!;
  const manifest = JSON.parse(
    await readFile(`${root}/${current}/package.json`, "utf8"),
  );
  return { root, current, pinned: manifest.lophn.supported_from as string };
}

// 설치 사본은 지금 판 하나뿐이라, 앱이 하한 판을 고정할 수 있게 같은 bytes를 하한 판 이름으로 복사한다.
async function installOldCopy(core: Core) {
  const { root, current, pinned } = await agentVersions(core);
  const to = `${root}/${pinned}`;
  await cp(`${root}/${current}`, to, { recursive: true });
  await chmod(to, 0o755);
  const manifest = `${to}/package.json`;
  await chmod(manifest, 0o644);
  await writeFile(
    manifest,
    (await readFile(manifest, "utf8")).replace(`"${current}"`, `"${pinned}"`),
  );
  return { current, pinned };
}

const pinTo = (current: string, pinned: string) => async (dir: string) => {
  // lock이 지금 판을 가리키면 준비의 `npm ci`가 거절한다. 없으면 `npm install`이 새로 만든다.
  await rm(`${dir}/package-lock.json`, { force: true });
  for (const [file, from, to] of [
    ["package.json", `agent/${current}"`, `agent/${pinned}"`],
    [
      "lophn.ts",
      `"@lophn/agent", version: "${current}"`,
      `"@lophn/agent", version: "${pinned}"`,
    ],
  ] as const) {
    const text = await readFile(`${dir}/${file}`, "utf8");
    if (!text.includes(from)) throw new Error(`${file}에 patch 자리가 없다`);
    await writeFile(`${dir}/${file}`, text.replace(from, to));
  }
};

async function activate(
  core: Core,
  fake: Awaited<ReturnType<typeof startFakeServer>>,
  options: { name: string; slug: string },
  patch: (dir: string) => Promise<void>,
): Promise<TestApp> {
  const app = await startTestApp(core, fake, { ...options, patch });
  const { release } = await deliverRelease(core, fake, app, {
    goal: "Make the first release of the app",
  });
  await approveActivation(core, app, "allow");
  await waitRunning(core, app, release);
  return app;
}

const tool = (id: string, line: string, input?: unknown): Step => ({
  reply: { kind: "tool", calls: [lophnCall(id, line, input)] },
});

// 그 tool call의 결과(tool_result 글의 JSON)다. 뒤 요청의 history에 실려 있다.
function resultOf(entries: JournalEntry[], id: string) {
  for (const entry of entries.toReversed()) {
    const raw = lastToolResult(entry, id);
    if (raw !== undefined) {
      return JSON.parse(raw) as {
        status: string;
        code: string;
        content: {
          calls: string[];
          follow_ups: { id: string; title: string }[];
          handoff_sessions: string[];
        };
      };
    }
  }
  throw new Error(`tool call ${id}의 결과가 없다`);
}

test("E2E home lophn의 update.decide 결정은 review와 follow_up_items로 남고 update는 그 앱의 lophn을 자식으로 열어 맡기며 응답이 home에 돌아오고, 앱 lophn은 자기 앱의 follow-up 결과만 낸다", async () => {
  const run = await createRun();
  const fake = await startFakeServer();
  let core: Core | undefined;
  try {
    core = await bootCore(run, { env: await appCoreEnv() });
    const c = core;
    await connectFakeProvider(c, fake);
    const { current, pinned } = await installOldCopy(c);
    const patch = pinTo(current, pinned);
    const masup = await activate(
      c,
      fake,
      { name: "Masup", slug: "masup" },
      patch,
    );
    const mahas = await activate(
      c,
      fake,
      { name: "Mahas", slug: "mahas" },
      patch,
    );
    const other = await activate(
      c,
      fake,
      { name: "Other", slug: "other" },
      patch,
    );
    fake.reset();

    const ledger = () =>
      new DatabaseSync(`${run.home}/lophn.db`, { readOnly: true });
    const rows = (sql: string) => {
      const db = ledger();
      try {
        return db.prepare(sql).all() as Record<string, unknown>[];
      } finally {
        db.close();
      }
    };
    const updateStatus = async () => await c.call(workspaceUpdateStatus, {});
    const statusByApp = async () =>
      new Map((await updateStatus()).apps.map((app) => [app.app, app]));
    const note = `agent-${current}.md`;
    const items = [
      {
        title: "Daily total in tray",
        proposal: "Show today's total from the tray popup.",
        source_ref: note,
      },
    ];

    // 처음에는 어느 앱도 결정이 없고 지금 판의 메모가 모두 `unreviewed`다.
    const initial = await updateStatus();
    assert.strictEqual(initial.workspace_summary.active_apps, 3);
    assert.deepStrictEqual(initial.open_follow_ups, []);
    const initialByApp = new Map(initial.apps.map((app) => [app.app, app]));
    for (const app of [masup, mahas, other]) {
      const first = initialByApp.get(app.app)!;
      assert.strictEqual(first.review, null);
      const agent = first.sdks.find((sdk) => sdk.sdk === "@lophn/agent")!;
      assert.deepStrictEqual(
        [agent.level, agent.pinned, agent.current, agent.unreviewed.at(-1)],
        ["available", pinned, current, note],
      );
      assert.deepStrictEqual(agent.unreviewed, agent.notes);
    }

    // 받는 앱 lophn의 session은 handoff가 home session의 자식으로 연다. 첫 입력에 program이 짠 글이 있는 요청이 그 앱의 줄이다.
    const handoffLane = (app: TestApp) => ({
      name: `handoff-${app.slug}`,
      match: (request: JournalEntry) => {
        const body = JSON.stringify(request.body);
        return (
          lophnCommands(request).includes("follow-up report") &&
          body.includes("SDK update for this app") &&
          body.includes(app.app)
        );
      },
    });
    fake.script(
      [{ reply: { kind: "text", text: "noted" } }],
      handoffLane(other),
    );
    fake.script(
      [
        {
          reply: (request) => ({
            kind: "tool" as const,
            calls: [
              lophnCall(
                "own",
                `follow-up report ${idIn(JSON.stringify(request.body), "fup")} --state done --outcome built`,
              ),
            ],
          }),
        },
        {
          // Home이 Other를 먼저 결정했으므로 Other의 follow-up ID는 이미 ledger에 있다.
          reply: () => ({
            kind: "tool" as const,
            calls: [
              lophnCall(
                "foreign",
                `follow-up report ${rows(`select id from follow_up_items where workspace_kind = 'app' and workspace_id = '${other.app}'`)[0]!.id} --state done --outcome sneaky`,
              ),
            ],
          }),
        },
        tool(
          "made-up",
          "follow-up report fup_0zzzzzzzzzzzzzzzzzzzzzzzzz --state done --outcome nope",
        ),
        { reply: { kind: "text", text: "reported" } },
      ],
      handoffLane(masup),
    );
    const home = {
      name: "home",
      match: (request: JournalEntry) =>
        lophnCommands(request).includes("update decide"),
    };
    fake.script(
      [
        tool("other", "update decide", {
          decisions: [
            { kind: "app_sdk", app: other.app, decision: "update", items },
          ],
        }),
        tool("mahas-leave", "update decide", {
          decisions: [{ kind: "app_sdk", app: mahas.app, decision: "leave" }],
        }),
        tool("masup", "update decide", {
          decisions: [
            { kind: "app_sdk", app: masup.app, decision: "update", items },
          ],
        }),
        { reply: { kind: "text", text: "decided" } },
        // 두 앱 lophn의 응답이 각각 home의 새 입력이 되어 turn 하나씩을 연다.
        { reply: { kind: "text", text: "first result in" } },
        { reply: { kind: "text", text: "second result in" } },
      ],
      home,
    );
    const homeSession = await openLophnSession(c);
    await say(c, homeSession, "decide the workspace updates");
    await waitTurnEnd(c, homeSession, 0);

    const homeResults = fake.journal().filter((entry) => entry.lane === "home");
    const results = Object.fromEntries(
      ["other", "mahas-leave", "masup"].map((id) => [
        id,
        resultOf(homeResults, id),
      ]),
    );
    // update는 앱 lophn에게 맡기는 call 하나를 내고 leave는 call이 없다.
    assert.deepStrictEqual(
      [
        results.other.status,
        results.masup.status,
        results["mahas-leave"].status,
        results.other.content.calls.length,
        results.masup.content.calls.length,
        results["mahas-leave"].content.calls.length,
      ],
      ["success", "success", "success", 1, 1, 0],
    );

    // ledger: 결정은 앱마다 한 줄씩이고 update의 항목은 열려 있다.
    const reviews = rows(
      "select app, decision, call, through from sdk_reviews",
    );
    assert.deepStrictEqual(
      reviews.map((row) => [row.app, row.decision]).sort(),
      [
        [masup.app, "update"],
        [mahas.app, "leave"],
        [other.app, "update"],
      ].sort(),
    );
    const through = JSON.parse(String(reviews[0]!.through));
    assert.strictEqual(through["@lophn/agent"], current);
    assert.deepStrictEqual(
      rows(
        "select workspace_id, state, origin from follow_up_items order by workspace_id",
      ).map((row) => [row.state, row.origin]),
      [
        ["open", "app_sdk"],
        ["open", "app_sdk"],
      ],
    );
    assert.strictEqual(rows("select call from agent_calls").length, 2);

    // fake: 받은 앱 lophn의 첫 입력에 program이 채운 판, 메모 file, follow-up ID, 보고 명령이 있다.
    for (const app of [masup, other]) {
      await until("handoff session", async () =>
        fake.journal().find((entry) => entry.lane === `handoff-${app.slug}`),
      );
      const id = rows(
        `select id from follow_up_items where workspace_kind = 'app' and workspace_id = '${app.app}'`,
      )[0]!.id;
      const first = JSON.stringify(
        fake.journal().find((entry) => entry.lane === `handoff-${app.slug}`)!
          .body,
      );
      for (const part of [
        `@lophn/agent: ${pinned} -> ${current}`,
        note,
        String(id),
        "lophn follow-up report",
        "LOPHN.md",
      ]) {
        assert.ok(
          first.includes(part),
          `${app.slug}의 handoff 글에 ${part}가 없다`,
        );
      }
    }
    const sessions = await c.call(workspaceSessionList, {
      agent: lophnIdOf({ kind: "app", id: masup.app }),
      workspace: { kind: "app", id: masup.app },
    });
    const received = sessions.sessions
      .map((s) => s.id)
      .find((id) => id !== masup.lophn)!;
    await waitTurnEnd(c, received, 0);

    // ledger: 맡긴 앱 lophn은 home session의 자식이고, 둘의 응답이 home session에 입력으로 돌아와 call이 done이 됐다.
    assert.strictEqual(
      (await c.call(workspaceSessionRead, { session: received })).session
        .spawned_by,
      homeSession,
    );
    await waitTurnEnd(c, homeSession, 2);
    const answered = (
      await c.call(receivedMessageList, { session: homeSession })
    ).messages.filter((m) => m.reply_to !== null);
    assert.deepStrictEqual(
      answered.map((m) => m.from.kind),
      ["agent", "agent"],
    );
    assert.deepStrictEqual(
      rows("select state from agent_calls").map((row) => row.state),
      ["done", "done"],
    );

    // 앱 lophn은 자기 앱의 follow-up 결과만 낸다. 남의 앱 항목과 없는 ID는 없는 것과 같은 답이다.
    const reports = fake
      .journal()
      .filter((entry) => entry.lane === "handoff-masup");
    assert.deepStrictEqual(
      ["own", "foreign", "made-up"].map((id) => resultOf(reports, id).code),
      ["ok", "not_found", "not_found"],
    );

    const afterStatus = await updateStatus();
    const after = await statusByApp();
    assert.deepStrictEqual(
      [
        after.get(masup.app)!.review!.features[0]!.state,
        after.get(other.app)!.review!.features[0]!.state,
      ],
      ["done", "open"],
    );
    assert.deepStrictEqual(
      afterStatus.open_follow_ups.map((item) => item.workspace?.id),
      [other.app],
    );
    // 그대로 두기로 한 앱은 새 메모가 없다. 판 올리기가 끝나지 않은 update는 migrated가 false다.
    assert.deepStrictEqual(
      after.get(mahas.app)!.sdks.map((sdk) => sdk.unreviewed),
      after.get(mahas.app)!.sdks.map(() => []),
    );
    assert.strictEqual(after.get(masup.app)!.review!.migrated, false);
    assert.deepStrictEqual(
      fake
        .journal()
        .filter((entry) => entry.mismatch !== null)
        .map((entry) => entry.mismatch),
      [],
    );
  } finally {
    await core?.kill().catch(() => {});
    await fake.close();
    await run.remove();
  }
});
