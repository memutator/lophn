# plugin-harness-registry

harness를 아는 닫힌 목록(터미널 표 `HARNESS_ADAPTERS`·`HarnessId`, GUI 표 `GUI_HARNESSES`·`GuiHarness`·`GUI_HANDOFF`, runtime `HARNESS_RUNTIMES`·`HarnessRuntime`, 그 사이 짝 `HARNESS_ADAPTER_OF_RUNTIME`·`RUNTIME_OF_GUI`, ledger `sessions.harness`의 check)를 core의 harness 등록(`HarnessRegistry`)으로 바꾼다. 내장 25개(GUI 다섯)와 켜진 plugin의 `harness` 기여가 같은 등록에 선다. 이 task가 여는 깊이는 "선언의 data"다: plugin harness는 터미널 탭의 감지, hook 설치와 신호, Settings › Coding agents 목록에 선다. GUI adapter를 메시지로 다시 적는 것은 `plugin-harness-registry-messages`, 창과 폰이 등록을 읽는 것은 `plugin-harness-registry-screens`, plugin process가 adapter를 채우는 것은 `plugin-harness-load`다. 계획 `a2ui`의 `a2ui-harness-blocks`가 main에 올라간 뒤 연다.

- 단위: plugin-harness (wave 4)
- 선행: plugin-contract
- 소유(이 task만 고친다):
  - `packages/protocol/coding-agent/{coding-agents.ts,gui-harness.ts,handoff.ts,harness-adapter.ts,harness-id.ts,harness-process.ts,harnesses.ts,hook-signal.ts,hook-signal_test.ts,mod.ts,relay.ts,terminal-hook.ts}`
  - `packages/protocol/acp/harness-catalog.ts`
  - `packages/protocol/lophn-agent/{agent-values.ts,agent-sessions.ts,harness-host.ts,workspaces.ts}`
  - `packages/core/harness-registry/`(새 폴더)
  - `packages/coding-agent/harnesses/`
  - `packages/coding-agent/local/`
  - `packages/core/terminal-agents/{acp.ts,agent-state.ts,coding-connection.ts,coding-sessions.ts,gui.ts,harness-catalog.ts,harness-catalog_test.ts,hook-install.ts,open.ts,service.ts,tracker.ts}`
  - `packages/core/terminals/service.ts`
  - `packages/core/harness-gui/index.ts`
  - `packages/core/main/daemon/wiring/{terminal-agents.ts,harness-runners.ts,attention.ts}`
  - `packages/core/lophn-agent/session/{model.ts,open-harness-schema.ts,open-harness-schema_test.ts}`
  - `packages/core/storage/migration/schema-steps.lock.json`(끝에 한 줄 더하기만)
- 읽을 것:
  - 계약: `packages/protocol/plugins/declaration.ts`의 `harness` 기여(`id`, `label`, `icon`, `terminal: HarnessTerminal`, `gui`, `runtime`)와 `harnessTerminalSchema`, `packages/protocol/plugins/failures.ts`(place `harness:<id>`)
  - 제품 결정: `project-docs/products/roadmap/plugin.md`의 모양 5("길은 하나다", "붙는 깊이가 둘이다", "붙은 harness는 내장과 같은 자리에 선다"), 모양 6 끝(다른 컴퓨터의 session은 harness 이름과 icon을 data로 받는다), 정한 것 7·10·28, "다른 roadmap과 맞닿는 곳" 6(plugin harness는 계정 하나로 돈다)·9
  - architecture: `project-docs/architecture/terminal-agent.md`("hook 신호", "harness 표와 hook 설치"), `coding-agent.md`(hook 설치 규칙, 사람의 설정 file은 우리 항목만 고친다), `harness-gui.md`("팀원", 저장 모양의 `harness_gui`), `extension.md`(신뢰 전 무실행), `layers.md`
  - boundary·module: `project-docs/boundary-catalog.yaml`의 `coding-agent-harness-api`, `harness-host-interface`; `project-docs/module-catalog.yaml`의 `packages/core/terminal-agents`, `packages/coding-agent`
  - 본보기(코드): 터미널 표 `packages/protocol/coding-agent/harness-adapter.ts`(`HarnessAdapter`, `HARNESS_ADAPTER_OF_RUNTIME`, `hookStdout`), 감지 `packages/coding-agent/harnesses/detect.ts`(`detectOne`), 설치 `packages/coding-agent/harnesses/install.ts`, foreground 알아보기 `packages/protocol/coding-agent/harness-process.ts`(`harnessOfProcess`), 신호 `hook-signal.ts`(`hookSignalOf`), Settings 목록 `packages/core/terminal-agents/coding-connection.ts`, ledger step 꼴 `packages/core/lophn-agent/session/gui-member-schema.ts`, plugin 목록 `packages/core/plugins/host.ts`(`PluginHost.list()`·`source()`·`subscribe()`)
