# agent-memory-screen

Agents 탭의 memory 칸을 글 상자에서 항목 목록(항목마다 고치고 지운다)으로 바꾸고, 옛 memory file을 가리키던 남은 길(shell main의 [Memory] 열기와 IPC, cascade·update 인계 글의 `memory.md`)을 항목에 맞춘다. 사람과 agent가 명령으로 항목을 읽는 `lophn memory list`를 더한다(roadmap 모양 5 "Agents 탭과 명령으로 본다").

- 단위: agent-memory (wave 2)
- 선행: agent-memory-entries. 항목 schema와 route 위에 선다.
- 소유(이 task만 고친다):
  - `packages/shell/renderer/workspace/agents/{agents-tab.tsx,agents-page.tsx,source.ts,views.ts,core-source.ts,core-source_test.ts,core-extensions.ts,fake-source.ts,fake-data.ts}`
  - `packages/shell/renderer/workspace/agents/{memory-entries.tsx,memory-entries.module.css}` (새 file. 항목 목록 component)
  - `packages/shell/renderer/workspace/agents/editor/{tab-works.tsx,agent-editor.tsx,editor-model.ts}`
  - `packages/shell/main/editor/{memory.ts,ipc.ts}`, `packages/shell/main/desktop/wiring/editor.ts`, `packages/shell/ipc/memory.ts`, `packages/shell/preload/memory-api.ts` (`memory.ts` 셋은 지운다)
  - `packages/design/i18n/catalog/agents.ts` (여러 task가 key만 더하는 file. 이 task는 memory key를 고치고 지운다)
  - `tools/wireframes/pages/screens/agent-settings.tsx`, `tools/wireframes/pages/screens/agent-setup/agent-setup-pages.tsx` (memory를 그리는 page의 description. wireframe은 renderer component를 fake source로 그린다)
  - `packages/core/main/daemon/wiring/{cascade.ts,updates.ts}` (인계 글의 `memory.md` 두 줄), `packages/core/main/daemon/wiring/apps-delete_test.ts` (그 글을 단정하는 한 줄)
  - `packages/cli/commands/memory.ts` (새 file. 읽기 명령 하나, 본보기 `packages/cli/commands/skill.ts`의 `skill.list`)
  - `project-docs/flows/areas/{ipc.yaml,projects.yaml}`, `project-docs/flows/journeys/setup.yaml` (지운 IPC channel의 줄과 그 journey. orchestrate의 예외: 자기 task가 지운 것의 줄)
- 읽을 것:
  - architecture: `project-docs/architecture/agent-definition.md` "memory"(결정 53·57: Agents 탭 memory 칸, agent editor의 memory 칸, Home의 global memory 안내), `ui-kit.md`, `settings.md`
  - 제품 결정: `project-docs/products/roadmap/object-graph.md` 모양 5 "사람이 보고 고친다"(항목마다 고치고 지운다), "잃는 것"(보는 길은 Agents 탭과 명령이다)
  - 본보기(화면): `ui-design` skill("화면 모양을 고친다 = renderer component를 고친다", 모든 화면의 규칙), 지금 칸 `packages/shell/renderer/workspace/agents/editor/instructions-editor.tsx`(크기 표시와 [Edit]의 꼴)
  - boundary·module: `boundary-catalog.yaml`의 `shell`, `design`, `module-catalog.yaml`의 `packages/shell/renderer`, `packages/shell/main`
- 계약:
  - 쓰는 것: `agent-memory-entries`의 `packages/protocol/lophn-agent/memory.ts`: `memoryScopeSchema`(`{kind:"global"}` | `{kind:"workspace", workspace:{kind:"project"|"app", id}}` | `{kind:"agent", agent}`), `memoryEntrySchema`(`id` `mem_…`, `scope`, `text`, `written_at`, `session`, `refs`), read `memoryList`(input `{scope}`, output `{entries, bytes, limit}`, actors `user`·`machine`), command `memoryAdd`(`{scope, text}`)·`memoryUpdate`(`{entry, text}`)·`memoryRemove`(`{entry}`)(output `{entry, bytes, limit}`, 사람은 `scope`를 준다). route 상수 이름은 `agent-memory-entries`가 낸 것을 쓴다.
  - 내놓는 것: 없다(화면과 명령).
