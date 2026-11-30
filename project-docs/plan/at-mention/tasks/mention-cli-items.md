# mention-cli-items

`@` menu에 그 CLI만 아는 항목이 선다: Claude의 agent와 MCP resource, Codex의 skill과 app, OpenCode의 agent(정한 것 1, 모양 2). adapter가 후보에 답하고, 고른 항목을 그 CLI의 뜻 그대로 보내고, 다시 연 대화에서 되찾을 수 있는 만큼 되찾는다. plugin으로 붙인 harness는 계약의 `harness.mention_items`로 같은 물음에 답한다.

- 단위: mention (wave 3)
- 선행: `mention-adapters`, `mention-file-search`. adapter file과 `mentions` wiring을 앞 task가 만들었다.
- 소유(이 task만 고친다):
  - `packages/core/harness-gui/{claude,codex,opencode}.ts`
  - `packages/core/harness-gui/{claude,codex,opencode}_test.ts`
  - `packages/core/harness-gui/{mentions,mentions_test}.ts`
  - `packages/core/harness-gui/index.ts`
  - `packages/core/harness-gui/messages/{client,serve,endpoint,builtin,messages_test}.ts`
  - `packages/core/harness-gui/fixtures/{claude,codex,opencode}/record.ts` (branch `chore/mention-recorder-scenarios`의 `at_mention_agent` 장면을 가져온다. 여기서 쓰지 않는다)
  - `packages/core/harness-gui/fixtures/claude/at_mention_agent.jsonl` (새 file)
  - `packages/core/harness-gui/fixtures/opencode/at_mention_agent.jsonl` (새 file)
  - `packages/core/harness-gui/fixtures/codex/at_mention_agent.jsonl` (새 file. Codex skill·app 장면이 녹화되었을 때만)
  - `packages/core/plugins/harness/{bridge,host,bridge_test}.ts`
  - `packages/core/terminal-agents/{gui,coding-sessions,service}.ts`
  - `packages/core/main/daemon/wiring/{mentions,mentions_test}.ts`
- 읽을 것:
  - 계획: `project-docs/plan/at-mention/README.md`("뼈대를 쓰며 정한 것"의 adapter: 녹화나 공개 type으로 확인한 것만)
  - roadmap: `project-docs/products/roadmap/at-mention.md` 정한 것 1·5·14, 모양 2("그 CLI의 항목"), 모양 5, "지금 코드"의 "어느 adapter도 CLI의 후보 검색을 부르지 않는다"
  - architecture: `project-docs/architecture/harness-gui.md`("adapter는 등록에서 찾고 메시지로 닿는다", "adapter 계약", 지키는 것 8·24), `project-docs/architecture/plugin.md`("harness 붙이기"의 메시지 계약, "실패와 log")
  - skill: `.claude/skills/harness-gui/SKILL.md`
  - 계약 정본: `project-docs/plan/at-mention/tasks/mention-contract.md`의 "내놓는 것"(harness 물음, capability `mention_items`, 언급의 `cli` source)
  - 본보기(code): `rewindPreview`가 지나는 길 전부(`packages/core/terminal-agents/coding-sessions.ts` → `gui.ts` → `packages/core/harness-gui/index.ts` → run → `messages/client.ts`·`serve.ts`·`endpoint.ts`·`builtin.ts`, plugin 쪽 `packages/core/plugins/harness/bridge.ts`·`host.ts`), `fixtures/claude/record.ts`의 `at_mention`(`supportedAgents`, `mcpServerStatus`), `fixtures/codex/record.ts`의 `mcpServerStatus/list`, `opencode.ts`의 `api.agents()`
  - boundary·module: `project-docs/boundary-catalog.yaml`의 `coding-agent-harness-api`, `harness-host-interface`, `plugin-contract`
- 계약:
  - 쓰는 것: `HarnessGuiRun.mentionItems`·`HarnessGuiAdapter.capabilities.mentionItems`·`AcpTabHandlers.mentionItems`(`acp/gui-session.ts`), `harness.mention_items`·`HARNESS_ASK_MS.mention_items`·`harness.register.capabilities.mention_items`(`plugins/harness.ts`), `MentionCandidate`(`acp/mentions.ts`), capability `mention_items`, 언급의 `source: "cli"`(`kind` agent|resource|skill|app, `id`는 낸 adapter만 읽는다), `harness-gui/mentions.ts`의 공용 함수(wave 2)
  - 내놓는 것: `mentions/search {session, source: "cli"}`가 그 탭 run의 답을 낸다(run이 없거나 못 주면 `{candidates: []}`, 기한 넘김은 빈 답). 항목을 답하는 adapter는 ACP `session.capabilities.mention_items: true`를 낸다.

