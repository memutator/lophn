# object-graph-declare

object 사이의 참조와 수명을 받는 선언의 꼴(종류, 참조와 정책, 정리 등록), 새 바닥 module `packages/core/object-graph/`의 자리와 port, object가 사라졌다는 신호 하나를 고정한다. roadmap 조사에서 종류와 참조 표를 확정해 계획 재료로 남긴다.

- 단위: object-graph (wave 0)
- 선행: 없음
- 소유(이 task만 고친다):
  - `packages/protocol/objects/{kinds.ts,owned.ts,routes.ts,mod.ts}` (새 protocol 영역. `owned.ts`는 type과 함수 signature만, 구현은 `object-graph-run`)
  - `packages/core/object-graph/{declare.ts,ports.ts}` (새 module)
  - `packages/core/main/daemon/object-declarations.ts` (새 file. 빈 목록으로 만든다. wave 0에서는 `object-graph-app-delete`가 채우고, wave 1부터는 lead의 등록 file이다)
  - `packages/core/main/daemon/wiring/context.ts` (늦게 생기는 칸 `objects` 하나)
  - `project-docs/module-catalog.yaml`, `project-docs/boundary-catalog.yaml` (새 module과 boundary `object-graph`)
  - `project-docs/plan/object-graph/references.md` (조사 결과: 종류와 참조 표)
- 읽을 것:
  - architecture: `project-docs/architecture/layers.md`(지키는 것 1~8, port·wiring), `app-call.md` "보관한 앱과 지우기", `workspace-session.md`, `workflow.md`, `job.md`, `agent-definition.md` "memory", `event.md`(남지 않는 event)
  - 제품 결정: `project-docs/products/roadmap/object-graph.md`의 "지금 코드", "모양" 1·2·4, "정한 것" 1~9, "다른 roadmap과 맞닿는 곳"
  - change-log `project-docs/products/change-log/0.23/workspace-lifecycle-platform-update-cascade.yaml`
  - boundary·module: `boundary-catalog.yaml`의 `core`, `storage`, `events`, `protocol`, `module-catalog.yaml`의 `packages/core/main`, `packages/core/follow-ups`
  - 본보기(port를 조립이 끼우는 꼴): `packages/protocol/apps/apps.ts`의 `appRemnantsEraser`, `packages/core/main/daemon/wiring/apps-delete.ts`의 `createCoreRegistration`, `packages/core/storage/ledger/{tx-ports.ts,after-commit.ts}`