- 등록할 것(lead가 고친다): `packages/shell/preload/shell.ts`(25줄 import와 175-176줄 `exposeInMainWorld("lophnMemory", …)`를 지운다), `packages/cli/commands/mod.ts`(`MEMORY_COMMANDS` import와 `COMMANDS` 줄), `project-docs/flows/areas/cli.yaml`의 `- {entry: "cli:memory.list", flow: <route:memory/list의 flow>}`(flow id는 `agent-memory-entries` merge 때 lead가 만든 것), 계획 끝의 `agent-definition.md` 결정 57 고치기.

## 할 일

지금 모양(조사 2026-11-29): workspace memory 칸은 `agents-tab.tsx:292-310`의 `<Section name="memory">`가 `InstructionsEditor`(글 상자와 [Edit], `MEMORY_MAX_BYTES` 대비 크기)로 그리고 `agents-page.tsx:310-314`가 `source.readMemory/writeMemory({kind:"workspace", workspace})`를 꽂는다. agent memory 칸은 `editor/tab-works.tsx:131-168`의 `<Group name="memory">`이고 `editor/agent-editor.tsx:729-741`이 `memoryPort`를 만든다. 읽기와 쓰기는 `core-source.ts`의 `readMemoryFile`(545-550)·`readMemory`/`writeMemory`(937-941)가 shell main IPC `shell:memory-open`(`packages/shell/ipc/memory.ts`)으로 file 자리를 받아 shell의 file API로 읽고 쓴다. shell main의 `editor/memory.ts`는 core 함수를 쓰지 않고 `<root>/home/memory.md`·`projects/<ws>/memory.md`·`apps/<ws>/memory.md`·`agent-memory/<agt>.md`를 글자로 안다. `agent-memory-entries`가 merge되면 그 file은 없다(항목은 ledger에 있다). 근거: roadmap 모양 5, `agent-definition.md` 결정 57.

1. renderer source를 항목으로 바꾼다. 근거: 계약 "쓰는 것", `agent-definition.md` 결정 53(범위 셋은 누가 읽나).
   - `views.ts`: `MemoryTarget`은 그대로 두고(workspace의 `"home"`은 global) `MemoryList = { entries: readonly MemoryEntryView[]; bytes: number; limit: number }`, `MemoryEntryView = { id; text; writtenAt; session: string | null }`를 더한다.
   - `source.ts`: `AgentsOverview.memory`(122-123)를 `MemoryList`로, `AgentDetail.memory`(213-215)를 `MemoryList | null`로. `readMemory`/`writeMemory`(422-429)를 지우고 `listMemory(target): Promise<ReadResult<MemoryList>>`, `addMemory(target, text)`, `updateMemory(target, entry, text)`, `removeMemory(target, entry)`(셋 다 `Promise<ReadResult<MemoryList>>`: 쓴 뒤 다시 읽은 목록)를 더한다.
   - `core-source.ts`: `memory` dep(109-110, 176)와 `readMemoryFile`을 지우고, `link.read`로 `memoryList`, `link.command`로 셋을 부른다. `scopeOf(target)`: workspace `"home"`이면 `{kind:"global"}`, `prj_`이면 `{kind:"workspace", workspace:{kind:"project", id}}`, `app_`이면 앱, agent면 `{kind:"agent", agent}`. overview(617)와 agent detail(448-450. lophn은 지금처럼 null, 743의 새 agent도 null)은 `listMemory`로 채운다. 읽기 실패는 지금처럼 빈 목록이다.
   - `core-extensions.ts`: `windowMemory`(573)·`memoryOpenOf`(579)와 `MemoryApi`·`MemoryOpen` import를 지운다. `PathOpener`·`readInstructions`·`writeInstructions`는 지침이 쓰므로 둔다.
   - `fake-source.ts`·`fake-data.ts`: `layerOf(ws).memory`(349-411), `agentMemoryOf`(415), overview(829), detail(760), `readMemory`·`writeMemory`(1188-1211)와 `PROJECT_MEMORY`·`HOME_MEMORY`·`APP_MEMORY`·`AGENT_MEMORY`(fake-data 75-85)를 항목 배열로 바꾼다(`mem_` id 넷 이상, 하나는 글에 `(app_…)` id가 든 것). 네 동작을 메모리 안에서 한다. 호출 기록 type(147)도 맞춘다. wireframe과 `dev:mock`이 이것으로 그린다.
   - `core-source_test.ts`의 memory 줄(155 부근)을 새 source에 맞추거나, 지운 길만 보던 경우면 지운다.
