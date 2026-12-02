// SSE frame parser. 실제 network는 transport가 읽고 여기는 chunk bytes를
// frame으로만 자른다. 완성 줄만 디코딩하므로 UTF-8 멀티바이트가 chunk 경계에서 잘려도
// 이어 붙는다. 프레임은 \n·\r\n으로 자르고, event·전체 상한은 받은 bytes로 센다.
// 상한을 넘으면 더 받지 않고, 잘린 꼬리는 finish에서 pending으로 남기며 모르는
// event는 caller가 무시한다.

export type SseFrame = {
  event: string;
  data: string;
};

type SsePush =
  | { ok: true; frames: SseFrame[] }
  | {
      ok: false;
      frames: SseFrame[];
      over: { kind: "event" | "total"; limit: number };
    };

type SseParser = {
  push(chunk: Uint8Array): SsePush;
  // 잘린 꼬리는 버린다. 내보내지 않은 event가 있었다는 표시만 남긴다.
  finish(): { pending: boolean };
};

// 빈 줄이 오지 않아도 event 버퍼가 계속 커지지 않게 한다.
const SSE_EVENT_MAX_BYTES = 2_097_152;
const SSE_TOTAL_MAX_BYTES = 67_108_864;

const NEWLINE = 0x0a;

export function createSseParser(
  options: { eventMaxBytes?: number; totalMaxBytes?: number } = {},
): SseParser {
  const eventMax = options.eventMaxBytes ?? SSE_EVENT_MAX_BYTES;
  const totalMax = options.totalMaxBytes ?? SSE_TOTAL_MAX_BYTES;
  const decoder = new TextDecoder();
  // 아직 \n을 만나지 못한 원시 bytes. 완성 줄만 디코딩하므로 UTF-8 경계가 끊기지 않는다.
  let lineBuffer: Uint8Array = new Uint8Array(0);
  let pendingLength = 0;
  // 미완성 줄과 줄 끝을 포함해 마지막 빈 줄 이후 받은 바이트 수.
  let eventBytes = 0;
  let totalBytes = 0;
  let eventName = "";
  const dataLines: string[] = [];

  function dispatch(): SseFrame | undefined {
    const data = dataLines.join("\n");
    const event = eventName;
    eventName = "";
    dataLines.length = 0;
    eventBytes = 0;
    // data 없는 event는 dispatch하지 않는다(SSE 규격). event 이름 없는 data는
    // message event로 내보낸다.
    if (!data) return undefined;
    return { event: event || "message", data };
  }

  function handleLine(line: string): void {
    const colon = line.indexOf(":");
    if (colon <= 0) return;
    const name = line.slice(0, colon);
    let value = line.slice(colon + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    if (name === "event") eventName = value;
    if (name === "data") dataLines.push(value);
  }

  function appendLine(part: Uint8Array): Uint8Array {
    const needed = pendingLength + part.length;
    if (needed > lineBuffer.length) {
      // 작은 chunk마다 이미 받은 줄 전체를 복사하지 않는다.
      const grown = new Uint8Array(
        Math.min(eventMax, Math.max(needed, lineBuffer.length * 2)),
      );
      grown.set(lineBuffer.subarray(0, pendingLength));
      lineBuffer = grown;
    }
    lineBuffer.set(part, pendingLength);
    pendingLength = needed;
    return lineBuffer.subarray(0, pendingLength);
  }

  return {
    push(chunk) {
      // 같은 위치에서 한도를 만나도록 chunk에서 허용된 앞부분만 처리한다.
      const input = chunk.subarray(0, totalMax - totalBytes);
      totalBytes += input.length;
      const frames: SseFrame[] = [];
      let start = 0;
      while (start < input.length) {
        const newline = input.indexOf(NEWLINE, start);
        const end = newline === -1 ? input.length : newline + 1;
        eventBytes += end - start;
        if (eventBytes > eventMax) {
          return {
            ok: false,
            frames,
            over: { kind: "event", limit: eventMax },
          };
        }
        const part = input.subarray(start, newline === -1 ? end : newline);
        start = end;
        if (newline === -1) {
          appendLine(part);
          break;
        }
        const bytes = pendingLength === 0 ? part : appendLine(part);
        pendingLength = 0;
        const line = decoder.decode(bytes).replace(/\r$/, "");
        if (line === "") {
          const frame = dispatch();
          if (frame) frames.push(frame);
          continue;
        }
        handleLine(line);
      }
      if (input.length < chunk.length) {
        return { ok: false, frames, over: { kind: "total", limit: totalMax } };
      }
      return { ok: true, frames };
    },
    finish() {
      const pending = pendingLength > 0 || dataLines.length > 0;
      // SSE 규격: 마지막 줄 뒤 빈 줄 없이 끝나면 pending event를 버린다. 잘린
      // event는 성공으로 내지 않는다. caller가 pending을 보고 단절로 분류한다.
      lineBuffer = new Uint8Array(0);
      dataLines.length = 0;
      eventName = "";
      pendingLength = 0;
      eventBytes = 0;
      return { pending };
    },
  };
}

// 모르는 event의 type을 처음 몇 개만 모은다. type 이름은 provider가 보낸 글이라 안전한 토큰 꼴이 아니면 이름을 버린다.
const MAX_UNKNOWN_EVENTS = 3;
const SAFE_EVENT_TYPE = /^[A-Za-z0-9_.:-]{1,64}$/;

export function noteUnknownEvent(seen: string[], type: string): void {
  const label = SAFE_EVENT_TYPE.test(type) ? type : "unsafe_type";
  if (seen.length < MAX_UNKNOWN_EVENTS && !seen.includes(label)) {
    seen.push(label);
  }
}
