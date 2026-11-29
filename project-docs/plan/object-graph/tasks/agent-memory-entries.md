# agent-memory-entries

agent memory를 markdown file 셋에서 ledger의 표로 옮긴다: 항목(id, 범위, 글, 쓴 때, 쓴 session, 가리키는 object 목록)과 고친 이력, `agent.memory` tool을 더하기·고치기·지우기로, 싣는 글을 표에서 만들고, rewind와 크기 한도와 첫 turn 고정을 지키고, 지금 file을 항목으로 옮긴 뒤 지운다. 가리키는 object는 그래프의 참조로 선언한다.

- 단위: agent-memory (wave 1)
- 선행: 없음
- 소유(이 task만 고친다):
  - `packages/core/lophn-agent/memory/` (새 폴더: 표 schema step, store, command, 싣는 글 만들기, `objects.ts`)
  - `packages/protocol/lophn-agent/{memory.ts,tool-lists.ts}` (`memory.ts`는 새 file: 항목 schema와 route)
  - `packages/core/lophn-agent/tools/memory/edit.ts`, `packages/core/lophn-agent/tools/bundles/memory.ts`, `packages/core/lophn-agent/tools/ports.ts` (`FileHooks.memoryFile`)
  - `packages/core/lophn-agent/prompt-assembly/turn-prompt.ts`
  - `packages/core/lophn-agent/session/rewind/{effects.ts,commands.ts,rewind_test.ts}` (항목 이력을 되돌리기에 잇는 곳. `RewindEffects`와 그 부름, 옛 memory rewind test)
  - `packages/core/lophn-agent/agents/{store.ts,commands.ts}` (`agentMemoryFile`과 agent를 지울 때 memory file 지우기)
  - `packages/core/agent-workspaces/{hooks.ts,hooks_test.ts,memory-names.ts,memory-names_test.ts,credentials.ts}`, `packages/core/agent-workspaces/workspace/data-folder.ts`
  - `packages/core/agent-workspaces/prompts/{home,project,app}.md`, `packages/core/agent-workspaces/skills/update/SKILL.md` (memory 안내 글)
  - `packages/sdk/agent/{guide.md,package.json}`, `packages/core/agent-workspaces/skills/migrate-sdk/{SKILL.md,agent-1.23.0.md}`, `packages/core/apps/packages/template/app/{AGENTS.md.tmpl,lophn.ts.tmpl,package.json.tmpl}`, `tests/support/app/sample/lophn.ts.tmpl`, root `package-lock.json`(`packages/sdk/agent` 판 줄) (`@lophn/agent` 판 올리기. `agent-1.23.0.md`는 시작할 때 본 판의 다음 minor 이름이다)
  - `packages/core/main/agent-runtime/product-driver.ts`, `packages/core/main/daemon/{workspace-folders-glue.ts,workspace-folders-glue_test.ts}`
  - `packages/core/main/daemon/wiring/agent-memory.ts` (새 file. memory file을 항목으로 옮기는 data step과 schema step을 내는 wiring)
- 읽을 것:
  - architecture: `project-docs/architecture/agent-definition.md` "memory"(53줄의 rewind 약속, 비목표), `layers.md`(tool 정의 file은 sqlite·storage를 import하지 않는다, 지키는 것 10), `workspace-session.md`
  - 제품 결정: `project-docs/products/roadmap/object-graph.md` 모양 5 전체, 정한 것 6
  - AGENTS.md "호환성"(ledger schema step, `schema-steps.lock.json`, ledger 밖 file의 data step)
  - boundary·module: `boundary-catalog.yaml`의 `agents`, `agent-tools`, `agent-workspaces`, `agent-tool-spi`, `module-catalog.yaml`의 `packages/core/agent-workspaces`, `packages/core/lophn-agent`
- 계약:
  - 쓰는 것: `object-graph-declare`의 꼴(`LedgerReference`, kind `memory_entry`), `object-graph-run`의 실행.
  - 내놓는 것: 항목 schema와 route(`packages/protocol/lophn-agent/memory.ts`. `agent-memory-screen`의 목록 화면이 읽고 고친다), `memory_entry` kind와 항목 → 가리키는 object 참조의 선언(그 대상만 가리키는 항목은 같이 지우고, 다른 것도 가리키면 남기고 `deleted`로 싣는다. 보관이면 그 대상만 가리키는 항목은 싣지 않고 쉰다), 범위가 agent·앱 workspace인 항목이 그 agent·앱과 같이 지워지는 것.
  - Agents 탭의 memory 칸과 shell main의 [Memory] 길, cascade·update 인계 글의 `memory.md`는 `agent-memory-screen`이 고친다. 이 task가 merge된 뒤 그 task 전까지 그것들은 옛 file을 가리킨다.
