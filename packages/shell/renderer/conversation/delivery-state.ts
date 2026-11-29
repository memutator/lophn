// 보낸 말 하나의 전달 상태. 보내는 중·접수됨·못 보냄·접수 확인 안 됨을
// 구별한다. 결과를 모르면 다시 보내기보다 접수 조회를 먼저 내놓는다. 다시 보낼 때는 같은
// 메시지 id와 idempotency key를 써서 core가 한 번만 접수한다.
import type { ContentBlock } from "../../../protocol/lophn-agent/content-block.ts";
import type { Delivery, SendInput } from "./agent-tab-source.ts";

export type { Delivery };

type DeliveryPhase =
  | "sending"
  | "accepted"
  | "not_sent"
  | "unconfirmed"
  // core가 거절했다: 다른 기기가 먼저 보낸 사람 메시지를 이 화면이 못 봤다. 말은 입력칸에 남고 화면은 대화를 다시 읽는다.
  | "changed_elsewhere";

export interface Outgoing {
  readonly id: string;
  readonly key: string;
  /** 보낸 본문. 다시 보내도 같은 본문 값이다(올린 이미지도 같은 blob이다). */
  readonly content: readonly ContentBlock[];
  readonly delivery: Delivery;
  /** surface의 단추를 누른 말이면 그 단추. 다시 보내도 같은 값이다. */
  readonly ui_action?: NonNullable<SendInput["ui_action"]>;
  /** 보낼 때 turn이 돌고 있어 다음 turn 줄에 설 말이다. */
  readonly queued: boolean;
  readonly phase: DeliveryPhase;
  /** 접수 확인 안 됨에서 조회했으나 찾지 못했다. 그 뒤에야 다시 보내기를 내놓는다. */
  readonly checked: boolean;
}

type SendReply =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly code: string;
    };

/** 사람이 다음에 할 수 있는 일. */
export type DeliveryAction = "wait" | "none" | "edit" | "check" | "resend";

// core가 처리하지 않았다고 답한 오류. 그 밖(unavailable, internal, 통로 실패)은 결과를 모른다.
const NOT_TAKEN = new Set([
  "invalid_input",
  "unauthorized",
  "forbidden",
  "not_found",
  "conflict",
]);

export function startSend(
  input: Omit<Outgoing, "phase" | "checked">,
): Outgoing {
  return { ...input, phase: "sending", checked: false };
}

export function afterReply(outgoing: Outgoing, reply: SendReply): Outgoing {
  if (reply.ok) return { ...outgoing, phase: "accepted" };
  if (reply.code === "changed_elsewhere") {
    return { ...outgoing, phase: "changed_elsewhere" };
  }
  return {
    ...outgoing,
    phase: NOT_TAKEN.has(reply.code) ? "not_sent" : "unconfirmed",
  };
}

/**
 * 보내기에 싣는 `seen`: 이 화면이 아는 마지막 사람 메시지. 대화의 사람 메시지와 줄에 선 메시지 가운데 가장 뒤의 것이고,
 * 이 화면이 보내 접수됐지만 아직 대화에 안 들어온 말(`sent`)이 있으면 그것이다. 하나도 모르면 null이다.
 * 대화 snapshot을 아직 못 받았으면(`messages`가 null) undefined다: 모르는 것을 null(아무것도 못 봤다)로 보내면 core가
 * 모든 사람 메시지를 다른 기기의 것으로 보아 거절한다. 검사 없이 보낸다.
 */
export function seenOf(
  messages: readonly { id: string; actor: string; at: string }[] | null,
  queued: readonly { id: string; at: string }[],
  sent: string | null,
): string | null | undefined {
  if (messages === null) return undefined;
  let last: { id: string; at: string } | null = null;
  for (const one of [
    ...messages.filter((m) => m.actor === "user"),
    ...queued,
  ]) {
    if (last === null || one.at >= last.at) last = one;
  }
  if (sent !== null && last?.id !== sent) {
    const known =
      messages.some((m) => m.id === sent) || queued.some((q) => q.id === sent);
    if (!known) return sent;
  }
  return last?.id ?? null;
}

/** 접수 조회 결과. 찾으면 접수됨이고, 못 찾으면 다시 보내기를 연다. */
export function afterCheck(outgoing: Outgoing, found: boolean): Outgoing {
  if (outgoing.phase !== "unconfirmed") return outgoing;
  return found
    ? { ...outgoing, phase: "accepted" }
    : { ...outgoing, checked: true };
}

/** 같은 id·key로 다시 보낸다. 조회 전에는 다시 보내지 않는다. */
export function resend(outgoing: Outgoing): Outgoing {
  if (deliveryAction(outgoing) !== "resend") return outgoing;
  return { ...outgoing, phase: "sending", checked: false };
}

export function deliveryAction(outgoing: Outgoing): DeliveryAction {
  switch (outgoing.phase) {
    case "sending":
      return "wait";
    case "accepted":
      return "none";
    case "not_sent":
      return "edit";
    case "changed_elsewhere":
      return "none";
    case "unconfirmed":
      return outgoing.checked ? "resend" : "check";
  }
}

/**
 * 대화가 아니라 줄 끝에서 기다리는 말인지. 도는 중에 보낸 말은 곧 줄로 가므로, 줄에 오기 전 잠깐 대화에 보낸 말로
 * 그려지면 그 자리에서 줄로 옮겨 가는 것처럼 보인다. 못 보냄·접수 확인 안 됨은 다시 보내기 단추가 대화 줄에 있다.
 */
export function waitsInQueue(outgoing: Outgoing | null): boolean {
  return (
    outgoing !== null &&
    outgoing.queued &&
    (outgoing.phase === "sending" || outgoing.phase === "accepted")
  );
}

/**
 * 입력칸을 잠그는지. 보내는 중이나 결과를 모르는 동안 글을 고치면 같은 말이 두 번
 * 접수될 수 있어 잠근다. 못 보냄은 글이 그대로 남아 고쳐 보낼 수 있다.
 */
export function composerLocked(outgoing: Outgoing | null): boolean {
  return (
    outgoing !== null &&
    (outgoing.phase === "sending" || outgoing.phase === "unconfirmed")
  );
}

/**
 * 사람 말 본문의 정규 직렬화 상한. lophn-agent contract의
 * MESSAGE_TEXT_CONTENT_MAX_BYTES와 같다. renderer는
 * contract schema를 bundle에 싣지 않고 이 값만 쓴다.
 */
const MESSAGE_TEXT_MAX_BYTES = 65536;

const LONE_SURROGATE =
  /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

/**
 * 본문 값의 정규 직렬화(RFC 8785) 바이트 수. 글 part 하나의 key는 이미 정렬된 순서라
 * JSON.stringify가 정규 형태와 같다. 짝 없는 surrogate는 정규화할 수 없어 core가
 * 거절하므로 상한을 넘은 것으로 센다.
 */
function contentBytes(text: string): number {
  if (LONE_SURROGATE.test(text)) return Number.POSITIVE_INFINITY;
  return new TextEncoder().encode(
    JSON.stringify({ parts: [{ kind: "text", text }], schema_version: 1 }),
  ).length;
}

/** 보내기 전에 본문 상한을 본다. 넘으면 보내지 않고 입력칸에 이유를 둔다. */
export function fitsMessage(text: string): boolean {
  return contentBytes(text) <= MESSAGE_TEXT_MAX_BYTES;
}
