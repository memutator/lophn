# plugin-body

core에 기계가 가진 plugin의 몸을 세운다: `<data root>/plugins/<id>/`의 발견과 선언 검사, 폴더 hash와 사람의 승인, 켜고 끄기, ui 입구 묶기(`plugins/bundle`), backend 자식 process의 띄우기·다시 띄우기·멈추기, 값의 메모리 표, 실패와 log의 file, `plugins/*` route와 `lophn plugin` CLI. 앱이 가진 plugin(앱이 사라지면 같이 내리기)은 계획 `app-declaration`의 일이라 하지 않는다.

- 단위: plugin (wave 2)
- 선행: plugin-contract
- 소유(이 task만 고친다):
  - `packages/core/plugins/`
  - `packages/core/main/daemon/wiring/plugins.ts`
  - `packages/cli/commands/plugin.ts`
- 읽을 것:
  - 계약: `packages/protocol/plugins/`(선언, `checkDeclaration`, 설정 key, backend 메시지, 실패와 log, route 표)
  - 제품 결정: `project-docs/products/roadmap/plugin.md`의 모양 2(몸), 6(기계 사이: 기계가 가진 plugin은 맞추지 않는다), 7(관측: 실패 한 줄, 빼고 다시 해 보기, agent가 읽는다), 8(판이 안 맞으면 싣기 전에 거른다), 정한 것 9·12·14
  - architecture: `project-docs/architecture/extension.md`(자식 process 격리, 신뢰 전 무실행, 내부 env 차단), `approval.md`("앱 skill 배포와 앱·MCP·로컬 tool 신뢰", 원격 기기는 로컬 신뢰를 주지 못한다), `observability.md`("log의 길", "오류 봉투", trace), `event.md`(StateChanged 선언), `layers.md`("core 안")
  - boundary·module: `project-docs/boundary-catalog.yaml`의 `core`, `core-api`, `coding-agent-cli-interface`; `project-docs/module-catalog.yaml`의 `packages/core/config`, `packages/cli`
  - 본보기(코드): 발견·hash·신뢰 `packages/core/lophn-agent/tools/local-tools.ts`(`hashLocalToolFile`, `loadLocalTools`), 자식 process 꼴 `packages/core/lophn-agent/tools/local-tool-runner.ts`, env 거르기 `packages/core/terminal-agents/spawner.ts`(`INTERNAL_NAME`), 사람만 쓰는 신뢰 route `packages/core/approvals/approvals.ts`(`trustLocalTool`)와 `packages/core/main/daemon/wiring/approvals.ts`(`turnRequestDecideHandler`의 기기 거절), 앱 log file 꼴 `packages/protocol/apps/app-log.ts`, ui 묶기 `packages/core/apps/releases/ui-build/`(esbuild), wiring 꼴 `packages/core/main/daemon/wiring/approvals.ts`, 설정 선언 `packages/core/main/daemon/wiring/setting-declarations.ts`, CLI 꼴 `packages/cli/commands/app.ts`
- 계약:
  - 쓰는 것: `packages/protocol/plugins/`의 `pluginDeclarationSchema`, `checkDeclaration`, `contractCompatible`, `PLUGIN_ROUTES`, backend 메시지, `pluginFailureSchema`, `pluginLogLineSchema`, `plugins.trust`·`plugins.off`·`plugins.settings` 값 schema. `packages/base`의 Clock, IdSource, Result와 os helper.
  - 내놓는 것: core 안 port(다른 task가 기댄다)
    - `PluginHost.list()`(켜진 plugin과 검사를 지난 기여), `PluginHost.subscribe(listener)`(목록이 바뀜)
    - `PluginBackends.send(plugin, message)`와 `PluginBackends.ask(plugin, message, deadline_ms)`(hook·harness가 답을 기다린다), `PluginBackends.on(plugin, type, handler)`
    - `PluginFailures.record(failure)`와 `PluginLogs.append(plugin, line)`(core 안에서 잡은 실패를 남긴다)
    - `PluginValues`(값의 메모리 표, `set_value`가 채우고 `plugins/values`가 읽는다)
    - backend host `packages/core/plugins/backend-host.ts`(자식 process에서 plugin의 backend 입구를 import해 `activate(host)`를 부르고 메시지를 잇는다. `plugin-harness-load`가 `host.harness`를 더한다)
    - data root의 자리: `plugins/<id>/`(code), `plugin-settings/<id>.json`(설정 값), `logs/plugins/<id>.jsonl`·`<id>.failures.jsonl`(+ `.1`, 앱 log처럼 돌려 쓴다)
    - route `plugins/list|status|trust|untrust|set_enabled|reload|failures|logs|values|action|bundle|report`의 handler. `plugins/slots`는 `plugin-authoring`이 단다. `plugins/report`의 `registrations`는 받아 두기만 한다

