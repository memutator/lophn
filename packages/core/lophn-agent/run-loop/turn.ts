import { canonicalize, type Result } from "../../../base/mod.ts";
import {
  failureOfLophn,
  failureOfModelOutcome,
  type TurnFailure,
} from "../../../protocol/lophn-agent/turn-failure.ts";
import {
  assembleTurnPrompt,
  dateNotice,
  estimateTokens,
  type HistoryMessage,
  type HistoryPart,
  IMAGE_TOKENS,
  type PromptAnchor,
  sessionMaterial,
  type TurnPromptResult,
  textTokens,
  type WireSize,
} from "../prompt-assembly/mod.ts";
import {
  type WindowSources,
  historyResultParts,
  inspectEphemeralWindowProvenance,
  isEphemeralWindowTool,
  KEEP_IMAGE_BYTES,
  omitOldImages,
  omitOldToolResults,
  sanitizeEphemeralWindowHistory,
} from "./history.ts";
import {
  type ConfirmedFacts,
  callWithinLimits,
  type LimitReason,
  limitResult,
  type TurnLimiter,
} from "./limits.ts";
import type {
  FinishRequest,
  LoopDeps,
  LoopEnd,
  LoopFailureReason,
  ModelAttempt,
  ModelCallRequest,
  Pause,
  PendingInputs,
  StopReason,
  TurnContext,
  TurnInput,
} from "./ports.ts";
import {
  abortableWait,
  EMPTY_RUN_MAX,
  isConnectionFailure,
  isTransientFailure,
  modelRetryDelayMs,
  modelRetryLimit,
  PARTIAL_RUN_MAX,
} from "./retry.ts";
import {
  awaitAbortable,
  type BatchControl,
  type CallResult,
  type Gate,
  runToolBatch,
} from "./tool-batch.ts";

// turn 하나. 순서는 멈춤 확인 → 접수 입력
// 선택 → 한도 검사 → prompt 조립 → 조립 뒤 입력·멈춤 재확인 → model call 하나(완전 응답 확인) → 응답 저장 →
// tool 묶음 → 결과 기록 → 계속·종료 판정이다. 판단은 model이 하고 이 순서와 확인은 machine이 한다.

export type LoopState = {
  deps: LoopDeps;
  input: TurnInput;
  limiter: TurnLimiter;
  // 사람의 결정을 기다리는 동안 turn의 시간을 세지 않는다.
  pause: Pause;
  // 멈춤·설정 회수 때 모든 진행 호출에 중단을 요청하는 신호.
  control: AbortController;
  flags: {
    stop: StopReason | null;
    providerRevoked: boolean;
  };
  // model call마다 중단 신호가 따로 있어 provider 회수가 진행 중인 call만 취소할 수 있다.
  modelCalls: Set<AbortController>;
  history: HistoryMessage[];
  windowSources?: WindowSources;
  // 이 turn이 날짜 notice를 정했다. turn 첫 조립에서 한 번만 정한다.
  dated: boolean;
  // 끝내려는 turn의 마지막 답 글. 정상 종료 확정 전에 이력과 함께 남긴다(그 답은 state.history에 없다).
  closing: string | null;
  // 연속으로 받은 partial 응답 수. 완전한 응답이 오면 0이 된다.
  partialRun: number;
  // 마지막 partial 응답이 잘린 원인. partial이 한도에 닿아 turn이 실패하면 그 원인이다.
  partialFailure: TurnFailure | null;
  // 연속으로 받은 빈 응답(글도 tool call도 없는 완전한 응답) 수. 글이나 tool call이 있는 응답이 오면 0이 된다.
  emptyRun: number;
  // 바로 앞부터 이어진 같은 호출(실행 이름과 입력)의 같은 실패(code) 수. 막힌 호출도 센다. 다른 결과가 오면 null이다.
  repeat: { key: string; code: string; count: number } | null;
  // 앞 call의 실제 prompt token과 그때의 크기. 다음 call의 입력 예산을 여기서 잰다. 이력을 줄이면 버린다.
  anchor: PromptAnchor | null;
  // 이전 대화(session 이력)가 차지하는 token 추정. 첫 조립에서 한 번 잰다.
  sessionTokens: number | null;
  // 이 turn 첫 call의 prompt token과 그때의 이전 대화 token 추정.
  opening: { tokens: number; session: number } | null;
  // provider가 입력이 너무 크다고 거절해 이력을 줄이고 다시 보낸 수.
  overflowRecoveries: number;
  // provider가 image를 거절해 이 turn의 모든 image를 뺐다. 어느 image인지 provider가 알려 주지 않아 전부 뺀다.
  dropImages: boolean;
  // 이 turn이 한 turn 안 Compact 수(실패 포함).
  midTurnCompactions: number;
  // 다음 turn을 시작하기 전에 이 session을 Compact한다.
  compactNext: boolean;
  facts: {
    changes: string[];
    unexecuted: string[];
    unknown_effects: string[];
  };
};

type TurnResult =
  | { kind: "continue" }
  | {
      kind: "end";
      end: LoopEnd;
    };

const continueTurn: TurnResult = { kind: "continue" };

