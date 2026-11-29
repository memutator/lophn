# plugin-hook-points

hook 셋을 단다: session을 열기 앞(`session.opening`: 띄우는 env·인자, lophn agent의 system prompt에 붙일 글), turn을 시작하기 앞(`turn.starting`: 붙일 글을 더하거나 막기), tool을 돌리기 앞(`tool.before`: 막거나 입력을 고치기). 기계가 가진 plugin의 backend에만 묻고, 기한과 `on_error`를 지키며, 더 막을 수만 있고(권한 규칙과 승인은 그대로), 한 일(막음, 고침, 기한 넘김)을 대화와 실패 기록에 남긴다. 사람이 지켜보지 않는 turn(job)에도 선다. harness agent의 tool 앞은 harness의 hook 길이 지금 답을 돌려주지 않아 이 task에서 서지 않는다(roadmap 모양 9의 "닿는 깊이").

- 단위: plugin-hook (wave 3)
- 선행: plugin-body
- 소유(이 task만 고친다):
  - `packages/core/plugins/hooks/`
  - `packages/core/lophn-agent/run-loop/prepare.ts`
  - `packages/core/lophn-agent/run-loop/core-ports.ts`
  - `packages/core/terminal-agents/open.ts`
  - `packages/core/terminal-agents/member.ts`
  - `packages/core/terminal-agents/background.ts`
  - `packages/core/terminal-agents/service.ts`
  - `packages/core/lophn-agent/run-loop/core-ports_test.ts`
  - `packages/core/lophn-agent/run-loop/runtime-access.ts`
  - `packages/core/main/daemon/wiring/terminal-agents.ts`
  - `packages/core/main/daemon/wiring/harness.ts`
  - `packages/protocol/lophn-agent/input-tags.ts`
- 읽을 것:
  - 계약: `packages/protocol/plugins/`의 `hooks.ts`(지점 셋의 입력·출력, `HOOK_LOCKED_ENV`, 기한·`on_error`·`order`의 기본값), `hook` 기여, backend 메시지 `hook`·`hook_result`, 실패 code `timeout`·`result_invalid`·`process_exited`
  - 제품 결정: `project-docs/products/roadmap/plugin.md`의 모양 9 전부, 정한 것 17·20, "다른 roadmap과 맞닿는 곳" 7(hook은 계정 env와 `LOPHN_*`를 고치지 못하고 session의 계정을 고르지 못한다)
  - architecture: `project-docs/architecture/event.md`(hook은 event의 길이 아니라 그 일을 하는 command 안의 호출, 비목표의 hook 줄은 계획이 끝날 때 lead가 고친다), `approval.md`("판정이 걸리는 곳과 통합 판정 엔진": hook이 허락해도 판정 순서는 그대로), `agent-chat.md`(tool call 행은 늘 닫힌다), `run.md`, `terminal-agent.md`("hook 줄": 답이 없는 길), `harness-gui.md`("adapter 계약"의 `start` 입력), `observability.md`(agent loop span)
  - boundary·module: `project-docs/boundary-catalog.yaml`의 `core`, `harness-host-interface`; `project-docs/module-catalog.yaml`의 `packages/core/lophn-agent`, `packages/core/terminal-agents`
  - 본보기(코드): turn 준비 `packages/core/lophn-agent/run-loop/prepare.ts`(`startTurn` 앞), tool 한 번 `packages/core/lophn-agent/run-loop/core-ports.ts`(`attemptTool`: 기록, `ToolCallStarted`, 결정과 시작), harness 띄우기 `packages/core/terminal-agents/open.ts`·`member.ts`·`background.ts`(`harness_account`, `HarnessGuiAdapter.start`의 `args`·`launch`), env 규칙 `packages/core/terminal-agents/spawner.ts`
- 계약:
  - 쓰는 것: `PluginHost.list()`, `PluginBackends.ask(plugin, message, deadline_ms)`, `PluginFailures.record`, `PluginLogs.append`(`plugin-body`).
  - 내놓는 것: `packages/core/plugins/hooks/`의 `runHooks(point, input) → Result<{output, applied: [{plugin, hook, action: "pass" | "deny" | "change"}]}>`(지점마다 순서대로 묻고 고친 값을 다시 검사한다). 막힌 tool은 agent에게 `not_executed`와 "plugin <id>가 막았다: <까닭>"으로 돌아간다. 막힌 turn은 그 까닭으로 닫힌다.