## 정한 것

- 발견(폴더 읽기와 hash)은 core가 뜰 때, `plugins/reload`, `plugins/trust`·`untrust`·`set_enabled`, 설정 `plugins.*`가 바뀔 때만 한다. 폴더를 지켜보지 않는다: 바꿔 끼우는 길은 `plugins/reload` 하나이고(roadmap 모양 4 "plugin 하나만 바꿔 끼운다"), 지켜보면 agent가 쓰는 도중의 반쯤 된 file로 다시 싣는다.
- 상태 한 줄의 앞뒤: `off` > `invalid` > `untrusted` > `changed` > `on`(계약 "싣는 규칙": `off`가 믿음과 검사보다 앞선다). `enabled`는 `plugins.off`에서 따로 채운다. 계약 판이 안 맞는 plugin은 `invalid`이고 `problem`이 `contract`/`contract_version`이다(roadmap 모양 8 "싣기 전에 거른다").
- ui 묶기는 esbuild를 daemon에 싣지 않고 자식 entry(`pluginUiBuild`)에서 돌린다: 앱 화면 build(`packages/core/apps/releases/ui-build/app-build.ts`)와 같은 자리이고 esbuild는 지금 자식 entry에서만 돈다. 묶은 결과는 core 메모리에 `(plugin, sha256)`로 둔다.
- 묶기 앞과 뒤에 폴더 hash를 두 번 잰다. 둘이 다르거나 승인한 hash와 다르면 그 묶음을 버리고 `changed`다: 묶는 사이 agent가 file을 고쳐 승인하지 않은 code가 창에 서는 것을 막는다.
- backend는 죽으면 1초, 4초, 16초 뒤에 다시 띄우고 5분 안에 세 번 죽으면 `failed`로 둔다(`plugins/reload`나 켜기로만 다시 뜬다). `ready`를 10초 안에 받지 못하면 `start_failed`다. 멈출 때 `stop`을 보내고 2초 뒤에도 살아 있으면 끈다. roadmap 조사의 Orca(3번 다시 띄움)와 같은 셈이다.
- `PluginBackends.send`는 backend가 돌지 않으면 보내지 않고 false를 돌려준다(쌓아 두지 않는다: event는 켜져 있는 동안만 받는다, `event.md`). `ask`는 돌지 않음·기한 넘김·도중 죽음을 `unavailable`과 `details.reason: "not_running" | "timeout" | "exited"`로 가른다. 그 실패를 hook의 실패로 적는 것은 묻는 쪽(`plugin-hook-points`)이다.
- backend가 보낸 `fail {contribution}`의 place는 기여 종류로 정한다: `subscription` → `event:<event>`, `hook` → `hook:<point>`, `value` → 그 자리의 slot 이름, null → `backend`. 한 곳(`PluginFailures`)에서 정해야 `plugin-events`·`plugin-hook-points`가 같은 꼴로 남긴다.
- `plugins/status`의 기여 `state`: plugin이 `on`이 아니면 `off`; 지금 hash에서 그 기여에 `declaration_invalid` 실패가 있으면 `off`(`plugin-events`가 받을 수 없는 구독을 이렇게 남긴다); 창의 마지막 `registrations` 보고가 `fallback`이면 `fallback`; 아니면 `on`.
- `plugins/reload`의 `render`: shell이 붙어 있지 않으면(`ctx.hostLink.attached()`가 false) null. 붙어 있으면 `StateChanged plugins`를 낸 뒤 3초 동안 그 plugin과 새 hash의 `plugins/report.rendered`를 모아 보낸 창 수와 실패를 돌려준다. core는 창 수를 모르므로 보고한 창만 센다.
- `plugins/bundle`, `plugins/report`, `plugins/values`, `plugins/action`도 `plugins/trust`처럼 기기 자격(`device:*`)을 거절한다: 기계가 가진 plugin의 code와 값은 이 컴퓨터의 창의 것이다(roadmap 모양 6, 정한 것 10·11).
- log와 실패 file은 하나에 2 MiB이고 넘으면 `.1`로 돌린다(앞 `.1`은 버린다). `plugins/status`의 `recent`는 최근 20줄이다. 앱 log(`packages/protocol/apps/app-log.ts`)와 같은 꼴에 크기만 줄였다.
- 앱이 가진 plugin의 값과 action(`owner.kind: "app"`)은 `app-declaration`이 같은 표와 route에 잇는다. 이 task에서 `plugins/action`에 앱 owner가 오면 `not_found`다.