function endWith(end: LoopEnd): TurnResult {
  return { kind: "end", end };
}

// 진행 호출에 중단을 요청하고 부모 신호가 중단돼도 따라 중단되는 하위 신호를 만든다.
function linked(parent: AbortSignal): AbortController {
  const child = new AbortController();
  if (parent.aborted) child.abort();
  else parent.addEventListener("abort", () => child.abort(), { once: true });
  return child;
}

async function stopped(state: LoopState): Promise<StopReason | null> {
  if (state.flags.stop !== null) return state.flags.stop;
  const check = await state.deps.ports.stop();
  if (!check.stopped) return null;
  state.flags.stop = check.reason;
  state.control.abort();
  return check.reason;
}

function stoppedEnd(reason: StopReason): TurnResult {
  return endWith({ kind: "stopped", reason });
}

async function confirmedFacts(state: LoopState): Promise<ConfirmedFacts> {
  const pending = await state.deps.ports.inputs();
  return {
    changes: [...state.facts.changes],
    unexecuted: [...state.facts.unexecuted],
    unknown_effects: [...state.facts.unknown_effects],
    unapplied_inputs: pending.ok ? pending.value.steering.map((s) => s.id) : [],
  };
}

// 정리는 machine이 확정한 사실만으로 한다. model을 다시 부르지 않는다.
async function finishWith(
  state: LoopState,
  outcome: FinishRequest["outcome"],
  limit: Record<string, unknown> | null,
  facts?: ConfirmedFacts,
  failure: TurnFailure | null = null,
): Promise<TurnResult> {
  const confirmed = facts ?? (await confirmedFacts(state));
  // 끝난 순간까지의 active를 `TurnEnded`가 싣게 한다. 마지막 checkpoint 뒤에 흐른 시간이 빠지지 않게 한다.
  // 이 turn의 이력(과 마지막 답)도 남긴다. 다음 turn이 그 이력을 그대로 이어 붙인다.
  await state.deps.ports.checkpoint(
    state.limiter.snapshot(),
    keptHistory(state),
  );
  const finished = await state.deps.ports.finish({
    outcome,
    facts: confirmed,
    limit,
    failure,
  });
  if (finished.ok && finished.value.finished) {
    return endWith({ kind: "finished", outcome });
  }
  if (finished.ok) return continueTurn;
  // 사람이 먼저 멈춰 turn이 이미 끝났을 수 있다. 그때는 멈춤이 확정 사실이다.
  const reason = await stopped(state);
  if (reason !== null) return stoppedEnd(reason);
  return endWith({ kind: "finish_failed", outcome, error: finished.error });
}

function imageBudget(state: LoopState): number {
  return state.dropImages ? 0 : KEEP_IMAGE_BYTES;
}

// 다음 turn이 이어 붙일 이 turn의 이력이다. 끝내려는 답은 이력에 아직 없어 끝에 붙인다.
// 보낸 것과 같게 오래된 이미지는 빼고, 단일 turn 공유 창 관찰/실행 데이터는 영속 이력에 남기지 않는다.
function keptHistory(state: LoopState): HistoryMessage[] {
  const sent = sanitizeEphemeralWindowHistory(
    omitOldImages(state.history, imageBudget(state)),
    state.windowSources,
  );
  if (state.closing === null || state.closing.trim() === "") return sent;
  return [
    ...sent,
    { role: "assistant", parts: [{ kind: "text", text: state.closing }] },
  ];
}

// 사람이 멈춘 turn의 이력을 남긴다. Stop이 turn 행을 먼저 끝내므로 마지막 tool round의 checkpoint가 거절됐을 수 있어
// loop가 멈춘 끝에서 한 번 더 보낸다. assistant message가 없으면(tool round도 답도 없었다) 남길 이력이 없다.
export async function keepStopped(state: LoopState): Promise<void> {
  if (!state.history.some((message) => message.role === "assistant")) return;
  await state.deps.ports
    .checkpoint(state.limiter.snapshot(), keptHistory(state))
    .catch(() => undefined);
}

// 원인을 아는 실패(provider가 거절한 호출, 잘린 응답, lophn 안의 오류)는 그 원인을 같이 확정한다.
function failWith(
  state: LoopState,
  reason: LoopFailureReason,
  failure: TurnFailure | null = null,
): Promise<TurnResult> {
  return finishWith(
    state,
    { kind: "failed", reason },
    null,
    undefined,
    failure,
  );
}

async function limitEnd(
  state: LoopState,
  reason: LimitReason,
): Promise<TurnResult> {
  const facts = await confirmedFacts(state);
  const result = limitResult({
    turn: state.input.turn,
    reason,
    elapsed: state.limiter.snapshot(),
    attempts: state.limiter.attempts,
    limits: state.input.limits,
    confirmed: facts,
  });
  return await finishWith(state, result.outcome, result.facts, facts);
}

// 진행 호출이 중단돼 돌아왔을 때 왜 중단했는지로 끝낸다.
async function abortEnd(state: LoopState): Promise<TurnResult> {
  const reason = await stopped(state);
  if (reason !== null) return stoppedEnd(reason);
  if (state.flags.providerRevoked) {
    return await failWith(state, "configuration_unavailable");
  }
  const limit = state.limiter.check();
  if (limit !== null) return await limitEnd(state, limit);
  return await failWith(state, "model_error");
}