2. 항목 목록 component `memory-entries.tsx`를 새로 만든다. 근거: roadmap "사람이 보고 고친다", `ui-design` 모든 화면의 규칙(행동 단추는 줄 오른쪽 끝, 글자 단추 앞 아이콘, 되돌릴 수 없는 일만 `danger`, 탭 안 알림은 toast, 글은 i18n key).
   - props: `list: MemoryList`, `head`, `empty`, `note`, `onAdd(text)`, `onUpdate(entry, text)`, `onRemove(entry)`(각각 결과 `ReadResult<MemoryList>`), `readOnly?`.
   - 줄마다 항목 글(그대로. 글 안의 id도 보인다)과 쓴 때, 오른쪽 끝 [Edit]·[Delete]. [Edit]은 그 자리에서 글 상자와 [Cancel]·[Save]로 바뀐다. [Delete]는 그 줄에서 한 번 더 묻고(`danger` [Delete]와 [Cancel]) 지운다: 사람이 지운 항목은 rewind가 되살리지 않는다(`agent-memory-entries` 정한 것).
   - 목록 아래 [Add](새 글 상자)와 `bytes`/`limit` 크기(지금 `agents.label.memory-size`·`memory-size-over`). 쓰기가 `invalid_input`(크기, 없는 id)이면 core의 message를 toast로 보이고 글 상자는 그대로 둔다.
   - 글 하나를 고치는 꼴은 `instructions-editor.tsx`의 글 상자를 본뜬다(같은 크기 표시 key를 같이 쓴다).
3. 두 칸을 바꾼다. 근거: `agent-definition.md` 결정 57.
   - `agents-tab.tsx`: `<Section name="memory">`(292-310)의 `InstructionsEditor`를 `MemoryEntries`로. prop `memory: InstructionsPort`(54)를 `memory: MemoryPort`(`list`와 세 쓰기)로. `MEMORY_MAX_BYTES` import(12)는 `list.limit`을 쓰므로 지운다. Home·workspace 안내(`agents.notice.memory-home`·`memory-workspace`)는 그대로 둔다.
   - `agents-page.tsx`(310-314): 새 port를 source의 넷으로 만든다.
   - `editor/tab-works.tsx`(131-168): `InstructionsEditor`를 `MemoryEntries`로. 갈래(harness, lophn, 저장 전 agent, custom)와 안내 key는 그대로다. `memoryPort`(39)와 `MEMORY_MAX_BYTES`(6, 154)를 맞춘다.
   - `editor/agent-editor.tsx`(72-73의 source Pick, 729-741의 `memoryPort`)와 `editor/editor-model.ts`(35, 92의 memory 칸 → works 탭)를 맞춘다. memory는 editor의 [Save]를 기다리지 않고 바로 쓴다(지금 [Edit]의 저장과 같다).
4. i18n `packages/design/i18n/catalog/agents.ts`. 근거: `ui-design` "글은 i18n key", 이 task의 소유 줄.
   - `agents.label.memory-head`(42) "Memory · memory.md of {workspace}" → "Memory of {workspace}".
   - 새 key: `agents.action.memory-add`, `agents.action.memory-edit`, `agents.action.memory-delete`, `agents.confirm.memory-delete`("Delete this note? It cannot be brought back."), `agents.label.memory-written`("{at}"을 쓰는 날짜 꼴은 이웃 key를 따른다).
   - 쓰이지 않게 된 key만 지운다. `memory-size*`·`heading.memory`·`empty.memory`는 지침 editor도 쓰는지 template literal key까지 앞부분으로 grep해 보고 지운다(`ui-design` 3).
