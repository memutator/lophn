// workflow 탭이 그리는 작은 값들: run 줄의 상태와 agent의 얼굴.
import { formatRelativeTime, type MessageKey } from "@lophn/i18n";

import type { HarnessRuntime } from "../../../protocol/lophn-agent/agent-values.ts";
import type { AvatarLook } from "../parts/avatar/avatar.tsx";

/** run 줄이 보이는 상태. run은 coordinator의 session 하나라 그 session의 상태다. */
export type RunShown = "running" | "human" | "idle" | "blocked" | "ended";

export const RUN_STATE_KEY: Record<RunShown, MessageKey> = {
  running: "workflow.label.state-running",
  idle: "workflow.label.state-idle",
  human: "workflow.label.state-human",
  blocked: "workflow.label.state-blocked",
  ended: "workflow.label.state-ended",
};

export const whenOf = (at: string): string =>
  formatRelativeTime(new Date(at), new Date());

/** agent의 얼굴. 탭이 agent 목록에서 handle과 agent id 둘 다로 찾아 넘긴다(없으면 handle 글만 보인다). */
export interface WorkflowFace {
  readonly name: string;
  readonly avatar: AvatarLook;
}
export type FaceOf = (
  handleOrId: string,
  harness?: string | null,
) => WorkflowFace | undefined;

export type OpenWorkflowSession = (
  session: string,
  codingTab?: { harness: HarnessRuntime; terminal?: string },
  run?: {
    readonly session: string;
    readonly label?: string;
  },
) => void | Promise<string | undefined>;

export type OpenWorkflowRunDesk = (run: {
  readonly session: string;
  readonly workflowId: string;
  readonly label?: string;
}) => void;