function sameSteering(a: PendingInputs, b: PendingInputs): boolean {
  return (
    a.steering.length === b.steering.length &&
    a.steering.every((item, index) => item.id === b.steering[index].id)
  );
}

// ---- prompt 조립 ----

type Prepared = {
  prompt: Extract<TurnPromptResult, { status: "ready" }>;
  inputs: PendingInputs;
};

// 조립 뒤 추정이 예산의 SHRINK_AT을 넘으면 turn 안 Compact로 이 turn의 진행을 요약하고, 안 되면 turn 안 이력을
// SHRINK_TO 아래로 줄인다. 한 번에 넉넉히 줄여 줄일 때마다 나는 cache miss를 드물게 한다.
const SHRINK_AT = 0.85;
const SHRINK_TO = 0.6;
// 첫 call이 예산의 COMPACT_AT보다 크고 그 가운데 이전 대화가 COMPACT_SESSION_SHARE 이상이면 다음 turn 전에
// Compact한다. 이전 대화는 turn 안에서 줄일 수 없고, 남은 몫이 turn 안 tool loop의 자리다. 넘치면 turn 안 Compact가
// 받는다. Compact는 대화 prefix cache를 깨므로 창이 꽤 찰 때까지 미룬다.
const COMPACT_AT = 0.7;
const COMPACT_SESSION_SHARE = 0.2;
// provider가 입력이 크다고 거절했을 때 이력을 줄여 다시 보내는 최대 수.
const OVERFLOW_RECOVERY_MAX = 2;
// 한 turn이 이력을 요약하는 turn 안 Compact를 하는 최대 수. 요약도 model call이라 실패한 것도 센다.
const MID_TURN_COMPACT_MAX = 2;

// turn 안 이력의 오래된 tool 결과를 줄여 이 요청을 target token 아래로 내린다. 줄인 것이 없으면 false다.
function shrinkHistory(
  state: LoopState,
  size: WireSize,
  measured: number,
  target: number,
): boolean {
  const need = Math.max(estimateTokens(size), measured) - target;
  if (need <= 0) return false;
  const shrunk = omitOldToolResults(state.history, need);
  if (shrunk.freed === 0) return false;
  state.history = shrunk.history;
  // 줄인 뒤 크기는 다음 call의 실제 token이 올 때까지 크기로만 센다.
  state.anchor = null;
  return true;
}

// 요청이 너무 크다. 이 turn의 진행까지 요약하는 turn 안 Compact를 먼저 하고, 안 되면 오래된 tool 결과를 지운다.
// "again"이면 이력이나 대화가 바뀌어 다시 조립해야 하고, 줄이지 못했으면 "none"이다. 요약 중에 멈춤이 오면 끝 결과다.
async function relieve(
  state: LoopState,
  size: WireSize,
  measured: number,
  target: number,
): Promise<"again" | "none" | TurnResult> {
  const { compact } = state.deps.ports;
  if (
    compact !== undefined &&
    state.midTurnCompactions < MID_TURN_COMPACT_MAX
  ) {
    state.midTurnCompactions += 1;
    const outcome = await compact(
      sanitizeEphemeralWindowHistory(state.history, state.windowSources),
      state.control.signal,
    );
    const reason = await stopped(state);
    if (reason !== null) return stoppedEnd(reason);
    if (outcome === "compacted") {
      // 이 turn의 진행은 요약이 맡았다. 줄인 크기는 다음 call의 실제 token이 올 때까지 크기로만 센다.
      state.history = [];
      state.anchor = null;
      return "again";
    }
  }
  return shrinkHistory(state, size, measured, target) ? "again" : "none";
}

// 이전 대화(Compact 요약 포함)가 차지하는 token 추정이다.
function sessionTokens(context: TurnContext): number {
  const material = sessionMaterial(context.session);
  let tokens =
    material.compact_summary === null
      ? 0
      : textTokens(material.compact_summary);
  for (const message of material.history) {
    for (const part of message.parts) {
      if (part.kind === "text" || part.kind === "tool_result") {
        tokens += textTokens(part.text);
      } else if (part.kind === "tool_use") {
        tokens += textTokens(part.name + JSON.stringify(part.input));
      } else if (part.kind === "image" || part.kind === "tool_result_image") {
        tokens += IMAGE_TOKENS;
      }
    }
  }
  return tokens;
}

function blockedEnd(
  state: LoopState,
  context: TurnContext,
  reason: Extract<TurnPromptResult, { status: "blocked" }>["reason"],
  over: { input_budget: number } | undefined,
): Promise<TurnResult> {
  // turn 안에서 더 줄일 것이 없다. 이전 대화가 예산의 한 몫을 차지할 때만 다음 turn 전에 Compact하고, 이 call은
  // 보내지 않는다. 고정 prompt(system·tool 목록)가 예산을 넘는 것은 요약으로 풀리지 않는다.
  if (
    reason === "input_over_budget" &&
    over !== undefined &&
    sessionTokens(context) >= over.input_budget * COMPACT_SESSION_SHARE
  ) {
    state.compactNext = true;
  }
  return failWith(
    state,
    reason === "input_over_budget"
      ? "context_limit"
      : "configuration_unavailable",
  );
}