- 등록할 것(lead가 고친다): `assembly.ts`의 `WIRINGS`(새 wiring을 맨 뒤에 두어 `schemaStepsAfterTeams`를 낸다)와 `schema-steps.lock.json`, `packages/core/lophn-agent/register.ts`(memory command 등록), `packages/protocol/lophn-agent/mod.ts`의 route 목록, `packages/core/agent-workspaces/tool-lists.ts`(tool 순서가 바뀌면), `packages/core/main/daemon/object-declarations.ts`, `project-docs/flows/`(route, tool).

## 할 일

1. `packages/protocol/lophn-agent/memory.ts`를 새로 만든다: 항목 schema와 route 넷. 근거: roadmap 모양 5(항목 하나는 note 하나: id, 범위, 글, 쓴 때, 쓴 session, 가리키는 object 목록), `agent-definition.md` 53(자리 입력이 없고 부른 session의 agent만 정한다), 계약 "내놓는 것"(`agent-memory-screen`이 읽고 고친다).
   - `memoryScopeSchema`: `{kind: "global"}` | `{kind: "workspace", workspace: {kind: "project", id: prj} | {kind: "app", id: app}}` | `{kind: "agent", agent: agt}`. global은 지금의 Home memory file 자리다(Home lophn이 쓴다, 53).
   - `memoryEntrySchema`: `id`(`idSchema("mem")`), `scope`, `text`(비지 않은 글), `written_at`, `session`(`idSchema("ses")` nullable. 사람이 쓰거나 옮긴 항목은 null), `refs`(`objectRefSchema`의 배열. kind는 `app`·`project`·`agent`만).
   - `memoryList`(read, resource `memory`, method `list`): input `{scope}`, output `{entries, bytes, limit}`(read 공통 칸은 이웃 read를 따른다). actors `user`, `machine`.
   - `memoryAdd`·`memoryUpdate`·`memoryRemove`(command, resource `memory`, method `add`·`update`·`remove`): add는 `{scope?, text, tool_call?}`, update는 `{entry, text, tool_call?}`, remove는 `{entry, tool_call?}`. output은 `{entry, bytes, limit}`(remove의 `entry`는 지운 id). actors `user`, `agent`. errors `invalid_input`, `not_found`, `forbidden`, `unavailable`, `internal`. `scope`는 사람만 주고 agent는 주지 않는다. `tool_call`은 agent만 준다(rewind 이력의 근거).
   - `packages/protocol/lophn-agent/tool-lists.ts`의 `MEMORY_MAX_BYTES`(8192)는 그대로 두고 주석을 "범위 하나의 항목 글 합의 상한"으로 고친다(roadmap "지켜야 하는 지금의 약속" 크기).
2. `packages/core/lophn-agent/memory/schema.ts`에 schema step `MEMORY_SCHEMA_STEP`(id `lophn-agent.memory.entries`)을 둔다. 근거: AGENTS.md "호환성"(새 step, 새 id). 표 셋이다:
   - `memory_entries(id text primary key, scope text check in ('global','workspace','agent'), owner text, text text not null, written_at text not null, session text, version integer not null, seq integer not null) strict`. `owner`는 global이면 null, workspace면 `prj_`·`app_` id, agent면 `agt_` id다. `seq`는 싣는 순서다(옮긴 항목은 쓴 때가 같다). 다른 module 표로 가는 foreign key는 두지 않는다(roadmap "하지 않는 것").
   - `memory_entry_refs(entry text not null references memory_entries(id) on delete cascade, kind text not null check in ('app','project','agent'), object text not null, primary key (entry, kind, object)) strict`.
   - `memory_entry_changes(entry, version, session, turn, tool_call, checkpoint, scope, owner, seq, before_text, after_text, reverted)`: agent의 쓰기마다 한 줄. `before_text`가 null이면 없던 항목, `after_text`가 null이면 지운 항목이다. `checkpoint`는 그 turn의 입력 메시지(`rewind_files.checkpoint`와 같은 값)다. `memory_entries`로 가는 foreign key는 두지 않는다(지운 항목의 이력이 rewind에 남아야 한다).