- 계약:
  - 쓰는 것: `packages/protocol/base/ports.ts`의 `definePort`, `packages/core/storage/ledger/mod.ts`의 `defineTxPort`·`afterCommit`, `packages/protocol/server`의 `Tx`·`Sql`, `packages/protocol/config`의 `SettingsReader`, `packages/protocol/base/route.ts`의 `defineCommand`, `wiring/context.ts`의 `Late`·`provide`.
  - 내놓는 것(아래 꼴을 그대로 고정한다. 옛 계약 `appRemnantsEraser`, `AppRemoved`, `WorkflowRemoved`, `WorkflowRenamed`는 지우지 않고 옆에 더한다. 옛것은 옮기는 task가 지운다):
    1. `packages/protocol/objects/kinds.ts`
       ```ts
       export const OBJECT_KINDS = ["app", "release", "project", "session", "agent", "skill", "job",
         "workflow", "artifact", "annotation", "memory_entry", "provider_account", "harness_account"] as const;
       export const objectKindSchema = z.enum(OBJECT_KINDS);
       export type ObjectKind = z.infer<typeof objectKindSchema>;
       export const objectRefSchema = z.strictObject({ kind: objectKindSchema, id: z.string().min(1) });
       export type ObjectRef = z.infer<typeof objectRefSchema>;
       // 닫힌 정책 목록. 대상이 지워질 때 / 보관될 때 / 이름이 바뀔 때.
       export const DELETE_POLICIES = ["cascade", "block", "detach", "keep", "hand_off"] as const;
       export const ARCHIVE_POLICIES = ["pause", "keep"] as const;
       export const RENAME_POLICIES = ["follow", "hand_off"] as const;
       export const objectRemovedPayloadSchema = z.strictObject({ kind: objectKindSchema });
       ```
       뜻: `cascade` 같이 지운다, `block` 지움을 막는다(`conflict`, `details.reason: "blocked"`, `details.by`: 막은 참조 이름들), `detach` 칸을 비운다, `keep` 남기고 읽는 쪽이 "대상 없음"으로 보인다, `hand_off` agent에게 넘긴다(follow-up). `pause` 쉰다(되살리면 이어진다), `keep` 그대로 둔다. `follow` 따라간다.
    2. 신호: 남지 않는 event `ObjectRemoved` 하나. `subject: z.string().min(1)`(object id), `payload: objectRemovedPayloadSchema`. object를 지운 command가 commit된 뒤 지운 object마다(cascade로 같이 지운 것 포함) 하나씩 낸다. `transient.ts`의 정의와 union 줄, `protocol/remote/allowlist.ts`의 줄은 lead가 더한다(등록할 것).
    3. `packages/protocol/objects/owned.ts`(core main, shell main, app supervisor가 같이 쓰는 순수 함수. layers "package 사이"의 shell·core 공용 예외)
       ```ts
       export type OwnedTable<V> = {
         get(id: string): V | undefined; set(id: string, value: V): void; has(id: string): boolean;
         delete(id: string): boolean; keys(): IterableIterator<string>; values(): IterableIterator<V>; readonly size: number;
       };
       export type OwnedTables = {
         // 이 kind의 object id를 key로 드는 표. 그 object가 사라지면 key가 빠지고 drop이 불린다(timer, 자식 process 정리).
         table<V>(kind: ObjectKind, options?: { drop?(id: string, value: V): void }): OwnedTable<V>;
         // process마다 한 곳이 부른다(core main은 object graph가, shell main은 ObjectRemoved를 받는 한 구독이).
         removed(ref: ObjectRef): void;
       };
       export function createOwnedTables(): OwnedTables;
       ```
    4. `packages/protocol/objects/routes.ts`: command `objectRemove`(`resource: "objects"`, `method: "remove"`, `name: "objects.remove"`, input `objectRefSchema`, output `{ removed: ObjectRef[] }`, `actors: ["machine"]`, errors `invalid_input`·`not_found`·`conflict`·`internal`). file에 사는 kind(workflow, artifact)를 memory route가 지울 때 core main이 core 안 자격으로만 낸다. 권한 검사는 그 memory route가 한다.
    5. `packages/core/object-graph/declare.ts`(선언의 꼴. module마다 `objects.ts`가 이 값을 낸다)
       ```ts
       type Query = Pick<Sql, "get" | "all">;
       export type ObjectKindDeclaration = {
         kind: ObjectKind;
         lives: "ledger" | "file" | "settings" | "memory";
         lifecycle: readonly ("archive" | "restore" | "delete" | "rename")[];
         label(q: Query, id: string): string | null;              // null이면 없는 object
         status?(q: Query, id: string): "active" | "archived" | null; // 보관하는 kind만
         prepare?(tx: Tx, id: string): Result<void>;                // 참조보다 먼저 부른다(도는 turn 끊기, 받은 call 닫기처럼 기록이 가기 전에 끝낼 일)
         erase?(tx: Tx, id: string): Result<void>;                  // 자기 행. 참조를 다 처리한 뒤 마지막에 부른다
       };
       export type LedgerReference = {
         name: string;                 // "<module>.<표>.<칸>" 꼴. 고유. preview·check·문서가 이 이름을 쓴다
         from: ObjectKind | null;      // 가리키는 쪽 object 종류. 행이 object가 아니면(sync log, 발행 기록) null
         to: ObjectKind;
         by: "id" | "name";
         table: string; column: string; // JSON 안이면 "action.$.app" 꼴. check가 읽는다
         on_delete: DeletePolicy; on_archive: ArchivePolicy;
         on_rename?: RenamePolicy;     // by "name"이면 반드시
         find(q: Query, target: string): readonly { id: string; label: string }[]; // from이 null이면 id는 행 key
         erase?(tx: Tx, target: string): Result<void>;   // on_delete "cascade"이고 from이 null일 때
         detach?(tx: Tx, target: string): Result<void>;  // on_delete "detach"
         rename?(tx: Tx, target: string, change: { from: string; to: string }): Result<void>; // on_rename "follow"
       };
       export type SettingsReference = {
         name: string; to: ObjectKind; by: "id" | "name"; key: string;
         on_delete: "cascade" | "keep"; on_rename?: RenamePolicy;
         find(settings: SettingsReader, target: string): number;
         remove(settings: SettingsReader, target: string): readonly { key: string; action: "set"; value: unknown }[];
         rename?(settings: SettingsReader, target: string, change: { from: string; to: string }): readonly { key: string; action: "set"; value: unknown }[];
       };
       // 가리키는 쪽이 file에 사는 object(agent 정의 등)인 참조. ledger 표와 칸이 없다.
       export type FileReference = {
         name: string;                 // "<module>.<자리>.<칸>" 꼴. 고유
         from: ObjectKind;             // 가리키는 쪽 object 종류. 늘 kind다(file 하나가 object 하나)
         to: ObjectKind;
         by: "id" | "name";
         place: string;                // 사람이 읽는 자리. references.md·preview가 쓴다. 예: "<data>/agents/<id>.md의 workspace"
         on_delete: DeletePolicy; on_archive: ArchivePolicy;
         on_rename?: RenamePolicy;     // by "name"이면 반드시
         find(q: Query, target: string): readonly { id: string; label: string }[]; // id는 from object의 id
         detach?(tx: Tx, target: string): Result<void>;  // on_delete "detach": 그 file의 칸을 비운다
         rename?(tx: Tx, target: string, change: { from: string; to: string }): Result<void>; // on_rename "follow"
       };
       export type ObjectDeclarations = {
         kinds?: readonly ObjectKindDeclaration[];
         references?: readonly LedgerReference[];
         files?: readonly FileReference[];
         settings?: readonly SettingsReference[];
       };
       ```
       `from`이 kind인 `cascade`는 그 object를 같은 tx에서 그래프로 지운다(그 kind의 참조와 `erase`를 탄다). `from`이 null인 `cascade`는 `erase`를 부른다. `keep`과 `hand_off`는 tx 안에서 아무것도 쓰지 않는다. object 하나를 지우는 순서는 block 걷기(닫힌 집합 전체) → `prepare` → 남의 참조 → 자기 참조 → `erase`다. `FileReference`는 `from`이 늘 kind라 `cascade`는 그 kind의 `erase`가 지우고(file을 지우는 일은 그 kind가 안다), 정책 목록은 `LedgerReference`와 같다. 한 `ObjectDeclarations` 안에서 참조는 `references` 다음 `files`의 배열 순서로 돈다.
    6. `packages/core/object-graph/ports.ts`
       ```ts
       export interface ObjectGraphTx {
         remove(ref: ObjectRef): Result<{ removed: ObjectRef[] }>; // 지우는 command가 자기 검사 뒤 부른다
         archive(ref: ObjectRef): Result<void>;
         restore(ref: ObjectRef): Result<void>;
         rename(ref: ObjectRef, change: { from: string; to: string }): Result<void>;
       }
       export const objectGraph = definePort<ObjectGraphTx>("objects.ObjectGraph");
       export interface ObjectGraphRead { state(ref: ObjectRef): "active" | "archived" | "missing"; }
       export const objectGraphRead = definePort<ObjectGraphRead>("objects.ObjectGraphRead"); // Tx와 ReadSnapshot
       export const OBJECTS_CHANGED_TOPIC = "objects.changed"; // afterCommit topic
       export type ObjectsChanged = {
         removed: ObjectRef[]; archived: ObjectRef[]; restored: ObjectRef[];
         renamed: { ref: ObjectRef; change: { from: string; to: string } }[]; // commit 뒤 SettingsReference.rename을 돌린다
       };
       export type ObjectPreview = {
         action: "delete" | "archive" | "rename";
         target: ObjectRef & { label: string };
         groups: {
           outcome: "removed" | "blocked" | "detached" | "kept" | "handed_off" | "paused" | "followed"; // followed: 이름 바꿈을 따라간다
           reference: string;            // LedgerReference·SettingsReference의 name, 정리 등록의 name
           kind: ObjectKind | null;      // 가리키는 쪽 kind
           count: number;
           examples: { id: string; label: string }[]; // 5개까지
         }[];
       };
       export type ObjectCleanup = {
         kind: ObjectKind; name: string; on: "removed" | "archived" | "restored";
         run(id: string): Promise<Result<void>>;                         // 되풀이해도 같은 결과여야 한다
         preview?(id: string): Promise<{ label: string; count: number } | null>;
       };
       export type ObjectGraphMain = { // ctx.objects
         cleanup(entry: ObjectCleanup): void;   // build에서 등록한다
         owned<V>(kind: ObjectKind, options?: { drop?(id: string, value: V): void }): OwnedTable<V>;
         remove(ref: ObjectRef): Promise<Result<{ removed: ObjectRef[] }>>; // objects.remove를 core 안 자격으로
         preview(q: Query, ref: ObjectRef, action: "delete" | "archive" | "rename"): Promise<Result<ObjectPreview>>; // rename: on_rename이 hand_off인 참조와 따라가는 설정 참조
       };
       ```
    7. `packages/core/main/daemon/object-declarations.ts`: `export const OBJECT_DECLARATIONS: readonly ObjectDeclarations[] = []`. module의 `objects.ts`가 낸 값을 이 목록에 더한다(wave 0은 `object-graph-app-delete`, 그 뒤는 lead). 항목은 값이거나, module이 혼자 만들 수 없는 것(core main이 꽂는 조회)을 받는 factory의 부름이다: 예 `agentObjects({ directory: agentDirectory })`(`agentDirectory`는 `wiring/lophn-agent-team.ts`). file에 사는 kind(`lives: "file"`)는 늘 그 file을 읽는 것을 닫아 쥔 factory로 선언한다(`label`·`find`·`erase`가 그것으로 file을 읽고 지운다. 선언 file이 file adapter를 정적으로 잡지 않는다). writer Worker(팀 등록 bundle)와 main thread가 같은 목록을 읽는다.
    8. `wiring/context.ts`의 `Late`에 `objects: ObjectGraphMain`. 채우는 것은 `object-graph-run`의 wiring이다.
  - 정한 것:
    - module은 core 바닥 `packages/core/object-graph/`에 둔다: feature module, `lophn-agent`, `config`가 모두 import할 수 있어 `tools/check-deps.ts`를 고치지 않는다.
    - 선언은 module마다 `objects.ts`가 값으로 내고 core main의 목록 file이 모아 그래프에 넘긴다: 그래프가 feature module을 import하지 않는다(layers 지키는 것 2). `appRemnantsEraser`처럼 조립이 끼운다.
    - 실행은 tx port 하나(`objectGraph`)다: 지우는 command가 자기 검사(권한, revision, 보관됐나) 뒤 부르므로 cascade가 그 command와 한 tx에 든다.
    - 가리키는 쪽이 file에 사는 참조는 `FileReference`로 따로 둔다: ledger 표와 칸이 없어 `table`·`column`에 file 자리를 넣으면 check가 ledger 표로 잘못 읽는다. 빠진 선언을 잡는 check(`object-graph-holes`)는 ledger 표와 설정만 본다. file 참조는 선언이 먼저다.
    - ledger 참조는 SQL을 만들어 주지 않고 `find`·`erase`·`detach`·`rename` 함수를 가진 값이다: 칸이 JSON 안에 있거나 지우는 창(`withEraseWindow`)을 여는 곳이 많아 SQL 생성기가 맞지 않는다. `table`·`column`은 check와 문서를 위해 적는다.
    - 설정 참조는 `SettingsReader` 위 순수 함수로 따로 둔다: 설정은 main thread에만 있고 commit 뒤에 바꾼다(지금 `cleanSettings`와 같다).
    - commit 뒤 정리(file, secret, 자식 process)와 process 안 표는 main thread에서 `ctx.objects`로 등록한다: 그것들은 writer Worker에 없다.
    - 신호는 지움에만 낸다. `SessionEnded`는 session이 더 돌지 않게 된 runtime event(이유 넷: archived, deleted, exited, lophn_stopped)라 그대로 둔다: 보관이나 끝남을 "사라짐"으로 섞으면 듣는 쪽이 지움과 쉼을 가리지 못한다.
    - 신호의 subject는 object id 글자이고 kind는 payload다: kind마다 id 꼴이 다르다(workflow는 아직 id가 없다).
    - `hand_off`는 선언에 적어 preview에 보이고 실행은 지금의 cascade(follow-up, `wiring/cascade.ts`)가 한다: roadmap 정한 것 5.
    - 미리 보기는 route를 새로 열지 않고 core 안 함수로 둔다. `impact.read`가 `immediate`를 그것에서 만든다: 지우기 확인 창과 Home agent가 이미 그 route를 쓴다.
    - file에 사는 kind의 지움은 command `objects.remove`(machine 자격만)로 writer를 지난다: memory route에는 Tx가 없고, 지금 workflow 지우기는 writer를 거치지 않고 ledger를 직접 연다(`wiring/workflows.ts`의 `deleteLedger`).
    - 다시 하기는 새 표 없이 process 안에서 몇 번 되풀이하고, 기동 사이에 끊긴 것은 고아 찾기(`object-graph-holes`)가 걷는다: roadmap 모양 2가 고아 찾기에 그 일을 맡겼다.
    - kind 목록은 protocol의 닫힌 enum이다: 신호 schema와 owned table이 kind를 검사한다. 새 kind는 이 목록을 고친다.