- 계약:
  - 쓰는 것: `PluginHost.list()`·`source()`·`subscribe()`, `PluginFailures.record`(`plugin-body`), 선언의 `harness` 기여.
  - 내놓는 것: core port `HarnessRegistry`(아래 "등록의 꼴"), Late key `harnessRegistry`, `coding_agents/list` 줄의 새 칸, 열린 id type(`HarnessId`, `GuiHarness`, `HarnessRuntime`이 문자열 id가 된다)과 순수 함수 `harnessOfRuntime`·`runtimeOfHarness`, ledger step `lophn-agent.sessions.open-harness`.

## 쓰는 곳 (2026-11-30, branch `plan/plugin`)

`grep -rnwE 'GuiHarness|GUI_HARNESSES|isGuiHarness|GUI_HANDOFF|HarnessRuntime|HARNESS_RUNTIMES|isHarnessRuntime|HARNESS_ADAPTERS|HARNESS_ADAPTER_OF_RUNTIME|HarnessId|HARNESS_IDS|harnessIdSchema|HARNESS_GUI_ADAPTERS|RUNTIME_OF_GUI|HarnessRuntimeAdapter|selectableRuntimes' packages tools tests`: 102 file, 511 줄(import 줄 포함).

| 영역 | file | 줄 | 누가 |
|---|---|---|---|
| `packages/protocol/coding-agent` | 13 | 77 | 이 task |
| `packages/protocol/acp` | 2 | 10 | `harness-catalog.ts` 이 task, `gui-session.ts` messages |
| `packages/protocol/lophn-agent` | 4 | 21 | 이 task |
| `packages/protocol/approvals` | 1 | 2 | 고칠 것 없음(`harnessIdSchema`가 넓어진다) |
| `packages/coding-agent/harnesses` | 8 | 57 | 이 task |
| `packages/coding-agent/local` | 3 | 18 | 이 task |
| `packages/core/terminal-agents` | 13 | 94 | 이 task(`member.ts`는 넘길 줄, `background.ts`·`background_test.ts`는 type만이라 고칠 것 없음) |
| `packages/core/main/daemon/wiring` | 11 | 47 | 이 task 셋, `harness.ts`·`session-lifecycle.ts`는 넘길 줄, 나머지(`jobs.ts`, `jobs-registration.ts`, `host-queue.ts`, `workflows.ts`, `workspace-reader.ts`, `acp-build.ts`)는 고칠 것 없음 |
| `packages/core/harness-gui` | 7 | 18 | `index.ts` 이 task, `adapter.ts`와 adapter 다섯은 messages |
| `packages/core/lophn-agent` | 6 | 14 | `session/model.ts` 이 task, 나머지(`isHarnessRuntime`만)는 고칠 것 없음 |
| `packages/core/workflows`, `packages/core/terminals`, `packages/base/install` | 3 | 8 | `terminals/service.ts` 이 task, 나머지 고칠 것 없음 |
| `packages/shell/renderer` | 25 | 122 | screens |
| `packages/shell/main` | 2 | 6 | screens |
| `packages/mobile/src` | 3 | 13 | screens |
| `tools/wireframes` | 1 | 4 | screens |