## 할 일

선행 확인: `packages/protocol/plugins/`(`plugin-contract`)가 main에 있다. 계약의 이름과 꼴만 쓰고 바꿔야 하면 보고의 "계약 바꾸기 요청"에 적는다. 시각·id는 `packages/base`의 Clock·IdSource를, 파일 시스템과 자식 process는 인자로 받는다(AGENTS.md "코드"). 아래 모든 module은 `packages/core/plugins/` 안이다.

1. 폴더와 hash: `folder.ts`(본보기 `packages/core/lophn-agent/tools/local-tools.ts`의 `hashLocalToolFile`, 근거 `extension.md` 지키는 것 2, 계약 "설정 key"의 hash 규칙).
   - `discoverPlugins(dataRoot, fs)`: `<data root>/plugins/` 아래에서 이름이 `pluginIdSchema`에 맞는 폴더마다 `plugin.json`을 읽어(code를 돌리지 않는다, roadmap 모양 2) `checkDeclaration(decl, "machine")`과 `contractCompatible(decl.contract, PLUGIN_CONTRACT_VERSION)`를 본다. 폴더 이름과 `id`가 다르면 issue다. `plugins/` 폴더가 없으면 빈 목록이다(만들지 않는다).
   - `hashPluginFolder(dir, fs)`: 마디 하나라도 점으로 시작하는 path를 빼고, 상대 경로 순으로 `경로\0내용 sha256\n`을 이어 sha256을 낸다. symlink가 폴더 밖(realpath 기준)을 가리키면 `invalid`이고 `problem`이 `contract`/`declaration_invalid`다.
2. 상태와 목록: `host.ts`(계약 `PluginEntry`, 정한 것의 상태 앞뒤).
   - `createPluginHost(deps)`가 발견 결과, `plugins.trust`, `plugins.off`, `plugins.settings`(계약 `effectiveSettings`)로 `PluginEntry[]`를 만들어 메모리에 둔다. `enabled`는 `plugins.off`에 없음이다. `ui.url`은 `on`이고 `ui`가 있을 때만 `pluginUiUrl(id, sha256, "ui.js")`다.
   - port `PluginHost`: `list()`(검사를 지난 기여만), `entry(id)`, `subscribe(listener)`, `rescan(id?)`. 바뀔 때마다 `StateChanged plugins`를 낸다(`event.md` "StateChanged").
   - 설정이 바뀌면(Bus `StateChanged`의 `settings` 이름, 본보기 `packages/core/main/daemon/wiring/terminal-agents.ts`의 `skillSync` 구독) 다시 만들고, 바뀐 plugin의 backend에 `settings` 메시지를 보낸다.