- 등록할 것(lead가 고친다): `packages/protocol/events/transient.ts`의 `ObjectRemoved` 정의와 union 줄, `packages/protocol/remote/allowlist.ts`의 `ObjectRemoved`, `packages/protocol/registry.ts`(또는 `protocol/mod.ts`)의 `objects.remove` route 목록, `project-docs/flows/`(command 하나).

## 할 일

이 task는 꼴만 놓는다. 실행(`object-graph-run`)과 앱 지우기 옮기기(`object-graph-app-delete`)는 같은 worker가 이어서 한다. 지금 동작은 하나도 바뀌지 않는다.

1. `packages/protocol/objects/kinds.ts`를 새로 만든다. 계약 1의 code block을 그대로 export하고 `export type DeletePolicy = (typeof DELETE_POLICIES)[number]`, `ArchivePolicy`, `RenamePolicy`, `export type ObjectRemovedPayload = z.infer<typeof objectRemovedPayloadSchema>`를 더한다. 정책마다 뜻(계약 1의 "뜻" 줄)을 "왜"를 적는 주석으로 둔다. import는 `zod`와 `../base/mod.ts`뿐이다(layers "package 사이": protocol은 base만). 근거: roadmap 모양 1 참조 표, 정한 것 3.
2. `packages/protocol/objects/owned.ts`를 새로 만든다. 계약 3의 `OwnedTable<V>`, `OwnedTables`를 그대로 export한다. `createOwnedTables()`는 signature만 고정하고 몸은 `throw new Error("createOwnedTables is implemented by the object graph runtime")` 한 줄이다(부르는 곳이 없고 `object-graph-run`이 바로 채운다). import는 `./kinds.ts`의 type뿐이다. 근거: 계약 3, layers "package 사이"의 shell·core 공용 순수 함수 예외.
3. `packages/protocol/objects/routes.ts`를 새로 만든다. 계약 4 그대로 `defineCommand`(`packages/protocol/base/route.ts`)로 `objectRemove`를 정의한다: `input: objectRefSchema`, `output: z.object({ removed: z.array(objectRefSchema) })`, `actors: ["machine"]`, `errors: ["invalid_input", "not_found", "conflict", "internal"]`, `changes: []`(정한 것 1). compare는 두지 않는다. `export const OBJECT_ROUTES = [objectRemove] as const`. 근거: 계약 4, `event.md` 지키는 것 17(command는 `changes`가 필수).
4. `packages/protocol/objects/mod.ts`를 새로 만든다: `kinds.ts`·`owned.ts`·`routes.ts`를 `export *`하고 `export const ROUTES = [...OBJECT_ROUTES] as const`(본보기 `packages/protocol/jobs/mod.ts`). `registry.ts`·`protocol/mod.ts`에 거는 것은 lead다(등록할 것).
5. `packages/core/object-graph/declare.ts`를 새로 만든다. 계약 5의 code block을 그대로 둔다(`FileReference`와 `ObjectDeclarations.files` 포함). `Query`는 `export type Query = Pick<Sql, "get" | "all">`로 export해 `ports.ts`가 같은 이름을 쓴다(정한 것 2). type만 있고 실행 code는 없다. import는 `../../base/mod.ts`의 `Result`, `../../protocol/server/mod.ts`의 `Tx`·`Sql`, `../../protocol/config/mod.ts`의 `SettingsReader`, `../../protocol/objects/kinds.ts`의 type이다. 근거: 계약 5, 이 brief의 "정한 것"(ledger 참조는 함수를 가진 값, 설정 참조는 따로).
6. `packages/core/object-graph/ports.ts`를 새로 만든다. 계약 6의 code block을 그대로 둔다(`ObjectsChanged.renamed` 포함). `definePort`는 `../../protocol/base/mod.ts`에서, `OwnedTable`은 `../../protocol/objects/owned.ts`에서, `Query`는 `./declare.ts`에서 가져온다. storage는 import하지 않는다(tx port 등록 `defineTxPort`는 `object-graph-run`의 wiring이 한다). 근거: 계약 6, layers 지키는 것 2(바닥 module).
7. `packages/core/main/daemon/object-declarations.ts`를 새로 만든다: 계약 7 그대로 빈 목록. 주석에 왜(writer Worker의 팀 등록과 main thread가 같은 목록을 읽고, 그래프가 feature module을 import하지 않게 조립이 모은다. 항목은 값이거나 core main이 조회를 꽂는 factory의 부름이다)를 적는다. 근거: layers 지키는 것 2·5.
8. `packages/core/main/daemon/wiring/context.ts`: `Late`에 `objects: ObjectGraphMain`(주석: object-graph wiring이 build에서 낸다. 정리와 owned 표는 다른 wiring이 build에서 등록한다)을, `LATE_KEYS`에 `objects: true`를 더한다. `ObjectGraphMain`은 `import type`이다. 근거: 계약 8.
9. catalog. 근거: AGENTS.md "문서"의 catalog 줄, layers "바닥".
   - `project-docs/boundary-catalog.yaml`: `storage`·`events`와 같은 자리(core 아래 component 목록)에 `id: object-graph`, `kind: component`를 더한다. description은 "object 사이의 참조와 수명 선언(종류, 참조와 정책, commit 뒤 정리)을 받아 지우기·보관·이름 바꾸기를 한 tx에서 돌리고, commit 뒤 정리와 process 안 표, 신호 `ObjectRemoved`, 지우기 미리 보기를 낸다. 선언은 module마다의 `objects.ts`가 내고 core main이 모은다."
   - `project-docs/module-catalog.yaml`: `path: packages/core/object-graph`, `boundary: object-graph`, notes에 "바닥 module. feature module·harness·core main을 import하지 않고 선언은 조립(`main/daemon/object-declarations.ts`)이 넘긴다"를 적는다. `node tools/check-modules.ts`가 `packages/protocol/objects`의 줄을 따로 요구하면 `packages/protocol/always-on`과 같은 꼴로 더한다.
