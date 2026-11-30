import { err, ok, type Result } from "../../base/mod.ts";
import type { ObjectKind, ObjectRef } from "../../protocol/objects/kinds.ts";
import type { Tx } from "../../protocol/server/mod.ts";
import { afterCommit } from "../storage/ledger/mod.ts";
import type { LedgerReference, ObjectKindDeclaration } from "./declare.ts";
import {
  OBJECTS_CHANGED_TOPIC,
  type ObjectGraphTx,
  type ObjectsChanged,
} from "./ports.ts";
import type { ObjectRegistry, Reference } from "./registry.ts";

const keyOf = (ref: ObjectRef) => `${ref.kind}:${ref.id}`;

// 지우는 command가 자기 검사 뒤 부르는 tx port다. 그래서 cascade가 그 command와 한 tx에 든다.
export function createObjectGraphTx(
  tx: Tx,
  registry: ObjectRegistry,
): ObjectGraphTx {
  const referencesTo = (kind: ObjectKind): readonly Reference[] => [
    ...registry.others(kind),
    ...registry.own(kind),
  ];

  // 그 동작이 있는 kind이고 object가 있어야 한다.
  function target(
    ref: ObjectRef,
    action: "archive" | "restore" | "delete" | "rename",
  ): Result<ObjectKindDeclaration> {
    const declaration = registry.kind(ref.kind);
    if (declaration === undefined || !declaration.lifecycle.includes(action)) {
      return err({
        code: "invalid_input",
        message: `${ref.kind} cannot ${action}`,
      });
    }
    if (declaration.label(tx.sql, ref.id) === null) {
      return err({ code: "not_found", message: `${ref.kind} not found` });
    }
    return ok(declaration);
  }

  function changed(patch: Partial<ObjectsChanged>): void {
    const change: ObjectsChanged = {
      removed: [],
      archived: [],
      restored: [],
      renamed: [],
      ...patch,
    };
    tx.port(afterCommit).push(OBJECTS_CHANGED_TOPIC, change);
  }

  // 쓰지 않고 닫힌 집합(ref와 kind가 있는 cascade로 같이 지울 것)을 걸으며 막는 참조의 이름을 모은다.
  // tx 안에서 지워도 되돌아오지 않는 것(file)이 있어 막힐 지우기는 하나도 시작하지 않는다.
  function blockedBy(root: ObjectRef): string[] {
    const seen = new Set<string>();
    const blocked = new Set<string>();
    const stack = [root];
    while (stack.length > 0) {
      const ref = stack.pop()!;
      if (seen.has(keyOf(ref))) continue;
      seen.add(keyOf(ref));
      for (const reference of referencesTo(ref.kind)) {
        if (reference.on_delete === "block") {
          if (reference.find(tx.sql, ref.id).length > 0) {
            blocked.add(reference.name);
          }
        } else if (reference.on_delete === "cascade" && reference.from) {
          for (const found of reference.find(tx.sql, ref.id)) {
            stack.push({ kind: reference.from, id: found.id });
          }
        }
      }
    }
    return [...blocked];
  }

  // prepare → 남의 참조 → 자기 참조 → erase. FK 자식과 blob 참조가 소유 행보다 먼저 가야 하고, 앞의 것이 뒤의 행을 읽는다.
  function erase(
    ref: ObjectRef,
    done: Set<string>,
    removed: ObjectRef[],
  ): Result<void> {
    if (done.has(keyOf(ref))) return ok(undefined);
    done.add(keyOf(ref));
    const declaration = registry.kind(ref.kind)!;
    const prepared = declaration.prepare?.(tx, ref.id);
    if (prepared !== undefined && !prepared.ok) return prepared;
    for (const reference of referencesTo(ref.kind)) {
      let result: Result<void> = ok(undefined);
      if (reference.on_delete === "cascade") {
        if (reference.from !== null) {
          for (const found of reference.find(tx.sql, ref.id)) {
            result = erase(
              { kind: reference.from, id: found.id },
              done,
              removed,
            );
            if (!result.ok) return result;
          }
        } else {
          result = (reference as LedgerReference).erase!(tx, ref.id);
        }
      } else if (reference.on_delete === "detach") {
        result = reference.detach!(tx, ref.id);
      }
      if (!result.ok) return result;
    }
    const erased = declaration.erase?.(tx, ref.id);
    if (erased !== undefined && !erased.ok) return erased;
    removed.push(ref);
    return ok(undefined);
  }

  return {
    remove(ref) {
      const found = target(ref, "delete");
      if (!found.ok) return found;
      const blocked = blockedBy(ref);
      if (blocked.length > 0) {
        return err({
          code: "conflict",
          message: `${ref.kind} is referenced by ${blocked.join(", ")}`,
          details: { reason: "blocked", by: blocked },
        });
      }
      const removed: ObjectRef[] = [];
      const erased = erase(ref, new Set(), removed);
      if (!erased.ok) return erased;
      // commit 뒤 정리가 다 끝나면 main thread가 지운다(`schema.ts`). 남은 줄은 기동 뒤에 다시 정리한다.
      for (const gone of removed) {
        tx.sql.run(
          "INSERT OR REPLACE INTO object_removals (kind, id, removed_at) VALUES (?, ?, ?)",
          [gone.kind, gone.id, tx.now()],
        );
      }
      changed({ removed });
      return ok({ removed });
    },
    archive(ref) {
      const found = target(ref, "archive");
      if (!found.ok) return found;
      changed({ archived: [ref] });
      return ok(undefined);
    },
    restore(ref) {
      const found = target(ref, "restore");
      if (!found.ok) return found;
      changed({ restored: [ref] });
      return ok(undefined);
    },
    rename(ref, change) {
      const found = target(ref, "rename");
      if (!found.ok) return found;
      for (const reference of referencesTo(ref.kind)) {
        if (reference.on_rename === "follow") {
          const renamed = reference.rename!(tx, ref.id, change);
          if (!renamed.ok) return renamed;
        }
      }
      changed({ renamed: [{ ref, change }] });
      return ok(undefined);
    },
  };
}