이름 문자열로 가르는 곳(`case "<이름>"`, `=== "<이름>"`, 다섯 이름과 `claude-code`): 22 file, 56 줄. 모두 그대로 둔다.
- 내장 하나의 동작(11 file, 30 줄): `terminal-agents/tracker.ts`·`service.ts`(agy), `protocol/coding-agent/hook-signal.ts`·`harness-process.ts`, `coding-agent/harnesses/{hook-bodies,install,uninstall}.ts`, `coding-agent/local/harness.ts`, `harness-gui/codex.ts`, renderer `vendor-icon/vendors.ts`·`agent-tab-fake-source.ts`. plugin harness는 어느 갈래에도 맞지 않아 기본 갈래로 간다.
- 계정(5 file, 14 줄): `core/harness-accounts/*`, `wiring/harness-accounts.ts`. 계정은 Claude Code·Codex 둘에 닫혀 있다(맞닿는 곳 6).
- harness가 아닌 model provider(5 file, 11 줄): `lophn-agent/providers/*`, `models/resolve.ts`. 폰 sample 1줄.

## 등록의 꼴

`packages/core/harness-registry/registry.ts`:

```ts
type HarnessEntry = {
  id: HarnessId;                 // 내장 id(`claude`) 또는 `plugin.<plugin>.<contribution id>`
  label: string;
  owner: { kind: "builtin" } | { kind: "plugin"; plugin: PluginId; sha256: string };
  icon_svg: string | null;       // plugin의 icon SVG를 `data:image/svg+xml;base64,…`로. 내장은 null(창의 vendor icon)
  terminal: HarnessAdapter;      // id·label을 채운 터미널 칸
  gui: HarnessGuiAdapter | null; // 내장 다섯은 `HARNESS_GUI_ADAPTERS`의 것. plugin은 `attachGui`가 붙인다
  runtime: string | null;        // agent 정의의 runtime 이름. 내장은 `claude-code` 등, plugin은 `runtime: true`이고 gui가 있을 때 id
};
type HarnessRegistry = {
  list(): readonly HarnessEntry[];
  entry(id: string): HarnessEntry | null;
  byRuntime(runtime: string): HarnessEntry | null;
  subscribe(listener: () => void): () => void;
  // `plugin-harness-load`가 plugin의 adapter를 붙이고 뗀다. 내장 id에는 아무 일도 하지 않는다.
  attachGui(id: string, adapter: HarnessGuiAdapter | null): void;
};
```

## 정한 것