10. `project-docs/plan/object-graph/references.md`를 새로 쓴다(조사 결과. wave 1 이후 brief와 `object-graph-app-delete`가 읽는 재료다). 근거: roadmap "지금 코드"(앱 지우기 걸음 표, 정리 목록 표, "같은 일이 두 번 적힌 곳", "보관되면 쉰다" 열다섯, "object를 아는 방식이 넷"), "구멍", "다른 roadmap과 맞닿는 곳", change-log `workspace-lifecycle-platform-update-cascade.yaml`. code를 열어 줄마다 자리를 확인한다(roadmap의 줄 번호는 `cd98340bf` 기준이라 지금과 다를 수 있다).
    - **종류 표**: kind(`OBJECT_KINDS` 열셋) | id 꼴(`packages/protocol/base/ids.ts`의 prefix. workflow는 아직 id가 없고 project·이름이 key) | 사는 곳(`lives`) | 지금 있는 수명 command(보관·되살림·지움·이름 바꿈과 그 route 이름) | 선언할 file | 옮기는 task.
    - **참조 표**: name(`<module>.<표>.<칸>`) | 꼴(`ledger`·`file`·`settings`) | from | to | by | table.column(JSON 안이면 `action.$.app` 꼴. file 참조는 `place`) | 지금 지울 때 하는 일과 code 자리 | on_delete | on_archive | on_rename | 선언할 file | task. 정책 칸은 **지금 code가 하는 것**을 적는다(정한 것 5: 옮기며 바꾸지 않는다). 지금 아무도 정리하지 않는 줄은 정책 칸에 `(구멍)`과 roadmap 정한 것 8이 정한 정책을 함께 적고 task를 `object-graph-holes`로 둔다.
    - 앱 지우기의 줄은 지금 지우는 **순서대로** 다 싣는다: `wiring/apps-delete.ts`의 `eraseRemnants`(앱 workspace session, 앱이 보낸 call, 앱 범위 agent 정의와 앱의 lophn 정의 file, job 넷의 조건, sync log), `core/apps/registration/delete.ts`의 `eraseApp`(backup blob 참조, changeset blob 참조, annotation과 batch, notice, 발행 기록, review와 앱 workspace follow-up, `packages.owner_app` 떼기, erase window 안의 `activation_consents`·`activation_requests`·`app_data_records`·`invocations`·`app_rewinds`·`grants`·`releases`·`app_folders`·`app_icons`·`apps`), 설정 다섯(`cleanSettings`), commit 뒤 정리(`cleanFiles`: desired 상태, skill 배포 네 자리, 앱 폴더, bundle file sweep, 지운 session의 file). FK가 있는 표는 FK를 적는다(`grants`·`app_folders`·`app_icons` → `apps`, `activation_requests`·`activation_consents` → `releases`).
    - 그 밖의 줄: `eraseAgentRemnants`와 중복 둘(`wiring/agent-delete.ts`), `session/commands.ts`의 session 지우기 순서, `renameLedger`·`deleteLedger`(`wiring/workflows.ts`), `strip`의 네 자리(`wiring/skill-deploy.ts`), artifact 지우기(`wiring/projects.ts`), `DECLARED_REF_KINDS` 여덟(`packages/protocol/base/follow-ups.ts`), 0.23.204의 계정 지우기(`harness-accounts/commands.ts`, `lophn-agent/providers/commands.ts`, session의 계정 고정), agent memory(roadmap 모양 5의 항목 → object).
    - **process 안 표**: object id를 key로 드는 core·shell main의 표와 timer(roadmap "구멍"의 "지워도 process에 남는 상태", `SessionEnded`를 듣는 waits·approvals·host queue·input request의 표, `appsControl`의 desired) | 지금 누가 비우나 | 옮기는 task.
    - **`AppRemoved`를 듣는 곳**: core `wiring/folder.ts`, shell main `desktop/wiring/layout.ts`·`app-views.ts`(이 컴퓨터와 다른 기계 둘), renderer `global-floats.tsx`. 하는 일을 한 줄씩.
    - 표 밖의 결론은 쓰지 않는다. 문서에 답이 없어 정한 것은 그 줄에 `(정함: <이유>)`로 단다.