3. 설정 선언: `settings.ts`(계약 "설정 key", `approval.md` "사람의 허락이 드는 설정"). `declareSetting`으로 `plugins.trust`(`locked: true`, 기본 `[]`), `plugins.off`(기본 `[]`), `declareSettingFolder`로 `plugins.settings`(folder `plugin-settings`). 목록을 `pluginSettings`로 내보내고 `setting-declarations.ts`에 올리는 것은 lead다(보고). 승인 기록을 쓰는 길은 `packages/core/main/daemon/wiring/approvals.ts`의 `saveLocalToolTrust`와 같은 꼴(locked 설정을 core가 직접 쓴다)이다.
4. ui 묶기: `ui-build.ts`(자식 entry)와 `bundle.ts`(근거 계약 "slot과 등록"의 ui module 꼴, 정한 것).
   - `ui-build.ts`: argv로 plugin 폴더와 `ui` 입구를 받아 esbuild로 ESM 하나(`ui.js`, CSS가 있으면 `ui.css`)를 stdout에 JSON으로 낸다. `react`, `react/jsx-runtime`은 `globalThis.__lophnPluginHost`(`PLUGIN_UI_HOST_GLOBAL`)의 `react`·`jsxRuntime`을 내보내는 shim으로 바꾼다. realpath가 plugin 폴더 밖인 file은 실패다(`packages/core/apps/releases/ui-build/staging-guard.ts`의 `stagingGuard`를 쓴다).
   - `bundle.ts`: `PLATFORM_ENTRIES`의 `pluginUiBuild`를 띄우는 port(test에서는 가짜). 정한 것대로 앞뒤 hash를 견준다. 실패는 `plugin`/`bundle_failed`(place `bundle`)다.
5. backend process: `backends.ts`와 `backend-host.ts`(근거 `extension.md` 지키는 것 1·3, 계약 "backend process", 정한 것).
   - `backendEnv(base)`: `BACKEND_DROPPED_ENV`에 맞는 이름을 지우고, Electron을 Node로 돌리는 환경이면 `ELECTRON_RUN_AS_NODE=1`만 다시 넣는다(`local-tools.ts`의 `safeEnv`와 같다).
   - `createPluginBackends({launch, clock, failures, logs, ...})`: `launch`는 `child_process.fork(PLATFORM_ENTRIES.pluginBackendHost, [폴더, backend 입구], {cwd: 폴더, env: backendEnv(...), stdio: ["ignore", "pipe", "pipe", "ipc"]})`를 감싼 port다(test에서는 가짜). `start` → `ready` 기다림, `send`, `ask`(`call` id를 IdSource로 짓고 `hook_result`로 맞춘다), `on(plugin, type, handler)`, `stop`, 정한 것의 다시 띄우기와 `failed`. stdout·stderr 줄은 `PluginLogs.append`(source `backend`, stdout `log`, stderr `error`), process가 죽으면 `plugin`/`process_exited`(place `backend`), `ready`가 없으면 `plugin`/`start_failed`다. 받은 메시지는 `backendToCoreMessageSchema`로 검사하고 틀리면 `contract`/`result_invalid`다.
   - `set_value`는 `PluginValues`로, `fail`은 정한 것의 place로 `PluginFailures.record`(`plugin`/`handler_threw`)로 간다.
   - `backend-host.ts`(자식 entry): argv의 backend 입구를 `import()`해 `default.activate(host)`를 부르고 계약의 `PluginBackendHost`를 IPC 메시지로 잇는다. handler가 던지면 `fail {contribution, message}`를 보낸다. `stop`을 받거나 IPC가 끊기면(`disconnect`) `deactivate?.()` 뒤 끝난다. `plugin-harness-load`가 뒤에 `host.harness`를 더하므로 host를 만드는 곳을 한 함수로 둔다.
