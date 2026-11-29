# plugin-harness-registry-messages

GUI adapter 계약(`HarnessGuiAdapter`, `HarnessGuiRun`)을 process를 건너는 메시지(`harness.*`)로 다시 적고, 내장 다섯(claude, codex, opencode, omp, antigravity)을 그 메시지 위에 세운다. 메시지의 두 끝은 core 안의 함수 둘이다: harness 쪽 `serveHarness(adapter)`(adapter 객체를 메시지로 몬다)와 core 쪽 `harnessClient(endpoint)`(메시지를 `HarnessGuiAdapter`로 보인다). 내장은 process 없이 둘을 곧바로 잇고(loopback), `plugin-harness-load`는 같은 `serveHarness`를 plugin backend process에서 돌린다. 계정(`harness_account`)은 띄우는 env로, a2ui의 surface·widget 조각은 ACP 갱신과 입력으로 계약에 든다.

- 단위: plugin-harness (wave 4)
- 선행: plugin-harness-registry. 소유는 겹치지 않지만 core 쪽 끝이 그 task가 고친 `packages/core/harness-gui/index.ts`(`adapterOf`)에 기대고, 그 file의 `adapter.start` 호출에 `env` 한 칸을 넘길 줄로 더한다.
- 소유(이 task만 고친다):
  - `packages/protocol/plugins/harness.ts`
  - `packages/protocol/plugins/declaration.ts`(`harness` 기여의 `gui` 주석과 backend 규칙만)
  - `packages/protocol/plugins/declaration_test.ts`
  - `packages/protocol/acp/gui-session.ts`
  - `packages/core/harness-gui/{adapter.ts,claude.ts,codex.ts,opencode.ts,omp.ts}`
  - `packages/core/harness-gui/messages/`(새 폴더)
- 읽을 것:
  - 계약: `packages/protocol/plugins/backend.ts`(두 방향 union이 `harness.ts`의 목록을 펼친다, `PluginBackends.ask`가 `call`이 있는 메시지를 묻는다), `packages/protocol/acp/{input.ts,state.ts,items.ts}`(`acpInputSchema`, `acpUpdateSchema`, message 항목의 `surfaces`·`widgets`)
  - 제품 결정: `project-docs/products/roadmap/plugin.md`의 모양 5("계약이 process를 건넌다", "내장은 같은 메시지 계약을 core 안에서 쓴다", "계약이 밖에 내놓는 약속이 된다"), 모양 8, 정한 것 7, "다른 roadmap과 맞닿는 곳" 4(surface와 widget 조각)·6(계정)
  - architecture: `project-docs/architecture/harness-gui.md`("모델"의 handoff 둘, "경계와 계약"의 adapter 계약, "ACP"), `acp.md`("ledger 밖의 ACP: harness GUI"), `extension.md`
  - boundary·module: `project-docs/boundary-catalog.yaml`의 `harness-host-interface`, `acp`; `project-docs/module-catalog.yaml`의 `packages/core/harness-gui`
  - 본보기(코드): `packages/core/harness-gui/adapter.ts`(지금 계약과 toggle 흐름 주석), `packages/core/harness-gui/index.ts`(계약을 부르는 쪽: `start`, `stop`, `tuiCommand`, `sessionId`, `running`, `carry`, `exitTui`, `sessions`, `rewindPreview`), `packages/core/harness-gui/received.ts`, `packages/core/plugins/backends.ts`(`ask`의 call 맞추기), `packages/core/harness-gui/a2ui-blocks.ts`(a2ui가 adapter에 둔 조각)
  - skill: `.claude/skills/harness-gui/SKILL.md`
- 계약:
  - 쓰는 것: `packages/protocol/plugins/backend.ts`의 union, ACP schema.
  - 내놓는 것: 아래 메시지 목록(`harness.ts`), `HarnessGuiAdapter`·`HarnessGuiRun`·`HarnessGuiCarry` type의 자리가 `packages/protocol/acp/gui-session.ts`로 옮겨진 것, `packages/core/harness-gui/messages/`의 `serveHarness`, `harnessClient`, `loopback`, `HarnessEndpoint`.

## 메시지