## 정한 것

- 계획에서 정한 것: harness agent의 `tool.before`는 이 판에서 열지 않는다(터미널 hook 길이 답을 못 한다). `session.opening`과 `turn.starting`은 lophn agent와 lophn이 띄우는 harness agent(터미널 없는 background session, lophn이 여는 GUI 탭 팀원) 둘 다에 선다. hook은 기계가 가진 plugin만 걸고 더 막을 수만 있으며 잠긴 env 이름(계정 env 포함)을 고치지 못한다.
- `session.opening`의 결과(막음 포함)는 session마다 한 번 묻고 core 메모리(`packages/core/plugins/hooks/`)에 그 session의 것으로 둔다. 지우지 않는다(session당 작고 core가 다시 뜨면 비며, 다시 뜬 뒤 한 번 더 묻는 것은 받아들인다). 같은 session을 동시에 물으면 하나만 돈다. 그래서 lophn agent의 system prompt에 붙인 글이 turn마다 바뀌지 않는다.
- 사람이 새로 여는 chat 탭(`coding_sessions/open`에 agent도 resume도 없는 것)에는 `session.opening`이 서지 않는다: ledger session이 탭이 GUI로 선 뒤에 생겨 열기 앞에 물을 session이 없고, 사람이 터미널에서 `<harness> gui`를 친 것과 같은 길이다(roadmap 모양 9 "사람이 직접 돌리는 CLI에는 서지 않는다"). 사람이 GUI 탭 composer에 친 글도 lophn queue를 거치지 않아 `turn.starting`이 서지 않는다.
- 막음·고침은 그 plugin의 log에 한 줄(`PluginLogs.append`, source `backend`, level `log`, `hook <hook id> <point>: denied | changed <칸>`), 기한 넘김·틀린 결과·process 없음은 실패 한 줄(place `hook:<point>`)이다. 대화에는 막은 까닭이 보인다(tool 줄의 결과, turn의 `failure_detail`, harness turn의 글 한 줄). roadmap 모양 9 "한 일이 보인다"를 지금 있는 자리로 채운다.
- 막은 turn은 `configuration_unavailable`로 닫고 `failure_detail`에 "plugin <id>가 막았다: <까닭>"을 싣는다: 지금 turn 실패 이유 가운데 "설정이 이 turn을 시작하게 두지 않는다"에 가장 가깝고 새 이유를 더하면 화면·폰·SDK의 이유 목록을 같이 고쳐야 한다.
- 막은 tool call은 요청 행을 남긴 뒤 `not_executed`(code `denied`)로 닫는다: 대화의 tool 줄이 늘 닫히고(`agent-chat.md`) agent는 다른 거절과 같은 꼴로 받는다. 고친 입력은 그 뒤 기록·화면·Gate·실행이 모두 그 입력을 쓴다(사람이 승인하는 것이 실제로 도는 입력이다).
- `turn.starting`의 `append`는 `<lophn-notice kind="plugin">` 하나로 붙인다(본문 첫 줄에 plugin id). notice는 program이 낸 입력의 자리이고 사람의 말이 아니다(roadmap 모양 3 "data로 싣는다"). `system_append`는 lophn은 workspace 종류 지침 끝에, custom은 `custom.system` 끝에 붙인다.
- 터미널 GUI 탭에 붙이는 `args`는 치는 줄에 붙으므로 글자가 `^[A-Za-z0-9._=:/@%+,-]+$`인 것만 붙이고 아닌 것은 그 칸만 버려 `contract`/`result_invalid`를 남긴다: shell 따옴표가 OS마다 달라 고칠 수 없는 줄을 치지 않게 한다(지금 `CLI_SESSION` 검사와 같은 셈이다). background 실행은 `AcpTabRequest.args`로 넘기므로 거르지 않는다.
- `plugins/hook` route가 실패하면(core가 모르는 route, 기동 중) hook이 없는 것과 같이 지나가고 runtime log 한 줄을 남긴다. 판정은 route 안에서 hook마다 `on_error`로 이미 한다.

## 할 일

선행 확인: `plugin-body`가 main에 있다(`PluginHost`, `PluginBackends.ask`, `PluginFailures`, `PluginLogs`, `packages/core/main/daemon/wiring/plugins.ts`).