3. `packages/core/lophn-agent/memory/store.ts`, `commands.ts`, `reads.ts`를 새로 만든다. 근거: `agent-definition.md` 53(어느 memory인지는 부른 session의 agent id만 정한다), roadmap 모양 5("쓸 때 그 id가 있는 object인지 검사한다", "크기 한도는 범위마다 항목 글의 합으로 센다").
   - `refsOf(text)`: 글 안의 `\b(?:app|prj|agt)_[0-9a-z]{26}\b`(지금 `memory-names.ts`의 `ID`)를 겹치지 않게 뽑아 `{kind, id}`로 바꾼다. 쓰기와 옮기기가 같은 함수를 쓴다.
   - 범위 정하기: actor가 `agent:<ses>`면 `sessions` 행의 agent로 정한다. lophn이면 그 workspace(Home lophn은 global, project·앱 lophn은 그 workspace), `agt_`이면 그 agent 범위, 그 밖은 `forbidden`. agent가 `scope`를 주면 `invalid_input`, `tool_call`이 없거나 그 session의 도는 turn의 것이 아니면 `invalid_input`(`record.ts`의 `createRecordRewindFile`과 같은 검사). actor가 `user`면 `scope`가 있어야 하고 어느 범위든 쓴다. update·remove는 항목의 범위가 부른 쪽의 범위와 다르면 `forbidden`, 없는 항목이면 `not_found`.
   - add·update: 글의 ref마다 `tx.port(objectGraphRead).state(ref)`가 `missing`이면 `invalid_input`("<id> does not exist"). 쓴 뒤 범위의 글 byte 합이 `MEMORY_MAX_BYTES`를 넘으면 지금 크기와 함께 `invalid_input`이고 아무것도 쓰지 않는다. ref 행은 글에서 다시 만든다. `version`을 올리고 `written_at`(`tx.now()`)·`session`을 쓴다.
   - remove: `tx.port(objectGraph).remove({kind: "memory_entry", id})`로 지운다(kind `erase`가 행, ref 행을 지운다).
   - agent의 쓰기는 같은 tx에서 `memory_entry_changes`에 한 줄을 남긴다. 사람의 쓰기는 남기지 않는다(rewind는 session의 쓰기만 되돌린다).
   - `reads.ts`의 list는 범위의 항목을 `seq` 순으로, 글 합 `bytes`와 `limit`을 같이 돌려준다.
4. `packages/core/lophn-agent/memory/objects.ts`에 선언 `MEMORY_DECLARATIONS: ObjectDeclarations`를 둔다. 근거: 계약 "내놓는 것"의 정책, roadmap 모양 5 "정책은 다른 참조와 같은 표에서 고른다", `object-graph-declare`의 `LedgerReference`.
   - kind `memory_entry`: `lives: "ledger"`, `lifecycle: ["delete"]`, `label`은 글 첫 줄 앞 80자, `erase`는 행과 ref 행을 지운다. 이력 줄은 남긴다(그 session이 지운 항목을 rewind가 되살린다. 이력은 session과 같이 지워진다).
   - 범위의 주인(`memory_entries.owner`): `lophn-agent.memory_entries.owner.app`(to `app`), `.owner.agent`(to `agent`), `.owner.project`(to `project`). 셋 다 `from: "memory_entry"`, `by: "id"`, `on_delete: "cascade"`, `on_archive: "keep"`. 앱 workspace memory는 앱과, agent memory는 agent와 같이 지워진다(지금 file째 지우는 것과 같다).
   - 가리키는 object(`memory_entry_refs.object`): to `app`·`project`·`agent`마다 둘. `lophn-agent.memory_entry_refs.object.<kind>.only`는 `find`가 ref 행이 그 대상 하나뿐인 항목을 내고 `on_delete: "cascade"`, `on_archive: "pause"`다. `lophn-agent.memory_entry_refs.object.<kind>.shared`는 그 대상과 다른 ref 행도 가진 항목을 내고 `on_delete: "keep"`, `on_archive: "keep"`다. 미리 보기에 "memory 항목 몇 개"가 두 줄(같이 지워짐, 남음)로 나온다.
   - 쓴 session: `lophn-agent.memory_entries.session`(to `session`, `keep`/`keep`). session을 지워도 항목은 남는다(지금과 같다).
   - 이력: `lophn-agent.memory_entry_changes.session`(`from: null`, to `session`, `on_delete: "cascade"`, `erase`가 그 session의 이력 줄을 지운다, `on_archive: "keep"`).