`run`은 core가 `start`마다 짓는 id, `terminal`은 terminal_ref다. `call`이 있는 core → harness 메시지는 `harness.result {call, result}`로 답한다. 실패는 `result: {ok: false, error: {code, message}}`(공통 오류 code 일곱)다.

core → harness(`HARNESS_CORE_TO_BACKEND`):

| type | 칸 | 답 |
|---|---|---|
| `harness.catalog` | `call, harness, cwd: string \| null, env` | `{ok, value: HarnessCatalogResult}` |
| `harness.cancel` | `call` | 없음(그 catalog를 멈춘다) |
| `harness.start` | `call, run, harness, terminal: TerminalInfo \| null, cwd, resume?, fork_from?, args?, carry?, launch?, member?, env` | `{ok}` |
| `harness.input` | `run, input: AcpInput` | 없음 |
| `harness.closed` | `run` | 없음(창이 handle을 닫았다) |
| `harness.stop` | `call, run` | `{ok}`(process가 끝났다) |
| `harness.sessions` | `call, run` | `{ok, value: AcpCliSession[]}` |
| `harness.rewind_preview` | `call, run, message` | `{ok, value: AcpRewindPreview}` |
| `harness.exit_tui` | `call, harness, terminal: TerminalInfo` | `{ok}` |
| `harness.terminal` | `terminal, state, session_id` | 없음(탭 상태가 바뀌었다) |
| `harness.foreground_exit` | `terminal` | 없음 |
| `harness.image_written` | `call, path: string \| null` | 없음(`harness.write_image`의 답) |

`TerminalInfo = {id, cwd, harness, env, state, session_id}`. `env`(start·catalog)는 core가 그 실행에 얹는 env다: 탭의 hook env 위에 요청 env(계정 폴더 env, 팀원 자격 file, session 표지)를 덮은 것. harness 쪽은 CLI를 띄울 때 자기 process env 위에 이것을 얹는다.

harness → core(`HARNESS_BACKEND_TO_CORE`):

| type | 칸 | 뜻 |
|---|---|---|
| `harness.register` | `harness, handoff, catalog_scope, capabilities: {sessions, rewind_preview}` | 이 harness의 adapter가 섰다 |
| `harness.result` | `call, result` | core가 물은 것의 답 |
| `harness.publish` | `run, update: AcpUpdate` | handle에 낸다 |
| `harness.commit` | `run, updates: AcpUpdate[]` | 한꺼번에 접는다 |
| `harness.close` | `run` | adapter가 handle을 닫는다 |
| `harness.run` | `run, session_id, tui_command, running: {turn, tasks}, carry: HarnessGuiCarry \| null` | run의 지금 값(바뀔 때마다) |
| `harness.terminal_type` | `terminal, text` | 탭에 친다 |
| `harness.terminal_signal` | `terminal, signal: "SIGINT" \| "SIGTERM"` | |
| `harness.write_image` | `call, terminal, name, data` (base64) | 탭 임시 폴더에 그림을 쓴다 |

## 정한 것

