# plugin-harness-load

기계가 가진 plugin이 harness adapter 메시지 계약(`harness.*`)을 채우는 길을 단다. 길은 셋이다: backend가 adapter를 직접 채운다(`host.harness.register`), backend가 ACP helper에 방언만 준다(`host.harness.acp`), 표준 ACP를 말하는 harness는 선언만으로 core가 같은 helper로 띄운다(`gui: {acp: {dialect: false}}`). 붙은 harness는 내장과 같은 자리(`<harness> --gui`, 새 agent의 runtime 목록)에 선다. 같이 이슈 `plugin-backend-import-after-hash`를 고친다: backend 자식과 core가 띄우는 plugin 명령은 승인한 hash의 사본에서 돈다. 확인은 둘이다(roadmap 정한 것 28): 내장 antigravity를 같은 ACP helper 위로 옮기기, 녹화로 답하는 가짜 ACP harness plugin 폴더를 등록에 세워 GUI run을 돌려 보기(process 없이).

- 단위: plugin-harness (wave 5)
- 선행: plugin-harness-registry, plugin-harness-registry-messages, plugin-body
- 소유(이 task만 고친다):
  - `packages/core/plugins/{backends.ts,backends_test.ts,backend-host.ts,backend-launch.ts,lifecycle.ts,fs.ts,copies.ts,copies_test.ts}`
  - `packages/core/plugins/harness/`(새 폴더)
  - `packages/core/main/daemon/wiring/plugins.ts`
  - `packages/core/harness-gui/acp-client/`
  - `packages/core/harness-gui/{antigravity.ts,antigravity_test.ts}`
  - `packages/protocol/plugins/backend.ts`(`PluginBackendHost.harness` type만)
  - `packages/protocol/acp/dialect.ts`(새 file)
  - `packages/core/terminals/host/shell-integration.ts`
  - `tests/support/plugins/`
- 읽을 것:
  - 계약: `packages/protocol/plugins/harness.ts`(메시지, `HARNESS_ASK_MS`), `packages/protocol/acp/gui-session.ts`(`HarnessGuiAdapter`), `packages/protocol/plugins/declaration.ts`의 `harness` 기여(`gui: {acp: {command, dialect}} | {adapter: true} | null`, `runtime`)와 backend 규칙, 실패 place `harness:<id>`
  - 이슈: `project-docs/issues/plugin-backend-import-after-hash.yaml`(fix의 추천안으로 정했다)
  - 제품 결정: `project-docs/products/roadmap/plugin.md`의 모양 2(backend는 따로 도는 process), 모양 5 전부, 모양 7("갈래는 잡은 자리가 정한다"), 모양 8 끝(plugin harness는 판이 안 맞으면 GUI가 안 열리고 터미널에서는 그대로), 정한 것 7·9·28
  - architecture: `project-docs/architecture/harness-gui.md`("Antigravity", handoff restart), `acp.md`, `extension.md`(자식 process, 신뢰 전 무실행, 내부 env 차단)
  - boundary·module: `project-docs/boundary-catalog.yaml`의 `harness-host-interface`, `acp`; `project-docs/module-catalog.yaml`의 `packages/core/harness-gui`, `packages/core/plugins`
  - 본보기(코드): `packages/core/harness-gui/antigravity.ts`와 `acp-client/`(`index.ts`의 `startAcpDialectSession`·`fetchAcpCatalog`, `dialect.ts`, `antigravity-dialect.ts`), 녹화 `packages/core/harness-gui/fixtures/antigravity/`와 그것을 재생하는 `antigravity_test.ts`의 가짜 spawn, `packages/core/harness-gui/messages/`(`serveHarness`, `harnessClient`, `builtinGuiAdapter`), `packages/core/plugins/folder.ts`(`hashPluginFolder`), `lifecycle.ts`, `backends.ts`(`ask`)
  - 모양 참고(code는 옮기지 않는다): `../harness-lab/_report/desktop-extensibility/paseo.md`(`registerProvider`, `runAcpProvider({id, label, command, transformers})`)
- 계약:
  - 쓰는 것: `HarnessRegistry.attachGui`(`plugin-harness-registry`), 메시지 끝 함수(`plugin-harness-registry-messages`), `PluginBackends`·`PluginHost`·`PluginFailures`(`plugin-body`).
  - 내놓는 것: backend host API `host.harness.register(id, adapter)`와 `host.harness.acp(id, {dialect?})`(type은 `PluginBackendHost.harness`), ACP helper `createAcpHarness`와 표준 방언 `createStandardDialect`, 방언 type `packages/protocol/acp/dialect.ts`, 승인 사본 `<data root>/plugin-copies/<id>/<sha256>/`, 가짜 ACP harness plugin 폴더 `tests/support/plugins/fake-acp-harness/`.