// 같은 쪽이 이어 말한 것은 한 message의 조각이다.
function pushHistory(
  messages: HistoryMessage[],
  role: HistoryMessage["role"],
  parts: readonly HistoryPart[],
): void {
  const last = messages[messages.length - 1];
  if (last !== undefined && last.role === role) {
    messages[messages.length - 1] = { role, parts: [...last.parts, ...parts] };
  } else messages.push({ role, parts });
}

const SUMMARY_HEADING =
  "Summary of the earlier part of this conversation, written when the person compacted it:";

// 이전 대화(Compact 요약 포함), 이 turn의 요청, 이 turn에서 쌓은 이력, 아직 반영하지 않은 steering과 notice 순이다.
function historyOf(
  state: LoopState,
  context: TurnContext,
  inputs: PendingInputs,
): HistoryMessage[] {
  const messages: HistoryMessage[] = [];
  const conversation = sessionMaterial(context.session);
  if (conversation.compact_summary !== null) {
    pushHistory(messages, "user", [
      {
        kind: "text",
        text: `${SUMMARY_HEADING}\n${conversation.compact_summary}`,
      },
    ]);
  }
  for (const message of conversation.history) {
    pushHistory(messages, message.role, message.parts);
  }
  if (inputs.request !== null) {
    pushHistory(messages, "user", inputs.request);
  }
  for (const message of state.history) {
    pushHistory(messages, message.role, message.parts);
  }
  const tail: HistoryPart[] = [
    ...inputs.steering.flatMap((item) => item.parts),
    ...context.notices.map((text): HistoryPart => ({ kind: "text", text })),
  ];
  if (tail.length > 0) pushHistory(messages, "user", tail);
  // 앞 turn 이력의 이미지도 이 turn의 것과 함께 센다. 이력이 turn을 넘어 이어지므로 이 turn 것만 세면 쌓인다.
  return omitOldImages(messages, imageBudget(state));
}

async function queryActiveWindowGrant(
  state: LoopState,
): Promise<string | null> {
  const check = state.deps.ports.windowShareGrant;
  if (check === undefined) return null;
  try {
    const value = await check();
    return typeof value === "string" && value.trim() !== "" ? value : null;
  } catch {
    return null;
  }
}

// 이력의 모든 미정화 공유 창 블록이 빠짐없이 정확히 하나의 신뢰할 수 있는 share_id 출처를 갖고,
// 그 ID가 지금 활성 공유 ID와 정확히 일치할 때만 원본을 유지한다.
// 출처 누락·손상·고아 이미지·혼재는 현재 활성 공유나 과거 pin으로 절대 보충하지 않고 즉시 비원본 정화한다.
async function enforceWindowShareGrant(
  state: LoopState,
): Promise<string | null> {
  const provenance = inspectEphemeralWindowProvenance(
    state.history,
    state.windowSources,
  );
  if (provenance.kind === "none") return null;
  if (provenance.kind === "invalid") {
    state.history = sanitizeEphemeralWindowHistory(
      state.history,
      state.windowSources,
    );
    state.anchor = null;
    return null;
  }
  const activeGrant = await queryActiveWindowGrant(state);
  if (activeGrant === null || activeGrant !== provenance.grantId) {
    state.history = sanitizeEphemeralWindowHistory(
      state.history,
      state.windowSources,
    );
    state.anchor = null;
    return null;
  }
  return provenance.grantId;
}

async function prepare(
  state: LoopState,
  first: PendingInputs,
): Promise<Prepared | TurnResult> {
  const { deps } = state;
  let inputs = first;
  for (;;) {
    const read = await deps.ports.context();
    if (!read.ok) return await failWith(state, "configuration_unavailable");
    const context = read.value;
    if (!state.dated) {
      state.dated = true;
      // turn 이력 맨 앞에 두어 요청 바로 뒤에 붙고, 이력과 함께 남아 다음 turn에도 같은 bytes로 간다.
      const material = sessionMaterial(context.session);
      const notice = dateNotice({
        history: material.history,
        now_ms: deps.clock.nowMs(),
        time_zone: deps.timeZone,
      });
      if (notice !== null) {
        state.history.unshift({
          role: "user",
          parts: [{ kind: "text", text: notice }],
        });
      }
      // 이전 대화가 없는 turn의 요청이 session의 첫 요청이다.
      if (
        material.history.length === 0 &&
        material.compact_summary === null &&
        inputs.request !== null
      ) {
        const text = inputs.request
          .flatMap((part) => (part.kind === "text" ? [part.text] : []))
          .join("");
        if (text.trim() !== "") deps.ports.title?.(text);
      }
    }
    await enforceWindowShareGrant(state);
    const assembled = await assembleTurnPrompt(
      {
        ...context.prompt,
        history: historyOf(state, context, inputs),
        anchor: state.anchor,
      },
      { pack: deps.ports.model.pack },
    );
    if (assembled.status === "blocked") {
      const over = assembled.over;
      if (over !== undefined) {
        const relieved = await relieve(
          state,
          over.size,
          over.measured_tokens,
          Math.floor(over.input_budget * SHRINK_TO),
        );
        if (relieved === "again") continue;
        if (relieved !== "none") return relieved;
      }
      return await blockedEnd(state, context, assembled.reason, over);
    }
    if (assembled.measured_tokens > assembled.input_budget * SHRINK_AT) {
      const relieved = await relieve(
        state,
        assembled.size,
        assembled.measured_tokens,
        Math.floor(assembled.input_budget * SHRINK_TO),
      );
      if (relieved === "again") continue;
      if (relieved !== "none") return relieved;
    }
    state.sessionTokens ??= sessionTokens(context);
    context.keep(assembled.basis);
    // 오래 조립하는 사이 도착한 멈춤과 수정 입력을 놓치지 않는다.
    const reason = await stopped(state);
    if (reason !== null) return stoppedEnd(reason);
    const again = await deps.ports.inputs();
    if (!again.ok) return await failWith(state, "configuration_unavailable");
    if (sameSteering(inputs, again.value)) return { prompt: assembled, inputs };
    inputs = again.value;
  }
}

