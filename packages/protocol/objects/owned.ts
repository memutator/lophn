import { type ObjectKind, type ObjectRef, objectKindSchema } from "./kinds.ts";

export type OwnedTable<V> = {
  get(id: string): V | undefined;
  set(id: string, value: V): void;
  has(id: string): boolean;
  delete(id: string): boolean;
  keys(): IterableIterator<string>;
  values(): IterableIterator<V>;
  readonly size: number;
};

// core main, shell main, app supervisor가 같이 쓰는 순수 함수다(layers "package 사이"의 shell·core 공용 예외).
export type OwnedTables = {
  // 이 kind의 object id를 key로 드는 표. 그 object가 사라지면 key가 빠지고 drop이 불린다(timer, 자식 process 정리).
  table<V>(
    kind: ObjectKind,
    options?: { drop?(id: string, value: V): void },
  ): OwnedTable<V>;
  // process마다 한 곳이 부른다(core main은 object graph가, shell main은 ObjectRemoved를 받는 한 구독이).
  removed(ref: ObjectRef): void;
};

export function createOwnedTables(): OwnedTables {
  const tables = new Map<
    ObjectKind,
    { map: Map<string, unknown>; drop?: (id: string, value: never) => void }[]
  >();
  return {
    table<V>(
      kind: ObjectKind,
      options?: { drop?(id: string, value: V): void },
    ): OwnedTable<V> {
      const checked = objectKindSchema.parse(kind);
      const map = new Map<string, V>();
      const list = tables.get(checked) ?? [];
      list.push({
        map: map as Map<string, unknown>,
        ...(options?.drop === undefined
          ? {}
          : { drop: options.drop as (id: string, value: never) => void }),
      });
      tables.set(checked, list);
      return {
        get: (id) => map.get(id),
        set: (id, value) => void map.set(id, value),
        has: (id) => map.has(id),
        delete: (id) => map.delete(id),
        keys: () => map.keys(),
        values: () => map.values(),
        get size() {
          return map.size;
        },
      };
    },
    removed(ref) {
      for (const { map, drop } of tables.get(ref.kind) ?? []) {
        if (!map.has(ref.id)) continue;
        const value = map.get(ref.id) as never;
        map.delete(ref.id);
        // drop 하나가 던져도 나머지 표는 돈다. protocol에는 logger가 없어 삼킨다.
        try {
          drop?.(ref.id, value);
        } catch {
          // 이 표의 정리만 건너뛴다.
        }
      }
    },
  };
}