## 정한 것

- 승인 사본: core는 승인한 hash의 폴더 내용을 `<data root>/plugin-copies/<id>/<sha256>/`에 복사하고 복사한 것의 hash를 다시 재어 승인한 hash와 같을 때만 쓴다. backend 자식은 그 사본에서 import하고 cwd도 사본이다. 선언만의 ACP harness가 띄우는 명령의 `./`로 시작하는 인자도 사본 기준이다. 이슈의 추천안이다: 견준 내용과 도는 내용이 같은 bytes라 틈이 없다.
  - 복사는 hash와 같은 규칙이다: 점으로 시작하는 마디는 빼고, 폴더 안 symlink는 가리키는 file의 내용을 일반 file로 쓴다(hash가 내용을 보므로 같다). 임시 이름(`.tmp-<id>`)에 쓰고 hash를 본 뒤 `<sha256>`으로 rename한다.
  - 사본이 이미 있으면 띄울 때마다(다시 띄우기 포함) 그 hash를 다시 잰다. 다르면 지우고 새로 만든다.
  - 사본 hash가 승인한 hash와 다르면(복사하는 사이 바뀌었다) 띄우지 않고 그 plugin을 rescan한다(`changed`가 된다). 실패 줄은 `plugin`/`start_failed`(place `backend`, message "plugin files changed while copying")다.
  - plugin의 hash가 바뀌거나, 꺼지거나, 믿음을 풀거나, 폴더가 사라지면 그 plugin의 사본을 지운다. 켜진 plugin은 지금 hash의 사본 하나만 둔다. data root 밖으로 지우지 않는다(지우는 path가 `plugin-copies/<id>/` 안인지 본다).
  - 사본은 다시 만들 수 있는 것이라 data step(migration)을 두지 않는다.
- plugin harness의 adapter는 같은 `serveHarness`·`harnessClient`를 쓴다: backend host가 `serveHarness`를 plugin process에서 돌리고, core는 `PluginBackends` 위의 endpoint로 `harnessClient`를 지어 `attachGui`한다. 계약을 두 번 구현하지 않는다(roadmap 모양 5 "길은 하나다").
- `PluginBackends.ask`는 `hook_result`와 `harness.result` 둘 다로 답을 맞춘다. harness 메시지의 schema 검사는 `backendToCoreMessageSchema`가 이미 한다(틀리면 `contract`/`result_invalid`).
- 붙는 조건: 그 plugin이 `on`이고, 선언의 `harness` 기여가 있고, `gui.adapter`나 `gui.acp.dialect: true`면 backend가 `harness.register`를 보냈을 때. 선언하지 않은 id, `gui`가 맞지 않는 id(`dialect: false`인데 register 등)의 register는 붙지 않고 `contract`/`declaration_invalid`(place `harness:<id>`)다. backend가 멈추거나 죽으면 뗀다(`attachGui(id, null)`). 그 harness의 열린 run은 `harnessClient`의 `dispose`가 "plugin <id> stopped"로 끝낸 turn을 보이고 handle은 열어 둔다(index.ts의 `fail`과 같은 꼴).
- 선언만의 ACP harness(`dialect: false`)는 core 안에서 `builtinGuiAdapter(id, createAcpHarness({dialect: createStandardDialect(...)}))`로 붙는다: backend가 없고 내장과 같은 loopback이다. plugin이 `on`인 동안 붙어 있다.
- ACP helper `createAcpHarness({dialect, io})`는 지금 `antigravity.ts`가 하는 일(handoff `restart`, catalog `global`, `fetchAcpCatalog`, `startAcpDialectSession`, Ctrl+C로 TUI 끄기)을 일반으로 한 것이다. antigravity는 `createAcpHarness({dialect: createAntigravityDialect(...)})` 한 줄이 된다. plugin이 쓰는 함수와 같은 것이다.
- 표준 방언 `createStandardDialect({id, label, command, resume})`은 ACP 명세의 기본(tool `kind` → category, permission option → 승인, `configOptions`·`models`, resume은 `session/load`)이다. agy 방언의 함수 가운데 명세 그대로인 것은 표준으로 옮기고 agy 방언이 그것을 쓴다(같은 code를 두 벌 두지 않는다). TUI 명령은 선언의 `terminal.commands[0]`과 `terminal.session.resume`(`{id}`)이고, resume이 null이면 그 명령만이다.
- plugin이 주는 방언은 `Partial<AcpDialect>`이고 표준 위에 덮는다. 방언 type은 plugin이 쓰는 밖의 계약이라 `packages/protocol/acp/dialect.ts`로 옮기고 core는 다시 내보낸다.
- backend env는 core env 대신 사람의 login shell env(`ctx.personEnv`, core spawner가 쓰는 것) 위에서 `BACKEND_DROPPED_ENV`를 뺀 것이다: plugin이 띄우는 CLI가 사람의 PATH에서 찾혀야 한다. 그 run의 CLI env는 `harness.start.env`를 얹는다(messages 정한 것).
- plugin GUI harness도 `<command> --gui`가 선다: shell init file에 등록의 GUI harness마다 같은 함수(`__lophn_gui <id>`)를 쓴다. 명령 이름이 `^[A-Za-z0-9._-]+$`가 아니거나 내장 함수 이름과 같으면 쓰지 않는다(shell 따옴표를 짓지 않는다). 등록이 바뀌면 init file을 다시 쓰고, 이미 열린 터미널은 다음 터미널부터 받는다.
- 판이 안 맞는 plugin은 `invalid`라 등록에 서지 않는다: 그 CLI는 터미널에서 그대로 돌고 GUI와 runtime만 없다(roadmap 모양 8 끝). 따로 할 일이 없다.