// ---- 시작 직전 확인 ----

function makeGate(state: LoopState, applied: ReadonlySet<string>): Gate {
  return async () => {
    if ((await stopped(state)) !== null) return "stopped";
    if (state.limiter.check() !== null) return "limit_reached";
    if (state.flags.providerRevoked) return "configuration_revoked";
    const pending = await state.deps.ports.inputs();
    if (pending.ok && pending.value.steering.some((s) => !applied.has(s.id))) {
      return "superseded";
    }
    return null;
  };
}

// ---- model call ----

type ModelStep =
  | { kind: "complete"; attempt: ModelAttempt }
  | { kind: "partial"; attempt: ModelAttempt }
  // 새 입력이 와서 retry를 취소했다. 다음 turn이 새 입력으로 다시 조립한다.
  | { kind: "restart" }
  // provider가 입력이 context보다 크다고 거절했다.
  | { kind: "overflow" }
  // provider가 보낸 image를 거절했다.
  | { kind: "image_rejected" }
  | { kind: "end"; end: TurnResult };

function failureReason(code: string | null): LoopFailureReason {
  if (code === "context_exceeded") return "context_limit";
  if (code === "credential_unavailable" || code === "model_unavailable") {
    return "configuration_unavailable";
  }
  return "model_error";
}