6. 값 표: `values.ts`(계약 "값만 내는 자리"). `PluginValues`: `set(owner, contribution, place, target, surface)`는 그 plugin의 `value` 기여인지, `pluginValueBytes ≤ 16 KiB`, 주인마다 500개를 보고(넘으면 `contract`/`value_invalid`), `surface: null`이면 지운다. `list(place?)`, plugin이 멈추거나 꺼지면 그 주인의 값을 지운다. 바뀌면 `StateChanged plugin_values`. 부품 검사는 하지 않는다(계약 정한 것: 소비 task가 a2ui 검사기로 한다).
7. 실패와 log: `records.ts`(근거 `observability.md` "log의 길"·trace, 계약 "실패와 log", roadmap 모양 7). `PluginFailures.record(input)`이 `at`, `lophn_version`, `contract_version`(선언의 판), `contract_changed`(선언 판 < 지금 판), `plugin_sha256`을 채우고 message를 제품 redactor(`createProductRedactor`, `packages/core/main/daemon/wiring/context.ts`가 다시 내보낸다)로 가린 뒤 2000자로 잘라 `<data root>/logs/plugins/<id>.failures.jsonl`에 쓴다. `PluginLogs.append`는 같은 꼴로 `<id>.jsonl`(300자). 읽기는 `.1`, 본 file 순이고 `since`·`limit`·`truncated`는 앱 log 읽기와 같다. 사람에게 보이는 `problem`은 그 plugin의 가장 최근 실패 한 줄이다.
8. route handler: `routes.ts`(계약 route 표, `approval.md` "원격 기기는 로컬 신뢰를 주지 못한다", 본보기 `turnRequestDecideHandler`·`localHumanOnly`).
   - `plugins/list`, `plugins/status`(정한 것의 기여 `state`, backend 상태, `recent`), `plugins/failures`, `plugins/logs`, `plugins/values`.
   - `plugins/trust`: actor `user`이고 기기가 아니어야 한다(아니면 `forbidden`). 다시 hash를 재서 입력 `sha256`과 다르면 `conflict`, 없는 plugin은 `not_found`. 맞으면 `plugins.trust`에 `{plugin, sha256, trusted_at}`을 쓰고 rescan해 `on`이면 묶고 띄운다. `plugins/untrust`: 같은 guard, 기록을 지우고 backend를 멈추고 값을 지운다.
   - `plugins/set_enabled`: user·agent. `plugins.off`를 고치고(`"*"`는 지금 발견한 기계 plugin 전부) 끈 것은 멈추고 켠 것은 `on`이면 띄운다. 돌려주는 값은 지금 켜진 id 목록이다.
   - `plugins/reload`: 그 id만 다시 발견하고(새 폴더도 된다) `check`(issue), `bundle`, `backend`(멈추고 다시 띄움), 정한 것의 `render`를 돌려준다(roadmap 모양 7 "다시 싣는 명령은 선언 검사와 첫 render의 결과를 답으로").
   - `plugins/bundle`: 기기 거절, plugin이 `on`이고 입력 `sha256`이 지금 hash와 같을 때만 묶음을 준다(아니면 `not_found`). 묶음이 아직 없으면 묶는다.
   - `plugins/action`: 기기 거절, `owner.kind: "plugin"`이면 backend에 `action` 메시지를 `send`하고 보내지 못하면 `unavailable`.
   - `plugins/report`: 기기 거절, `failures`는 `PluginFailures.record`로(`window`를 채운다), `logs`는 `PluginLogs.append`(source `ui`)로, `registrations`는 창마다 마지막 것만 메모리에 둔다(`plugin-authoring`이 `plugins/slots`에서 읽는다), `rendered`는 기다리는 `plugins/reload`에 넘긴다.
   - `plugins/slots`는 달지 않는다(`plugin-authoring`).
9. wiring: `packages/core/main/daemon/wiring/plugins.ts`(본보기 `wiring/approvals.ts`의 `WiringFactory`와 memory·read handler 표, `layers.md` "core 안").
   - build: 위 module을 만들고 port를 `ctx.provide`한다: `pluginHost`, `pluginBackends`, `pluginFailures`, `pluginLogs`, `pluginValues`(Late key는 lead가 `context.ts`에 더한다, 보고). route handler 표를 낸다.
   - start: 발견, `on`인 plugin을 묶고 backend를 띄운다. `closeIntake`/`closeChildren`: 모든 backend를 멈춘다.