## 할 일

선행 확인: `HarnessRegistry.attachGui`, `packages/core/harness-gui/messages/`, `harness.*` 메시지가 main에 있다.

1. 승인 사본(이슈 fix, 근거 정한 것 1, `extension.md` 신뢰 전 무실행).
   - `fs.ts`: `PluginFs`에 `mkdir`, `writeFile`, `remove`(재귀), `list`가 이미 있다. node 구현도 더한다.
   - `copies.ts`: `approvedCopy({dataRoot, plugin, dir, sha256, fs}) → Result<{dir}, PluginFailure>`와 `pruneCopies({dataRoot, plugin, keep: string | null, fs})`. hash는 `folder.ts`의 `hashPluginFolder`를 사본에 그대로 쓴다.
   - `lifecycle.ts`: backend를 띄우기 전에(그리고 선언만의 ACP harness가 있는 plugin이 켜질 때) `approvedCopy`를 부르고 `backends.start`에 사본 `dir`을 넘긴다. `on`이 아니게 되거나 hash가 바뀌면 `pruneCopies`.
   - `backends.ts`: 다시 띄울 때도 `start`가 사본을 다시 보게 한다(`lifecycle`의 함수를 port로 받는다). `ask`는 `harness.result`도 맞춘다(정한 것 3).
   - `backend-launch.ts`: 정한 것의 backend env(사람 env 위). wiring이 `ctx.personEnv`를 넘긴다.
2. backend host(근거 정한 것 2·4, 계약 `PluginBackendHost`).
   - `packages/protocol/plugins/backend.ts`: `PluginBackendHost.harness: {register(id: string, adapter: HarnessGuiAdapter): void; acp(id: string, options?: {dialect?: Partial<AcpDialect>}): void}`.
   - `packages/core/plugins/backend-host.ts`의 `createPluginBackendHost`가 `host.harness`를 짓는다. `register`는 사본 폴더의 `plugin.json`에서 그 id가 `gui.adapter`인 harness 기여인지 보고(아니면 던진다: 기여의 실패로 `fail`이 간다) `serveHarness(id, adapter, peer, {spawn, clock, ids})`를 건다. `acp`는 `gui.acp.dialect: true`인지 보고 `createAcpHarness({dialect: {...createStandardDialect(선언에서), ...options.dialect}})`로 같은 길을 탄다. peer는 `process.send`와 core 메시지 dispatch다: `harness` 칸이 있는 메시지는 그 harness의 것, `run`은 그 run을 연 harness의 것, `terminal`은 그 탭을 아는 harness들의 것이다. spawn은 `child_process.spawn`에 `{...process.env, ...options.env}`.
3. core 쪽 잇기 `packages/core/plugins/harness/`(근거 정한 것 2·3·4·5, roadmap 모양 7 갈래).
   - `bridge.ts`: `createPluginHarnesses({registry, backends, host, failures, ids})`. 켜진 plugin의 harness 기여마다: `dialect: false`면 정한 것 5로 바로 붙이고, 아니면 `backends.on(plugin, "harness.register", ...)`를 받아 endpoint(`send`·`ask`·`on`을 그 plugin의 `PluginBackends`로)와 `harnessClient`를 지어 `attachGui("plugin.<plugin>.<id>", client)`. 정한 것 4의 거절과 떼기(떼면 그 client의 `dispose`). plugin마다, harness마다 client를 따로 두어 run 표를 나눈다.
   - `packages/core/main/daemon/wiring/plugins.ts`: `createPluginHarnesses`를 짓고 `ctx.peek.harnessRegistry`에 잇는다. `PluginHost.subscribe`와 backend 상태 바뀜에서 다시 맞춘다.