5. 싣는 글을 표에서 만든다. 근거: roadmap 모양 5("싣는 글은 표에서 만든다. 가리키는 object의 지금 이름을 그 자리에 풀어 적으므로 끝에 풀이 줄을 따로 붙이지 않는다", 보관 정책), `agent-definition.md` 53의 주입·첫 turn 고정.
   - `packages/core/lophn-agent/memory/inject.ts`(순수 함수, sqlite·fs를 import하지 않는다. agent runtime child가 싣는다): `memoryText(entries, names)`가 범위 하나의 글을 만든다. 항목마다 `[<항목 id>] <글>`이고 항목 사이는 빈 줄이다. 글 안의 id 바로 뒤에 지금 이름을 `(now: app <name>, slug <slug>)`·`(now: project <title>, name <name>)`·`(now: agent <name>, handle <handle>)`로 넣고, 보관이면 `, archived`, 없는 것(not_found)이면 `(now: deleted <kind>)`다. 읽지 못한 id는 아무것도 넣지 않는다(지금 규칙). ref가 하나뿐이고 그 대상이 보관된 항목은 싣지 않는다.
   - `packages/core/agent-workspaces/memory-names.ts`: `memoryNames(call, texts)`를 `memoryNames(call, refs)`로 바꿔 id마다 `{line, archived} | null`(not_found는 deleted, 그 밖의 오류는 없음)을 돌려준다. 읽는 route(`appGet`, `projectApi.get`, `agentList`)와 `MAX_IDS`는 그대로다.
   - `packages/core/main/agent-runtime/product-driver.ts`의 `memory:`를 `calls.machine`으로 `memoryList`를 부르는 것으로 바꾼다: global은 늘, workspace는 session의 workspace가 null(Home)이 아닐 때, agent는 `agt_` agent일 때 읽는다(`hooks.ts`의 `readMemoryTexts`가 하던 범위 그대로). 읽기가 실패한 범위는 빈 글이다(memory가 없다고 turn을 막지 않는다).
   - `packages/core/lophn-agent/prompt-assembly/turn-prompt.ts`: `TurnPromptInput["memory"]`에서 `names`를 지우고 `memoryBlock`의 "current names of the ids in memory" 절을 지운다. 출처 줄과 순서, `~~~data` 경계, cache 표시 없음은 그대로다. 첫 turn 고정(`run-loop/prepare.ts`의 `createFixedMemory`)은 고치지 않는다.
6. `agent.memory` tool을 항목 단위로 바꾸고 file 길을 걷는다. 근거: roadmap 모양 5("항목을 더하기, 고치기, 지우기"), `layers.md` 지키는 것 10(tool 정의 file은 sqlite·storage를 import하지 않는다).
   - `packages/core/lophn-agent/tools/bundles/memory.ts`: tool 이름은 `agent.memory` 그대로, input `z.strictObject({action: z.enum(["add", "update", "remove"]), entry: idSchema("mem").optional(), text: z.string().optional()})`, `routes: [memoryAdd, memoryUpdate, memoryRemove]`, effect `write`. `createMemoryTools()`는 인자를 받지 않는다. description은 항목 id가 Memory에 `[mem_…]`로 보인다는 것, add는 `text`로 새 항목, update는 `entry`의 글을 `text`로 바꿈, remove는 `entry`를 지움, app·project·agent는 글에 id를 적고 그 id가 있어야 하며 Memory에 지금 이름이 붙어 보인다는 것, 범위 하나의 항목 합이 8 KiB이고 넘는 쓰기는 지금 크기와 함께 거절된다는 것, 다음 session부터 보인다는 것을 말한다.
   - `packages/core/lophn-agent/tools/memory/edit.ts`: action마다 입력을 검사하고(add에 `entry`, update에 `text` 없음, remove에 `text` 있음은 `invalid_input`) `commandOf(ctx.core, <route>, {..., tool_call: ctx.tool_call}, {}, ctx.tool_call)`를 부른다. 결과 `content`는 `{entry, bytes, limit, note}`이다(`note`는 지금 문장 그대로).
   - `packages/core/lophn-agent/tools/ports.ts`: `FileHooks.memoryFile`을 지우고 주석에서 `agent.memory`를 뺀다.
   - `packages/core/agent-workspaces/hooks.ts`: `memoryFile`, `readMemoryTexts`, `readOrEmpty`와 그 import를 지운다.
   - `packages/core/agent-workspaces/credentials.ts`: `REWIND_WRITE_TOOLS`에서 `agent.memory`를 뺀다(file에 쓰지 않는다). memory route는 tool의 `routes`로 `runOperations`가 더한다.
   - `packages/core/agent-workspaces/workspace/data-folder.ts`: `WORKSPACE_MEMORY_FILE`, `workspaceMemoryFile`, `memoryFileOf`를 지운다.
   - `packages/core/main/daemon/workspace-folders-glue.ts`: `memoryFolderOf`와 rewind 쓰기 폴더에 memory 폴더를 더하던 것을 지운다(`agent-definition.md` 53의 "rewind의 쓰기 폴더에만 memory 폴더를 더한다"가 없어진다).
   - `packages/core/lophn-agent/agents/store.ts`: `agentMemoryFile`을 지운다. `agents/commands.ts`의 agent 지우기는 memory file을 지우던 자리에서 같은 tx로 그 agent 범위의 항목을 지운다(`memory/store.ts`의 함수). agent 지우기를 그래프로 옮기는 `object-kinds-agent`가 이것을 `owner.agent` 참조의 cascade로 바꾼다.
