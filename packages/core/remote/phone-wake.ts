// 폰을 보이지 않는 push로 깨워 이 컴퓨터와 나르게 한다(architecture `folder-sync.md`의 "폰을 깨우기").
// 계기(자기 manifest를 새로 냄, core가 켜짐)는 wiring이 부른다. 폰마다 WAKE_GAP_MS에 한 번까지 보내고, 그 사이 계기는 간격이 찰 때 한 번
// 보낸다: 앱 data를 자주 내는 컴퓨터가 폰을 계속 깨우지 않게 하면서 마지막 바뀜은 놓치지 않는다.
import type { Clock } from "../../base/mod.ts";
import type { WakeMessage } from "../attention/push/mod.ts";

export const WAKE_GAP_MS = 10 * 60_000;
// 그동안 폰에 닿지 않으면 버린다. 다음 계기나 앱을 열 때 나른다.
export const WAKE_TTL_S = 6 * 60 * 60;

export type WakeTimers = {
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
};

export type WakeTarget = { id: string; token: string };

export type PhoneWake = {
  wake(): void;
  close(): void;
};

export function createPhoneWake(deps: {
  clock: Clock;
  timers: WakeTimers;
  // push token이 있는 폰. 깨울 까닭이 없으면(remote가 꺼짐, 나를 다른 컴퓨터가 없음) 빈 목록이다.
  targets(): readonly WakeTarget[];
  // 그 폰이 지금 앞에 있다. 열린 link가 나르므로 깨우지 않는다.
  present(device: string): boolean;
  host(): string;
  send(push: WakeMessage): Promise<unknown>;
}): PhoneWake {
  const sentAt = new Map<string, number>();
  const later = new Map<string, unknown>();

  function sendNow(device: string): void {
    // 기다리는 동안 token이 바뀌었거나 빠졌을 수 있어 보낼 때 다시 읽는다.
    const target = deps.targets().find((each) => each.id === device);
    if (target === undefined || deps.present(device)) return;
    sentAt.set(device, deps.clock.nowMs());
    void deps
      .send({
        to: target.token,
        data: { host: deps.host(), kind: "carry" },
        priority: "high",
        ttl: WAKE_TTL_S,
      })
      .catch(() => {});
  }

  return {
    wake() {
      const now = deps.clock.nowMs();
      for (const target of deps.targets()) {
        if (later.has(target.id) || deps.present(target.id)) continue;
        const last = sentAt.get(target.id);
        if (last === undefined || now - last >= WAKE_GAP_MS) {
          sendNow(target.id);
          continue;
        }
        const handle = deps.timers.set(
          () => {
            later.delete(target.id);
            sendNow(target.id);
          },
          last + WAKE_GAP_MS - now,
        );
        later.set(target.id, handle);
      }
    },
    close() {
      for (const handle of later.values()) deps.timers.clear(handle);
      later.clear();
    },
  };
}
