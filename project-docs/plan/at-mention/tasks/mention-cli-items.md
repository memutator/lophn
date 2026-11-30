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
  - `packages/core/harness-gui/fixtures/{claude,codex,opencode}/record.ts`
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

(살 단계에서 채운다)

## 끝남

(살 단계에서 채운다)

## 보고

- 바꾼 file
- 통과한 check
- 등록할 것: lead가 고칠 목록 file(`protocol/*/mod.ts`, core 조립 목록, gallery `pages/index.ts`, `package.json`)
- 안 쓰게 된 export(남이 쓰던 것은 지우지 않는다)
- 정한 것: 문서에 답이 없어 worker가 정한 것(adapter마다 연 kind와 근거가 된 녹화·type)
- 넘길 줄: 남의 file을 최소로 맞춘 곳
- 계약 바꾸기 요청: 고정된 계약을 바꿔야 하면 고치지 말고 여기 적는다
- **무겁게 짠 것**: 가장 단순한 구현(AGENTS.md "속도")보다 무겁게 짠 곳마다 `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: 지금 안 되는 동작과 고치려면 필요한 것. 없으면 "없음". 기대되는 것: 녹화가 없어 닫아 둔 항목과 돌릴 장면
