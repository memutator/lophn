import type { LophnEventName } from "../../protocol/events/lophn.ts";

export type EventWorkspace = { kind: "project" | "app"; id: string };

export type AppEventPolicyInput = {
  // 이 event의 인과 앱 사슬(발행 앱 포함).
  appChain?: readonly string[];
  // 이 구독자가 직접 부르는 앱(예: job의 tool_run 대상 앱). 사슬에 이미 있으면 자기 고리다.
  excludedApp?: string;
  // 이 event를 낳은 workflow instance 사슬(직접 tool 호출·세션 workflow_origin·상위 workflow 포함).
  instanceChain?: readonly string[];
  // 구독 중인 workflow instance id. 인과 사슬에 있으면 자기 고리다.
  excludedInstance?: string;
};

// 앱 event를 구독자(job·flow onEvent)에게 넘겨도 되는지 판정한다(자기 고리 차단).
export function allowAppEvent(input: AppEventPolicyInput): boolean {
  if (
    input.excludedApp !== undefined &&
    input.appChain?.includes(input.excludedApp) === true
  ) {
    return false;
  }
  if (
    input.excludedInstance !== undefined &&
    input.instanceChain?.includes(input.excludedInstance) === true
  ) {
    return false;
  }
  return true;
}

export type LophnEventPolicyInput = {
  event: LophnEventName;
  payload: unknown;
  // payload의 session. session이 없는 event는 null이다.
  session: {
    id: string;
    // 비사람·자동화(job, workflow, spawn, call, unattended run)로 열린 session임이 이미 확인됐는가.
    driven?: boolean;
  } | null;
  // session이 비사람·자동화로 열렸는지 추가로 확인한다.
  isDrivenSession?: (sessionId: string) => boolean;
  // 구독 중인 flow의 instance. 자기 workflow event는 받지 않는다.
  excludedInstance?: string;
  // 구독 중인 job. 자기 job event는 받지 않는다.
  excludedJob?: string;
};

// lophn event를 구독자(job·flow onEvent)에게 넘겨도 되는지 판정한다. 고리는 이름의 갈래로 끊는다:
// workflow event는 사람이 시작한 instance의 것만, job event는 자기 job의 것이 아닌 것만, 그 밖에 session이 있으면 사람이 연 session의 것만 넘긴다.
// session 규칙을 먼저 걸지 않는 것은 job.run_started와 workflow.step_handed의 session이 늘 자동화가 연 것이라서다.
export function allowLophnEvent(input: LophnEventPolicyInput): boolean {
  const payload = input.payload as {
    started_by?: string;
    instance?: string;
    job?: string;
  };
  if (input.event.startsWith("workflow.")) {
    return (
      payload.started_by === "user" &&
      payload.instance !== input.excludedInstance
    );
  }
  if (input.event.startsWith("job.")) return payload.job !== input.excludedJob;
  if (input.session !== null) {
    if (input.session.driven === true) return false;
    if (input.isDrivenSession?.(input.session.id) === true) return false;
  }
  return true;
}
