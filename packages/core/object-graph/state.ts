import type { ObjectRef } from "../../protocol/objects/kinds.ts";
import type { Query } from "./declare.ts";
import type { ObjectGraphRead } from "./ports.ts";
import type { ObjectRegistry } from "./registry.ts";

// 읽는 쪽(Tx와 ReadSnapshot)이 object가 있는지, 보관됐는지 묻는 길이다. 보관하지 않는 kind는 늘 active다.
export function createObjectGraphRead(
  q: Query,
  registry: ObjectRegistry,
): ObjectGraphRead {
  return {
    state(ref: ObjectRef) {
      const declaration = registry.kind(ref.kind);
      if (declaration === undefined || declaration.label(q, ref.id) === null) {
        return "missing";
      }
      return declaration.status?.(q, ref.id) ?? "active";
    },
  };
}