1. 계약을 본다. lophn agent의 loop(`prepare.ts`, `core-ports.ts`)는 agent runtime 자식 process(`packages/core/main/agent-runtime/`)에서 돌고 core에는 machine 자격의 loopback(`CoreCall`)으로만 닿는다. 그래서 `runHooks`를 직접 부르지 못하고 계약의 route `plugins/hook`으로 묻는다. `packages/protocol/plugins/routes.ts`에 그 route가 아래 꼴로 있는지 본다(다르면 고치지 않고 "계약 바꾸기 요청"):
   - `plugins/hook`(memory, `actors: ["machine"]`, `changes: []`, `errors: ["invalid_input", "forbidden"]`): 입력 `{point: HookPoint, input: HOOK_INPUT[point], tool_input_schema?: JsonObject}`(`tool.before`만, 그 tool의 입력 JSON Schema), 출력 `{output: HOOK_OUTPUT[point], applied: [{plugin, hook, action: "pass" | "deny" | "change"}]}`.
   - 근거: `layers.md` "core 안"(runtime은 core를 route로만 부른다), `packages/core/lophn-agent/run-loop/runtime.ts`의 machine credential 주석.
2. `packages/core/plugins/hooks/run.ts`: `runHooks(deps)(point, input, options?: {toolInput?: z.ZodType})`(계약 "hook", roadmap 모양 9, 정한 것).
   - `PluginHost.list()`에서 `on`인 plugin의 `hook` 기여 가운데 그 `point`인 것을 `order`, plugin id, 선언 순으로 줄 세운다.
   - 하나씩 `PluginBackends.ask(plugin, {type: "hook", call, hook, point, input: 지금 입력, deadline_ms: timeout_ms}, timeout_ms)`로 묻는다. 답은 `HOOK_OUTPUT[point]`로 칸마다 검사하고 틀린 칸만 버린다(`contract`/`result_invalid`).
   - 실패: `reason: "timeout"`은 `contract`/`timeout`, `not_running`·`exited`는 `plugin`/`process_exited`. 둘 다 그 hook의 `on_error`대로 한다: `pass`는 건너뛰고 `deny`는 "plugin <id>가 답하지 않았다"로 막는다. (lead가 더함) `ask`는 hook handler가 던지면 기한을 기다리지 않고 `unavailable`(`details.reason: "handler_threw"`)로 바로 끝나고, 그 실패는 `PluginBackends`가 이미 `plugin`/`handler_threw`로 한 번 남겼다. 이 갈래는 다시 기록하지 않고 `on_error`대로만 한다.
   - `deny`가 오면 거기서 멈추고 `output.deny = "plugin <id>가 막았다: <까닭>"`이다. 뒤 hook은 묻지 않는다.
   - 고침: `session.opening`은 `env`에서 `isLockedEnv` 이름을 그 칸만 버리고(`contract`/`result_invalid`) 남은 이름을 합치며, `args`는 뒤에 붙이고, `system_append`는 이어 붙인다. 다음 hook은 고친 `args`·`env_keys`를 받는다. `turn.starting`의 `append`는 이어 붙인다. `tool.before`의 `input`은 `options.toolInput`로 검사해 맞을 때만 바꾸고 다음 hook은 바뀐 입력을 받는다. 이어 붙인 글이 `HOOK_TEXT_MAX_BYTES`를 넘으면 넘게 한 hook의 글을 버리고 `result_invalid`다.
   - 정한 것의 log 한 줄과 실패 한 줄(place `hook:<point>`)을 남긴다. `applied`를 돌려준다.
