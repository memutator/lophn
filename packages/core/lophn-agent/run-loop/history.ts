import { IMAGE_NOTE } from "../../../protocol/lophn-agent/content-block.ts";
import { wrapUntrusted } from "../../../protocol/lophn-agent/input-tags.ts";
import type { ToolResult } from "../../../protocol/lophn-agent/mod.ts";
import {
  type HistoryMessage,
  type HistoryPart,
  textTokens,
} from "../prompt-assembly/mod.ts";
import { issuedWindowResult } from "../tools/bundles/window.ts";
import type { CallResult } from "./tool-batch.ts";
import { untrustedSource } from "./untrusted.ts";

// 공유 창 관찰·실행 결과는 해당 단일 turn 안에서만 쓰고 영속 이력·복구·다음 turn으로 넘기지 않는다.
const EPHEMERAL_WINDOW_TOOLS: ReadonlySet<string> = new Set([
  "window.observe",
  "window_observe",
  "window.click_button",
  "window_click_button",
]);

export const EPHEMERAL_WINDOW_RESULT =
  "[machine] Shared native window observation and image data were scoped to that single turn and were not persisted.";

export function isEphemeralWindowTool(name: string): boolean {
  return EPHEMERAL_WINDOW_TOOLS.has(name);
}

export function ephemeralWindowPersistedInput(
  toolName: string,
  input: unknown,
): unknown {
  return isEphemeralWindowTool(toolName) ? {} : input;
}

export function sanitizeEphemeralToolCalls<
  T extends { readonly name: string; readonly args: string },
>(toolCalls: readonly T[]): T[] {
  return toolCalls.map((call) =>
    isEphemeralWindowTool(call.name) ? { ...call, args: "{}" } : call,
  );
}

export type EphemeralWindowProvenance =
  | { readonly kind: "none" }
  | { readonly kind: "single_grant"; readonly grantId: string }
  | { readonly kind: "invalid"; readonly reason: string };

function isValidGrantId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.trim() === value &&
    !/[\s\r\n\0]/.test(value)
  );
}

function isEmptyPlainObject(value: unknown): boolean {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.keys(value as Record<string, unknown>).length === 0
  );
}

// 도구가 한 번에 발급한 글과 이미지의 출처는 이 turn의 메모리에만 둔다.
// 복원한 JSON, 축약된 글, 같은 call ID로 끼어든 이미지는 이 짝을 만들 수 없다.
export type WindowSources = WeakMap<HistoryPart, { readonly grant: string }>;

function validWindowInput(input: unknown, grant: string): boolean {
  if (isEmptyPlainObject(input)) return true;
  if (
    typeof input !== "object" ||
    input === null ||
    Object.keys(input).length !== 1
  )
    return false;
  const ref = (input as { ref?: unknown }).ref;
  const prefix = "wref_" + grant + "_";
  return (
    typeof ref === "string" &&
    ref.startsWith(prefix) &&
    /^\d+_\d+$/.test(ref.slice(prefix.length))
  );
}