7. rewind가 항목 이력으로 되돌린다. 근거: `agent-definition.md` 53(memory 쓰기도 rewind가 쓰기 전 내용으로 되돌린다), roadmap "rewind" 약속, `rewind/commands.ts`의 규칙(restore_all만 쓰기를 되돌리고, 적용으로 확정될 때만).
   - `packages/core/lophn-agent/memory/rewind.ts`: `restoreMemory(tx, {session, checkpoint})`. 그 session의 `reverted = 0`인 이력 가운데 checkpoint가 고른 checkpoint와 같거나 뒤인 것(`rewind_files`를 고르는 범위와 같은 비교)을 항목마다 모아, 가장 이른 줄의 `before_text`로 되돌린다: null이면 항목을 지우고, 지금 없으면 같은 id·scope·owner·seq로 다시 만들고, 있으면 글을 바꾼다. ref 행은 글에서 다시 만든다. 그 항목의 지금 상태가 이 session의 마지막 줄이 남긴 상태(그 판, 또는 지운 상태)와 다르면(그 뒤 사람이나 다른 session이 고쳤거나, 가리키던 대상과 같이 지워졌다) 건너뛴다(file의 `edited_outside`와 같다). 되돌린 줄은 `reverted = 1`로 두어 다시 쓰지 않는다. 크기 한도는 보지 않는다(되돌린 글은 전에 있던 글이다).
   - `packages/core/lophn-agent/session/rewind/effects.ts`: `createRewindEffects`가 `restoreMemory`를 낸다.
   - `packages/core/lophn-agent/session/rewind/commands.ts`: `RewindEffects`에 `restoreMemory(tx, {session, checkpoint}): Result<void>`를 더하고 `handleRewind`에서 choice가 `restore_all`이고 blocked가 아닐 때 `apply` 앞에서 부른다(실패하면 command 전체가 되돌려진다). `record.ts`와 `restore.ts`는 고칠 것이 없다. 미리 보기는 `preview.ts`(`planRewind`)가 만들고 이 task의 소유가 아니라 memory 줄을 더하지 않는다.
8. 지금 file을 항목으로 옮기고 지운다. 근거: roadmap 모양 5 "옮기기", AGENTS.md "호환성"(ledger 밖 file은 소유 wiring의 `dataSteps`).
   - `packages/core/lophn-agent/memory/import.ts`: `importMemoryFiles(root, sql, ids)`. 읽는 file은 `<root>/home/memory.md`(scope global), `<root>/projects/prj_*/memory.md`·`<root>/apps/app_*/memory.md`(scope workspace, owner는 폴더 이름), `<root>/agent-memory/agt_*.md`(scope agent, owner는 file 이름)이다. 경로는 이 file 안에 글자로 둔다(옛 모양의 자리라 바뀌지 않는다).
   - 나누기: 빈 줄로 문단을 가르고, 문단 안에 맨 바깥 들여쓰기의 목록 줄(`-`, `*`, `+`, `1.`, `1)`)이 있으면 목록 앞 줄들을 한 항목, 목록 줄마다 그 뒤 이어진 줄(더 깊은 들여쓰기 포함)까지 한 항목으로 한다. 줄의 글자는 바꾸지 않는다(목록 표시와 들여쓰기도 그대로). 비지 않은 모든 줄이 꼭 한 항목에 든다.
   - 항목마다 `refsOf`로 ref 행을 만든다(옮길 때는 있는지 검사하지 않는다). `written_at`은 file의 mtime, `session`은 null, `seq`는 file 안 순서다. 8 KiB를 넘는 file도 다 옮긴다.
   - 범위 하나를 tx 하나로 넣고 commit한 뒤 그 file을 지운다. 이미 항목이 있는 범위는 넣지 않고 file만 지운다(넣은 뒤 file을 지우기 전에 멈췄다가 다시 돈 경우. data step은 runtime이 열리기 전에 돌아 그사이 다른 쓰기가 없다). 비게 된 `agent-memory/` 폴더도 지운다.
   - `packages/core/main/daemon/wiring/agent-memory.ts`: `agentMemoryWiring`(name `agent-memory`)이 `schemaStepsAfterTeams: [MEMORY_SCHEMA_STEP]`과 `dataSteps: [{id: "agent-memory.files-to-entries", run}]`을 낸다. `run`은 `${root}/lophn.db`를 `openConnection`으로 열어 `importMemoryFiles`를 부르고 닫는다(`wiring/projects.ts`의 `identityStep` 꼴).