- 닫힌 type은 이름을 두고 뜻을 연다: `HarnessId`·`GuiHarness`·`HarnessRuntime`은 문자열 id이고 있는지는 등록에 묻는다. 이름을 바꾸면 type만 쓰는 50여 file을 뜻 없이 고치게 되고, 이름의 뜻("harness id")은 그대로다(AGENTS.md "설계 방향": 개념은 하나로).
- plugin harness의 id는 `plugin.<plugin>.<contribution id>`다: 탭 kind·command id(`plugin.<plugin>.<id>`)와 같은 꼴이고 내장 id와 겹칠 수 없어 겹침 규칙이 필요 없다. 사람이 치는 것은 id가 아니라 `commands[0]`이다. `harnessIdSchema`는 `^[a-z][a-z0-9-]{0,63}$` 또는 `^plugin\.[a-z][a-z0-9-]{0,63}\.[a-z][a-z0-9-]{0,63}$`다.
- `isHarnessRuntime(runtime)`은 "`lophn`·`custom`이 아니고 비어 있지 않다"다. 그 runtime이 지금 쓸 수 있는지는 session을 열 때 `byRuntime`이 정한다. 그래서 plugin을 끈 동안에도 그 runtime의 agent 정의 file은 읽히고, 열 때 `unavailable`("harness <id> is not on")이다: 정의를 버리지 않고(사람의 data) 판정을 한 곳에 둔다. `isHarnessRuntime`만 쓰는 곳(prepare, card, definition-file, directory, lifecycle, workflows, jobs, workspace-reader, acp-build, 창)은 고칠 것이 없다.
- 내장 runtime과 터미널 id의 짝(`claude-code` ↔ `claude`)은 protocol의 순수 함수 `harnessOfRuntime(runtime)`·`runtimeOfHarness(id)`(내장 표에 없으면 그대로)로 둔다. plugin harness는 runtime과 id가 같다.
- 내장 `coding_*` agent(`CODING_BUILTINS`)는 내장 다섯에만 둔다: agent id에 점이 들 수 없고, roadmap이 연 자리는 "새 agent의 runtime 목록"이다. plugin harness agent는 사람이 정의 file로 만든다. `HARNESS_RUNTIMES`는 내장 목록으로 남아 `isBuiltinHarness` 같은 내장 판정이 그대로 쓴다.
- 등록에 서는 plugin harness는 `PluginHost.list()`에서 `state: "on"`인 기계 plugin의 것뿐이다. 승인 안 됨·바뀜·꺼짐·계약 판이 다른 plugin의 harness는 감지·hook 설치·신호 어디에도 쓰이지 않는다: hook 설치는 사람의 harness 설정 file을 쓰는 일이라 승인한 선언만 쓴다(`extension.md` 신뢰 전 무실행).
- plugin harness의 home 기준 자리(`hook.path`, `managed_json.settings`, `yaml_hooks.allowlist`, `skill_dir`)는 상대 경로이고 `..` 마디가 없어야 한다. 아니면 그 harness는 서지 않고 `contract`/`declaration_invalid`(place `harness:<id>`)를 한 번 남긴다: plugin 선언이 home 밖 file을 쓰게 하지 않는다(AGENTS.md "폴더 밖 쓰기").
- plugin harness의 `terminal.stdout`은 쓰지 않는다: `lophn hook`은 core를 부르지 않는 CLI process이고 plugin 표를 모른다. 비어 있지 않으면 `contract`/`declaration_invalid` 한 줄("stdout is not used for plugin harnesses")을 남기고 harness는 선다. stdout이 없으면 막는 harness는 hook으로 붙이지 못한다(알려진 한계).
- CLI의 `harness.detect|refresh|install|uninstall|status|sync_skills`는 내장 표 밖 id에 core가 넘긴 터미널 칸을 쓴다(입력 `adapters: HarnessAdapter[]`, 켜진 plugin harness의 것만). CLI가 plugin 폴더를 스스로 읽으면 승인을 다시 짜야 한다.
- `lophn hook <plugin harness> lophn-gui -- <args>`는 args를 풀지 않고 넘기고 core(`terminal-agents/gui.ts`)가 등록의 `session.resume`로 resume id를 찾는다: CLI process에는 plugin 표가 없다.
- `coding_agents/list`가 등록을 data로 낸다(`reads: ["plugins"]`): 창·폰·다른 컴퓨터가 harness 이름과 icon을 그 컴퓨터의 선언에서 받는다(roadmap 모양 6). plugin 목록이 바뀔 때 이미 `StateChanged plugins`가 나므로 새 이름을 만들지 않는다.
- plugin harness icon은 `<img>`가 그리는 data URL로 싣는다(32 KiB까지, 넘으면 null과 `contract`/`declaration_invalid`): shell protocol에 file 길을 새로 열지 않고, `<img>`는 SVG 안 script를 돌리지 않는다(계약 정한 것). 읽는 것은 `PluginHost.source(plugin).dir`의 그 file이고 hash를 본 뒤의 내용이다.
- ledger `sessions.harness`의 check를 "null 또는 1~200자"로 넓히는 새 step을 낸다: plugin runtime agent의 session 행이 들어가야 한다. 낸 step(`gui-member`)은 고치지 않는다(AGENTS.md "호환성").
- plugin harness는 계정 칸이 없다: `harness_account`는 늘 null이고 계정 env를 넣지 않는다(맞닿는 곳 6). `ACCOUNT_HARNESSES`는 그대로 닫혀 있다.