export function inspectEphemeralWindowProvenance(
  history: readonly HistoryMessage[],
  sources?: WindowSources,
): EphemeralWindowProvenance {
  const ordinary = new Set<string>();
  const windows = new Map<string, unknown>();
  const pending = new Set<string>();
  let grantId: string | undefined;
  for (const message of history) {
    let previous: HistoryPart | undefined;
    for (const part of message.parts) {
      if (part.kind === "tool_use") {
        if (isEphemeralWindowTool(part.name)) {
          if (ordinary.has(part.id) || windows.has(part.id))
            return { kind: "invalid", reason: "ambiguous_window_call" };
          windows.set(part.id, part.input);
          pending.add(part.id);
        } else {
          if (windows.has(part.id))
            return { kind: "invalid", reason: "ambiguous_window_call" };
          ordinary.add(part.id);
        }
      } else if (
        part.kind === "tool_result" ||
        part.kind === "tool_result_image"
      ) {
        const source = sources?.get(part);
        if (ordinary.has(part.id) && source === undefined) {
          previous = part;
          continue;
        }
        if (!windows.has(part.id))
          return { kind: "invalid", reason: "orphan_window_result" };
        if (part.kind === "tool_result") {
          if (!pending.delete(part.id))
            return { kind: "invalid", reason: "duplicate_window_result" };
          const input = windows.get(part.id);
          // 앞 turn의 영속 이력에는 이미 비운 짝만 있다.
          if (
            part.text === EPHEMERAL_WINDOW_RESULT &&
            isEmptyPlainObject(input)
          ) {
            previous = part;
            continue;
          }
          if (!source || !validWindowInput(input, source.grant)) {
            return { kind: "invalid", reason: "unattributed_window_result" };
          }
        } else if (
          !source ||
          previous?.kind !== "tool_result" ||
          previous.id !== part.id ||
          sources?.get(previous) !== source
        ) {
          return { kind: "invalid", reason: "unattributed_window_image" };
        }
        if (grantId !== undefined && grantId !== source.grant) {
          return { kind: "invalid", reason: "multiple_window_grants_mixed" };
        }
        grantId = source.grant;
      }
      previous = part;
    }
  }
  if (pending.size > 0)
    return { kind: "invalid", reason: "missing_window_result" };
  return grantId === undefined
    ? { kind: "none" }
    : { kind: "single_grant", grantId };
}

export function ephemeralWindowPersistedResult(
  toolName: string,
  result: ToolResult,
): ToolResult {
  const raw =
    typeof result.content === "object" && result.content !== null
      ? (result.content as Record<string, unknown>)
      : null;
  const invocation =
    raw !== null &&
    typeof raw["invocation"] === "object" &&
    raw["invocation"] !== null
      ? (raw["invocation"] as Record<string, unknown>)
      : null;
  const dispatched =
    typeof invocation?.["dispatched"] === "boolean"
      ? invocation["dispatched"]
      : typeof raw?.["dispatched"] === "boolean"
        ? raw["dispatched"]
        : undefined;
  const content: Record<string, boolean | string> = {
    ephemeral: true,
    tool: toolName,
    status: result.status,
  };
  if (dispatched !== undefined) content["dispatched"] = dispatched;
  return {
    status: result.status,
    summary:
      "Shared native window data was scoped to that turn and was not persisted.",
    content,
    complete: true,
    source: null,
    continuation: null,
    pending: [],
  };
}

// 영속 이력·compact·다음 turn 재구성에 공유 창 이미지·제목·버튼 목록·ref가 남지 않게 짝은 유지한 채 비운다.
export function sanitizeEphemeralWindowHistory<
  T extends {
    readonly role: "assistant" | "user";
    readonly parts: readonly HistoryPart[];
  } = HistoryMessage,
>(history: readonly T[], sources?: WindowSources): T[] {
  const allToolUseIds = new Set<string>();
  const ephemeralIds = new Set<string>();
  for (const message of history) {
    for (const part of message.parts) {
      if (part.kind === "tool_use") {
        allToolUseIds.add(part.id);
        if (isEphemeralWindowTool(part.name)) {
          ephemeralIds.add(part.id);
        }
      } else if (
        (part.kind === "tool_result" || part.kind === "tool_result_image") &&
        sources?.has(part)
      ) {
        ephemeralIds.add(part.id);
      }
    }
  }
  return history.map((message) => {
    let changed = false;
    const parts: HistoryPart[] = [];
    for (const part of message.parts) {
      if (part.kind === "tool_use" && ephemeralIds.has(part.id)) {
        if (!isEmptyPlainObject(part.input)) {
          changed = true;
          parts.push({ ...part, input: {} });
          continue;
        }
      }
      // 공유 창 이미지와 어떤 tool_use에도 속하지 않는 고아 tool_result_image를 제거한다.
      // 일반 사용자 이미지 첨부(kind: "image")와 일반 도구의 tool_result_image는 그대로 보존한다.
      if (
        (part.kind === "tool_result_image" && ephemeralIds.has(part.id)) ||
        ((part.kind === "tool_result_image" || part.kind === "tool_result") &&
          !allToolUseIds.has(part.id))
      ) {
        changed = true;
        continue;
      }
      if (
        part.kind === "tool_result" &&
        ephemeralIds.has(part.id) &&
        part.text !== EPHEMERAL_WINDOW_RESULT
      ) {
        changed = true;
        parts.push({ ...part, text: EPHEMERAL_WINDOW_RESULT });
        continue;
      }
      parts.push(part);
    }
    return changed ? ({ ...message, parts } as unknown as T) : message;
  });
}