`rewind_preview`와 같은 길로 `mentionItems`를 core의 wiring에서 run까지 잇는다(내장은 loopback의 두 끝, plugin harness는 backend의 `harness.mention_items`와 bridge의 답 검사). adapter마다: Claude는 SDK의 `supportedAgents()`와 MCP resource(`mcpServerStatus()`·공개 method), Codex는 app-server의 skill·app 목록, OpenCode는 server의 agent 목록을 친 글로 걸러 20개까지 답한다. 고른 항목은 그 CLI의 뜻으로 보낸다(Claude의 `@agent-<이름>` 같은 글 속 꼴, Codex의 skill·app item, OpenCode의 agent part): 공용 함수에 `cli` 언급 갈래를 더한다. 다시 열기는 transcript에 그 꼴이 남는 만큼 범위로 되찾는다. 녹화나 그 CLI의 공개 type으로 확인한 항목만 연다(README). 확인하지 못한 꼴은 그 adapter의 capability를 끄거나 그 kind를 빼고 "알려진 미완 동작"에 적으며, 필요한 녹화 장면은 recorder에 더해 사람이 돌리게 한다(실제 provider 호출은 하지 않는다). omp와 agy는 항목이 없어 capability를 내지 않는다. 위험 test 후보: plugin harness의 `harness.mention_items` 답이 꼴이 틀리거나 기한을 넘기면 core는 빈 답과 실패 한 줄(`contract`)로 끝나고 그 탭의 대화는 그대로다(bridge test), 녹화로 확인한 adapter의 답과 보내는 꼴(녹화 재생).

## 할 일

1. **연 kind를 정한다.** 시작할 때 README "녹화로 확인한 것"을 다시 읽는다. 아래 표는 2026-11-30 기준이고, README에 그 뒤 녹화가 더해졌으면 그것을 따른다. 근거: README "CLI 항목도 녹화나 공개 type으로 확인한 항목만".

   | adapter | kind | 후보 | 보내는 꼴 | 근거 | 지금 |
   |---|---|---|---|---|---|
   | claude | agent | `q.supportedAgents()`의 `{name, description, model?}`(project `.claude/agents/` 포함) | 글 `@agent-<name>` | 후보는 녹화(`at_mention`), 보내는 꼴은 `at_mention_agent` 녹화가 확인한다 | README에 그 결과가 없으면 닫는다 |
   | claude | resource | 없음: SDK 공개 type에 resource 목록 method가 없다(`node_modules/@anthropic-ai/claude-agent-sdk/sdk.d.ts`의 `McpServerStatus`는 `tools`만, `readMcpResource`는 읽기) | | | 닫는다 |
   | codex | skill | adapter가 이미 읽는 `skills/list`(`codex.ts`의 `skills` Map) | 글 `$<name>` + `{type: "skill", name, path}` item | adapter가 `$name` 명령에서 이미 보내는 꼴(`codex.ts`의 `begin(id, [{type: "skill", …}])`), Codex TUI `codex-rs/tui/src/app_backtrack.rs`의 `use $skill …` | 연다 |
   | codex | app | `app/list`(`AppsListParams`, `AppInfo {id, name, description, isAccessible, …}`, `codex-rs/app-server-protocol/schema/typescript/v2/`) | 글 `$<slug>` + `{type: "mention", name: <앱 이름>, path: "app://<id>"}` | 공개 type과 TUI(`app_backtrack.rs`의 `$google-calendar` + `app://google_calendar`) | 연다. 칩 `name`은 글에 서는 slug, `detail`은 앱 이름 |
   | opencode | agent | `api.agents()`(`opencode.ts`가 이미 부른다) | 글 `@<name>` + `agents: [{name, mention: {start, end, text: "@<name>"}}]` | 공개 type `open-code-cli/packages/schema/src/prompt-input.ts`의 `Prompt.agents`와 `prompt.ts`의 `AgentAttachment`(저장소 `/home/pyosechang/projects/harness-lab/open-code/`), `files[].mention`은 녹화로 확인 | 연다. 다시 열기는 `at_mention_agent` 녹화가 `GET …/message`의 `agents[].mention`을 확인했을 때만 |
   | omp, antigravity | 없음 | | | | capability를 내지 않는다 |

   후보의 `id`는 그 adapter만 읽는 값이다(예: `agent:<name>`, `skill:<path>`, `app:<id>`). 걸러 내기는 `name`에 친 글의 앞부분 → 조각 순, 20개까지다. 근거: roadmap 정한 것 1·14, 모양 2, 위 일 문단.