9. agent가 읽는 memory 안내를 새 모양에 맞춘다. 근거: `agent-definition.md` 53·195(무엇을 담나는 내장 prompt가 말한다), 지금 글이 file·끝의 이름 줄·8 KiB file을 말한다. AGENTS.md "코드"의 SDK 줄과 `sdk-note` skill.
   - `packages/core/agent-workspaces/prompts/{home,project,app}.md`의 "Memory" 절: "Under Memory you also get what each id in your notes is now … drop the notes on what is deleted" → 이름이 id 옆에 붙어 보이고, 지운 대상만 가리키는 note는 저절로 지워지며 다른 것도 가리키는 note에는 `deleted`로 보이니 그 note를 고친다. "The file is limited to 8 KiB" → "Your notes together are limited to 8 KiB". "`memory.md` via `agent.memory`" → "your memory via `agent.memory`". `packages/core/agent-workspaces/skills/update/SKILL.md`의 `memory.md`(93·150줄 부근)도 "your memory (`agent.memory`)"로 고친다. 이 셋은 SDK 지침이 아니라(늘 지금 판이 실린다) 판을 올리지 않는다.
   - 앱 agent의 SDK 지침은 memory를 file `memory.md`로 적어 이 task 뒤 틀린다: `packages/sdk/agent/guide.md`(84줄 부근 "옛 우회 메모 정리 시 `memory.md`와 생성 skill은 직접 고치고"), `packages/core/agent-workspaces/skills/migrate-sdk/SKILL.md`(37줄·167줄 부근 "edit `memory.md` (`agent.memory`)"). 이 셋을 "your memory (`agent.memory`)"·"memory(`agent.memory`)"로 고치고 `sdk-note`대로 `@lophn/agent` minor를 올린다:
     - 0. 시작할 때 main의 `packages/sdk/agent/package.json` `version`을 다시 본다. 계획 `a2ui`(a2ui-contract)와 `lophn-events`도 이 SDK를 올리므로 지금 판의 다음 minor를 쓴다(이 brief를 쓸 때는 1.22.0이라 1.23.0이다). 판이 달라졌으면 아래 1.23.0을 그 판으로 읽고 메모 file 이름과 `Previous:`를 맞춘다(소유의 `agent-1.23.0.md`도 그 이름으로 읽는다).
     - `packages/sdk/agent/package.json` `version` 1.23.0. `lophn.supported_from`은 그대로다(code는 바뀌지 않는다).
     - pin: `sdk-note`의 grep(`grep -rn '"@lophn/agent"\|@lophn/agent@\|sdk/agent/' packages/sdk packages/core/apps/packages/template tests/support tools/wireframes/package.json project-docs/architecture/app-call.md packages/sdk/*/guide.md`)이 찾는 `AGENTS.md.tmpl`·`lophn.ts.tmpl`·`package.json.tmpl`·`tests/support/app/sample/lophn.ts.tmpl`을 고치고 `npm install`로 `package-lock.json`의 `packages/sdk/agent` 판 줄을 다시 만든다.
     - `packages/core/agent-workspaces/skills/migrate-sdk/agent-1.23.0.md`: `Previous: 1.22.0`, `Breaking: no`. "No API change. lophn now keeps your memory as notes (entries) instead of a file; `agent.memory` adds, updates or removes one note by its id." 앱 code에 요구되는 것은 없다("Nothing is required of an existing app's code."). `## Instruction diff`에 위 두 file의 바뀐 hunk(`git diff`로 뽑는다)와 "앞으로 memory를 file로 열거나 `memory.md`라고 부르지 않는다"는 할 일을 쓴다.
     - `node tools/check-sdk-notes.ts`가 통과한다.
10. 위험 test를 쓴다(`write-test`). 준비는 SQLite 하나와 임시 폴더다. 사람의 `~/.lophn`을 쓰지 않는다.
    - `packages/core/lophn-agent/memory/import_test.ts`: 임시 root에 Home·project·앱 `memory.md`와 `agent-memory/agt_….md`(문단, 목록, 들여쓴 이어진 줄, `(app_…)` id가 든 줄)를 두고 `importMemoryFiles`를 두 번 돌린다.
    - `packages/core/lophn-agent/memory/rewind_test.ts`: 한 session이 add·update·remove를 하고 사람이 그 뒤 항목 하나를 고친 다음 `restoreMemory`.
    - `packages/core/lophn-agent/memory/commands_test.ts`: 부른 쪽 표(Home lophn, project lophn, 사람이 만든 agent, 사람)로 범위 넘기와 8 KiB를 본다. 지우는 `hooks_test.ts`가 지키던 경계다.
    - `packages/core/lophn-agent/memory/objects_test.ts`: `object-graph-run`의 tx 실행에 앱 kind 하나와 `MEMORY_DECLARATIONS`를 넣어 앱을 지우고, 보관 상태에서 `memoryText`가 싣는 글을 본다.
    - `packages/core/agent-workspaces/memory-names_test.ts`는 ref 입력으로 고쳐 남긴다(not_found만 deleted, 읽지 못한 id는 아무것도 없음).
    - `packages/core/agent-workspaces/hooks_test.ts`(memory test 하나뿐인 file)를 지운다. 경계는 `memory/commands_test.ts`가 본다. `packages/core/lophn-agent/session/rewind/rewind_test.ts`의 "agent.memory의 쓰기를 rewind하면 쓰기 전 내용으로 돌아간다"를 지운다(`memory/rewind_test.ts`가 본다). `packages/core/main/daemon/workspace-folders-glue_test.ts`의 memory 폴더 기대(`/data/agent-memory`, Home memory 폴더)를 뺀다.