3. `packages/core/plugins/hooks/mod.ts`: port `PluginHooks = {sessionOpening(input), turnStarting(input), toolBefore(input, toolInput?)}`. `sessionOpening`은 정한 것의 session마다 한 번(진행 중인 Promise를 같이 쓴다). 그리고 `plugins/hook` handler: actor `machine`이고 principal이 agent runtime의 것(`AGENT_RUNTIME_PRINCIPAL`)이 아니면 `forbidden`. 입력을 검사하고 `tool_input_schema`는 `z.fromJSONSchema`로 읽는다(읽지 못하면 `invalid_input`). 근거 계약 "hook", `approval.md`(hook이 허락해도 판정은 그대로).
4. `packages/core/lophn-agent/run-loop/prepare.ts`(근거 roadmap 모양 9 "lophn agent는 세 지점이 다 선다", `run.md`):
   - `prepare()`에서 agent를 풀고 harness runtime을 거른 뒤, `material()` 앞에서 `plugins/hook`을 `session.opening`(`{session, runtime: agent.runtime, harness: null, agent: session.agent, workspace: session.workspace, cwd: null, args: [], env_keys: []}`)으로 묻는다. 그다음 `turn.starting`(`{session, turn, runtime, sender: {kind: start.input.from.kind}, text: blocksText(start.input.body)}`)을 묻는다. turn id는 그 앞에서 한 번 짓고 `closeUnstarted`가 같은 id를 쓰게 고친다.
   - 어느 쪽이든 `deny`면 `closeUnstarted(start, {reason: "configuration_unavailable", why: "plugin_denied", detail: deny})`로 닫는다. 지금 `failure_detail`은 `credential_unusable`에만 실리므로 `plugin_denied`에도 실리게 한다(500자).
   - `system_append`와 `append`를 `loopFor()`에 넘겨 `build()`가 정한 것대로 붙인다: `system_append`는 `workspace_kind_prompt`(custom은 `custom.system`) 끝, `append`는 `notices` 끝에 `kind: "plugin"` notice.
   - `<lophn-notice kind="plugin">`에는 `packages/protocol/lophn-agent/input-tags.ts`의 `NOTICE_KINDS`에 `"plugin"` 한 줄을 더한다.
5. `packages/core/lophn-agent/run-loop/core-ports.ts`의 `attemptTool`(근거 roadmap 모양 9 "tool 앞: 막거나 입력을 고친다", `agent-chat.md` tool call 행은 늘 닫힌다, `approval.md` 판정 순서):
   - id를 지은 뒤, `record()` 앞에서 정의가 있는 tool만 `plugins/hook`을 `tool.before`(`{session, turn, tool_call: id, tool: definition.name, input: call.input}`, `tool_input_schema: inputJsonSchema(definition)`)로 묻는다.
   - 고친 `input`은 그 뒤 `record`, `toolCallDisplay`, `executeToolCall`이 모두 쓴다. Gate는 `executeToolCall` 안에서 그대로 돈다(hook이 허락해도 판정 순서는 바뀌지 않는다).
   - `deny`면 요청 행을 쓰고 `ToolCallStarted`를 낸 뒤 handler와 Gate를 거치지 않고 `finishToolCall`(`outcome: {kind: "not_executed", code: "denied"}`, summary는 deny 글)로 닫고 `ToolCallEnded`(`denied`)를 낸다. agent에게는 `not_executed`·`denied`와 그 글이 간다.
   - route는 machine `CoreCall`로 부른다. 고친 입력을 `call.input` 대신 쓰는 곳은 retry가 다시 부를 때도 같은 hook을 다시 묻는 자리다(read retry는 `attemptTool`을 다시 부른다).
   - `packages/core/lophn-agent/run-loop/runtime-access.ts`의 `RUNTIME_MACHINE_ROUTES`에 `plugins/hook`을 더한다(runtime의 machine credential scope가 이 목록이다).
6. `packages/core/terminal-agents/background.ts`(근거 roadmap 모양 9 "열기 앞과 turn 앞은 lophn이 띄우고 보내는 일이라 선다", 다른 roadmap과 맞닿는 곳 7):
   - `BackgroundMembersDeps`에 `hooks?(): PluginHooks | null`을 더한다.
   - runner를 새로 띄울 때 `handlers.gui()` 앞에서 `sessionOpening`(`runtime: info.harness`, `harness: guiHarness`, `agent: info.agent`, workspace, `cwd`, `args: []`, `env_keys`: lophn이 넣을 env의 이름)을 묻는다. `deny`면 `failBeforeSend(..., "failed", deny)`. 아니면 hook `env`를 lophn이 넣는 env 아래에 깐다(`{...extraEnv, ...hookEnv, [AGENT_CREDENTIAL_FILE_ENV], [SESSION_ENV_NAME]}`: lophn이 넣는 이름이 늘 이긴다) 그리고 `args`를 `AcpTabRequest.args`로 넘긴다.
   - turn마다 `members.start` 뒤 `turnStarting`(`turn: ledgerTurn`, `sender: {kind: input.from}`, `text: input.prompt`)을 묻는다. `deny`면 `failBeforeSend(..., "failed", deny)`, `append`는 보내는 글 끝에 정한 것의 notice로 붙인다.
   - workspace가 `BackgroundSessionInfo`에 없으면 그 칸을 더하고 채우는 쪽(`packages/core/main/daemon/wiring/harness.ts`의 `background()`)을 같이 고친다.
