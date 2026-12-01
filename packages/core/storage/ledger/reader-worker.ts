import { parentPort, workerData } from "node:worker_threads";
import { err } from "../../../base/mod.ts";
import { createKnownSecretRegistry } from "../../../base/redaction/mod.ts";
import type { RequestContext } from "../../../protocol/server/mod.ts";
import { KNOWN_SECRETS } from "./known-secrets.ts";
import { composeReaderReads } from "./reader-composition.ts";
import { openReaderConnection } from "./reader-connection.ts";
import { executeRead, READ_FINISHED_AT, READ_REPLY_POSTED } from "./reads.ts";

const port = parentPort!;
// core가 Worker를 만들 때 넘긴 ledger 경로와 등록 module이다.
const boot = workerData as { path: string; modules: string[] };

async function start(): Promise<void> {
  try {
    // 알려진 secret 값은 이 Worker의 보호 메모리(이 closure)에만 있다. handler에는 일치 검사만
    // 하는 matcher를 port로 준다. 값은 core가 pool로 보내는 등록·회수 message로만 바뀐다.
    const known = createKnownSecretRegistry();
    // 처음에는 준비되지 않았다. core가 현재 참조의 값을 모두 넣고 알려야 true가 된다.
    let ready = false;
    const matcher = Object.freeze({
      match: (text: string) => known.match(text),
      prefixFrom: (text: string) => known.prefixFrom(text),
      get ready() {
        return ready;
      },
    });
    const definitions = await composeReaderReads(
      boot.modules,
      new Map([[KNOWN_SECRETS, matcher]]),
    );
    const opened = openReaderConnection(boot.path);
    if (!opened.ok) {
      port.postMessage({ ready: opened });
      return;
    }
    const connection = opened.value;
    port.on("message", (message) => {
      const change = (
        message as {
          known?: {
            id: number;
            op: "register" | "revoke" | "ready" | "unready";
            values: string[];
          };
        }
      ).known;
      if (change !== undefined) {
        if (change.op === "register") known.register(change.values);
        else if (change.op === "revoke") known.revoke(change.values);
        else ready = change.op === "ready";
        port.postMessage({ known_ack: change.id });
        return;
      }
      const { id, key, ctx, input, completion } = message as {
        id: number;
        key: string;
        ctx: RequestContext;
        input: unknown;
        completion: BigInt64Array;
      };
      const definition = definitions.get(key);
      const result = definition
        ? executeRead(connection, definition.read, definition.ports, ctx, input)
        : err({ code: "not_found", message: "등록되지 않은 read다" });
      // core timer가 reply보다 먼저 돌아도 이 작업의 실행 시각을 볼 수 있다.
      Atomics.store(completion, READ_FINISHED_AT, process.hrtime.bigint());
      port.postMessage({ id, result });
      Atomics.store(completion, READ_REPLY_POSTED, 1n);
    });
    port.postMessage({ ready: { ok: true, value: [...definitions.keys()] } });
  } catch {
    port.postMessage({
      ready: err({ code: "unavailable", message: "reader 기동에 실패했다" }),
    });
  }
}

await start();