async function callModel(
  state: LoopState,
  prepared: Prepared,
): Promise<ModelStep> {
  const { deps, limiter } = state;
  const promptProvenance = inspectEphemeralWindowProvenance(
    prepared.prompt.request.messages,
    state.windowSources,
  );
  const packed = (request: typeof prepared.prompt.request) =>
    deps.ports.model.pack(request).body as Record<string, unknown>;
  const sanitizedBody =
    promptProvenance.kind === "none"
      ? undefined
      : packed({
          ...prepared.prompt.request,
          messages: sanitizeEphemeralWindowHistory(
            prepared.prompt.request.messages,
            state.windowSources,
          ),
        });
  let grant =
    promptProvenance.kind === "single_grant"
      ? promptProvenance.grantId
      : undefined;
  const revoke = () => {
    grant = undefined;
    state.history = sanitizeEphemeralWindowHistory(
      state.history,
      state.windowSources,
    );
    state.anchor = null;
  };
  if (promptProvenance.kind === "invalid") revoke();
  const body =
    grant === undefined && sanitizedBody !== undefined
      ? sanitizedBody
      : packed(prepared.prompt.request);
  let previous: string | null = null;
  let retries = 0;
  for (;;) {
    if (grant !== undefined && (await queryActiveWindowGrant(state)) !== grant)
      revoke();
    const request: ModelCallRequest = {
      prompt: prepared.prompt,
      body: grant === undefined ? (sanitizedBody ?? body) : body,
      ...(sanitizedBody === undefined ? {} : { persistedBody: sanitizedBody }),
      ...(grant === undefined
        ? {}
        : { windowShareGrantId: grant, onWindowShareRevoked: revoke }),
      applied:
        previous === null ? prepared.inputs.steering.map((s) => s.id) : [],
      kind: previous === null ? "initial" : "retry",
      retry_of: previous,
    };
    const guarded = await callWithinLimits<
      Awaited<ReturnType<typeof awaitAbortable<Result<ModelAttempt>>>>
    >(limiter, "judgment", async () => {
      const call = linked(state.control.signal);
      state.modelCalls.add(call);
      // 진행 없는 시간 한도에 닿으면 이 호출을 중단한다.
      const deadline = limiter.nextDeadlineMs();
      if (deadline !== null) {
        void (deps.deadline ?? abortableWait)(deadline, call.signal).then(
          (how) => {
            if (how === "elapsed") call.abort();
          },
        );
      }
      try {
        return await awaitAbortable(
          deps.ports.model.call(request, call.signal),
          call.signal,
          { wait: deps.wait, graceMs: deps.abortGraceMs ?? 5000 },
        );
      } finally {
        call.abort();
        state.modelCalls.delete(call);
      }
    });
    if (!guarded.called) {
      return { kind: "end", end: await limitEnd(state, guarded.limit) };
    }
    const settled = guarded.value;
    if (!settled.done) {
      limiter.endAttempt("cancelled");
      return { kind: "end", end: await abortEnd(state) };
    }
    if (!settled.value.ok) {
      limiter.endAttempt("failed");
      // lophn 안의 오류(본문 만들기·blob 저장·state-free 계속 불가)는 model 설정 문제가 아니다.
      const { code } = settled.value.error;
      return {
        kind: "end",
        end:
          code === "internal" || code === "conflict"
            ? await failWith(
                state,
                "internal",
                failureOfLophn("internal", code),
              )
            : await failWith(
                state,
                "configuration_unavailable",
                failureOfLophn("configuration", code),
              ),
      };
    }
    const attempt = settled.value.value;
    const outcome = attempt.outcome;
    if (outcome.kind === "complete") {
      limiter.endAttempt("complete");
      return { kind: "complete", attempt };
    }
    if (outcome.kind === "partial") {
      limiter.endAttempt("partial");
      return { kind: "partial", attempt };
    }
    if (outcome.kind === "cancelled") {
      limiter.endAttempt("cancelled");
      return { kind: "end", end: await abortEnd(state) };
    }
    limiter.endAttempt("failed");
    if (outcome.code === "context_exceeded") return { kind: "overflow" };
    if (
      outcome.code === "image_rejected" &&
      !state.dropImages &&
      prepared.prompt.request.messages.some((message) =>
        message.parts.some(
          (part) => part.kind === "image" || part.kind === "tool_result_image",
        ),
      )
    ) {
      return { kind: "image_rejected" };
    }
    if (!isTransientFailure(outcome) || retries >= modelRetryLimit(outcome)) {
      return {
        kind: "end",
        end: await failWith(
          state,
          failureReason(outcome.code),
          failureOfModelOutcome(outcome),
        ),
      };
    }
    // 일시 실패만 같은 입력으로 다시 보낸다. 서버 최소 시각을 지킨다.
    retries += 1;
    const delay = modelRetryDelayMs(
      retries,
      outcome.retry_at,
      deps.clock.nowMs(),
      { random: deps.random, connection: isConnectionFailure(outcome) },
    );
    const how = await deps.wait(delay, state.control.signal);
    if (how === "aborted") {
      return { kind: "end", end: await abortEnd(state) };
    }
    // 예정 retry는 멈춤·새 입력·설정 회수·한도에서 취소한다.
    const reason = await stopped(state);
    if (reason !== null) return { kind: "end", end: stoppedEnd(reason) };
    if (!(await deps.ports.model.available()) || state.flags.providerRevoked) {
      return {
        kind: "end",
        end: await failWith(state, "configuration_unavailable"),
      };
    }
    const again = await deps.ports.inputs();
    if (again.ok && !sameSteering(prepared.inputs, again.value)) {
      return { kind: "restart" };
    }
    previous = attempt.id;
  }
}

// ---- history ----

function appendUser(state: LoopState, parts: HistoryPart[]): void {
  const last = state.history[state.history.length - 1];
  if (last !== undefined && last.role === "user") {
    state.history[state.history.length - 1] = {
      role: "user",
      parts: [...last.parts, ...parts],
    };
  } else state.history.push({ role: "user", parts });
}

// 같은 실패를 이만큼 이어 받은 호출은 다시 돌리지 않고, 막힌 호출까지 합쳐 이만큼 이어지면 turn을 끝낸다.
// 진행하는 turn(성공이 섞이는 turn)에는 상한이 없다.
const REPEAT_REFUSE_AT = 3;
const REPEAT_END_AT = 6;

// 실행한 이름과 입력이 같은 호출이다. `lophn`이면 푼 명령이라 다른 명령이 같은 key가 되지 않는다.
function callKey(name: string, input: unknown): string {
  return canonicalize([name, input]);
}

// 바로 이어진 같은 호출의 같은 실패(status failure와 같은 code)만 센다. 요청 순서로 결과를 본다.
function noteRepeats(state: LoopState, results: readonly CallResult[]): void {
  for (const result of results) {
    const key = callKey(result.name, result.input);
    const repeat = state.repeat;
    const same = repeat !== null && repeat.key === key;
    if (result.status === "failure") {
      state.repeat =
        same && repeat.code === result.code
          ? { ...repeat, count: repeat.count + 1 }
          : { key, code: result.code, count: 1 };
    } else if (result.code === "repeated_call" && same) {
      state.repeat = { ...repeat, count: repeat.count + 1 };
    } else state.repeat = null;
  }
}

function record(state: LoopState, results: readonly CallResult[]): void {
  const { facts } = state;
  for (const result of results) {
    const call = result.tool_call ?? `${result.key}:unconfirmed`;
    const info = state.deps.ports.tools.info(result.name);
    if (
      result.status === "success" &&
      info !== undefined &&
      info.effect !== "read"
    ) {
      facts.changes.push(call);
    } else if (result.status === "not_executed") facts.unexecuted.push(call);
    else if (result.status === "uncertain") facts.unknown_effects.push(call);
  }
}