5. shell main의 [Memory] 길을 지운다. 근거: file이 없어져 연 자리가 없다(`agent-memory-entries` 8).
   - `packages/shell/main/editor/memory.ts`, `packages/shell/ipc/memory.ts`, `packages/shell/preload/memory-api.ts`를 지운다.
   - `packages/shell/main/editor/ipc.ts`: 36·46·62·80줄 import와 216-225줄 `ipc.handle(MEMORY_OPEN_CHANNEL, …)`, deps의 `memory` 칸을 지운다.
   - `packages/shell/main/desktop/wiring/editor.ts`: `createMemory` import(16), 만들기(115-120), `registerFilesIpc`에 넘기기(125)를 지운다.
   - `packages/shell/preload/shell.ts`의 줄은 등록할 것이다(lead).
6. 인계 글을 항목에 맞춘다. 근거: `agent-memory-entries` 4의 정책(그 대상만 가리키는 항목은 같이 지워지고 다른 것도 가리키는 항목은 `deleted`로 보인다), 6(project·앱 lophn은 global memory에 닿지 못한다).
   - `wiring/cascade.ts` 72-73 `MEMORY_AND_LOPHN_INSTRUCTION`: "Update `memory.md` (in this workspace and Home, if any notes mention this target)" → "Notes that point only to this target are already gone. Fix your memory notes that still mention it (they show it as deleted) with `agent.memory`". 뒤의 생성 skill과 `LOPHN.md` 문장은 그대로다.
   - `wiring/updates.ts` 87-88 `OWNERSHIP_SPLIT_NOTE`: "edit agent-owned files (memory.md and generated skills) directly" → "edit what you own (your memory via `agent.memory`, generated skills) directly". 1091줄 영향 label "Agent definition and memory (@…)"은 그대로다(memory 항목도 agent와 같이 지워진다).
   - `wiring/apps-delete_test.ts:385`의 `item.body.includes("memory.md")`를 `includes("agent.memory")`로.
7. `packages/cli/commands/memory.ts`를 새로 만든다: `memory.list` 하나. 근거: roadmap "보는 길은 Agents 탭과 명령이다", 본보기 `skill.ts:38-70`.
   - `defineCommand({ name: "memory.list", effect: "read", routes: [memoryList], workspaces: WORKSPACE_KINDS, input: z.strictObject({ ...workspaceFlags(), agent: idSchema("agt").optional(), global: z.boolean().optional() }) })`. 범위: `--agent`면 agent, `--project`/`--app`이면 workspace, `--global`이면 global, 아무것도 없으면 `ctx.workspace`(Home이면 global). 둘 이상이면 `invalid_input`.
   - `ctx.core.read(memoryList, { scope })`. `content`는 route 결과 그대로(`arrayKeys: ["entries"]`), `text`는 항목마다 `[mem_…] <글 첫 줄>`과 마지막 줄 `<bytes> of <limit> bytes`.
   - `export const MEMORY_COMMANDS = [list]`. `mod.ts` 등록은 lead다.
8. wireframe. 근거: `ui-design`(gallery는 renderer component를 fake source로 그린다. page id는 바꾸지 않는다).
   - 1의 fake source로 `agents-tab-home`, `agents-tab-app`, `agent-settings-memory-tab`(`agent-setup-pages.tsx:193`의 `AgentMemoryTabPage`, `[data-field=memory]`로 내린다)이 항목 목록으로 그려지는지 본다. `data-field=memory`는 새 component에도 둔다.
   - `agent-settings.tsx`의 description 가운데 memory를 글 상자·8 KiB file로 적은 줄(213 "8 KiB 대비 크기와 함께 보이고 [Edit]으로 그 자리에서 고친다" 등)을 "항목 목록, 항목마다 [Edit]·[Delete], 아래 [Add]와 범위 합의 크기"로 고친다.
