// core가 감독 pipe(`runtime_wake`)로 agent-runtime의 pump를 깨우는 단발 latch다.
// pump가 일하는 중에 도착한 wake는 pending으로 남겨 다음 wait를 쉬지 않고 바로 건너뛴다.
export type WakeSignal = {
  wake(): void;
  wait(ms: number, signal: AbortSignal): Promise<void>;
};

export function createWakeSignal(): WakeSignal {
  let pending = false;
  let wakeup: (() => void) | undefined;
  return {
    wake() {
      if (wakeup !== undefined) {
        const run = wakeup;
        wakeup = undefined;
        run();
      } else {
        pending = true;
      }
    },
    wait(ms, signal) {
      if (signal.aborted) return Promise.resolve();
      if (pending) {
        pending = false;
        return Promise.resolve();
      }
      return new Promise((resolve) => {
        const done = () => {
          clearTimeout(timer);
          signal.removeEventListener("abort", done);
          if (wakeup === done) wakeup = undefined;
          resolve();
        };
        const timer = setTimeout(done, ms);
        wakeup = done;
        signal.addEventListener("abort", done, { once: true });
      });
    },
  };
}
