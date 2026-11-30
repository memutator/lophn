import { definePort } from "../../protocol/base/mod.ts";
import type { Result } from "../../base/mod.ts";
import type { ObjectKind, ObjectRef } from "../../protocol/objects/kinds.ts";
import type { OwnedTable } from "../../protocol/objects/owned.ts";
import type { Query } from "./declare.ts";

// tx port. 지우는 command가 자기 검사(권한, revision, 보관됐나) 뒤 부르므로 cascade가 그 command와 한 tx에 든다.
export interface ObjectGraphTx {
  remove(ref: ObjectRef): Result<{ removed: ObjectRef[] }>;
  archive(ref: ObjectRef): Result<void>;
  restore(ref: ObjectRef): Result<void>;
  rename(ref: ObjectRef, change: { from: string; to: string }): Result<void>;
}
export const objectGraph = definePort<ObjectGraphTx>("objects.ObjectGraph");

// Tx와 ReadSnapshot이 같이 쓴다.
export interface ObjectGraphRead {
  state(ref: ObjectRef): "active" | "archived" | "missing";
}
export const objectGraphRead = definePort<ObjectGraphRead>(
  "objects.ObjectGraphRead",
);

// afterCommit topic
export const OBJECTS_CHANGED_TOPIC = "objects.changed";
export type ObjectsChanged = {
  removed: ObjectRef[];
  archived: ObjectRef[];
  restored: ObjectRef[];
  // commit 뒤 SettingsReference.rename을 돌린다
  renamed: { ref: ObjectRef; change: { from: string; to: string } }[];
};

export type ObjectPreview = {
  action: "delete" | "archive" | "rename";
  target: ObjectRef & { label: string };
  groups: {
    // followed: 이름 바꿈을 따라간다
    outcome:
      | "removed"
      | "blocked"
      | "detached"
      | "kept"
      | "handed_off"
      | "paused"
      | "followed";
    reference: string; // LedgerReference·SettingsReference의 name, 정리 등록의 name
    kind: ObjectKind | null; // 가리키는 쪽 kind
    count: number;
    examples: { id: string; label: string }[]; // 5개까지
  }[];
  // 같은 결과를 받는 object를 kind마다 한 번씩만 센 수다. 한 object가 참조 둘에 걸려도(조건 둘에 맞는 job, 앱과 agent로 닿는 session)
  // 한 번이다. `groups`의 count는 참조마다라 합치면 겹쳐 센다. 설정과 정리처럼 object가 아닌 줄은 싣지 않는다.
  objects: {
    outcome: ObjectPreview["groups"][number]["outcome"];
    kind: ObjectKind;
    count: number;
  }[];
};

// commit 뒤 정리(file, secret, 자식 process). writer Worker에 없는 것이라 main thread에서 등록한다.
export type ObjectCleanup = {
  kind: ObjectKind;
  name: string;
  on: "removed" | "archived" | "restored";
  run(id: string): Promise<Result<void>>; // 되풀이해도 같은 결과여야 한다
  preview?(id: string): Promise<{ label: string; count: number } | null>;
  // 기동 뒤 고아 찾기가 부른다. 그 정리의 자리에 남아 있는 id(폴더 이름 등)다. 이 컴퓨터의 id만, 그 kind의 id 꼴만 낸다.
  orphans?(): Promise<readonly string[]>;
};

// ctx.objects
export type ObjectGraphMain = {
  cleanup(entry: ObjectCleanup): void; // build에서 등록한다
  owned<V>(
    kind: ObjectKind,
    options?: { drop?(id: string, value: V): void },
  ): OwnedTable<V>;
  // objects.remove를 core 안 자격으로
  remove(ref: ObjectRef): Promise<Result<{ removed: ObjectRef[] }>>;
  // rename: on_rename이 hand_off인 참조와 따라가는 설정 참조
  preview(
    q: Query,
    ref: ObjectRef,
    action: "delete" | "archive" | "rename",
  ): Promise<Result<ObjectPreview>>;
};