## 할 일

선행 확인: `plugin-contract`·`plugin-body`가 main에 있고(`PluginHost`, `harnessTerminalSchema`), 계획 `a2ui`의 `a2ui-harness-blocks`가 main에 있다(`packages/core/harness-gui/a2ui-blocks.ts`). 이 task는 adapter 다섯과 `adapter.ts`를 고치지 않는다(`plugin-harness-registry-messages`).

1. protocol의 id를 연다(근거 정한 것 1·2·3·4, `coding-agent-harness-api`).
   - `harness-id.ts`: `HARNESS_IDS`는 내장 25개 목록으로 두고 `harnessIdSchema`를 정한 것의 꼴(`z.string().regex(HARNESS_ID)`)로, `HarnessId = string`.
   - `gui-harness.ts`: `GuiHarness = HarnessId`. `GUI_HARNESSES`·`isGuiHarness`·`GUI_HANDOFF`는 창·폰·adapter가 아직 쓰므로 두되 주석에 "내장 다섯. core는 `HarnessRegistry`를 쓴다"를 적는다(screens와 messages가 끊은 뒤 lead가 지운다, 보고).
   - `harness-adapter.ts`: `HARNESS_ADAPTERS`는 내장 표로 둔다(type `Readonly<Record<string, HarnessAdapter>>`). `HARNESS_ADAPTER_OF_RUNTIME`을 쓰는 곳을 `harnessOfRuntime`·`runtimeOfHarness`(이 file에 새로)로 바꾼다. `canDeliverMessages(id)`·`hookStdout`은 표 row를 받는 꼴(`canDeliverMessages(adapter)`)로 바꾼다. `hookStdout(harness, event)`는 내장 표만 본다(정한 것 stdout).
   - `harness-process.ts`(`harnessOfProcess` 등), `hook-signal.ts`(`hookSignalOf`), `handoff.ts`(`codingCommand`·`handoffCommand`), `terminal-hook.ts`(`parseGuiLaunchArgs`): `HARNESS_ADAPTERS[id]`를 직접 읽지 않고 row(또는 row 목록)를 인자로 받는다. 내장만 아는 갈래(agy, codex)는 그대로 둔다("쓰는 곳"의 이름 문자열).
   - `coding-agents.ts`: `harnessSettingsViewSchema`에 `owner`(`{kind: "builtin"} | {kind: "plugin", plugin, sha256}`), `icon_svg`, `commands`, `session_prompt`(`string[] | null`), `gui`(`{handoff, catalog_scope} | null`), `runtime`(`string | null`)를 더하고 `codingAgentsList`·`codingAgentsRefresh`에 `reads: ["plugins"]`.
   - `packages/protocol/acp/harness-catalog.ts`: `z.enum(GUI_HARNESSES)`를 `harnessIdSchema`로. GUI가 없는 id는 handler가 `invalid_input`(지금 enum이 걸러 낸 것과 같은 code)이다.
   - `packages/protocol/lophn-agent/agent-values.ts`: `agentRuntimeSchema = z.union([z.enum(["lophn", "custom"]), harnessRuntimeIdSchema])`(id 꼴은 `harnessIdSchema`와 같다), `isHarnessRuntime`은 정한 것 3, `selectableRuntimes()`는 지운다(쓰는 곳이 등록의 `runtime` 목록으로 간다; 남이 쓰면 보고). `agent-sessions.ts`·`harness-host.ts`의 `z.enum(HARNESS_RUNTIMES)`를 runtime id 꼴로. `workspaces.ts`의 `CODING_BUILTINS`는 `harnessOfRuntime`로 짓는다(내장 다섯 그대로).