// ---- turn ----

// 출력 길이 한도에 닿아 잘린 응답의 finish_reason이다. provider마다 이름이 다르다.
const LENGTH_FINISH_REASONS: ReadonlySet<string> = new Set([
  "max_tokens",
  "length",
  "max_output_tokens",
  "MAX_TOKENS",
]);

export async function runTurn(state: LoopState): Promise<TurnResult> {
  const { deps, limiter } = state;
  const ports = deps.ports;
  // 1. 멈춤 확인
  const reason = await stopped(state);
  if (reason !== null) return stoppedEnd(reason);
  // 2. 접수 입력 선택
  const picked = await ports.inputs();
  if (!picked.ok) return await failWith(state, "configuration_unavailable");
  // 3. 한도 검사. 사람 기다림 중에는 loop가 돌지 않는다(대기 시간은 limiter가 빼고 센다).
  const limit = limiter.check();
  if (limit !== null) return await limitEnd(state, limit);
  if (state.flags.providerRevoked || !(await ports.model.available())) {
    return await failWith(state, "configuration_unavailable");
  }
  // 4–5. prompt 조립과 조립 뒤 재확인. 막히면 model을 부르지 않는다.
  const prepared = await prepare(state, picked.value);
  if ("kind" in prepared) return prepared;
  // 6. model call 하나와 완전 응답 확인
  const step = await callModel(state, prepared);
  if (step.kind === "end") return step.end;
  // 보낸 steering은 이 call에 반영됐다. 이후 이력에서 이어진다.
  const steering = prepared.inputs.steering.flatMap((item) => item.parts);
  if (steering.length > 0) appendUser(state, steering);
  if (step.kind === "restart") return continueTurn;
  if (step.kind === "overflow") return await afterOverflow(state, prepared);
  if (step.kind === "image_rejected") {
    // image를 뺀 크기는 다음 call의 실제 token이 올 때까지 크기로만 센다.
    state.dropImages = true;
    state.anchor = null;
    return continueTurn;
  }
  const attempt = step.attempt;
  noteUsage(state, prepared, attempt);
  if (step.kind === "partial") {
    state.partialRun += 1;
    state.partialFailure = failureOfModelOutcome(attempt.outcome);
    if (state.partialRun >= PARTIAL_RUN_MAX) {
      return await failWith(state, "model_error", state.partialFailure);
    }
    // 불완전한 응답의 tool은 하나도 시작하지 않고 잘림 사실만 다음 판단에 전한다.
    // 길이 한도로 잘렸으면 같은 큰 호출을 다시 보내 또 잘리지 않게 나눠 부르라고 알린다.
    const why = attempt.outcome.finish_reason ?? "unknown";
    const split = LENGTH_FINISH_REASONS.has(why)
      ? " Split the work into smaller tool calls (for example write a large file in parts)."
      : "";
    appendUser(state, [
      {
        kind: "text",
        text: `[machine] The previous response was cut off (${why}). None of its tool calls were started. Continue from what is confirmed.${split}`,
      },
    ]);
    await ports.checkpoint(limiter.snapshot(), keptHistory(state));
    return continueTurn;
  }
  state.partialRun = 0;
  return await afterModel(
    state,
    attempt,
    new Set(prepared.inputs.steering.map((item) => item.id)),
  );
}

// 받은 응답의 실제 prompt token을 다음 call의 기준으로 둔다. 첫 call이면 다음 turn 전에 Compact할지 정한다.
function noteUsage(
  state: LoopState,
  prepared: Prepared,
  attempt: ModelAttempt,
): void {
  const prompt = prepared.prompt;
  if (attempt.promptTokens !== undefined) {
    state.anchor = { tokens: attempt.promptTokens, ...prompt.size };
  }
  if (state.opening !== null) return;
  state.opening = {
    tokens: attempt.promptTokens ?? prompt.measured_tokens,
    session: state.sessionTokens ?? 0,
  };
  if (
    state.opening.tokens > prompt.input_budget * COMPACT_AT &&
    state.opening.session >= prompt.input_budget * COMPACT_SESSION_SHARE
  ) {
    state.compactNext = true;
  }
}

// provider가 입력이 크다고 거절했다. 추정이 실제보다 작았다는 뜻이라 turn 안 Compact나 보낸 크기의 SHRINK_TO 아래로
// 줄이기로 다시 보낸다. 줄일 것이 없으면 다음 turn 전에 Compact하게 두고 끝낸다.
async function afterOverflow(
  state: LoopState,
  prepared: Prepared,
): Promise<TurnResult> {
  const prompt = prepared.prompt;
  if (state.overflowRecoveries < OVERFLOW_RECOVERY_MAX) {
    const target = Math.floor(
      Math.min(prompt.input_budget, prompt.measured_tokens) * SHRINK_TO,
    );
    const relieved = await relieve(
      state,
      prompt.size,
      prompt.measured_tokens,
      target,
    );
    if (relieved === "again") {
      state.overflowRecoveries += 1;
      return continueTurn;
    }
    if (relieved !== "none") return relieved;
  }
  state.compactNext = true;
  return await failWith(state, "context_limit");
}