`project-docs/flows/`: 이 task는 route를 정의하지만 route 목록에 거는 것은 lead라 입구가 아직 없다. test file도 없다. 고칠 줄이 없다.

정한 것:

1. `objects.remove`의 `changes`는 빈 목록이다: 지운 object는 `ObjectRemoved`가 알리고, file kind의 화면 갱신 이름은 그 kind를 옮기는 wave 1 task가 정한다.
2. `Query`를 `declare.ts`에서 export한다: `ports.ts`의 `preview`가 같은 type을 쓰고 계약의 꼴은 그대로다.

## 끝남

- `npm run check`가 통과한다.
- 위험 test: 없음(type과 schema만이고 판정이 없다. zod가 보장하는 것은 test하지 않는다).
- 남지 않음: 없음(지우거나 이름을 바꾸지 않는다).
- `node tools/check-modules.ts`가 통과하고 `git diff --stat -- tools/check-deps.ts`가 비어 있다(새 module은 바닥이라 규칙을 고치지 않는다).
- `grep -rnE 'from "\.\./(apps|jobs|projects|runs|workflows|lophn-agent|agent-workspaces|main)/' packages/core/object-graph`가 0줄이다.
- `references.md`에 roadmap "앱 지우기 하나의 걸음" 표의 tx 안·commit 뒤·신호 칸에 나온 것이 하나도 빠짐없이 줄로 있다.