4. ACP helper(근거 정한 것 6·7·8, `harness-gui.md` "Antigravity").
   - `packages/protocol/acp/dialect.ts`: `AcpDialect`와 그것이 쓰는 type(`LaunchSpec`, `ConfigOption`, `DialectToolInput` 등, `Json`)을 옮긴다. `acp-client/dialect.ts`는 다시 내보낸다.
   - `acp-client/standard-dialect.ts`: `createStandardDialect`. `acp-client/harness.ts`: `createAcpHarness`.
   - `antigravity.ts`: `createAcpHarness` 위로. `antigravity_test.ts`는 만드는 길만 맞추고 단정은 그대로 통과해야 한다(이것이 옮기기의 확인이다).
5. `<command> --gui`(정한 것 10): `packages/core/terminals/host/shell-integration.ts`의 `writeShellInit`가 `guiCommands: {command, harness}[]`를 받아 bash·zsh·fish·PowerShell 함수를 더 쓴다. 넘길 줄 `packages/core/main/daemon/wiring/terminal-agents.ts`(`plugin-harness-registry`의 file): `writeShellInit`를 부르는 곳이 등록의 GUI plugin harness를 넘기고 `registry.subscribe`에서 다시 쓴다. 그 밖은 건드리지 않는다.
6. 가짜 ACP harness plugin 폴더 `tests/support/plugins/fake-acp-harness/`(근거 roadmap 정한 것 28).
   - `plugin.json`: id `fake-acp-harness`, contract `1.0.0`, 기여 `harness`(id `fake`, label "Fake ACP", `terminal`은 최소 칸(`commands: ["fake-acp"]`, hook null, `session.resume: null`), `gui: {acp: {command: ["node", "./fake-acp.mjs"], dialect: false}}`, `runtime: true`).
   - `fake-acp.mjs`: stdin의 JSON-RPC 요청을 받아 `./recording.jsonl`의 같은 method 자리 뒤 `recv` 줄로 답하는 ACP stdio server(사람이 손으로 붙여 볼 때 쓴다). `recording.jsonl`은 `packages/core/harness-gui/fixtures/antigravity/`에서 표준 방언으로 읽히는 가장 짧은 장면 하나를 복사한다(고른 것과 이유를 보고).
7. 위험 test(`write-test`: sandbox·권한 경계). subprocess를 띄우지 않는다: `launch`·`PluginBackends`·spawn은 가짜, 폴더는 임시 폴더다.
   - `packages/core/plugins/copies_test.ts`: 승인한 hash를 잰 뒤 살아 있는 plugin 폴더의 file을 고쳐도 가짜 `launch`가 받은 `dir`은 사본이고 사본의 그 file은 승인한 내용이다. 복사하는 사이 바뀐 것(사본 hash가 다름)은 `launch`가 불리지 않는다. hash가 바뀌거나 plugin이 꺼지면 옛 사본이 지워지고 `plugin-copies/<id>/` 밖은 그대로다.
   - `packages/core/plugins/harness/bridge_test.ts`: plugin A의 backend가 보낸 `harness.publish`는 A가 연 run에만 닿고 plugin B와 내장 run의 handle은 바뀌지 않는다. 선언하지 않은 id나 `gui`가 맞지 않는 id의 `harness.register`는 등록에 붙지 않고 실패 한 줄이 남는다. backend가 멈추면 떼고 열린 run에 끝난 turn이 보인다.
8. 확인 test(roadmap 정한 것 28, 실행 경로를 처음부터 끝까지 한 번, `brief-template.md`): `packages/core/plugins/harness/fake-acp-harness_test.ts`. 임시 data root에 `tests/support/plugins/fake-acp-harness/`를 복사하고 가짜 승인으로 켠 `PluginHost`, 실제 `createHarnessRegistry`와 `createPluginHarnesses`로 `plugin.fake-acp-harness.fake`가 GUI와 runtime을 갖고 서는지 보고, 그 adapter로 run을 열어(가짜 spawn이 `recording.jsonl`을 재생한다, 본보기 `antigravity_test.ts`) handle에 agent 글과 turn 끝이 닿는지 본다.
9. `project-docs/flows/`(`flows` skill).
   - `areas/plugins.yaml`: `system:plugin-backend`에 "승인한 hash의 사본에서 띄우고, 사본 hash가 다르면 띄우지 않는다" step과 outcome `copy-changed`(observe `log:plugins`). 새 flow `system:plugin-harness`(actor system: adapter가 붙음·거절·뗌; outcome `attached`, `refused`, `detached`; risk `sandbox`; `crosses_process: true`).
   - `areas/harness.yaml`: `harness-gui-open`에 "plugin harness는 backend의 adapter 또는 core의 표준 ACP helper로 연다, backend가 멈추면 끝난 turn" step과 outcome, 터미널 shell 함수 flow에 "plugin GUI harness의 명령도 `--gui` 함수가 선다" step.
   - `tests/core-rest.yaml`: `copies_test.ts`, `bridge_test.ts`, `fake-acp-harness_test.ts`와 `covers`.
   - `node tools/flows.ts check`.

