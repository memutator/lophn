import type { Result } from "../../base/mod.ts";
import {
  OBJECT_KINDS,
  type ObjectKind,
  type ObjectRef,
} from "../../protocol/objects/kinds.ts";
import type { Query } from "./declare.ts";
import type { ObjectRegistry } from "./registry.ts";
import { createObjectGraphRead } from "./state.ts";

// 기동 뒤에 지운 일지(`object_removals`)의 남은 줄을 다시 정리한다. 지우기 tx가 쓴 줄은 commit 뒤 정리와 설정 줄 정리가 다 끝나면
// 지워지므로, 남은 줄은 기동 사이에 끊겼거나 세 번 다시 해도 실패한 것이다. 폴더나 secret, 설정을 훑어 "없어 보이는" 것을 지우지 않는다:
// 새 ledger나 되돌린 ledger에서는 없는 것이 지워진 것이 아니다. `ObjectRemoved`는 내지 않는다(지움은 이미 일어났고 신호는 그때 났다).
export type RemovalSweepDeps = {
  registry: ObjectRegistry;
  // ledger 읽기 한 번. 읽다가 던지면 못 읽은 것이다.
  read<T>(fn: (q: Query) => T): Result<T>;
  // 그 object의 commit 뒤 정리와 설정 줄 정리를 한 번 돈다. 다 됐으면 true다(다시 하기에 올리지 않는다. 다음 기동이 다시 걷는다).
  finish(ref: ObjectRef): Promise<boolean>;
  clearJournal(refs: readonly ObjectRef[]): Result<void>;
  log: (event: string, fields: Record<string, unknown>) => void;
};

export async function sweepRemovals(
  deps: RemovalSweepDeps,
): Promise<{ cleaned: number; cleared: number }> {
  const read = deps.read((q) => {
    const graph = createObjectGraphRead(q, deps.registry);
    return q
      .all(
        "SELECT kind, id FROM object_removals ORDER BY removed_at, kind, id",
        [],
      )
      .filter((row) =>
        (OBJECT_KINDS as readonly string[]).includes(String(row["kind"])),
      )
      .map((row) => {
        const ref = {
          kind: String(row["kind"]) as ObjectKind,
          id: String(row["id"]),
        };
        return { ref, state: graph.state(ref) };
      });
  });
  if (!read.ok) {
    deps.log("removals_not_read", { code: read.error.code });
    return { cleaned: 0, cleared: 0 };
  }

  const done: ObjectRef[] = [];
  let cleaned = 0;
  for (const { ref, state } of read.value) {
    // 같은 id로 다시 생긴 object(끊은 provider를 다시 이은 것)의 값은 지우지 않는다. 줄만 버린다.
    if (state !== "missing") {
      done.push(ref);
      continue;
    }
    if (await deps.finish(ref)) {
      cleaned += 1;
      done.push(ref);
    }
  }
  if (done.length > 0) {
    const cleared = deps.clearJournal(done);
    if (!cleared.ok) {
      deps.log("removals_not_cleared", { code: cleared.error.code });
      return { cleaned, cleared: 0 };
    }
  }
  if (read.value.length > 0) {
    deps.log("removals_swept", { cleaned, cleared: done.length });
  }
  return { cleaned, cleared: done.length };
}