- 메시지의 두 끝을 core의 함수 둘로 두고 내장도 그 둘을 거친다(`harnessClient(loopback(serveHarness(claudeAdapter)))`): roadmap 모양 5 "내장은 같은 메시지 계약을 core 안에서 쓴다"를 그대로 하고, plugin backend는 같은 `serveHarness`를 쓰므로 계약을 두 번 구현하지 않는다. loopback은 메시지 객체를 그대로 넘기고 schema 검사를 하지 않는다: 긴 session의 replay(`commit`)를 매번 검사하면 느리고, 검사는 plugin process의 경계(`backendToCoreMessageSchema`)에서 한다.
- core가 동기로 읽는 run 값(`sessionId()`, `tuiCommand()`, `running()`, `carry()`)은 harness 쪽이 `harness.run`으로 밀어 두고 client가 마지막 값을 답한다. `serveHarness`는 `start`가 끝난 뒤와 `publish`·`commit` 뒤마다 getter를 불러 바뀐 것만 보낸다: process를 건너 동기로 묻는 길이 없다.
- CLI를 띄우는 것은 harness 쪽이다(`serveHarness`의 `spawn` 인자). core가 stdio를 메시지로 대신 나르지 않는다: 모든 byte가 hop을 한 번 더 타고, plugin backend는 이미 승인한 자식 process다. 내장 loopback의 spawn은 지금의 core spawner다.
- `harness.start`의 `env`에 팀원 자격 file 경로(`LOPHN_AGENT_CREDENTIAL_FILE`)와 탭 hook env(`LPN_TERMINAL_HOOK`)가 든다: CLI가 그것으로 lophn을 부르고 hook을 보낸다. plugin backend env에서 `LOPHN_*`를 빼는 규칙(`BACKEND_DROPPED_ENV`)은 core 자신의 env를 주지 않는 것이고, 이 값은 그 run의 CLI에 주려고 건네는 것이라 다르다.
- clock과 id는 harness 쪽 것을 쓴다(ACP 항목 id). core 쪽 id는 `run`과 `call`뿐이다.
- 계정은 env로만 든다: `harness_account`를 메시지 칸으로 두지 않는다. plugin harness는 계정 env가 없다(맞닿는 곳 6).
- a2ui 조각은 따로 메시지를 두지 않는다: surface와 widget은 `AcpUpdate`의 message 항목(`surfaces`, `widgets`)이고 `post_surface`·`send.ui_action`은 `AcpInput`이다. `a2ui-blocks.ts`의 블록 해석은 harness 쪽(adapter와 ACP helper)이 한다.
- `AcpTerminal.writeImage`는 harness → core 물음(`harness.write_image` / `harness.image_written`)이다: 지난 대화의 그림을 탭 폴더에 다시 써야 하고 그 폴더는 core의 것이다(`harness-gui.md` 저장 모양).
- 묻는 것의 기한(client가 건다): `start` 120초, `catalog` 30초, `stop` 8초(지금 `STOP_WAIT_MS`), `exit_tui` 5초(`EXIT_WAIT_MS`), `sessions`·`rewind_preview` 10초, `write_image` 10초. 넘기면 `unavailable`이다. index.ts의 `within`은 그대로 둔다(겹쳐도 짧은 쪽이 이긴다).
- `HarnessGuiAdapter.start`의 입력에 `env`(탭 hook env 위에 요청 env를 덮은 것)를 더한다. 지금은 `index.ts`가 그 env를 `spawn` closure 안에 숨겨 넘겨서 process 밖의 harness가 받을 길이 없다. 내장 adapter는 지금처럼 `spawn`을 쓰고 `env`를 읽지 않아도 된다.
- `HarnessGuiAdapter`·`HarnessGuiRun`·`HarnessGuiCarry` type은 `packages/protocol/acp/gui-session.ts`로 옮긴다: plugin이 채우는 밖의 계약이고(계약 판, 모양 8) 그 file에 이미 `AcpSessionHandle`·`AcpTerminal`·`CliSpawn`이 있다. `packages/core/harness-gui/adapter.ts`는 다시 내보내고 `HARNESS_GUI_ADAPTERS`만 둔다.
- 선언 규칙: `harness` 기여의 `gui`가 `{adapter: true}`이거나 `{acp: {dialect: true}}`이면 `backend`가 있어야 한다(`checkDeclaration`의 `needs backend`와 같은 issue): 그 adapter나 방언은 backend process의 code다. `{acp: {dialect: false}}`는 backend 없이 선다(core가 표준 ACP로 띄운다, `plugin-harness-load`).
- 계약 판(`PLUGIN_CONTRACT_VERSION`)은 1.0.0 그대로다: 이 계획이 아직 land되지 않아 낸 판이 없다. 첫 메모는 `plugin-authoring`이 쓴다.

## 할 일

선행 확인: `packages/protocol/plugins/harness.ts`가 빈 목록이다. a2ui의 `a2ui-harness-blocks`가 main에 있다(adapter 다섯이 `a2ui-blocks.ts`를 부른다).