// 확정한 tool 결과를 다음 판단의 이력 글로 만든다. loop가 call마다 쓴다. web 결과만 바깥 글로 감싼다.
// 이미지는 text에 base64로 싣지 않고 tool_result_image 조각으로 따로 싣는다.
// 오래된 이미지는 omitOldImages가 뺀다. 요청 body 전체를 blob으로 저장하므로 이미지가 쌓이면 상한을 넘는다.
export function historyResultParts(
  result: Pick<CallResult, "key" | "name" | "status" | "code" | "result">,
  sources?: WindowSources,
): HistoryPart[] {
  const windowTool = isEphemeralWindowTool(result.name);
  const issuedResult = windowTool
    ? issuedWindowResult(result.result)
    : undefined;
  const grant = issuedResult?.grant;
  // 출처가 끊긴 결과는 history를 만들 때부터 원본을 버린다. 유효한 결과와 섞여도 검사가 실패해야 한다.
  const value = !windowTool
    ? result.result
    : sources && issuedResult && isValidGrantId(grant)
      ? issuedResult.original
      : ephemeralWindowPersistedResult(result.name, result.result);
  const image = imageOf(value.content);
  const content =
    image === null
      ? value.content
      : Object.fromEntries(
          Object.entries(value.content as Record<string, unknown>).filter(
            ([key]) => key !== "image",
          ),
        );
  const text = JSON.stringify({
    status: result.status,
    code: result.code,
    summary: value.summary,
    content,
    complete: value.complete,
    source: value.source,
    continuation: value.continuation,
    pending: value.pending,
  });
  const source = untrustedSource(result.name);
  const part: HistoryPart = {
    kind: "tool_result",
    id: result.key,
    text: source === null ? text : wrapUntrusted(source, text),
  };
  const parts: HistoryPart[] = [part];
  if (image !== null)
    parts.push({ kind: "tool_result_image", id: result.key, ...image });
  if (sources && isValidGrantId(grant)) {
    const issued = Object.freeze({ grant });
    for (const block of parts) sources.set(Object.freeze(block), issued);
  }
  return parts;
}

function imageOf(
  content: unknown,
): { media_type: string; data_base64: string } | null {
  if (typeof content !== "object" || content === null) return null;
  const image = (content as { image?: unknown }).image;
  if (typeof image !== "object" || image === null) return null;
  const { media_type, data_base64 } = image as Record<string, unknown>;
  return typeof media_type === "string" && typeof data_base64 === "string"
    ? { media_type, data_base64 }
    : null;
}

// turn 안 이력의 오래된 tool 결과 본문을 바꾸는 고정 문장이다. 원문은 tool 호출 기록에 그대로 있다.
export const OMITTED_RESULT =
  "[machine] This earlier tool result was removed to fit the context window. The call ran as recorded; call the tool again if you need its output.";