2. 등록 `packages/core/harness-registry/`(새 module; 근거 roadmap 모양 5 "길은 하나다", 정한 것 6·7·8·12).
   - `registry.ts`: `createHarnessRegistry({builtinGui, plugins, failures, readFile})`. `builtinGui`는 `HARNESS_GUI_ADAPTERS`(값만 쓴다; messages가 그 값을 메시지 client로 바꾼다), `plugins`는 `() => PluginHost | null`(plugin wiring이 없을 때도 선다). 내장 25개는 `HARNESS_ADAPTERS`에서, plugin harness는 켜진 기계 plugin의 `harness` 기여에서 짓는다(`terminal`은 `{id, label, ...contribution.terminal}`). `PluginHost.subscribe`로 다시 짓고 바뀌면 listener를 부른다. 실패는 그 plugin의 `PluginFailures.record`로(같은 plugin·hash·기여·code는 한 번).
   - `paths.ts`: 정한 것 7의 home 기준 자리 검사(순수 함수).
   - `mod.ts`: 내보내기.
3. core의 쓰는 곳을 등록으로(근거 `terminal-agent.md`, 정한 것 6·10·11).
   - `packages/core/main/daemon/wiring/terminal-agents.ts`: 등록을 만들어 `ctx.provide("harnessRegistry", ...)`(Late key는 lead, 보고). `HARNESS_ADAPTERS[harness as HarnessId]`·`RUNTIME_OF_GUI`·`HARNESS_ADAPTER_OF_RUNTIME`·`isGuiHarness`를 `registry.entry(id)`·`runtimeOfHarness`·`entry.gui !== null`로.
   - `packages/core/terminal-agents/`: `service.ts`(`sessionOfProcess`·`launchArgsOfProcess`·`hookSignalOf`에 등록 row), `tracker.ts`(foreground 알아보기에 `registry.list()`의 터미널 칸), `gui.ts`(`isGuiHarness` → `entry.gui`, plugin harness의 resume id 풀기는 정한 것 10), `open.ts`(`isGuiHarness`, `commands[0]`), `coding-sessions.ts`(label, `GUI_HANDOFF[harness]` → `entry.gui?.handoff`), `agent-state.ts`(label), `coding-connection.ts`(`HARNESS_IDS.map` → 등록 목록, 1의 새 칸, plugin row를 CLI 감지 입력 `adapters`로), `hook-install.ts`(같이 `adapters`), `harness-catalog.ts`(`z.enum(GUI_HARNESSES)` → id 꼴, 모르는 id는 `invalid_input`), `acp.ts`(type).
   - `packages/core/harness-gui/index.ts`: `HARNESS_GUI_ADAPTERS[harness]` 대신 deps의 `adapterOf(harness): HarnessGuiAdapter | null`을 쓴다. null이면 handle을 열고 `fail`로 "harness <id> has no GUI"를 보인다. `wiring/harness-runners.ts`가 `adapterOf: (h) => ctx.peek.harnessRegistry?.entry(h)?.gui ?? null`과 catalog의 `scopeOf`·`fetchCatalog`를 같은 길로 넘긴다.
   - `packages/core/terminals/service.ts`, `wiring/attention.ts`: 표 직접 읽기를 등록·`harnessOfRuntime`로. 넘길 줄 `wiring/session-lifecycle.ts:112`의 `HARNESS_ADAPTER_OF_RUNTIME[runtime]`를 `harnessOfRuntime(runtime)`로(계획 `object-graph`의 `object-graph-archive`가 이 file을 고친다).
   - 넘길 줄: `packages/core/terminal-agents/member.ts`의 `RUNTIME_OF_GUI`·`GUI_OF_RUNTIME`을 `runtimeOfHarness`·`harnessOfRuntime`로(몇 줄), `packages/core/main/daemon/wiring/harness.ts:259`의 `HARNESS_ADAPTER_OF_RUNTIME[row.harness]`를 `harnessOfRuntime(row.harness)`로. 두 file은 계획 `object-graph`의 `object-accounts-impact`가 고치므로 그 밖은 건드리지 않는다.