1. `packages/protocol/plugins/harness.ts`에 "메시지"의 두 목록을 zod(`z.strictObject`, `type: z.literal("harness.<동작>")`)로 채운다. `AcpUpdate`·`AcpInput`은 `acpUpdateSchema`·`acpInputSchema`, catalog는 `harness-catalog.ts`의 꼴, `HarnessGuiCarry`·`HarnessLaunchConfig`·`AcpCliSession`·`AcpRewindPreview`는 이 file에 zod로 적고 `gui-session.ts`의 type과 `satisfies` 꼴로 묶어 갈리면 tsc가 실패하게 한다(본보기 `declaration.ts`의 `AssertHarnessTerminal`). `HARNESS_ASK_MS`(정한 것의 기한)를 내보낸다. 근거 계약 "backend process", 모양 5.
2. `packages/protocol/acp/gui-session.ts`: 정한 것대로 type 셋을 옮기고 `start` 입력에 `env?: Readonly<Record<string, string>>`을 더한다. 넘길 줄 `packages/core/harness-gui/index.ts`: `adapter.start`에 `env: {...terminal?.env, ...request.env}`(지금 `spawnFor`가 얹는 것과 같은 값). `AcpTerminal.harness`·`AcpTabRequest.harness`·`AcpOpenTab.harness`는 `GuiHarness`(넓어진 id) 그대로다.
3. `packages/protocol/plugins/declaration.ts`의 `checkDeclaration`에 정한 것의 선언 규칙, `declaration_test.ts`에 그 표 줄 둘(`adapter: true`에 backend 없음, `acp.dialect: true`에 backend 없음).
4. `packages/core/harness-gui/messages/`(근거 `harness-gui.md` "adapter 계약", 정한 것 1·2·3·8·9):
   - `endpoint.ts`: `HarnessEndpoint = {send(message), ask(message, deadlineMs): Promise<Result<unknown>>, on(listener): () => void}`(core 쪽), `HarnessPeer = {send(message), on(listener)}`(harness 쪽). `loopback(): {core: HarnessEndpoint, harness: HarnessPeer}`은 같은 process에서 두 끝을 잇는다(`call` 맞추기 포함, 메시지 객체를 그대로).
   - `serve.ts`: `serveHarness(harness: HarnessId, adapter: HarnessGuiAdapter, peer: HarnessPeer, deps: {spawn: CliSpawn, clock, ids})`. `harness.register`를 보내고 core 메시지를 adapter 호출로 옮긴다. run마다 handle 대리(`publish`·`commit`·`close`는 메시지로, `onInput`·`onClose`는 `harness.input`·`harness.closed`에서), 탭 대리(`state()`·`sessionId()`는 `harness.terminal`의 마지막 값, `type`·`signal`·`writeImage`는 메시지, `onForegroundExit`는 `harness.foreground_exit`)를 짓는다. spawn은 `{...start.env, ...options.env}`를 얹는다. 정한 것 2의 `harness.run` 밀기.
   - `client.ts`: `harnessClient(endpoint, info: {handoff, catalog_scope, capabilities}): HarnessGuiAdapter & {dispose(error: {code, message}): void}`. `dispose`는 열린 run마다 그 오류로 끝난 turn(`turn_ended`, `outcome: "failed"`)을 handle에 내고 run 표를 비운다(handle은 닫지 않는다, index.ts의 `fail`과 같은 꼴). `plugin-harness-load`가 backend가 멈출 때 부른다. `start`는 `run` id를 짓고 handle의 `onInput`·`onClose`와 탭의 상태 바뀜을 메시지로 보내고, 답이 `ok`면 `HarnessGuiRun`(값은 `harness.run`의 마지막 것, `sessions`·`rewindPreview`는 capability가 있을 때만)을 돌려준다. `harness.publish`·`commit`·`close`·`terminal_type`·`terminal_signal`·`write_image`를 그 run의 handle과 탭에 잇는다. 모르는 `run`·`terminal`의 메시지는 버린다. 탭 상태를 밀 길: client는 `start`·`exitTui`가 받은 `AcpTerminal`의 `state()`·`sessionId()`를 보내고 `onForegroundExit`를 구독해 `harness.foreground_exit`를 보낸다. 탭의 상태 바뀜 알림이 `AcpTerminal`에 없으면 `type`·`signal` 뒤와 `onForegroundExit` 때 다시 읽어 보낸다(새 구독 칸을 만들지 않는다).
   - `builtin.ts`: `builtinGuiAdapter(harness, adapter, deps)`: `loopback` + `serveHarness` + `harnessClient`.
