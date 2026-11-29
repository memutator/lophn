// 앱 자식이 쓰는 broker·control socket의 자리 번호다(`slotSockets`가 번호를 경로로 만든다). 순수 상태라 main.ts(process 진입점)
// 밖에 둔다.

// key(`<app>`, `preview:<app>`)마다 번호 하나를 쥐고, 쥔 동안 두 key가 같은 번호를 갖지 않는다. 번호는 `limit` 아래다.
export function createSocketSlots(limit: number) {
  const slots = new Map<string, number>();
  return {
    // 쥔 번호가 있으면 그것을, 없으면 비어 있는 가장 작은 번호를 준다.
    take(key: string): number {
      const held = slots.get(key);
      if (held !== undefined) return held;
      const taken = new Set(slots.values());
      let slot = 0;
      while (taken.has(slot)) slot += 1;
      if (slot >= limit) throw new Error("no free app socket slot");
      slots.set(key, slot);
      return slot;
    },
    release(key: string): void {
      slots.delete(key);
    },
    holds(key: string): boolean {
      return slots.has(key);
    },
  };
}

// 자리는 살아 있는 자식이 없을 때만 돌려준다. 띄우다 실패했거나 앱을 잊을 때(`free`)는 살아 있는 자식의 자리를 건드리지 않고,
// 그 자식이 끝나면(`exited`) 돌려준다. 살아 있는 자식의 번호를 다른 key에 주면 두 자식이 같은 socket을 쓴다.
export function createSocketKeeper(release: (key: string) => void) {
  const alive = new Set<string>();
  return {
    started(key: string): void {
      alive.add(key);
    },
    exited(key: string): void {
      alive.delete(key);
      release(key);
    },
    free(key: string): void {
      if (!alive.has(key)) release(key);
    },
  };
}