7. `packages/core/terminal-agents/member.ts`(GUI 탭 팀원):
   - `MemberInput`에 보낸 쪽 `from: string`(queue 입력의 `from.kind`)을 더한다. 채우는 쪽(`packages/core/main/daemon/wiring/harness.ts`의 `next()`)을 같이 고친다.
   - `createGuiMembers` deps에 `hooks?()`를 더한다. `openFor(session)`에서 `deps.openTerminal` 앞에 `sessionOpening`을 묻고 `deny`면 탭을 열지 않고 `members.failQueued(session)`과 log 한 줄. 아니면 `env`·`args`를 `openTerminal` 입력에 싣는다.
   - `deliver()`에서 `members.start` 뒤 `turnStarting`을 묻는다. `deny`면 그 ledger turn에 deny 글을 남기고(`members.record`) `members.finish(turn, "failed")`로 닫고 `member.ready`를 비운다(background의 `failBeforeSend`와 같은 꼴). `append`는 `send`의 글 끝에 붙인다.
8. `packages/core/terminal-agents/open.ts`:
   - `CodingOpenDeps.open` 입력에 `env?: Readonly<Record<string, string>>`, `member()` 입력에 `env?`·`args?`를 더한다. `args`는 정한 것의 글자 규칙을 지난 것만 `guiCommand`가 만든 줄 뒤에 붙인다.
   - `send()`에서 agent 프로필(`member`)이나 `resume`으로 session을 아는 때만 `deps.open` 앞에서 `sessionOpening`을 묻는다(정한 것). `deny`면 그 글로 `forbidden`을 돌려준다(`coding_sessions/open`(`packages/protocol/coding-agent/relay.ts`, 이 계획에서는 `plugin-harness-registry`의 폴더)의 `errors`에 `forbidden`이 없으면 넘길 줄로 더한다).
   - `CodingOpenDeps`에 `hooks?()`를 더한다.
9. 잇는 줄:
   - 넘길 줄 `packages/core/main/daemon/wiring/plugins.ts`(`plugin-body`의 것): `PluginHooks`를 만들어 `ctx.provide("pluginHooks", ...)`, `plugins/hook` handler를 memory 표에 더한다. 같은 wave의 `plugin-events`도 이 file에 한 줄을 넘기므로 merge 때 lead가 맞춘다.
   - 넘길 줄 `packages/protocol/coding-agent/relay.ts`: 할 일 8의 `forbidden`(필요할 때만).
   - `packages/core/terminal-agents/service.ts`: `createGuiMembers`·`createBackgroundMembers`에 `hooks`를 넘긴다. `packages/core/main/daemon/wiring/terminal-agents.ts`: `hooks: () => ctx.peek.pluginHooks ?? null`을 `createTerminalAgents`와 `createCodingOpen`에 넘기고, `open()`이 받은 `env`를 `ctx.terminals.open`의 env에 계정 env 아래로 깐다(`{...env, ...launch.envOf(...)}`: 계정 env가 이긴다).
   - `packages/core/main/daemon/wiring/harness.ts`: `MemberInput.from`, `BackgroundSessionInfo`의 workspace.
10. 위험 test(`write-test`: 권한 경계와 실행 경로. subprocess를 띄우지 않는다: `PluginBackends`는 가짜, loop는 가짜 `CoreCall`).
    - `packages/core/plugins/hooks/run_test.ts`: 준비 한 번에 표로 본다. 기한을 넘긴 hook·죽은 hook은 `on_error: pass`면 건너뛰어 막지 않고 `deny`면 막는다. 먼저 막은 hook 뒤의 hook은 묻지 않는다. `session.opening`이 돌려준 `LOPHN_X`, `LPN_X`, `ELECTRON_RUN_AS_NODE`, `NODE_CHANNEL_FD`, `CLAUDE_CONFIG_DIR`, `CODEX_HOME`은 결과 env에 없고 다른 이름은 있다. tool 입력 schema에 맞지 않는 고침은 버려진다.
    - `packages/core/lophn-agent/run-loop/core-ports_test.ts`에 하나를 더한다(입력부터 실행기까지 한 번 잇는다, `brief-template.md`): 가짜 `CoreCall`이 `plugins/hook`에 `deny`를 주면 handler가 돌지 않고 `finishToolCall`이 `not_executed`·`denied`로 불리며, 입력을 고쳐 주면 handler와 `gate.check`가 고친 입력을 받는다(hook 뒤에도 Gate가 묻는다).
    - harness 쪽(`background.ts`, `member.ts`)의 끼움은 test를 더하지 않는다: 판정은 `runHooks`가 보고, 거기는 받은 결과를 잇기만 한다.