5. `packages/core/harness-gui/adapter.ts`: `HARNESS_GUI_ADAPTERS`의 값을 `builtinGuiAdapter(...)`로 바꾼다. 이름과 key는 그대로다(`plugin-harness-registry`의 등록이 이 값을 읽는다). spawn·clock·ids는 adapter 표를 만들 때가 아니라 run마다 오므로 `serveHarness`의 deps는 `harness.start`가 올 때 core 쪽 spawner를 쓰게 한다: loopback이 `start` 호출의 `spawn`·`clock`·`ids`를 harness 쪽에 그대로 건네는 꼴로 짓는다(메시지 밖의 값이지만 같은 process라 넘길 수 있다; plugin 쪽은 자기 것을 쓴다).
6. adapter 다섯: `handoff: GUI_HANDOFF.<이름>`을 글자(`"restart"`·`"shared"`)로 바꾼다. 그 밖은 type import만 맞춘다. adapter 안 동작은 바꾸지 않는다. `antigravity.ts`는 `plugin-harness-load`가 다시 짜는 file이라 그 한 줄만 넘길 줄로 고친다.
7. 위험 test 하나(`write-test`: 실행 경로를 바꾼 task는 입력부터 실행기까지 한 번 잇는다, `brief-template.md`). subprocess를 띄우지 않는다.
   - `packages/core/harness-gui/messages/messages_test.ts`: 가짜 adapter(`start`가 handle에 갱신 하나를 내고 `onInput`의 `send`에 답을 publish한다, `sessionId`·`tuiCommand`·`running`이 바뀐다)를 `builtinGuiAdapter`로 감싸 부른다. `start` → 입력 `send` → handle에 같은 갱신이 닿고, run의 `sessionId()`·`tuiCommand()`·`running()`이 adapter의 지금 값이며, `stop()`이 adapter의 `stop` 끝을 기다리고, 창이 handle을 닫으면 adapter의 `onClose`가 불린다. 모르는 `run`의 `harness.publish`는 어느 handle에도 닿지 않는다.
   - adapter 다섯의 녹화 test(`claude_test.ts` 등)는 adapter를 직접 부르므로 그대로 통과해야 한다.
8. `project-docs/flows/`(`flows` skill): 새 entry는 없다. `areas/harness.yaml`의 `harness-gui-open`·`harness-gui-toggle`·`harness-gui-input`·`harness-background-turn`에 "core는 adapter를 메시지 계약(`harness.*`)으로 부르고 내장도 process 없이 같은 계약을 쓴다" step과 `code`에 `packages/core/harness-gui/messages/`. `tests/core-rest.yaml`에 `messages_test.ts`와 `covers`(`harness-gui-input`의 실제로 본 outcome). `node tools/flows.ts check`.

## 끝남

- `npm run check`가 통과한다.
- 위험 test: "내장 adapter를 메시지 계약으로 감싸도 시작·입력·멈춤·닫힘이 handle과 adapter 사이에 그대로 닿고, run의 session id·TUI 명령·도는 일을 core가 동기로 읽으며, 모르는 run의 메시지는 어느 handle에도 닿지 않는다."
- 남지 않음: `grep -rn "GUI_HANDOFF" packages/core`가 0줄이다. `grep -rn "export type HarnessGuiAdapter\|export type HarnessGuiRun" packages`가 `packages/protocol/acp/gui-session.ts`에서만 나온다.

## 보고

`.claude/skills/orchestrate/brief-template.md`의 "보고" 꼴을 따른다.

- 등록할 것: `packages/protocol/acp/mod.ts`의 새 내보내기, `project-docs/flows/`.
- 안 쓰게 된 export: `GUI_HANDOFF`가 core에서 끊긴 것(창·폰은 screens가 끊는다).
- 넘길 줄: `packages/core/harness-gui/index.ts`의 `env` 한 칸, `antigravity.ts`의 `handoff` 한 줄.
- 계약 바꾸기 요청: `backend.ts`의 union이 `harness.ts` 목록을 펼치지 못하는 꼴이면(discriminatedUnion의 key 겹침 등).
- **무겁게 짠 것**, **알려진 미완 동작**: 적어도 실제 CLI로 GUI를 열어 보지 못한 것과 사람이 CLI마다 해 볼 것(`harness-gui` skill "확인": 다섯 harness에서 `<harness> --gui`, toggle, 입력, 멈춤, 지난 session, rewind 미리보기).
