import type { Clock, Result } from "../../../base/mod.ts";
import type { Id } from "../../../protocol/base/ids.ts";
import type { AgentEvent } from "../../../protocol/events/mod.ts";
import type { TurnEndedKind } from "../../../protocol/lophn-agent/mail.ts";
import type {
  ModelOutcome,
  ToolResult,
  TurnElapsed,
} from "../../../protocol/lophn-agent/mod.ts";
import type { TurnFailure } from "../../../protocol/lophn-agent/turn-failure.ts";
import type { Tx } from "../../../protocol/server/mod.ts";
import type { ModelOutputMessage } from "../../../protocol/supervision/mod.ts";
import type { RoutedInput } from "../../router/ports.ts";
import type {
  HistoryMessage,
  HistoryPart,
  SeenBasis,
  SessionConversation,
  TurnPromptInput,
  TurnPromptResult,
  WirePacker,
} from "../prompt-assembly/mod.ts";
import type { ConfirmedFacts, TurnLimits } from "./limits.ts";
import type { TurnStart } from "./work.ts";

// agent loop가 밖과 닿는 자리다. loop는 ledger·provider·tool 실행을 직접 부르지 않고 이 port만
// 부른다. 실제 연결(core command·read, provider adapter, 판정·실행기)은 agent runtime이 꽂는다.
// 시계·대기·무작위도 주입한다.

// turn이 interrupted로 닫히는 이유와 같다. core가 turn을 이미 닫았을 때 loop가 읽는다.
export type StopReason = "user_stopped" | "restarted" | "session_ended";

// 멈춤이 이미 확정됐는지. 멈춤·session 끝남·꺼짐은 core가 turn을 끝내므로 loop는 FinishTurn을
// 다시 부르지 않고 새 진입만 막는다.
export type StopCheck =
  | { stopped: false }
  | {
      stopped: true;
      reason: StopReason;
    };

// steering 입력 하나. id는 그 입력의 session 기록 message다(반영 기록의 key).
export type SteeringInput = { id: string; input: RoutedInput };

// 아직 model에 반영하지 않은 입력. request는 이 turn을 시작한 입력의 part이고 steering은 도는
// 중에 들어온 사람의 steer 입력이다. 이미지는 bytes까지 읽은 part다.
export type PendingInputs = {
  request: readonly HistoryPart[] | null;
  steering: readonly (SteeringInput & { parts: readonly HistoryPart[] })[];
};

// turn이 시작한 입력과 steer를 읽는 길이다. queue는 core process의 메모리에 있고 agent runtime은
// 감독 pipe로 읽는다. 연결은 wiring이 한다.
export type TurnInputs = {
  // 이 turn을 시작한 입력. queue에서 꺼낸 것이다.
  first(): Promise<Result<RoutedInput | null>>;
  steering(): Promise<Result<readonly SteeringInput[]>>;
  // model 요청에 반영한 steer를 앞에서부터 count개 queue에서 비운다.
  settled(count: number): Promise<Result<void>>;
};

// queue에서 turn을 시작하고 끝내는 길이다. queue는 core의 메모리에 있고 agent runtime은 감독 pipe로 이
// 길을 부른다. core 쪽 구현은 `work.ts`의 `createTurnSource`이고 pipe 메시지(`turn_source_request`)를 받는 쪽은 `turn-pipe.ts`다.
export type TurnSource = {
  // 지금 시작할 turn 하나. 없으면 null이다. 입력은 꺼내지 않는다.
  next(): Promise<Result<TurnStart | null>>;
  // StartTurn이 확정됐다. 그 turn이 기록한 입력(message)을 꺼내 돌려주고 session을 도는 중으로 둔다. 그 입력이
  // 이미 없으면 아무것도 꺼내지 않고 null이다: queue 머리가 바뀌었어도 남의 입력을 집지 않는다.
  began(
    session: Id<"ses">,
    message: Id<"msg">,
  ): Promise<Result<RoutedInput | null>>;
  // 입력을 꺼내지 않고 session을 도는 중으로 잡는다(turn 없이 하는 일, 곧 Compact 동안 새 turn이 시작되지 않게
  // 한다). 푸는 것은 `ended`다. 이미 도는 중이면 아무것도 하지 않고 false다.
  hold(session: Id<"ses">): Promise<Result<boolean>>;
  // turn이 끝났다(hold를 푸는 것도 같다). 반영하지 못한 steer는 다음 turn 입력이 된다.
  ended(session: Id<"ses">): Promise<Result<void>>;
  // 도는 turn의 다음 model 요청 앞에 붙일 steer 입력.
  steering(session: Id<"ses">): Promise<Result<readonly SteeringInput[]>>;
  // 반영한 steer를 앞에서부터 count개 비운다.
  settled(session: Id<"ses">, count: number): Promise<Result<void>>;
};

