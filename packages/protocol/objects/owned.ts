import type { ObjectKind, ObjectRef } from "./kinds.ts";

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
  throw new Error(
    "createOwnedTables is implemented by the object graph runtime",
  );
}