10. CLI: `packages/cli/commands/plugin.ts`(본보기 `packages/cli/commands/app.ts`). `PLUGIN_COMMANDS`로 `plugin.list`, `plugin.status <id>`, `plugin.trust <id>`(먼저 `plugins/status`로 지금 hash를 읽어 그 hash를 승인한다: 사람이 지금 내용을 승인한다), `plugin.untrust <id>`, `plugin.enable <id>`, `plugin.disable <id> | --all`, `plugin.reload <id>`, `plugin.failures [<id>]`, `plugin.logs <id>`. `plugin.slots`는 `plugin-authoring`이 더한다. `commands/mod.ts`에 올리는 것은 lead다.
11. 자식 entry 둘(`pluginBackendHost`: `packages/core/plugins/backend-host.ts`, `pluginUiBuild`: `packages/core/plugins/ui-build.ts`)을 `packages/base/install/platform-entries.ts`의 `PLATFORM_ENTRIES`에 더해야 설치본에 실린다(`tools/package/bundle-platform.ts`가 이 표를 읽는다). lead의 등록 file이다: 돌려 보려고 더했으면 그대로 보고한다.
12. 위험 test 셋(`write-test`: 권한·secret·sandbox 경계). subprocess를 띄우지 않는다: `launch`와 ui build는 가짜 port, 폴더는 임시 폴더다.
    - `packages/core/plugins/routes_test.ts`: 한 번 준비하고 표로 본다. 승인 없는 plugin과 승인 뒤 file 하나를 고친 plugin은 `plugins/bundle`이 묶음을 주지 않고 가짜 `launch`가 불리지 않는다. agent 자격과 기기 자격(`device:x`)의 `plugins/trust`는 `forbidden`이고 다른 hash의 trust는 `conflict`다. 사람이 지금 hash를 승인한 뒤에는 묶음이 오고 `launch`가 불린다.
    - `packages/core/plugins/folder_test.ts`: 폴더 밖을 가리키는 symlink가 있으면 `invalid`이고, 점으로 시작하는 마디의 file을 고쳐도 hash가 같으며 다른 file을 고치면 hash가 바뀐다.
    - `packages/core/plugins/backends_test.ts`: `backendEnv`가 `LOPHN_*`, `ELECTRON_*`(다시 넣는 `ELECTRON_RUN_AS_NODE` 밖), `NODE_CHANNEL_FD`를 남기지 않고 사용자 env는 남긴다.
13. `project-docs/flows/`를 고친다(`flows` skill, 근거 AGENTS.md "route, CLI 명령 ... 같은 변경에서").
    - `project-docs/flows/areas/plugins.yaml`: `plugin-contract`가 둔 `ignore` 가운데 `plugins/slots` 밖을 지우고 flow를 쓴다. `plugin-read`(actor agent, entries `route:plugins/list`·`status`·`failures`·`logs`; outcome `ok`, `not_found`), `plugin-values-read`(actor person, `route:plugins/values`; `ok`, 기기 `forbidden`), `plugin-trust`(actor person, `route:plugins/trust`·`untrust`; `trusted`, `untrusted`, `forbidden`(agent·기기), `not_found`, `conflict`; risk `permission`), `plugin-enable`(actor agent, `route:plugins/set_enabled`; `ok`, `not_found`), `plugin-reload`(actor agent, `route:plugins/reload`; `ok`, `not_found`; `crosses_process: true`), `plugin-bundle`(actor shell, `route:plugins/bundle`; `ok`, `not_found`(꺼짐·믿지 않음·hash 다름), `forbidden`; risk `permission`, `sandbox`), `plugin-action`(actor person, `route:plugins/action`; `ok`, `not_found`, `forbidden`, `unavailable`), `plugin-report`(actor shell, `route:plugins/report`; `ok`, `forbidden`), `system:plugin-backend`(actor system: 띄움, 다시 띄움, `failed`, `start_failed`; `crosses_process: true`). outcome은 handler가 실제로 내는 것만 쓰고 `observe`는 `response`, `log:plugins`, `event:StateChanged`, `process:plugin-backend` 가운데서 고른다.
    - `project-docs/flows/areas/cli.yaml`의 `links`에 `cli:plugin.*` 아홉을 위 flow로 잇는다.
    - `project-docs/flows/tests/core-rest.yaml`에 test file 셋과 `covers`(`plugin-bundle:not_found`, `plugin-trust:forbidden`, `plugin-trust:conflict`, `plugin-bundle:ok` 등 실제로 단정한 outcome)를 올린다.
    - `node tools/flows.ts check`.