// agent event를 Bus로 보내는 길이다. loop는 child에서 돌므로 감독 pipe가 core Bus까지 나른다. 받는 쪽이
// 없으면 버린다(Bus는 메모리이고 놓칠 수 있다).
export type AgentEventSink = {
  publish(event: AgentEvent): void;
  // 쓰는 중인 model 글(날 글)을 감독 pipe로 core에 보낸다. core가 redaction해 `ModelOutputStreamed`로 낸다.
  output(batch: Omit<ModelOutputMessage, "type">): void;
};

// turn이 call 입력을 가져갔거나 답 없이 끝냈다는 신호다. wiring이 Router에 끼운다. turn을 시작하거나 끝내는 같은 transaction에서 부른다.
export type CallSignals = {
  consumed(tx: Tx, call: Id<"cal">): Result<void>;
  // 가져간 turn이 끝나지 못했다(실패, 멈춤, 재시작). Router가 아직 답하지 않은 result call을 보낸 쪽에 실패로 돌려준다.
  // notify는 보낸 session에 줄 실패 글의 blob이 준비됐는지다.
  abandoned(
    tx: Tx,
    input: {
      // 그 turn이 가져간 입력이 call이 아니면 null이다. 그 session이 쥐고 있던 다른 result call은 어느 쪽이든 닫힌다.
      call: Id<"cal"> | null;
      session: Id<"ses">;
      ended: TurnEndedKind;
      notify: boolean;
      // 실패로 끝난 turn의 원인. 보낸 쪽에 가는 실패 글이 싣는다.
      failure?: TurnFailure | null;
    },
  ): Result<void>;
};

// model call 직전마다 읽는 이번 turn의 prompt 재료다. 지침·workspace 정보·tool 목록은 turn을 시작할 때 읽은 값을
// 끝까지 쓰므로 call마다 같다. 대화(history)는 call마다 loop가 붙인다.
export type TurnContext = {
  prompt: Omit<TurnPromptInput, "history">;
  // 이 turn의 요청 앞에 있던 session의 대화다. Compact한 session이면 요약과 그것이 덮은 구간 뒤의 원문이고,
  // 덮은 구간의 원문은 이후 call의 입력에 넣지 않는다.
  session: SessionConversation;
  // 대화 끝에 붙는 notice 글. session을 시작할 때 고정한 tool 목록이 도중에 바뀌었을 때다.
  notices: readonly string[];
  // 이번 turn이 본 판을 알린다. 다음 turn이 시작할 때 `seen`으로 쓴다.
  keep(basis: SeenBasis): void;
};

export type ModelCallRequest = {
  prompt: Extract<TurnPromptResult, { status: "ready" }>;
  // 선택한 adapter가 `buildRequest`로 번역한 본문이다.
  body: Record<string, unknown>;
  // 단일 turn 공유 창 원본이 실린 경우 영속 blob(`model_call_input`)에만 저장할 비원본 본문이다.
  persistedBody?: Record<string, unknown>;
  // body에 단일 turn 공유 창 원본이 실린 경우 그 원본이 속한 공유 grant ID(share_id).
  // 철회되거나 다른 grant로 교체되면 최종 송신 경계에서 원본 본문을 차단한다.
  windowShareGrantId?: string;
  // 인증 도중 무효가 된 본문을 다음 retry에서 되살리지 않는다.
  onWindowShareRevoked?(): void;
  // 이 call에 반영하는 steering message ID.
  applied: readonly string[];
  kind: "initial" | "retry";
  // retry면 직전 시도의 ModelCall ID.
  retry_of: string | null;
};

