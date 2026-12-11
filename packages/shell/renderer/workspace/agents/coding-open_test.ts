import assert from "node:assert/strict";
import { test } from "node:test";

import { codingSessionsOpen } from "../../../../protocol/coding-agent/relay.ts";
import { CODING_BUILTINS } from "../../../../protocol/lophn-agent/workspaces.ts";
import { codingOpenInput } from "./coding-open.ts";

const project = "prj_0abcdefghjkmnpqrstvwxyz012";

// 내장 coding agent id를 agent로 보내면 core가 입력을 거절하고, + 목록에서 골라도 탭이 열리지 않았다(두 번 고친 버그).
test("+ 목록의 내장 coding agent와 직접 만든 harness agent의 열기 요청을 core가 받는다", () => {
  for (const builtin of CODING_BUILTINS) {
    const input = codingOpenInput({
      project,
      harness: builtin.harness,
      agent: builtin.id,
      key: "k",
    });
    assert.equal(codingSessionsOpen.input.safeParse(input).success, true);
    assert.equal("agent" in input, false);
  }
  const custom = "agt_0abcdefghjkmnpqrstvwxyz012";
  const input = codingOpenInput({
    project,
    harness: "claude",
    agent: custom,
    harnessAccount: "hac_ignored",
    worktree: "wkt_0abcdefghjkmnpqrstvwxyz012",
    key: "k",
  });
  assert.equal(codingSessionsOpen.input.safeParse(input).success, true);
  assert.equal(input.agent, custom);
  assert.equal("harness_account" in input, false);

  const codexWithAccount = codingOpenInput({
    project,
    harness: "codex",
    agent: "coding_codex",
    harnessAccount: "hac_0abcdefghjkmnpqrstvwxyz012",
    key: "k2",
  });
  assert.equal(
    codingSessionsOpen.input.safeParse(codexWithAccount).success,
    true,
  );
  assert.equal(
    codexWithAccount.harness_account,
    "hac_0abcdefghjkmnpqrstvwxyz012",
  );
});
