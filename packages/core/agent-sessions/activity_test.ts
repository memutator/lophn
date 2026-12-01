import assert from "node:assert/strict";
import { test } from "node:test";
import { EMPTY_ACP_STATE } from "../../protocol/acp/mod.ts";
import type { AcpState } from "../../protocol/acp/state.ts";
import {
  activityKind,
  activityState,
  IDLE_ACTIVITY,
} from "../../protocol/lophn-agent/session-activity.ts";
import { activityOfAcp, createSessionActivities } from "./activity.ts";

// 자리 식별은 메인 turn으로 harness가 부른 `lophn`에 agent 자격을 준다. 끝난 turn이나 놓은 기록이 남으면 사람이 친 명령이 agent로 돈다.
test("활동은 출처 순서로 하나를 읽고, 끝난 turn과 거둔 보고를 남기지 않는다", () => {
  const activities = createSessionActivities();
  const running = { ...IDLE_ACTIVITY, turn: { phase: "running" as const } };
  activities.report("ses_a", "tui", IDLE_ACTIVITY);
  activities.report("ses_a", "acp", running);
  assert.equal(activities.get("ses_a"), running);
  activities.report("ses_a", "acp", null);
  assert.equal(activities.get("ses_a"), IDLE_ACTIVITY);
  activities.report("ses_a", "tui", null);
  assert.equal(activities.get("ses_a"), null);

  activities.turn("ses_a", "trn_1");
  activities.turn("ses_b", "trn_2");
  activities.endTurn("trn_1");
  assert.equal(activities.turnOf("ses_a"), null);
  assert.equal(activities.turnOf("ses_b"), "trn_2");
});

// 메인 turn이 끝난 뒤 subagent는 running을 지키고, dev server 같은 shell만 남으면 새 입력을 받는 idle이다.
test("ACP 활동은 subagent를 한 작업으로 세고 shell만 남으면 idle이다", () => {
  const subagentTool = {
    kind: "tool",
    id: "tool_1",
    detail: { kind: "subagent", state: "running", child: "thr_1" },
  } as unknown as AcpState["items"][number];
  const task = (
    id: string,
    kind: "agent" | "shell",
  ): AcpState["tasks"][number] => ({
    id,
    kind,
    description: "",
    state: "running",
    started_at: null,
    output: null,
  });
  const base: AcpState = {
    ...EMPTY_ACP_STATE,
    session: {} as AcpState["session"],
  };

  const both = activityOfAcp({
    ...base,
    items: [subagentTool],
    tasks: [task("thr_1", "agent"), task("sh_1", "shell")],
  });
  assert.deepEqual(
    both.work.map((one) => one.kind),
    ["subagent", "shell"],
  );
  assert.equal(activityState(both), "running");
  assert.equal(activityKind(both), "subagent");

  const shellOnly = activityOfAcp({ ...base, tasks: [task("sh_1", "shell")] });
  assert.equal(activityState(shellOnly), "idle");
  assert.equal(activityKind(shellOnly), "monitoring");

  assert.equal(activityState(activityOfAcp(EMPTY_ACP_STATE)), "unknown");
});