// 완결된 시도 하나의 결과. 시작·종료 기록(ledger, usage)은 이 port를 꽂는 쪽이 한다.
export type ModelAttempt = {
  id: string;
  outcome: ModelOutcome;
  text: string;
  // 완전 응답에서만 tool 요청이 있다. 인자는 응답의 JSON 글 그대로다.
  toolCalls: readonly {
    id: string;
    name: string;
    args: string;
    signature?: string;
  }[];
  // provider가 보고한 이 요청의 prompt token(새 입력 + cache 읽기 + cache 쓰기). 모르면 없다.
  // 다음 call의 입력 예산을 이 값에서 잰다.
  promptTokens?: number;
};

type ModelPort = {
  // 선택한 provider adapter의 `buildRequest` 번역과 opaque 상태 byte 수(prompt-assemble의 pack).
  pack: WirePacker;
  // provider·계정·model을 쓸 수 있는지. 끄면 새 call을 보내지 않는다.
  available(): Promise<boolean>;
  call(
    request: ModelCallRequest,
    signal: AbortSignal,
  ): Promise<Result<ModelAttempt>>;
};

export type ToolInfo = {
  effect: "read" | "write" | "external";
  // 외부 MCP tool이면 그 서버 이름. 연결 제거 때 새 진입을 막는 단위다.
  server: string | null;
};

export type ToolCallRequest = {
  // 이 tool 요청이 나온 ModelCall.
  model_call: string;
  // 응답 안의 요청 key와 순서.
  key: string;
  order: number;
  name: string;
  // 응답의 JSON을 해석한 값 그대로다. 해석할 수 없으면 원문 글이다. harness가 고치지 않는다.
  input: unknown;
  attempt: 0 | 1;
  // retry면 최초 호출의 ToolCall ID.
  retry_of: string | null;
};

export type ToolDone = {
  tool_call: string;
  status: "success" | "failure" | "uncertain" | "not_executed";
  code: string;
  result: ToolResult;
  // 사람이 이유를 달아 거절했는지(true면 남은 batch 호출을 이어 간다).
  rejectedWithReason?: boolean;
};

// 사람의 결정을 기다리는 동안 turn의 active·stall 시간을 세지 않게 알리는 길이다.
export type Pause = { begin(): void; end(): void };

export type ToolPort = {
  // 모델이 부른 이름과 입력을 실행할 tool의 이름과 입력으로 푼다. `lophn {args}`가 명령이 된다. 풀리지 않으면 그대로다.
  dispatch?(
    name: string,
    input: unknown,
  ): Promise<{ name: string; input: unknown }>;
  // 이번 turn이 제공한 tool의 정보. 없는 tool이면 undefined다.
  info(name: string): ToolInfo | undefined;
  // 이번 turn이 model에 준 tool의 wire 이름. 없는 이름을 부른 model에게 고를 수 있는 이름을 알린다.
  names(): readonly string[];
  // 판정→진입→실행→종료 기록의 한 번이다. 재시도는 이 한 번을 다시 부르며 진입 직전 판정을 매번
  // 다시 한다. Gate가 묻는다고 답하면 사람의 결정이 날 때까지 돌아오지 않는다(turn은 running인 채
  // 기다리고, turn이 닫히면 signal이 중단된다).
  attempt(
    call: ToolCallRequest,
    signal: AbortSignal,
    pause: Pause,
  ): Promise<ToolDone>;
  // 진입하지 않고 끝나는 call(없는 tool·잘못된 인자·미실행)을 기록한다.
  close(
    call: ToolCallRequest,
    why: {
      status: "failure" | "not_executed";
      code: string;
      summary: string;
    },
  ): Promise<ToolDone>;
};

export type LoopFailureReason =
  | "model_error"
  | "context_limit"
  | "stall_limit"
  | "effect_unknown"
  | "configuration_unavailable"
  | "target_unavailable"
  | "no_answer"
  | "repeated_tool_failure"
  | "internal";

export type FinishRequest = {
  outcome:
    | { kind: "completed"; reason: "answer_completed" }
    | { kind: "failed"; reason: LoopFailureReason };
  // machine이 확정한 사실이다. model 본문은 없다.
  facts: ConfirmedFacts;
  // 한도 도달이면 `limitResult`의 사실 요약이다.
  limit: Record<string, unknown> | null;
  // 실패한 turn의 원인. 모르면 null이다.
  failure?: TurnFailure | null;
};

