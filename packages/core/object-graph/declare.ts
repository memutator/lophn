import type { Result } from "../../base/mod.ts";
import type { SettingsReader } from "../../protocol/config/mod.ts";
import type {
  ArchivePolicy,
  DeletePolicy,
  ObjectKind,
  RenamePolicy,
} from "../../protocol/objects/kinds.ts";
import type { Sql, Tx } from "../../protocol/server/mod.ts";

// 선언은 module마다의 `objects.ts`가 값으로 내고 core main의 목록 file(`main/daemon/object-declarations.ts`)이 모아
// 그래프에 넘긴다. 그래프가 feature module을 import하지 않기 위해서다(layers 지키는 것 2).
// 참조는 SQL을 만들어 주지 않고 함수를 가진 값이다: 칸이 JSON 안에 있거나 지우는 창(`withEraseWindow`)을 여는 곳이 많아
// SQL 생성기가 맞지 않는다. `table`·`column`은 check와 문서를 위해 적는다.

export type Query = Pick<Sql, "get" | "all">;

export type ObjectKindDeclaration = {
  kind: ObjectKind;
  lives: "ledger" | "file" | "settings" | "memory";
  lifecycle: readonly ("archive" | "restore" | "delete" | "rename")[];
  label(q: Query, id: string): string | null; // null이면 없는 object
  status?(q: Query, id: string): "active" | "archived" | null; // 보관하는 kind만
  // 참조보다 먼저 부른다(도는 turn 끊기, 받은 call 닫기처럼 기록이 가기 전에 끝낼 일).
  prepare?(tx: Tx, id: string): Result<void>;
  // 자기 행. 참조를 다 처리한 뒤 마지막에 부른다.
  erase?(tx: Tx, id: string): Result<void>;
};

export type LedgerReference = {
  name: string; // "<module>.<표>.<칸>" 꼴. 고유. preview·check·문서가 이 이름을 쓴다
  from: ObjectKind | null; // 가리키는 쪽 object 종류. 행이 object가 아니면(sync log, 발행 기록) null
  to: ObjectKind;
  by: "id" | "name";
  table: string;
  column: string; // JSON 안이면 "action.$.app" 꼴. check가 읽는다
  on_delete: DeletePolicy;
  on_archive: ArchivePolicy;
  on_rename?: RenamePolicy; // by "name"이면 반드시
  find(q: Query, target: string): readonly { id: string; label: string }[]; // from이 null이면 id는 행 key
  erase?(tx: Tx, target: string): Result<void>; // on_delete "cascade"이고 from이 null일 때
  detach?(tx: Tx, target: string): Result<void>; // on_delete "detach"
  rename?(
    tx: Tx,
    target: string,
    change: { from: string; to: string },
  ): Result<void>; // on_rename "follow"
};

// 설정은 main thread에만 있고 commit 뒤에 바꾼다(앱 지우기가 하던 설정 정리와 같다). 그래서 `SettingsReader` 위 순수 함수로 따로 둔다.
export type SettingsReference = {
  name: string;
  to: ObjectKind;
  by: "id" | "name";
  key: string;
  on_delete: "cascade" | "keep";
  on_rename?: RenamePolicy;
  find(settings: SettingsReader, target: string): number;
  // 기동 뒤 고아 찾기가 부른다. 그 설정이 지금 담은 `to` kind의 id를 낸다. 이 컴퓨터의 id만, 그 kind의 id 꼴만 낸다.
  // 다른 컴퓨터의 id가 같은 자리에 들 수 있거나 사람이 손으로 쓴 값이면 달지 않는다.
  targets?(settings: SettingsReader): readonly string[];
  remove(
    settings: SettingsReader,
    target: string,
  ): readonly { key: string; action: "set"; value: unknown }[];
  rename?(
    settings: SettingsReader,
    target: string,
    change: { from: string; to: string },
  ): readonly { key: string; action: "set"; value: unknown }[];
};

// 가리키는 쪽이 file에 사는 object(agent 정의 등)인 참조. ledger 표와 칸이 없어 `table`·`column`에 file 자리를 넣으면
// check가 ledger 표로 잘못 읽는다. 그래서 따로 두고, 빠진 선언을 잡는 check는 ledger 표와 설정만 본다.
export type FileReference = {
  name: string; // "<module>.<자리>.<칸>" 꼴. 고유
  from: ObjectKind; // 가리키는 쪽 object 종류. 늘 kind다(file 하나가 object 하나)
  to: ObjectKind;
  by: "id" | "name";
  place: string; // 사람이 읽는 자리. references.md·preview가 쓴다. 예: "<data>/agents/<id>.md의 workspace"
  on_delete: DeletePolicy;
  on_archive: ArchivePolicy;
  on_rename?: RenamePolicy; // by "name"이면 반드시
  find(q: Query, target: string): readonly { id: string; label: string }[]; // id는 from object의 id
  detach?(tx: Tx, target: string): Result<void>; // on_delete "detach": 그 file의 칸을 비운다
  rename?(
    tx: Tx,
    target: string,
    change: { from: string; to: string },
  ): Result<void>; // on_rename "follow"
};

// `cascade`가 from이 kind인 참조에서는 그 object를 같은 tx에서 그래프로 지운다(그 kind의 참조와 `erase`를 탄다).
// from이 null이면 `erase`를 부른다. `keep`과 `hand_off`는 tx 안에서 아무것도 쓰지 않는다.
// object 하나를 지우는 순서: block 걷기(닫힌 집합 전체) → `prepare` → 남의 참조 → 자기 참조 → `erase`.
// 한 ObjectDeclarations 안에서 참조는 `references` 다음 `files`의 배열 순서로 돈다.
export type ObjectDeclarations = {
  kinds?: readonly ObjectKindDeclaration[];
  references?: readonly LedgerReference[];
  files?: readonly FileReference[];
  settings?: readonly SettingsReference[];
};
