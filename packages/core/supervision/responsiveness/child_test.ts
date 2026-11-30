import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { ok } from "../../../base/mod.ts";
import {
  encodeFrame,
  FrameDecoder,
  STREAM_CHUNK_MAX_BYTES,
} from "../../../protocol/base/mod.ts";
import { TURN_BLOB_PURPOSES } from "../../../protocol/lophn-agent/mod.ts";
import type { ChildMessage } from "../../../protocol/supervision/mod.ts";
import { createChildBlobPrepare } from "../../storage/blobs/child-prepare.ts";
import { createBlobPrepareClient } from "./blob-client.ts";
import { startChild } from "./child.ts";
import { createFrameWriter } from "./frames.ts";

const HELLO = encodeFrame({
  kind: "json",
  channel: 0,
  payload: {
    type: "hello",
    core_epoch: "e",
    process_identity: "e",
    kind: "lophn-agent/runtime",
    task: "lophn-agent",
    scope: { operations: [], targets: { task: "lophn-agent" } },
    credential: "secret",
    api_port: 1,
  },
});

// 끝나지 않으면 process가 살아 있는 채 turn이 running으로 남는다. 그 회귀는 timeout으로 드러난다.
test("쓰기 backlog가 넘쳐 writer가 fault면 child session이 끝난다", {
  timeout: 5_000,
}, async () => {
  let helloSent = false;
  let helloDone: () => void = () => {};
  const helloSeen = new Promise<void>((resolve) => {
    helloDone = resolve;
  });
  let stopped = 0;
  const child = startChild(
    {
      stdin: {
        read(buffer) {
          if (helloSent) return new Promise(() => {});
          helloSent = true;
          buffer.set(HELLO);
          return Promise.resolve(HELLO.length);
        },
      },
      // core가 읽지 않는 pipe: 쓰기가 끝나지 않아 backlog가 쌓인다.
      stdout: { write: () => new Promise(() => {}) },
    },
    {
      onHello: () => helloDone(),
      onStop: () => {
        stopped += 1;
      },
    },
  );
  const running = child.run();
  await helloSeen;

  const sends: Promise<void>[] = [];
  for (let i = 0; i < 300; i += 1) {
    sends.push(child.send({ type: "ready" }).catch(() => {}));
  }
  await assert.rejects(running, /backlog exceeded/);
  assert.equal(stopped, 1);
  assert.equal(child.stopped, true);
  await assert.rejects(child.send({ type: "ready" }));
});

test("큰 blob 저장이 슬롯을 넘어 겹쳐도 pipe가 끊기지 않고 모두 저장된다", async () => {
  const receiver = createChildBlobPrepare({
    kind: "lophn-agent/runtime",
    async send(message) {
      return client.accept(message);
    },
    async prepareBlob({ principal, purpose, bytes }) {
      const data = await new Response(bytes).arrayBuffer();
      const hash = createHash("sha256")
        .update(new Uint8Array(data))
        .digest("hex");
      return ok({
        preparation: hash,
        principal,
        purpose,
        hash,
        size_bytes: data.byteLength,
      });
    },
  });
  const decoder = new FrameDecoder();
  const writer = createFrameWriter({
    async write(bytes) {
      await setImmediate();
      for (const frame of decoder.push(bytes)) {
        if (frame.kind === "json")
          receiver.onMessage(frame.payload as ChildMessage);
        else receiver.onFrame(frame);
      }
      return bytes.length;
    },
  });
  const client = createBlobPrepareClient({
    send: writer.writeJson,
    sendBytes: writer.writeBytes,
    sendEnd: writer.writeEnd,
    sendAbort: writer.writeAbort,
  });

  try {
    const inputs = Array.from({ length: 6 }, (_, index) =>
      new Uint8Array(STREAM_CHUNK_MAX_BYTES + 1).fill(index),
    );
    const results = await Promise.all(
      inputs.map((bytes) =>
        client.prepare({
          purpose: TURN_BLOB_PURPOSES.tool_call_output,
          sizeBytes: bytes.length,
          bytes,
        }),
      ),
    );
    const hashes = results.map((result) => {
      assert.ok(result.ok, JSON.stringify(result));
      return result.value.hash;
    });
    assert.deepEqual(
      hashes,
      inputs.map((bytes) => createHash("sha256").update(bytes).digest("hex")),
    );
  } finally {
    client.close();
    receiver.close();
    writer.close();
  }
});