11. `project-docs/flows/`. 근거: `flows` skill의 표.
    - 이 task가 고친다(등록과 상관없이 check가 본다): `areas/agent-tools.yaml`의 `tool-agent-memory`(title "agent가 자기 memory에 항목을 더하거나 고치거나 지운다", `uses`를 memory route 셋으로, `code`를 `tools/memory/edit.ts`·`tools/bundles/memory.ts`·`memory/commands.ts`로, steps를 6·3대로, outcomes를 `added`·`updated`·`removed`·`forbidden`·`not-found`·`missing-object`·`over-limit`·`bad-input`으로), 같은 file의 file tool 범위 flow(775줄 부근)와 tool 목록 flow(850·856줄 부근)의 `agent.memory`·memory 폴더 문장, `areas/turns.yaml`의 `turn-loop` 조립 step과 outcome `memory-fixed`(표에서 만든 글), `memory-names`를 `memory-names-inline`으로 바꿔 "id 옆에 지금 이름이 붙고, ref 하나가 보관된 항목은 싣지 않는다", `areas/agents.yaml`에 `agent-definition-data-steps` 꼴로 `agent-memory-data-step`(`entries: [system:agent-memory-data-step]`, outcomes `moved`·`failed`), `tests/core-rest.yaml`에서 `hooks_test.ts` 줄을 지우고 `memory-names_test.ts`의 covers를 새 outcome으로, 새 test file 넷을 `areas.yaml`의 `test_groups`가 정하는 group file에 올린다. `rewind_test.ts`의 covers에서 memory 경우가 덮던 것이 있으면 뺀다.
    - 보고의 "등록할 것"에 적는다(route가 등록돼야 entry가 생긴다): `route:memory/list`·`route:memory/add`·`route:memory/update`·`route:memory/remove`의 flow(area는 `node tools/flows.ts entries --unaccounted`로. `memory/list`는 read 하나, 셋은 하나의 flow로 묶어도 된다), `session-rewind-apply` steps에 "restore_all은 그 session이 고친 memory 항목도 같은 tx에서 되돌린다(뒤에 다른 쪽이 고친 항목은 건너뛴다)".

### 정한 것

- 항목이 가리키는 object는 tool 입력 칸이 아니라 글 안의 id에서 뽑아 ref 행으로 둔다: 옮기기와 쓰기가 같은 규칙이고, agent가 지금처럼 이름 옆에 id를 적으면 되며, 이름을 그 자리에 풀려면 글 안에 자리가 있어야 한다.
- 가리키는 kind는 app, project, agent 셋이다: 지금 memory가 이름을 푸는 kind가 이 셋이고, 다른 kind는 이름을 풀 읽기가 없다.
- "그 대상만 가리키는가"는 ref 행으로 센다(이미 지운 대상의 행도 센다): `find`는 ledger의 `Query`만 받아 다른 module의 object가 있는지 묻지 못한다. 대상이 둘 다 지워진 항목은 남아 둘 다 `deleted`로 보이고 agent가 지운다(지금과 같다).
- 이름 규칙: 칸 하나가 조건으로 갈리는 정책 둘을 지면 참조 둘로 나누고 `<module>.<표>.<칸>` 뒤에 갈래를 붙인다(칸 하나가 kind 여럿을 가리키면 kind도 붙인다): 계약의 `on_delete`는 참조마다 하나인데 정책이 "그 대상만 가리키나"로 갈린다. 그래서 `lophn-agent.memory_entry_refs.object.<kind>.only`·`.shared`, `lophn-agent.memory_entries.owner.<kind>`다.
- 항목 id 접두사는 `mem`이다: 다른 id와 겹치지 않는 세 글자.
- 사람의 쓰기는 rewind 이력을 남기지 않는다: rewind는 session의 쓰기만 되돌린다(지금도 사람이 연 편집기의 저장은 되돌리지 않는다).
- rewind 미리 보기에 memory 항목 줄을 따로 더하지 않는다: 미리 보기는 `preview.ts`가 만들고 이 task의 소유가 아니다. 되돌리기는 tx 안이라 준비·설치가 없고, 뒤에 고친 항목은 건너뛰어 덮지 않는다. 지금은 `memory.md`가 file 줄로 보였으므로 보이는 것은 줄어든다(보고의 "알려진 미완 동작").
- 옮길 때 8 KiB를 넘는 file도 다 넣는다: 사람의 글을 잃지 않는다. 한도는 그 뒤 쓰기에만 걸린다.
- 앱 agent의 SDK 지침은 고친다(9): `guide.md`와 `migrate-sdk/SKILL.md`가 memory를 file `memory.md`로 적어 이 task 뒤 사실이 아니다. "memory에 적고 먼저 본다"는 습관과 `agent.memory` 이름만 적은 줄(`migrate-sdk/SKILL.md` 146·159줄 부근, `write-skill/SKILL.md`)은 그대로 둔다.