## 사람에게 물을 것

- (사람이 정함, 2026-11-30) 실제 process test는 만들지 않는다. 계획을 닫기 전 실제 앱 확인 worker가 가짜 harness plugin으로 한 번 끝까지 돌려 본다. 아래 줄은 그 결정 전의 물음이다.
- 실제 process를 띄우는 test(AGENTS.md "속도"): `tests/support/plugins/fake-acp-harness/`를 고쳐 backend가 `host.harness.acp`로 붙게 한 것을 실제 backend host 자식 process로 띄우고, 실제 `node fake-acp.mjs`를 spawn해 GUI run 하나를 돌려 보는 test. 할 일 8은 process 경계(IPC JSON, env, 사본 import)를 보지 않는다. 묻기 전에는 만들지 않는다.

- (lead가 더함) `plugin-harness-registry-messages`가 남긴 것:
  - `packages/core/plugins/backends.ts`의 `HookLike`를 `{type: "hook"}`으로 좁혀 두었다. 이 task가 `ask`의 메시지를 `harness.*`의 call 메시지까지 넓히고 `harness.result`를 맞춘다.
  - client(`core/harness-gui/messages/client.ts`)는 plugin이 돌려준 catalog·session 목록·rewind 결과를 검사하지 않는다. process 경계에서 `harness.ts`의 schema로 검사하고 틀리면 `contract`/`result_invalid`로 남긴다.
  - start가 120초 기한을 넘기면 client는 포기하지만 harness 쪽에 알리지 않아 늦게 뜬 CLI가 남는다. 기한을 넘기면 `harness.stop`을 보낸다.

## 끝남

- `npm run check`가 통과한다.
- 위험 test: "승인한 hash를 본 뒤 plugin 폴더의 file이 바뀌어도 backend가 import하는 것은 승인한 내용의 사본이고, 복사하는 사이 바뀌면 띄우지 않으며, 옛 사본은 hash가 바뀌거나 plugin이 빠질 때 지워진다."
- 위험 test: "plugin backend의 harness 메시지는 그 plugin이 연 run에만 닿고, 선언하지 않은 harness는 등록에 붙지 않는다."
- 확인 test: "가짜 ACP harness plugin 폴더가 선언만으로 등록에 GUI와 runtime을 갖고 서고, 녹화를 재생하는 run이 handle에 글과 turn 끝을 낸다."
- `antigravity_test.ts`가 단정을 고치지 않고 통과한다.
- 남지 않음: `grep -rn "startAcpDialectSession\|fetchAcpCatalog" packages/core --include=*.ts`가 `acp-client/` 밖에서 0줄이다(antigravity도 `createAcpHarness`로 간다).

## 보고

`.claude/skills/orchestrate/brief-template.md`의 "보고" 꼴을 따른다.

- 등록할 것: `project-docs/module-catalog.yaml`(`packages/core/plugins`의 note에 사본과 harness), `packages/protocol/acp/mod.ts`(dialect type), `project-docs/flows/`. 닫을 이슈: `plugin-backend-import-after-hash`(lead가 `issue` skill로 `status: closed`).
- 넘길 줄: `wiring/terminal-agents.ts`의 `writeShellInit` 부르는 곳.
- 계약 바꾸기 요청: `harnessClient`에 `dispose`가 없으면 여기 적는다.
- **무겁게 짠 것**, **알려진 미완 동작**: 적어도 실제 process로 돌려 보지 않은 것(사람에게 물을 것), 사람이 해 볼 것(가짜 harness 폴더를 `<data root>/plugins/`에 두고 승인한 뒤 터미널에서 `fake-acp --gui`, 새 agent의 runtime 목록), plugin harness의 hook stdout, plugin harness의 widget(`acp/widget_read`는 agy만 읽는다).
