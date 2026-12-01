import { err, type Result } from "../../../base/mod.ts";
import type {
  HarnessBackendMessage,
  HarnessCoreMessage,
} from "../../../protocol/plugins/harness.ts";

// harness 메시지가 오가는 길의 두 끝이다. core 쪽 끝은 `harnessClient`가, harness 쪽 끝은 `serveHarness`가 쥔다.
// 둘 사이가 plugin backend process면 `plugin-harness-load`가 IPC로, 내장이면 `loopback`이 같은 process에서 잇는다.

type DistributiveOmit<T, K extends string> = T extends unknown
  ? Omit<T, K>
  : never;

// `call`을 달아 보내고 `harness.result`를 기다리는 core → harness 메시지.
export type HarnessAsk = DistributiveOmit<
  Extract<
    HarnessCoreMessage,
    {
      type:
        | "harness.catalog"
        | "harness.start"
        | "harness.stop"
        | "harness.sessions"
        | "harness.session_action"
        | "harness.rewind_preview"
        | "harness.mention_items"
        | "harness.exit_tui";
    }
  >,
  "call"
>;

export type HarnessEndpoint = {
  send(message: HarnessCoreMessage): void;
  // 기한을 넘기면 `unavailable`이다. `signal`이 서면 `harness.cancel`을 보내고 `unavailable`로 끝낸다.
  ask(
    message: HarnessAsk,
    deadlineMs: number,
    signal?: AbortSignal,
  ): Promise<Result<unknown>>;
  on(listener: (message: HarnessBackendMessage) => void): () => void;
};

export type HarnessPeer = {
  send(message: HarnessBackendMessage): void;
  on(listener: (message: HarnessCoreMessage) => void): () => void;
};

// 같은 process에서 두 끝을 잇는다. 메시지 객체를 그대로, 같은 turn 안에서 넘긴다(순서가 곧 도착 순서다). schema 검사는 하지 않는다:
// 긴 session의 replay(`commit`)를 매번 검사하면 느리고, 검사는 plugin process의 경계에서 한다.
export function loopback(): { core: HarnessEndpoint; harness: HarnessPeer } {
  const toHarness = new Set<(message: HarnessCoreMessage) => void>();
  const toCore = new Set<(message: HarnessBackendMessage) => void>();
  let calls = 0;

  const core: HarnessEndpoint = {
    send(message) {
      for (const listener of [...toHarness]) listener(message);
    },
    on(listener) {
      toCore.add(listener);
      return () => void toCore.delete(listener);
    },
    ask(message, deadlineMs, signal) {
      const call = `lb${++calls}`;
      return new Promise((resolve) => {
        const finish = (result: Result<unknown>) => {
          clearTimeout(timer);
          off();
          signal?.removeEventListener("abort", abort);
          resolve(result);
        };
        const timer = setTimeout(
          () =>
            finish(
              err({
                code: "unavailable",
                message: `${message.type} did not answer in ${deadlineMs} ms`,
              }),
            ),
          deadlineMs,
        );
        const off = core.on((reply) => {
          if (reply.type === "harness.result" && reply.call === call) {
            finish(reply.result as Result<unknown>);
          }
        });
        const abort = () => {
          core.send({ type: "harness.cancel", call });
          finish(err({ code: "unavailable", message: "cancelled" }));
        };
        if (signal?.aborted === true) return abort();
        signal?.addEventListener("abort", abort, { once: true });
        core.send({ ...message, call } as HarnessCoreMessage);
      });
    },
  };
  const harness: HarnessPeer = {
    send(message) {
      for (const listener of [...toCore]) listener(message);
    },
    on(listener) {
      toHarness.add(listener);
      return () => void toHarness.delete(listener);
    },
  };
  return { core, harness };
}