// 완전한 응답 하나를 처리한다: 응답을 그 응답의 agent message로 남기고, tool이면 묶음 실행·결과 기록, 답이면
// 종료 판정이다.
async function afterModel(
  state: LoopState,
  attempt: ModelAttempt,
  applied: ReadonlySet<string>,
): Promise<TurnResult> {
  const { deps, limiter } = state;
  const ports = deps.ports;
  // 글도 tool call도 없는 응답은 답이 아니다. 남기지 않고 한 번 되물은 뒤 또 비면 끝낸다.
  if (attempt.toolCalls.length === 0 && attempt.text.trim() === "") {
    state.emptyRun += 1;
    if (state.emptyRun >= EMPTY_RUN_MAX)
      return await failWith(state, "no_answer");
    appendUser(state, [
      {
        kind: "text",
        text: "[machine] The previous response was empty. Answer the request or call a tool.",
      },
    ]);
    await ports.checkpoint(limiter.snapshot(), keptHistory(state));
    return continueTurn;
  }
  state.emptyRun = 0;
  // 사람이 볼 글이 있을 때만 남긴다.
  if (attempt.text.trim() !== "") {
    const answered = await ports.answer(attempt.text);
    if (!answered.ok) return await failWith(state, "configuration_unavailable");
  }
  if (attempt.toolCalls.length === 0) {
    return await conclude(state, attempt.text, applied);
  }
  // 7. tool 묶음
  const control: BatchControl = {
    tools: ports.tools,
    modelCall: attempt.id,
    gate: makeGate(state, applied),
    signalFor() {
      const call = linked(state.control.signal);
      return {
        signal: call.signal,
        release() {},
      };
    },
    wait: deps.wait,
    random: deps.random,
    graceMs: deps.abortGraceMs ?? 5000,
    pause: state.pause,
    refuse(name, input) {
      const repeat = state.repeat;
      return repeat !== null &&
        repeat.count >= REPEAT_REFUSE_AT &&
        repeat.key === callKey(name, input)
        ? "repeated_call"
        : null;
    },
  };
  const batch = await runToolBatch(control, attempt.toolCalls);
  // 8. 결과 영속 기록은 call마다 끝났다. 이력과 사실을 잇는다.
  const parts: HistoryPart[] = [];
  if (attempt.text.trim() !== "") {
    parts.push({ kind: "text", text: attempt.text });
  }
  // tool_use는 model이 보낸 그대로다. tool_result 짝과 provider의 호출 검사가 그 이름·입력을 본다.
  for (const result of batch.results) {
    parts.push({
      kind: "tool_use",
      id: result.key,
      name: result.called.name,
      input: result.called.input,
      ...(result.called.signature === undefined
        ? {}
        : { signature: result.called.signature }),
    });
  }
  state.history.push({ role: "assistant", parts });
  const answers: HistoryPart[] = [];
  for (const result of batch.results) {
    answers.push(
      ...historyResultParts(result, (state.windowSources ??= new WeakMap())),
    );
  }
  state.history.push({ role: "user", parts: answers });
  // 공유가 해제·거부된 뒤에는 같은 turn 안에서도 이전에 담았던 공유 창 원본 이미지·버튼 정보를 제거한다.
  if (
    batch.results.some(
      (result) =>
        isEphemeralWindowTool(result.name) && result.code === "forbidden",
    )
  ) {
    state.history = sanitizeEphemeralWindowHistory(
      state.history,
      state.windowSources,
    );
  }
  record(state, batch.results);
  noteRepeats(state, batch.results);
  // 확정한 tool 결과는 진행이다.
  if (batch.results.some((result) => result.entries > 0)) limiter.toolResult();
  // 멈춘 turn의 이력은 loop가 끝에서 한 번 남긴다(keepStopped).
  if (state.flags.stop === null) {
    await ports.checkpoint(limiter.snapshot(), keptHistory(state));
  }
  // 같은 호출이 같게 실패하기만 하는 turn은 막아도 계속된다. 이력은 남기고 끝낸다.
  if (state.repeat !== null && state.repeat.count >= REPEAT_END_AT) {
    return await failWith(state, "repeated_tool_failure");
  }
  // 9. 계속·종료 판정은 다음 걸음이 한다.
  return continueTurn;
}

// tool 없는 완전한 답. 그 응답의 글은 afterModel이 이미 남겼다. 미반영 steering이 있으면 종료하지 않고 새
// 판단으로 간다.
async function conclude(
  state: LoopState,
  text: string,
  applied: ReadonlySet<string>,
): Promise<TurnResult> {
  const { deps } = state;
  const pending = await deps.ports.inputs();
  const fresh =
    pending.ok && pending.value.steering.some((item) => !applied.has(item.id));
  if (!fresh) {
    state.closing = text;
    const finished = await finishWith(
      state,
      { kind: "completed", reason: "answer_completed" },
      null,
    );
    state.closing = null;
    if (finished.kind === "end") return finished;
  }
  if (text.trim() !== "") {
    state.history.push({ role: "assistant", parts: [{ kind: "text", text }] });
  }
  return continueTurn;
}
