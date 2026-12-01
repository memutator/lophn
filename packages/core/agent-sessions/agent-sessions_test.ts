import assert from "node:assert/strict";
import { test } from "node:test";
import { createMemoryAgentSessions } from "./testing.ts";

const input = (harness_id: string) => ({
  harness: "claude-code",
  harness_id,
  project: "prj_00000000000000000000000001",
  worktree_id: null,
  cwd: "/work",
  folder_ref: "prj_00000000000000000000000001_0",
  account: null,
});

// 한 대화는 기록 하나다: 같은 harness id가 기록 둘이 되면 Recent가 둘로 보이고 팀 메타가 갈린다.
test("같은 harness id로 두 번 adopt하면 기록은 하나이고, 다른 기록의 harness id를 link하면 conflict다", async () => {
  const sessions = createMemoryAgentSessions();
  const first = await sessions.adopt(input("cli-1"));
  const again = await sessions.adopt({ ...input("cli-1"), title: "later" });
  const other = await sessions.adopt(input("cli-2"));
  assert.ok(first.ok && again.ok && other.ok);
  assert.equal(again.value, first.value);
  assert.notEqual(other.value, first.value);
  const recent = sessions.recent("prj_00000000000000000000000001");
  assert.ok(recent.ok);
  assert.equal(recent.value.length, 2);

  const taken = await sessions.link(other.value, "cli-1", "resumed");
  assert.ok(!taken.ok && taken.error.code === "conflict");
  // 새 id는 사슬 끝에 붙고 지금 id가 되며, 옛 id로도 같은 기록을 찾는다.
  assert.ok((await sessions.link(first.value, "cli-3", "forked")).ok);
  const current = sessions.current(first.value);
  assert.ok(current.ok && current.value === "cli-3");
  const old = sessions.resolve("claude-code", "cli-1");
  assert.ok(old.ok && old.value === first.value);
});
