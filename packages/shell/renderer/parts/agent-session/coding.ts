// 터미널 coding agent session을 공통 agent session 모양으로 옮긴다. 상태는 main이 hook으로 알려 준 것이고, 못 본 끝은
// core의 `unseen`(`trm_…` 탭)을 탭 store가 더한 것이다.
import type { TabAgent } from "../../terminal/store.ts";
import { harnessVendorOf } from "../vendor-icon/vendor-icon.tsx";
import {
  type AgentSessionActivity,
  activityDot,
  type SessionDot,
} from "./activity.ts";
import type { AgentFace } from "./agent-session.tsx";

// 터미널은 닫으면 session이 줄에서 빠져 ended가 없다.
type CodingStatus = Pick<TabAgent, "state" | "unseen">;

export function codingActivity(agent: CodingStatus): AgentSessionActivity {
  return {
    state: agent.state,
    unseen: agent.unseen !== null,
    failed: agent.unseen === "failed",
    ended: false,
  };
}

export const codingDot = (agent: CodingStatus): SessionDot | null =>
  activityDot(codingActivity(agent));

export const codingFace = (
  harness: string,
): Extract<AgentFace, { kind: "coding" }> => ({
  kind: "coding",
  vendor: harnessVendorOf(harness),
  harness,
});
