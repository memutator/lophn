import assert from "node:assert/strict";
import { test } from "node:test";
import { createMemoryAgentSessions } from "../agent-sessions/testing.ts";
import { createTabRecords, type SeenWhy, type TabSeen } from "./tab-records.ts";

const PROJECT = "prj_00000000000000000000000001";
const OTHER_PROJECT = "prj_00000000000000000000000002";

function setup() {
  const sessions = createMemoryAgentSessions();
  const logs: string[] = [];
  const records = createTabRecords({ sessions, log: (m) => logs.push(m) });
  const bound: { terminal: string; session: string }[] = [];
  records.onBound((event) => bound.push(event));
  const seen = (
    terminal: string,
    harness_id: string,
    options: {
      previous?: string | null;
      why?: SeenWhy | null;
      project?: string;
    } = {},
  ) =>
    records.seen({
      terminal,
      harness: "claude-code",
      harness_id,
      previous: options.previous ?? null,
      why: options.why ?? null,
      project: options.project ?? PROJECT,
      worktree_id: null,
      cwd: "/work",
      folder_ref: `${PROJECT}_0`,
      account: null,
      title: null,
      name: null,
    } satisfies TabSeen);
  const recordOfId = (id: string) => {
    const found = sessions.resolve("claude-code", id);
    assert.ok(found.ok);
    return found.value;
  };
  return { sessions, records, bound, logs, seen, recordOfId };
}

// 탭에서 harness id가 바뀔 때의 규칙: `/clear`·`/new`와 까닭을 모르는 것은 새 대화(옛 기록과 거기 딸린 팀 자리는 그대로 남는다), fork·resume은 같은
// 기록의 사슬, 이미 있는 대화를 열면 그 기록에 다시 묶는다.
test("a tab's changed harness id starts a new record on /clear and unknown, chains on fork and resume, and rebinds to an existing conversation", async () => {
  const t = setup();
  const first = await t.seen("trm_a", "id-1");
  assert.ok(first !== null);
  assert.equal(t.records.recordOf("trm_a"), first);

  // `/clear`: 새 기록. 옛 id는 옛 기록에 남는다.
  const cleared = await t.seen("trm_a", "id-2", {
    previous: "id-1",
    why: "new",
  });
  assert.ok(cleared !== null && cleared !== first);
  assert.equal(t.recordOfId("id-1"), first);
  assert.equal(t.records.recordOf("trm_a"), cleared);

  // 까닭을 모르면 새 대화다.
  const unknown = await t.seen("trm_a", "id-3", { previous: "id-2" });
  assert.ok(unknown !== null && unknown !== cleared);

  // fork·resume은 같은 기록의 사슬이다.
  const forked = await t.seen("trm_a", "id-4", {
    previous: "id-3",
    why: "forked",
  });
  const resumed = await t.seen("trm_a", "id-5", {
    previous: "id-4",
    why: "resumed",
  });
  assert.equal(forked, unknown);
  assert.equal(resumed, unknown);
  const chain = t.sessions.current(unknown);
  assert.ok(chain.ok && chain.value === "id-5");
  assert.equal(t.recordOfId("id-3"), unknown);

  // 이미 있는 대화(옛 기록)의 id로 바뀌면 탭을 그 기록에 다시 묶는다.
  const back = await t.seen("trm_a", "id-1", { previous: "id-5", why: "new" });
  assert.equal(back, first);
  assert.equal(t.records.recordOf("trm_a"), first);
  assert.deepEqual(t.bound.at(-1), { terminal: "trm_a", session: first });
});

// 한 대화는 한 탭이 쥔다. 다른 탭이 쥔 기록이나 다른 폴더의 기록은 이 탭이 쥐지 못한다(권한 범위와 활성 turn 가드가 그 checkout을 본다).
test("a tab never takes a record another tab holds or one that belongs to another folder", async () => {
  const t = setup();
  const mine = await t.seen("trm_a", "id-1");
  assert.ok(mine !== null);
  assert.equal(await t.seen("trm_b", "id-1"), null);
  assert.equal(t.records.recordOf("trm_b"), null);
  assert.equal(t.records.recordOf("trm_a"), mine);

  const elsewhere = await t.seen("trm_c", "id-9", { project: OTHER_PROJECT });
  assert.ok(elsewhere !== null);
  // 그 폴더의 대화를 이 project 탭이 열어도 쥐지 못한다.
  assert.equal(await t.seen("trm_d", "id-9"), null);
  assert.equal(t.records.recordOf("trm_d"), null);

  // core가 어느 기록을 위해 연 탭이 처음 보는 id는 그 기록의 사슬에 잇는다.
  t.records.expect("trm_e", mine);
  assert.equal(await t.seen("trm_e", "id-new"), null);
  assert.equal(t.recordOfId("id-new"), null);
  t.records.release("trm_a");
  assert.equal(await t.seen("trm_e", "id-new"), mine);
  assert.equal(t.recordOfId("id-new"), mine);
});