4. CLI 쪽(근거 정한 것 9·10, `coding-agent.md` hook 설치 규칙).
   - `packages/coding-agent/local/harness-run.ts`·`harness.ts`: `harness.*` 입력에 `adapters?: HarnessAdapter[]`(zod는 `harnessTerminalSchema`에 `id`·`label`을 더한 것)를 받고, 내장 표 밖 id는 거기서 찾는다. 없으면 `invalid_input`.
   - `packages/coding-agent/harnesses/`(`detect.ts`, `install.ts`, `uninstall.ts`, `hook-bodies.ts`, `json-hooks.ts`, `jsonc-hooks.ts`, `install-common.ts`): `HARNESS_ADAPTERS[harness]`를 넘겨받은 row로. hook 본문의 명령은 지금처럼 `lophn hook <id> <event>`이고 id의 점은 그대로 쓴다.
   - `packages/coding-agent/local/hook.ts`: `harnessIdSchema`가 넓어진 것으로 plugin id를 받는다. stdout은 내장만(정한 것 8), `lophn-gui` args는 plugin id면 풀지 않고 넘긴다(정한 것 10).
5. ledger step(근거 AGENTS.md "호환성", 정한 것 13, 본보기 `gui-member-schema.ts`).
   - `packages/core/lophn-agent/session/open-harness-schema.ts`: step `lophn-agent.sessions.open-harness`. 지금 `sessions` 표(마지막 step들이 더한 칸까지 `sqlite_master`가 아니라 step 목록에서 읽어 맞춘다)를 그대로 다시 짓고 `harness` check만 `harness is null or length(harness) between 1 and 200`으로. index·trigger도 옮긴다.
   - `schema-steps.lock.json` 끝에 `{id, sha256}`을 더한다. step을 `WIRINGS` 맨 뒤 wiring의 `schemaStepsAfterTeams` 끝에 올리는 것은 lead다(보고).
   - `packages/core/lophn-agent/session/model.ts`: `harness: HarnessRuntime | null`의 읽기 그대로(type이 넓어졌다).
6. 위험 test(`write-test`: 권한·sandbox 경계와 data). subprocess를 띄우지 않는다: `PluginHost`·`PluginFailures`는 가짜, file은 임시 폴더.
   - `packages/core/harness-registry/registry_test.ts`: 준비 한 번에 표로 본다. 켜진 plugin의 harness는 `plugin.<plugin>.<id>`로 서고 승인 안 됨·바뀜·꺼짐·`invalid` plugin의 harness는 목록·`entry`·`byRuntime`에 없다. `hook.path`·`skill_dir`가 절대 경로이거나 `..`를 가진 harness는 서지 않고 실패 한 줄이 남는다. `runtime: true`라도 gui가 없으면 `runtime`이 null이고 `attachGui` 뒤에는 id다. 내장 다섯의 `byRuntime("claude-code")`는 `claude`다.
   - `packages/core/lophn-agent/session/open-harness-schema_test.ts`: 앞 step까지 지은 DB에 행 몇 개(내장 harness, null, `harness_gui` 1)를 넣고 step을 돌린 뒤 모든 칸이 같고, `plugin.x.y`를 harness로 넣을 수 있으며 빈 글은 거절된다. 본보기는 `grep -rln "schemaSteps\|SchemaStep" packages/core --include=*_test.ts`로 찾는다.
   - `packages/protocol/coding-agent/hook-signal_test.ts`, `packages/coding-agent/harnesses/install_test.ts`, `packages/core/terminal-agents/harness-catalog_test.ts`는 바뀐 signature에 맞춰 고치기만 한다.