// 정상 종료는 미반영 steering이 없을 때만 확정된다. 있으면 종료하지 않고 다음 판단으로 간다.
type FinishResult =
  | { finished: true }
  | {
      finished: false;
      reason: "pending_input";
    };

export type TurnPorts = {
  stop(): Promise<StopCheck>;
  inputs(): Promise<Result<PendingInputs>>;
  context(): Promise<Result<TurnContext>>;
  model: ModelPort;
  tools: ToolPort;
  // 시간 값을 저장한다(CheckpointTurn). history가 있으면 이 turn이 쌓은 이력도 남긴다. 다음 turn이 그 이력을
  // 이전 대화에 그대로 이어 붙여 이 turn의 prompt cache를 읽는다.
  checkpoint(
    elapsed: TurnElapsed,
    history?: readonly HistoryMessage[],
  ): Promise<void>;
  // 완전한 model 응답 하나의 글을 그 응답의 agent message로 남긴다(RecordMessage). 남길 글이 있을 때만
  // 부른다. 그 응답의 tool call보다 먼저 부른다.
  answer(text: string): Promise<Result<void>>;
  finish(request: FinishRequest): Promise<Result<FinishResult>>;
  // 도는 turn이 자기 session을 Compact한다(turn 안 Compact). history는 이 turn이 쌓은 진행이고 요약에 들어간다.
  // compacted면 이 turn의 진행은 요약이 맡고 다음 `context()`가 요약을 읽는다. skipped는 요약할 것이 없는 것이고
  // failed는 요약하지 못한 것이다. 둘 다 session은 그대로다. 없으면 Compact하지 않는다.
  compact?(
    history: readonly HistoryMessage[],
    signal: AbortSignal,
  ): Promise<"compacted" | "skipped" | "failed">;
  // session 첫 요청의 글로 model이 제목을 짓게 한다. 기다리지 않고, 제목이 아직 자른 자동 제목일 때만 바꾼다.
  // 없으면 자동 제목이 그대로 남는다.
  title?(request: string): void;
  // 이 turn의 단일 창 공유가 지금도 활성인지 확인해 활성 공유 grant ID(share_id)를 돌려준다.
  // 비활성·철회·확인 불가 시 fail closed(null).
  windowShareGrant?(): Promise<string | null>;
};

export type LoopDeps = {
  // 기록 시각과 단조 ms.
  clock: Clock;
  // 날짜 notice가 쓰는 IANA time zone.
  timeZone: string;
  // 대기. 신호가 중단되면 "aborted"로 일찍 돌아온다.
  wait(ms: number, signal: AbortSignal): Promise<"elapsed" | "aborted">;
  // 진행 중인 호출의 한도 timer. 없으면 실제 timer를 쓴다.
  deadline?(ms: number, signal: AbortSignal): Promise<"elapsed" | "aborted">;
  random(): number;
  ports: TurnPorts;
  // 중단을 요청한 호출이 이 시간 안에 돌아오지 않으면 결과를 기다리지 않고 불명확으로 둔다.
  abortGraceMs?: number;
};

export type TurnInput = {
  turn: string;
  session: string;
  limits: TurnLimits;
  elapsed: TurnElapsed;
  // 지금까지 센 model 시도(실패·retry 포함).
  attempts: number;
};

export type LoopEnd =
  | { kind: "finished"; outcome: FinishRequest["outcome"] }
  // core가 turn을 이미 닫았다(멈춤, session 끝남, 꺼짐).
  | { kind: "stopped"; reason: StopReason }
  // 끝낼 이유는 확정했지만 FinishTurn을 확정하지 못했다. 끝남으로 가정하지 않는다.
  | {
      kind: "finish_failed";
      outcome: FinishRequest["outcome"];
      error: { code: string; message: string };
    };

export type TurnLoopHandle = {
  done: Promise<LoopEnd>;
  // 멈춤이 접수됐다는 신호(core event). 새 진입을 막고 진행 호출에 중단을 요청한다.
  stop(reason: StopReason): void;
  // provider를 껐다는 신호. 새 진입을 막고 진행 호출을 취소한다.
  revoke(change: { provider: true }): void;
  // 끝난 turn이 다음 turn 전에 이 session을 Compact하라고 정했는지. 이전 대화가 커졌거나 넘쳤다.
  compactNext(): boolean;
};