2. **agent 장면과 결과를 가져온다.** Claude와 OpenCode의 `at_mention_agent` 장면은 planner가 branch `chore/mention-recorder-scenarios`에 쓰고 사람의 허락 아래 돌린다. 그 branch에서 장면이 든 commit을 cherry-pick하고(`git log main..chore/mention-recorder-scenarios`로 찾는다. `at_mention`의 `6bc0cc74a`는 `mention-adapters`가 이미 가져왔다), 결과는 README "녹화로 확인한 것"에서 읽는다. 녹화 원본이 남아 있으면 test가 읽을 줄만 추려 `fixtures/{claude,opencode}/at_mention_agent.jsonl`에 싣는다(email, system prompt, model·credential id를 싣지 않는다). README에 agent 결과가 아직 없으면 Claude의 agent 항목과 OpenCode agent의 다시 열기는 닫아 두고 "알려진 미완 동작"에 적는다. 이 task에서는 장면을 쓰지 않고 recorder도 돌리지 않는다. 근거: planner 결정, AGENTS.md "실제 model provider 호출은 묻는다".
3. **core에서 run까지 잇기** (`rewindPreview`가 지나는 길 그대로):
   - `packages/core/terminal-agents/coding-sessions.ts`: `mentionItems(session, query, limit)` → 그 report가 없으면 `gone()`(`not_found`), 있으면 `ok({ candidates: await gui.mentionItems(terminalOf(session), query, limit) })`.
   - `packages/core/terminal-agents/gui.ts`: type과 구현에 `mentionItems(terminalRef, query, limit)` = `(await handlerOf(terminalRef)?.mentionItems?.(terminalRef, query, limit)) ?? []`. `service.ts`는 `coding`을 그대로 내므로 고칠 것이 없으면 둔다.
   - `packages/core/harness-gui/index.ts`: `AcpTabHandlers.mentionItems` = 그 탭 run의 `mentionItems?.(query, limit)`이고 run이 없거나 던지면 `[]`.
   - `packages/core/harness-gui/messages/endpoint.ts`: `HarnessAsk`에 `"harness.mention_items"`. `messages/client.ts`: `harness.register`의 `capabilities.mention_items`가 true면 adapter의 `capabilities.mentionItems: true`와 run의 `mentionItems`(`{type: "harness.mention_items", run, query, limit}`를 `HARNESS_ASK_MS.mention_items`로 묻고, 실패하면 `[]`, 답의 `value.items`). `messages/serve.ts`: `case "harness.mention_items"`가 `state.run?.mentionItems?.(query, limit)`로 `harness.result {ok: true, value: {items}}`를 내고, register의 `capabilities`에 `mention_items: adapter.capabilities?.mentionItems === true`. `messages/builtin.ts`도 같은 칸.
   - `packages/core/plugins/harness/host.ts`: `harness.mention_items`를 `harness.sessions`·`harness.rewind_preview`와 같이 그 run의 harness에 보낸다. `packages/core/plugins/harness/bridge.ts`: 답 schema 고르기에 `harness.mention_items` → `z.strictObject({ items: z.array(mentionCandidateSchema).max(MENTION_SEARCH_LIMIT_MAX) })`(틀리면 지금의 `refuse(… "result_invalid")`와 `unavailable`).
   - `packages/core/main/daemon/wiring/mentions.ts`: `source: "cli"`의 빈 자리를 채운다: harness 탭 session이면 `ctx.terminalAgents.coding.mentionItems(session, query, limit)`, lophn session이면 `{candidates: []}`(`workspace` 입력은 schema가 `file`만 받는다). 실패(기한 넘김 포함)는 `{candidates: []}`로 바꾸고 `not_found`만 그대로 낸다.
   근거: `harness-gui.md` 지키는 것 8("adapter와는 `harness.*` 메시지로만 닿는다"), `plugin.md` "harness 붙이기"·"실패와 log", 계약 정본의 harness 물음.
