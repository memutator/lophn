import assert from "node:assert/strict";
import { test } from "node:test";
import { createSseParser, type SseFrame } from "./stream.ts";

test("이벤트와 전체 바이트 한도는 chunk 경계와 상관없이 같은 frame을 받아들인다", () => {
  const encoder = new TextEncoder();
  const first = "data: ok\r\n\r\n";
  const second = "event: delta\ndata: 한\r\ndata: 글\r\n\r\n";
  const bytes = encoder.encode(first + second);
  const eventBytes = encoder.encode(second).length;
  const firstFrame = { event: "message", data: "ok" };
  const secondFrame = { event: "delta", data: "한\n글" };

  for (const [options, frames, over] of [
    [
      { eventMaxBytes: eventBytes, totalMaxBytes: bytes.length },
      [firstFrame, secondFrame],
      null,
    ],
    [
      { eventMaxBytes: eventBytes - 4, totalMaxBytes: bytes.length - 1 },
      [firstFrame],
      { kind: "event", limit: eventBytes - 4 },
    ],
    [
      { eventMaxBytes: eventBytes, totalMaxBytes: bytes.length - 1 },
      [firstFrame],
      { kind: "total", limit: bytes.length - 1 },
    ],
  ] as const) {
    for (const size of [bytes.length, 7, 1]) {
      const parser = createSseParser(options);
      const received: SseFrame[] = [];
      let stopped = null;
      for (let offset = 0; offset < bytes.length; offset += size) {
        const result = parser.push(bytes.subarray(offset, offset + size));
        received.push(...result.frames);
        if (!result.ok) {
          stopped = result.over;
          break;
        }
      }
      assert.deepEqual(received, frames);
      assert.deepEqual(stopped, over);
    }
  }
});
