import { type AcpItem, APP_CARD_SURFACE_PREFIX } from "./items.ts";
import type { AcpQueued } from "./state.ts";

// 대화 안 surface마다 어느 판이 마지막인지, 어느 판이 답을 받았는지다. 화면은 마지막 판만 펴고 답한 판의 단추를 잠근다.
// desktop과 폰이 같은 함수를 쓴다. 상태를 늘 항목에서 다시 셈하는 순수 함수다.

export type AcpSurfaceStatus = {
  /** 마지막 판을 가진 message 항목의 id와 그 판 번호. */
  latest: { item: string; revision: number };
  /** 답한 판 번호. 줄에 선(`queued`) 사람 메시지의 답도 센다. */
  answered: ReadonlySet<number>;
};

export function surfaceStates(
  items: readonly AcpItem[],
  queued: readonly AcpQueued[],
): ReadonlyMap<string, AcpSurfaceStatus> {
  const latest = new Map<string, { item: string; revision: number }>();
  const answers: { surface: string; revision: number }[] = [];
  // rewind가 숨긴 구간 안에 판이 있는 surface. core가 그 surface의 action을 거절하므로 마지막 판까지 잠근다.
  const hidden = new Set<string>();

  for (const item of items) {
    if (item.kind === "hidden") {
      for (const inner of item.items) {
        if (inner.kind !== "message") continue;
        for (const surface of inner.surfaces ?? []) {
          hidden.add(surface.surface_id);
        }
      }
    }
    if (item.kind !== "message") continue;
    for (const surface of item.surfaces ?? []) {
      const known = latest.get(surface.surface_id);
      if (known === undefined || surface.revision >= known.revision) {
        latest.set(surface.surface_id, {
          item: item.id,
          revision: surface.revision,
        });
      }
    }
    if (item.ui_action !== undefined) answers.push(item.ui_action);
  }
  for (const one of queued) {
    if (one.ui_action !== undefined) answers.push(one.ui_action);
  }
  return new Map(
    [...latest].map(([surface, last]) => {
      const answered = new Set(
        answers
          .filter((answer) => answer.surface === surface)
          .map((answer) => answer.revision),
      );
      if (surface.startsWith(APP_CARD_SURFACE_PREFIX))
        answered.add(last.revision);
      if (hidden.has(surface)) {
        for (let revision = 1; revision <= last.revision; revision += 1) {
          answered.add(revision);
        }
      }
      return [surface, { latest: last, answered }];
    }),
  );
}