## 끝남

- `npm run check`가 통과한다.
- 위험 test:
  - "data step 뒤 옛 memory file 셋의 비지 않은 모든 줄이 같은 범위의 항목 하나에 바뀌지 않은 글로 들어 있고, 싣는 글이 그 줄들과 id마다의 지금 이름을 싣으며, file은 없어지고, step을 다시 돌려도 항목이 겹치지 않는다"(`memory/import_test.ts`)
  - "session을 rewind하면 그 session이 더한 항목은 없어지고 고친 항목은 쓰기 전 글로, 지운 항목은 같은 id로 돌아오며, 그 뒤 사람이 고친 항목은 그대로다"(`memory/rewind_test.ts`)
  - "agent는 자기 범위의 항목만 더하고 고치고 지운다: 사람이 만든 agent는 global·workspace memory와 다른 agent의 항목에, project lophn은 global과 다른 workspace의 항목에 닿지 못하고(forbidden), 범위 합이 8 KiB를 넘는 쓰기는 거절되며 항목은 그대로다"(`memory/commands_test.ts`)
  - "앱을 지우면 그 앱만 가리키는 항목과 그 앱 workspace의 항목은 같이 지워지고 다른 것도 가리키는 항목은 남아 그 앱을 deleted로 싣으며, 앱을 보관하면 그 앱만 가리키는 항목은 싣지 않는다"(`memory/objects_test.ts`)
- 남지 않음: `grep -rn "memoryFileOf\|readMemoryTexts\|workspaceMemoryFile\|agentMemoryFile\|WORKSPACE_MEMORY_FILE\|memoryFolderOf\|memoryFile?(" packages tools tests`가 `packages/shell/main/editor/memory.ts`(`agent-memory-screen`의 file) 밖에서 0줄이다. `grep -rn "current names of the ids in memory" packages tests`가 0줄이다. `grep -rn "old_string" packages/core/lophn-agent/tools/memory packages/core/lophn-agent/tools/bundles/memory.ts tests`가 0줄이다. `grep -rn "memory\.md" packages/sdk/agent/guide.md packages/core/agent-workspaces/prompts packages/core/agent-workspaces/skills/migrate-sdk/SKILL.md packages/core/agent-workspaces/skills/update/SKILL.md`가 0줄이다. `grep -rn '"1\.22\.0"\|agent/1\.22\.0' packages/core/apps/packages/template tests/support packages/sdk/agent/package.json`가 0줄이다(시작할 때 본 판이 달랐으면 그 판으로).
- `node tools/check-sdk-notes.ts`가 통과한다.

## 보고

`.claude/skills/orchestrate/brief-template.md`의 "보고" 꼴을 따른다.

- 바꾼 file
- 통과한 check
- 등록할 것: 위 "등록할 것" 줄에 더해 `packages/protocol/base/ids.ts`의 `mem` 접두사(`MemoryEntry`), `packages/core/main/agent-tools.ts`의 `createMemoryTools()`(인자 없음), `MEMORY_DECLARATIONS`의 등록, 11의 "보고의 등록할 것"에 적은 flows 줄
- 안 쓰게 된 export
- 정한 것: 위 "정한 것" 밖에서 정한 것
- 넘길 줄: 소유 밖에서 최소로 맞춘 곳
- 계약 바꾸기 요청
- **무겁게 짠 것**: `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: `object-kinds-agent` 전까지 `agent.delete`는 그 agent 범위의 항목만 지우고, 다른 범위에서 그 agent만 가리키는 항목은 남는다. `agent-memory-screen` 전까지 Agents 탭의 memory 칸과 [Memory]는 옛 file을 가리킨다. rewind 미리 보기에 memory 항목이 보이지 않는다. 그 밖에 생긴 것