## 끝남

- `npm run check`가 통과한다.
- 위험 test: "믿지 않았거나 승인 뒤 내용이 바뀐 plugin은 사람이 그 hash를 승인하기 전에는 ui 묶음을 내주지 않고 backend를 띄우지 않으며, agent와 다른 기기는 승인하지 못하고 다른 hash의 승인은 `conflict`다."
- 위험 test: "폴더 밖을 가리키는 symlink가 있는 plugin은 `invalid`이고, 점으로 시작하는 file 밖의 내용이 바뀌면 hash가 바뀐다."
- 위험 test: "plugin backend의 env에는 `LOPHN_*`, `ELECTRON_*`(Node로 돌리는 표지 밖), `NODE_CHANNEL_FD`가 남지 않는다."
- `node tools/flows.ts check`가 통과하고 `areas/plugins.yaml`의 `ignore`에는 `route:plugins/slots`만 남는다.
- 남지 않음: 없음(새 module이다).

## 보고

`.claude/skills/orchestrate/brief-template.md`의 "보고" 꼴을 따른다.

- 바꾼 file
- 통과한 check
- 등록할 것(돌려 보려고 더한 줄은 그대로 적는다): `packages/core/main/daemon/assembly.ts`(`WIRINGS`에 plugins wiring. 설정을 읽으므로 config wiring 뒤, `eventDelivery`를 쓰는 `plugin-events`가 뒤에 붙으므로 apps wiring 뒤), `packages/core/main/daemon/wiring/context.ts`(Late key `pluginHost`, `pluginBackends`, `pluginFailures`, `pluginLogs`, `pluginValues`), `packages/core/main/daemon/wiring/setting-declarations.ts`(`pluginSettings`), `packages/cli/commands/mod.ts`(`PLUGIN_COMMANDS`, agent가 부를 workspace 종류), `packages/base/install/platform-entries.ts`(`pluginBackendHost`, `pluginUiBuild`. 건너 읽는 쪽이 `tools/package/bundle-platform.ts`다), `project-docs/module-catalog.yaml`(`packages/core/plugins`). (lead가 더함) `tools/check-reads.ts`의 `PUBLISHED_OUTSIDE_ROUTES`와 그 위 주석에 `plugins`(폴더 rescan, backend 상태 바뀜처럼 route 밖에서 `StateChanged plugins`를 내는 곳을 적는다. route도 내므로 check는 걸리지 않지만 목록의 규칙이다). route 밖에서 새 이름을 내면 같이 적는다.
- 안 쓰게 된 export(남이 쓰던 것은 지우지 않는다)
- 정한 것: 위 "정한 것" 밖에 worker가 정한 것
- 넘길 줄: 남의 file을 최소로 맞춘 곳
- 계약 바꾸기 요청
- **무겁게 짠 것**: `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: 적어도 이것을 적는다. 승인한 뒤 backend 입구를 `import()`하기 전에 agent가 file을 고치면 고친 code가 돈다(hash 확인과 import 사이). 묶기는 앞뒤 hash로 막지만 backend는 막지 않는다. 막으려면 backend host가 import한 file의 hash를 core에 돌려 보내 견주는 단계가 필요하다.