4. **adapter의 답과 capability** (`claude.ts`, `codex.ts`, `opencode.ts`): 1에서 연 kind가 있는 adapter만 `HarnessGuiAdapter.capabilities.mentionItems: true`와 ACP session meta의 `capabilities.mention_items: true`를 내고 run에 `mentionItems(query, limit)`를 둔다. 목록은 이미 읽는 값(Codex `skills`, OpenCode `api.agents()`)을 다시 쓰고 새로 읽는 것(Claude `supportedAgents()`, Codex `app/list`)은 session이 설 때 한 번 읽어 둔다. 근거: 계약 정본 "항목을 답하는 adapter는 `mention_items: true`", `harness-gui.md` 지키는 것 24(CLI 요청 기한).
5. **보내고 되찾기** (`packages/core/harness-gui/mentions.ts`): wave 2의 `MentionForm`에 `cli` 언급 갈래를 더한다: kind마다 범위 앞에 끼울 sigil(Claude agent `@agent-`, Codex skill·app `$`, OpenCode agent `@`)과 같이 보낼 item(Codex `skill`·`mention`, OpenCode `agents[]`, 범위는 보낸 글의 string index). 다시 열기: Codex `contentOf`의 `skill` item은 글의 `$<name>` 자리를 범위로, `mention`의 `path`가 `app://`면 `app` 칩 범위로 되찾는다(지금은 모든 `mention`을 `file://` link로 만든다. `plugin://`도 file로 만들지 않고 글로 둔다). OpenCode는 `agents[].mention`이 오면 `files`와 같은 규칙. Claude agent는 그 kind를 열었을 때만 글의 `@agent-<name>` 가운데 `supportedAgents()`에 있는 이름. 근거: roadmap 모양 5 다시 열기, 정한 것 14 "그 CLI의 `@agent`는 그 CLI의 뜻 그대로 보낸다".
6. **flows**: `project-docs/flows/areas/sessions.yaml`의 `route:mentions/search` flow에 `cli` 갈래 steps(harness 탭 run에 묻는다, 답이 없거나 틀리면 빈 답)와 `code`(`packages/core/terminal-agents/coding-sessions.ts`, `packages/core/harness-gui/index.ts`)를 더한다. `project-docs/flows/areas/harness.yaml`에서 `rewind_preview`를 묻는 flow를 본떠 `harness.mention_items`가 지나는 줄을 적을 flow가 있으면 steps를 더한다. 새 test file이 없으면 tests yaml은 그대로다. `node tools/flows.ts check`. 근거: `.claude/skills/flows/SKILL.md`.
7. 바꾼 곳의 test(`ELECTRON_RUN_AS_NODE=1 node_modules/electron/dist/electron --test packages/core/harness-gui/mentions_test.ts packages/core/harness-gui/messages/messages_test.ts packages/core/harness-gui/{claude,codex,opencode}_test.ts packages/core/plugins/harness/bridge_test.ts packages/core/main/daemon/wiring/mentions_test.ts`) 뒤 `npm run check`.

## 끝남

- `npm run check`가 통과한다. `node tools/flows.ts check`가 통과한다.
- 위험 test: 새 test 없이 wave 2의 표(`packages/core/harness-gui/mentions_test.ts`의 "file 언급을 각 CLI의 꼴로 보내고 … 범위 밖 글은 한 byte도 바뀌지 않는다")에 연 kind마다 줄을 더한다: Codex skill(`$name` + `skill` item), Codex app(`$slug` + `app://` `mention`이 다시 열 때 file link가 되지 않는다), OpenCode agent(`@name` + `agents[].mention`의 자리), 열었으면 Claude agent. 같은 위험(보낸 사람 글이 CLI에 틀리게 가거나 다시 연 글이 바뀜)이라 같은 표에서 본다.
- 두지 않는 test: plugin harness의 `harness.mention_items` 답이 틀리거나 늦을 때(위 일 문단의 후보 하나)는 쓰지 않는다. 결과가 빈 menu 한 줄이라 data·권한 위험이 아니고, 답 검사는 zod schema와 bridge의 기존 `refuse` 길이다(`write-test` "schema가 이미 보장하는 것").
- 남지 않음: Codex `contentOf`가 경로를 보지 않고 `mention`을 `file://` link로 만드는 줄이 없다: `grep -n 'uri: `file://${one.path}`' packages/core/harness-gui/codex.ts`가 `app://`·`plugin://`를 거른 갈래 안의 줄만 가리킨다.

## 보고

- 바꾼 file
- 통과한 check
- 등록할 것: 없음(`mentions/search`의 등록은 `mention-file-search`가 냈고 새 route·wiring이 없다)
- 안 쓰게 된 export(남이 쓰던 것은 지우지 않는다)
- 정한 것: 문서에 답이 없어 worker가 정한 것(adapter마다 연 kind와 근거가 된 녹화·type)
- 넘길 줄: 남의 file을 최소로 맞춘 곳
- 계약 바꾸기 요청: 고정된 계약을 바꿔야 하면 고치지 말고 여기 적는다
- **무겁게 짠 것**: 가장 단순한 구현(AGENTS.md "속도")보다 무겁게 짠 곳마다 `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: 지금 안 되는 동작과 고치려면 필요한 것. 없으면 "없음". 기대되는 것: 녹화가 없어 닫아 둔 항목과 돌릴 장면(README에 `at_mention_agent` 결과가 없으면 Claude agent와 OpenCode agent의 다시 열기, Claude MCP resource는 공개 목록 method가 없어 닫음)