11. `project-docs/flows/`를 고친다(`flows` skill: 기존 동작에 실패 갈래가 생겼다).
    - `areas/plugins.yaml`: `plugin-hook-ask` flow(actor system, entries `route:plugins/hook`; outcome `passed`, `denied`, `changed`, `forbidden`; risk `permission`; `crosses_process: true`; docs `products/roadmap/plugin.md`). route가 계약에 들어왔으면 `ignore`에서 뺀다.
    - `areas/turns.yaml`: `tool-call-batch`에 outcome `plugin-denied`(observe `ledger:tool_calls`, `event:ToolCallEnded`, `response`)를 더하고 step에 "실행 앞에 plugin hook을 묻는다"를 넣는다. `turn-start`(또는 turn을 시작하지 않고 닫는 flow)에 `plugin-denied` outcome(`ledger:turns`, `event:TurnEnded`).
    - `areas/harness.yaml`: `harness-background-turn`과 `gui-member-call`에 `plugin-denied` outcome, `harness-member-open`·`coding-session-open`에 열기 앞 hook step과 막힘 outcome.
    - `tests/core-rest.yaml`에 `run_test.ts`(`plugin-hook-ask:denied`, `plugin-hook-ask:passed`, `plugin-hook-ask:changed`), `tests/lophn-agent.yaml`의 `core-ports_test.ts` 줄 `covers`에 `tool-call-batch:plugin-denied`.
    - `node tools/flows.ts check`.

## 끝남

- `npm run check`가 통과한다.
- 위험 test: "기한을 넘기거나 죽은 hook은 `on_error: deny`를 고른 것만 막고 나머지는 turn과 tool을 그대로 보내며, 먼저 막은 hook 뒤의 hook은 묻지 않는다."
- 위험 test: "hook은 잠긴 env 이름(`LOPHN_*`, `LPN_*`, `ELECTRON_*`, `NODE_CHANNEL_FD`, `CLAUDE_CONFIG_DIR`, `CODEX_HOME`)을 고치지 못하고, tool 입력 schema에 맞지 않는 고침은 버려진다."
- 위험 test: "plugin hook이 막은 tool call은 handler가 돌지 않고 `not_executed`·`denied`로 닫히며, 고친 입력도 Gate를 그대로 거친다(hook은 승인을 풀지 못한다)."
- `node tools/flows.ts check`가 통과한다.
- 남지 않음: 없음.

## 보고

`.claude/skills/orchestrate/brief-template.md`의 "보고" 꼴을 따른다.

- 바꾼 file
- 통과한 check
- 등록할 것: `packages/core/main/daemon/wiring/context.ts`(Late key `pluginHooks`), `packages/core/main/daemon/wiring/plugins.ts`에 hook runner와 `plugins/hook` handler를 끼우는 줄(`plugin-body`의 file이라 넘길 줄로 적는다), `project-docs/flows/`(실패 갈래가 생기는 동작).
- 안 쓰게 된 export
- 정한 것: 위 "정한 것" 밖에 worker가 정한 것
- 넘길 줄: `wiring/plugins.ts`, (필요했으면) `relay.ts`에 바꾼 줄
- 계약 바꾸기 요청: `plugins/hook`의 꼴이 할 일 1과 다르면
- **무겁게 짠 것**: `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: 적어도 이것을 적는다. harness agent의 `tool.before`는 서지 않는다(roadmap 모양 9 "닿는 깊이": harness가 hook으로 막기를 받아 줄 때 연다). 사람이 새로 연 chat 탭과 사람이 GUI composer에 친 글에는 hook이 서지 않는다. `session.opening` 결과는 core가 다시 뜨면 다시 묻는다.