## 보고

`.claude/skills/orchestrate/brief-template.md`의 "보고" 꼴을 따른다.

- 바꾼 file
- 통과한 check
- 등록할 것(lead가 고친다. 다음 task를 돌리려고 줄을 더했으면 그대로 적는다):
  - `packages/protocol/events/transient.ts`: `const objectRemoved = defineTransientEvent("ObjectRemoved", { subject: z.string().min(1), payload: objectRemovedPayloadSchema })`(주석: object를 지운 command가 commit된 뒤 지운 object마다 하나. 듣는 쪽은 `payload.kind`로 거른다)와 union의 `transientEventEnvelopeSchema(objectRemoved)` 줄. `AppRemoved`는 `object-graph-app-delete`가 끝난 뒤 뺀다.
  - `packages/protocol/remote/allowlist.ts`: `"ObjectRemoved"`(다른 컴퓨터의 창이 지운 앱의 화면을 닫는다).
  - `packages/protocol/registry.ts`: `import { OBJECT_ROUTES } from "./objects/mod.ts"`와 `ROUTES`의 `...OBJECT_ROUTES`.
  - `project-docs/flows/`: `route:objects/remove`를 가진 flow 하나(handler는 `object-graph-run`. 그 brief의 보고가 outcome을 낸다).
- 안 쓰게 된 export: 없음
- 정한 것: 위 둘 밖에서 정한 것. `references.md`에 `(정함: …)`으로 단 줄의 수
- 넘길 줄: 없어야 한다
- 계약 바꾸기 요청: 조사하다 계약 1~8의 꼴로 적을 수 없는 참조를 찾았으면 그 줄과 까닭(예: 지금 kind 목록에 없는 object)
- **무겁게 짠 것**: `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: `createOwnedTables`는 `object-graph-run`까지 던진다. 그 밖은 "없음"