9. flows(지운 IPC channel의 줄. `flows` skill "entry를 지움"). 근거: AGENTS.md "IPC channel을 지우면 같은 변경에서 `project-docs/flows/`를 고친다".
   - `areas/ipc.yaml:515`의 `- {entry: "ipc:shell:memory-open", flow: editor-open}`을 지운다.
   - `areas/projects.yaml`의 `editor-open`(1339-1380): `uses`에서 `ipc:shell:memory-open`, `code`에서 `packages/shell/main/editor/memory.ts`, memory 자리를 푸는 step(1357)과 memory target id의 `invalid_input` outcome(1379)을 지운다.
   - `journeys/setup.yaml`의 `edit-workspace-memory`(257-263): step을 `screen: agents-tab-home`에서 memory 항목을 더하고 고치는 것으로(flow는 `agent-memory-entries` merge 때 lead가 만든 `route:memory/add`·`update`의 flow).
   - `areas/agent-tools.yaml:546` 부근에 `memory-open`과 겹치는 쓰기를 말하는 줄이 남았으면 지운다.
   - `node tools/flows.ts check`를 돈다.

정한 것:

1. Home의 Agents 탭 memory 칸은 global 범위다: 지금 Home의 `memory.md`가 global memory이고 `agent-memory-entries`가 그 자리를 `{kind:"global"}`로 옮겼다.
2. 사람이 지우는 항목은 한 번 더 묻는다: 사람의 쓰기는 rewind 이력을 남기지 않아 되살릴 길이 없다(`agent-memory-entries` 정한 것).
3. memory 쓰기는 agent editor의 [Save]를 기다리지 않는다: 항목은 정의 file이 아니라 ledger에 있고 지금도 memory [Edit]은 따로 저장한다.
4. `lophn memory list`는 사람의 명령이다. `memoryList`의 actors가 `user`·`machine`이라 agent가 부르면 `forbidden`이다: agent는 자기 memory를 첫 turn의 Memory 칸에서 이미 본다. skeleton의 "사람과 agent가"와 다르다(보고에 적는다).
5. 항목을 더하고 고치는 명령은 열지 않는다: roadmap은 보는 길만 말하고, 사람은 Agents 탭에서, agent는 `agent.memory`로 쓴다.
6. 위험 test는 없다: 화면과 명령이고, 범위와 크기와 없는 id의 경계는 core의 `memory/commands_test.ts`가 본다(`write-test`).

## 끝남

- `npm run check`가 통과한다. `node tools/flows.ts check`도.
- 위험 test: 없음(정한 것 6).
- 남지 않음:
  - `grep -rn "memory-open\|MEMORY_OPEN_CHANNEL\|lophnMemory\|createMemoryApi\|windowMemory\|memoryOpenOf\|readMemoryFile" packages tools tests --exclude-dir=dist --exclude-dir=node_modules`가 `packages/shell/preload/shell.ts`(등록할 것) 밖에서 0줄이다.
  - `grep -rn "memory\.md" packages/shell packages/core/main/daemon/wiring packages/design/i18n tools/wireframes --exclude-dir=dist`가 0줄이다.
  - `grep -rn "agent-memory/" packages/shell tools/wireframes --exclude-dir=dist`가 0줄이다.
- `npm run wireframes`가 되고, gallery의 `agents-tab-home`, `agents-tab-app`, `agent-settings-memory-tab`이 항목 목록으로 그려진다.

## 보고

`.claude/skills/orchestrate/brief-template.md`의 "보고" 꼴을 따른다.

- 바꾼 file
- 통과한 check(`npm run wireframes`, `node tools/flows.ts check`)
- 등록할 것: 위 "등록할 것" 줄
- 안 쓰게 된 export(`instructions-editor.tsx`가 memory만 쓰던 prop 등)
- 정한 것: 위 "정한 것" 밖에서 정한 것(날짜 꼴, 빈 목록 글)
- 넘길 줄
- 계약 바꾸기 요청: agent도 `lophn memory list`를 써야 하면 `memoryList`의 actors에 `agent`를 더해 달라는 요청(이 task는 바꾸지 않는다)
- **무겁게 짠 것**: `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: 없으면 "없음"

## lead가 더함 (wave 1 독립 review에서)

- shell의 `[Memory]` IPC(`shell/main/editor/memory.ts`)와 handoff 글(`wiring/cascade.ts` ~75, `wiring/updates.ts` ~88)이 아직 `memory.md` file을 말한다. 항목으로 옮긴다.
- 옮겨 온 항목에 지금은 없는 object의 id가 있으면 사람이 그 항목을 고칠 때 거절된다(`update`가 글 안의 id가 있는지 본다). 화면이 그 까닭(어느 id가 없다)을 보인다.