// 줄이지 않는 것: 가장 최근 tool 결과 묶음 둘(model이 지금 보는 결과)과 skill 본문(따라야 할 지침이다).
const KEEP_RESULT_BATCHES = 2;
const PROTECTED_TOOLS = new Set(["skill.read", "skill_read"]);
// 이보다 적게 줄어드는 결과는 바꾸지 않는다. 고정 문장이 거의 같은 크기라 cache만 흔든다.
const MIN_SAVED_TOKENS = 50;

// 가장 오래된 tool 결과부터 본문을 고정 문장으로 바꿔 need token 이상을 줄인다. 한 번 바꾼 결과는 다음
// call에도 바뀐 채라 그 뒤 prefix가 다시 같다. tool_use와 결과의 짝, 이미지 조각은 그대로 둔다.
// 입력은 바꾸지 않는다. 줄인 것이 없으면 freed가 0이다.
export function omitOldToolResults(
  history: readonly HistoryMessage[],
  need: number,
): { history: HistoryMessage[]; freed: number } {
  const names = new Map<string, string>();
  for (const message of history) {
    for (const part of message.parts) {
      if (part.kind === "tool_use") names.set(part.id, part.name);
    }
  }
  const batches = history.flatMap((message, at) =>
    message.parts.some((part) => part.kind === "tool_result") ? [at] : [],
  );
  const kept = new Set(batches.slice(-KEEP_RESULT_BATCHES));
  const saved = textTokens(OMITTED_RESULT);
  let freed = 0;
  const next = history.map((message, at): HistoryMessage => {
    if (freed >= need || kept.has(at)) return message;
    let changed = false;
    const parts = message.parts.map((part): HistoryPart => {
      if (freed >= need || part.kind !== "tool_result") return part;
      if (part.text === OMITTED_RESULT) return part;
      if (PROTECTED_TOOLS.has(names.get(part.id) ?? "")) return part;
      const saving = textTokens(part.text) - saved;
      if (saving < MIN_SAVED_TOKENS) return part;
      freed += saving;
      changed = true;
      return { ...part, text: OMITTED_RESULT };
    });
    return changed ? { ...message, parts } : message;
  });
  return { history: next, freed };
}

// 이미지 base64 합계의 상한이다. 요청 body 전체가 blob 상한(16 MiB) 안에 들어가도록 나머지 body 몫을 남긴다.
export const KEEP_IMAGE_BYTES = 12 * 1024 * 1024;

// 최신 이미지부터 base64 합계가 budget 안인 것만 남기고 오래된 이미지는 뺀다. tool 결과 이미지는 조각을 빼고 짝
// tool_result 글 끝에 표시를 붙이며, 사람이 보낸 이미지는 자리에서 같은 고정 글이 된다(조각 순서가 안 바뀐다).
// 입력은 바꾸지 않는다.
export function omitOldImages(
  history: readonly HistoryMessage[],
  budget: number,
): HistoryMessage[] {
  const images = history.flatMap((message) =>
    message.parts.flatMap((part) =>
      part.kind === "tool_result_image" || part.kind === "image" ? [part] : [],
    ),
  );
  const kept = new Set<HistoryPart>();
  let used = 0;
  for (const part of images.reverse()) {
    used += part.data_base64.length;
    if (used > budget) break;
    kept.add(part);
  }
  const old = images.filter((part) => !kept.has(part));
  if (old.length === 0) return [...history];
  const dropped = new Set(old);
  const ids = new Set(
    old.flatMap((part) => (part.kind === "tool_result_image" ? [part.id] : [])),
  );
  return history.map((message) => ({
    ...message,
    parts: message.parts.flatMap((part): HistoryPart[] => {
      if (part.kind === "tool_result_image") {
        return dropped.has(part) ? [] : [part];
      }
      if (part.kind === "image") {
        return dropped.has(part)
          ? [{ kind: "text", text: IMAGE_NOTE }]
          : [part];
      }
      if (part.kind === "tool_result" && ids.has(part.id)) {
        return [{ ...part, text: `${part.text}\n[image omitted]` }];
      }
      return [part];
    }),
  }));
}