7. `project-docs/flows/`를 고친다(`flows` skill: 실패 갈래와 동작이 바뀌었다).
   - `areas/harness.yaml`: `coding-agents-read`·`coding-agents-refresh`에 "켜진 plugin의 harness가 `plugin.<plugin>.<id>`로 같은 목록에 선다(owner·icon·gui·runtime 칸)" step, `terminal-hook-install`에 "plugin harness는 core가 넘긴 터미널 칸으로 설치하고, home 밖 자리는 등록에 서지 않는다" step, `harness_catalog/read`의 flow에 GUI 없는 id의 `invalid_input`, `terminal-hook-forward`에 "plugin harness는 stdout을 쓰지 않는다" step, `harness-gui-open`에 outcome `no-gui`(등록에 GUI가 없는 harness: handle을 열고 끝난 turn으로 보인다).
   - `areas/plugins.yaml`: `system:plugin-harness-terminal`(actor system: 켜진 plugin의 harness가 등록에 선다·자리 검사로 서지 않는다; outcome `registered`, `refused`; risk `permission`, `sandbox`; observe `log:plugins`, `event:StateChanged`).
   - `tests/core-rest.yaml`에 `registry_test.ts`·`open-harness-schema_test.ts`와 `covers`.
   - `node tools/flows.ts check`.

## 끝남

- `npm run check`가 통과한다.
- 위험 test: "켜지지 않은 plugin의 harness는 등록에 서지 않아 감지·hook 설치·신호에 쓰이지 않고, 켜진 plugin의 harness는 `plugin.<plugin>.<id>`로 선다."
- 위험 test: "plugin harness의 hook·skill 자리가 절대 경로이거나 `..`로 home을 벗어나면 그 harness는 서지 않고 `contract` 실패 한 줄이 남는다."
- 위험 test: "`open-harness` step 뒤 기존 sessions 행의 모든 칸이 그대로이고 plugin runtime 이름을 harness로 쓸 수 있다."
- 남지 않음: `grep -rnE "HARNESS_ADAPTER_OF_RUNTIME|RUNTIME_OF_GUI|selectableRuntimes|z\.enum\((GUI_HARNESSES|HARNESS_RUNTIMES)\)" packages/core packages/protocol packages/coding-agent`가 0줄이다. `grep -rn "HARNESS_GUI_ADAPTERS\|isGuiHarness\|GUI_HANDOFF" packages/core packages/coding-agent`는 `packages/core/harness-gui/{adapter.ts,claude.ts,codex.ts,opencode.ts,omp.ts,antigravity.ts}`(messages의 것)와 `wiring/terminal-agents.ts`의 등록 만들기 한 줄 밖에서 0줄이다.

## 보고

`.claude/skills/orchestrate/brief-template.md`의 "보고" 꼴을 따른다.

- 등록할 것: `packages/core/main/daemon/wiring/context.ts`(Late key `harnessRegistry`), `WIRINGS` 맨 뒤 wiring의 `schemaStepsAfterTeams`에 `openHarnessSchemaSteps`, `project-docs/module-catalog.yaml`(`packages/core/harness-registry`), `packages/protocol/coding-agent/mod.ts`의 새 내보내기(이 task 소유지만 다른 task가 기대므로 적는다), `project-docs/flows/`.
- 안 쓰게 된 export: core가 끊은 `GUI_HARNESSES`·`isGuiHarness`·`GUI_HANDOFF`·`HARNESS_RUNTIMES`의 남은 쓰는 곳(창·폰·adapter)을 file로 적는다.
- 넘길 줄: `terminal-agents/member.ts`, `wiring/harness.ts`, `wiring/session-lifecycle.ts`에 바꾼 줄.
- 계약 바꾸기 요청: `harnessTerminalSchema`가 id·label 없이 CLI 입력에 쓰기 어려우면.
- **무겁게 짠 것**, **알려진 미완 동작**: 적어도 plugin harness의 hook stdout을 쓰지 않는 것, 다른 컴퓨터의 창이 plugin harness label을 그 컴퓨터의 `coding_agents/list`로만 아는 것, 꺼진 plugin의 harness가 남긴 hook 항목은 지우지 않는 것(hook은 모르는 id로 오면 core가 버린다).
