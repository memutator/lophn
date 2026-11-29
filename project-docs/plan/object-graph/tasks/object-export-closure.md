# object-export-closure

내보내기가 같은 그래프를 반대로 읽게 한다: 내보낼 것이 기대는 것(agent 정의 → skill, 앱, MCP 설정)을 선언에서 계산해 실을 수 있는 것은 싣고 다른 길로 가는 것(앱은 release로 간다)과 받는 쪽에 없는 것은 보이며, `settings export`가 그것을 보이게 한다. 내보내는 것에서 환경에 기대는 곳(보낸 쪽 home 경로가 든 줄, 그 밖의 절대 경로, 보낸 쪽 OS)을 글자 검색으로 찾아 표시하고, 받는 쪽이 적용할 때 그 목록을 follow-up으로 그 workspace의 agent에게 넘긴다.

- 단위: object-export (wave 3)
- 선행: object-graph-holes. 둘 다 `packages/shell/renderer/workspace/{source.ts,core-source.ts,fake-source.ts}`를 고친다(holes는 workflow mode key, closure는 내보내기 결과 type).
- 소유(이 task만 고친다):
  - `packages/core/main/daemon/wiring/export-closure.ts` (새 file. 내보낼 항목이 기대는 것을 읽는다. skeleton의 `packages/core/object-graph/closure.ts` 대신: 정한 것 1)
  - `packages/core/folder/settings-export.ts`, `packages/core/folder/export-environment.ts` (새 file. 환경에 기대는 곳 찾기), `packages/core/folder/folder_test.ts` (settings export test의 deps만)
  - `packages/protocol/folder/settings-export.ts`
  - `packages/core/main/daemon/wiring/folder.ts` (settings export service의 조립과 받는 쪽 follow-up), `packages/core/main/daemon/wiring/import-follow-up.ts` (새 file. follow-up 한 줄을 ledger에 쓴다)
  - `packages/cli/commands/settings.ts`
  - `packages/shell/renderer/workspace/sidebar/export-workflow-dialog.tsx`, `packages/shell/renderer/workspace/{source.ts,core-source.ts,fake-source.ts}` (`sendSettingsExport`의 결과 type), `packages/design/i18n/catalog/workflow.ts` (내보내기 창의 key)
- 읽을 것:
  - architecture: `project-docs/architecture/folder-sync.md`, `multi-computer.md`, `agent-definition.md`(agent 정의가 가리키는 skill·앱·MCP), `settings.md`
  - 제품 결정: `project-docs/products/roadmap/object-graph.md` "내보내는 길은 의존을 거의 모른다" 표, 모양 3(같이 갈 것, 환경 차이는 agent가 맞춘다, lophn이 구조로 아는 자리는 뿌리 기준으로 적는다), 정한 것 2·7·9, "다른 roadmap과 맞닿는 곳"의 "계정은 컴퓨터마다 따로다"
  - 본보기: `packages/core/main/daemon/wiring/cascade.ts`의 `persistFollowUps`(417-472. follow-up을 ledger에 바로 쓰고 `StateChanged(follow_ups)`를 낸다)
  - boundary·module: `boundary-catalog.yaml`의 `folder`, `core`(follow-ups), `coding-agent-cli`, `module-catalog.yaml`의 `packages/core/folder`(바닥: lophn-agent와 feature module을 import하지 않는다), `packages/core/follow-ups`
- 계약:
  - 쓰는 것: `packages/core/follow-ups/mod.ts`의 `insertFollowUp(tx, { workspace, origin, source_ref, title, body })`(origin `"cascade"`. `FOLLOW_UP_ORIGINS`는 고치지 않는다), agent 정의의 칸(`packages/protocol/lophn-agent/agent-values.ts`: `skills`(이름), `deployed_skills`(`{app, skill}`), `mcp_servers`(정의 file 안에 든다), `remote_apps`), workflow 정의(`packages/core/workflows/declaration.ts`의 `parseDeclaration`: `participants.<key>.agent`, step·참가자의 `credential`·`harness_account`. `object-kinds-workflow` 뒤의 모양).
  - 내놓는 것(`packages/protocol/folder/settings-export.ts`에 더한다):
    - `settingsExportDependencySchema = z.strictObject({ from: z.strictObject({ kind: settingsExportKindSchema, id }), to: z.strictObject({ kind: z.enum(["agent", "skill", "app"]), id, label: z.string().optional() }), state: z.enum(["carried", "added", "other_path", "not_found"]) })`. `carried`는 사람이 고른 항목, `added`는 기대는 것이라 같이 실은 항목, `other_path`는 다른 길로 가는 것(앱은 release와 folder sync), `not_found`는 이 컴퓨터에서 실을 것을 못 찾은 것.
    - `exportEnvironmentSchema = z.strictObject({ os: z.string(), home: z.string(), marks: z.array(environmentMarkSchema).max(200), truncated: z.boolean() })`, `environmentMarkSchema = z.strictObject({ item: z.strictObject({ kind: settingsExportKindSchema, id }), rel_path, line: z.number().int().min(1), text: z.string().max(200), why: z.enum(["home_path", "absolute_path", "account"]) })`.
    - `stagedSettingsBatchSchema`에 `dependencies: z.array(settingsExportDependencySchema).default([])`, `environment: exportEnvironmentSchema.nullable().default(null)`. `settings_export.send` 출력에 `dependencies`, `environment`. `settings_export.apply` 출력에 `missing: z.array(<dependency의 to>)`, `follow_up: idSchema("fup").nullable()`.
    - 받는 쪽에 없는 것은 막지 않고 알리고 보낸다(정한 것 9). 자동으로 바꿔 쓰는 장치는 만들지 않는다(정한 것 7).
- 등록할 것(lead가 고친다): `project-docs/flows/areas/app-runtime.yaml`의 `settings-export-send`(3253-3280. send의 같이 실음·환경 표시, apply의 `missing`과 follow-up을 step과 outcome으로), `areas/cli.yaml`의 `cli:settings.*` 줄은 그대로다.

## 할 일

지금 모양(조사 2026-11-29): `createSettingsExportService`(`core/folder/settings-export.ts:284`)의 `send`(607-700)는 사람이 고른 항목을 `loadLocalItem`(363-493)으로 읽어 batch(`StagedSettingsBatch`)로 보낸다. 기대는 것을 따라가지 않는다. 받는 쪽 `apply`(738-826)는 `applyOneItem`(495-605)으로 쓰고 `{applied, requires_permission_confirmation}`만 돌려준다. 환경을 보는 code는 없고 service의 deps에 home 경로도 OS도 없다(`homedir()`과 `process.platform`은 core main이 안다). 근거: roadmap "내보내는 길" 표의 `settings export` 줄.

1. protocol을 더한다(계약 "내놓는 것"). 새 칸은 `.default`를 가져 이미 받아 둔 `<data>/staged-settings/<stg>.json`도 그대로 읽힌다(옛 file은 새 모양의 빈 값이다. 옮기는 data step이 필요 없다). 근거: AGENTS.md "호환성".
2. 기대는 것을 읽는다: `wiring/export-closure.ts`의 `createDependencyReader(deps: { sql, agentDirectory })`가 `dependsOn(item: SettingsExportItem): readonly { kind: "agent" | "skill" | "app"; id: string; label?: string }[]`를 낸다. core main에 두는 까닭은 정한 것 1. 근거: roadmap 모양 3 "같이 갈 것"(agent 정의를 내보내면 그것이 기대는 skill, 앱, MCP 설정이 나온다).
   - agent 항목(file `<id>.md`): 정의를 `packages/core/lophn-agent/agents/definition-file.ts:315`의 `parseAgentFile`로 읽는다. `skills[]`마다 `{kind: "skill", id: name}`(내장 skill 이름은 뺀다: 받는 쪽에도 늘 있다. `protocol/lophn-agent/skill-settings.ts:55`의 `BUILTIN_SKILLS`), `deployed_skills[]`의 앱마다 `{kind: "app", id: app, label: <slug, ledger에서 읽히면>}`(겹치면 한 번). `mcp_servers`는 정의 file 안에 들어 같이 가므로 내지 않는다.
   - workflow 항목: `workflow.yaml`의 `participants.<key>.agent`(handle이나 id)를 agent directory로 id로 풀어 `{kind: "agent", id}`. 풀지 못하면 `{kind: "agent", id: <적힌 값>}`(뒤에서 `not_found`가 된다).
   - skill, project command, 권한 규칙 항목: 없다.
3. `core/folder/settings-export.ts`의 `send`가 같이 갈 것을 싣는다. deps에 `dependsOn`, `homeDir: string`, `platform: string`을 더한다. 근거: roadmap 모양 3("실을 수 있는 것은 싣고, 다른 길로 가는 것과 받는 쪽에 없는 것은 보인다"), 정한 것 9.
   - 사람이 고른 항목을 읽은 뒤, 항목마다 `dependsOn`을 부르고 닫힌 집합을 걷는다(같은 `kind:id`는 한 번). `agent`·`skill`이 이미 고른 항목이면 `carried`, 아니면 `loadLocalItem`(고른 `project`가 있으면 그 project 자리부터 지금 규칙 그대로)으로 읽어 되면 batch에 더하고 `added`(더한 항목도 걷는다), 안 되면 `not_found`. `app`은 늘 `other_path`.
   - 더한 항목도 지금의 크기 한도(16 MiB)와 `verifyItemFiles`를 지난다. 한도를 넘으면 지금처럼 오류다.
   - `findEnvironmentMarks`(4)로 batch의 모든 항목 file을 보고 `environment`를 싣는다. file 글은 고치지 않는다.
   - batch와 출력에 `dependencies`·`environment`를 싣는다.
4. `core/folder/export-environment.ts`: `findEnvironmentMarks(items, { home, os }): ExportEnvironment`(순수 함수). 근거: roadmap 모양 3 "찾아서 표시한다"(보낸 쪽 home 경로가 든 줄, 그 밖의 절대 경로, 보낸 쪽 OS. 고치지 않는다), "다른 roadmap과 맞닿는 곳"(workflow의 계정 참조는 받는 쪽에서 뜻이 없거나 다른 계정을 가리킨다).
   - file마다 줄마다 하나의 표시: 줄에 `home`(빈 글이나 `/`가 아닐 때)이 들면 `home_path`, 아니면 절대 경로 꼴(`/`로 시작하는 둘 이상 마디의 경로가 URL(`://`)의 일부가 아닌 것, `C:\` 꼴)이 있으면 `absolute_path`, workflow 항목의 `workflow.yaml`에서 `credential:`·`harness_account:` 값이 있는 줄이면 `account`. `~/`는 표시하지 않는다(home 기준이라 받는 쪽에서도 뜻이 있다).
   - `text`는 그 줄을 앞뒤 공백 없이 200자로 자른 것. 200개가 넘으면 앞 200개와 `truncated: true`.
5. 받는 쪽 `apply`가 없는 것을 알리고 follow-up을 쓴다. 근거: 정한 것 7(받는 쪽 agent에게 넘긴다. 지금 cascade의 의미적 인계와 같은 길), 정한 것 9(대상 없음으로 보이고 나중에 오면 이어진다).
   - `core/folder/settings-export.ts`의 `apply`: 적용한 항목에 걸린 dependency 가운데 `added`·`carried`가 아닌 것을 받는 쪽에서 본다. `app`은 deps `appExists(id)`(wiring이 ledger로 꽂는다)가 false면, `agent`·`skill`은 적용한 자리(그 project나 data root)에 그 이름이 없으면 `missing`에 넣는다. 막지 않는다.
   - 출력의 `missing`과 함께, 적용한 항목에 걸린 환경 표시나 `missing`이 하나라도 있으면 wiring이 follow-up을 쓴다(아래 6). 없으면 `follow_up: null`.
6. `wiring/import-follow-up.ts`: `writeImportFollowUp(deps: { ledgerPath, clock, ids, bus }, { workspace, batch, marks, missing }): Result<string>`. `persistFollowUps`(cascade.ts 417-472)의 꼴 그대로: `openConnection` → `BEGIN IMMEDIATE` → `insertFollowUp(tx, { workspace, origin: "cascade", source_ref: batch.id, title, body })` → `COMMIT` → `publishStateChanged(bus, now, [{ name: "follow_ups", id: null }])`. `workspace`는 apply의 `project`가 있으면 `{kind: "project", id}`, 없으면 Home(`null`). title은 `Check settings imported from <from_name>`, body는 보낸 쪽 OS와 home, 표시마다 `<kind>:<id> <rel_path>:<line> (<why>) <text>`, `missing`마다 한 줄, 끝에 "Nothing was rewritten. Change only what does not fit this computer, then tell the person what you changed. Missing ones connect when they arrive."(영어, agent가 읽는 글). `wiring/folder.ts`의 `settingsExportApply` handler(2408-2421)가 service의 결과 뒤에 부르고 id를 `follow_up`에 싣는다. 쓰기가 실패하면 log만 남기고 `follow_up: null`이다(적용은 이미 됐다). 근거: 정한 것 2.
7. `wiring/folder.ts`의 service 조립(1929-2046): `dependsOn`(2의 reader. sql은 그 wiring의 ledger 읽기, agent directory는 `wiring/lophn-agent-team.ts`의 `agentDirectory`), `homeDir: homedir()`, `platform: process.platform`, `appExists`를 더한다.
8. 보이는 곳. 근거: 이 계획 README(내보낼 때 기대는 것은 CLI와 workflow 내보내기 창에 보인다), `ui-design` 모든 화면의 규칙.
   - `packages/cli/commands/settings.ts`: `exportSettings`(367-400)의 `text`에 `Also sent: <kind>:<id>` (added), `Goes another way: app <label> (release)`, `Not found here: <kind>:<id>`, `Depends on this computer: N line(s)`와 앞 5줄(`<kind>:<id> <rel_path>:<line> <why>`). `staged`(402-424)의 batch 줄에 표시 수. `apply`(426-465)에 `Missing here: …`와 `Follow-up for the agent: <fup id>`. `content`는 route 결과 그대로다.
   - `export-workflow-dialog.tsx`: 보낸 뒤의 완료 글(152-154, 190-205) 아래에 같은 넷(같이 실은 것, 다른 길로 가는 것, 못 찾은 것, 환경 표시 수와 앞 몇 줄)을 목록으로 보인다. 비면 그 줄을 그리지 않는다. 글은 `packages/design/i18n/catalog/workflow.ts`의 새 key(`workflow.label.export-added`, `export-other-path`, `export-not-found`, `export-environment`).
   - `workspace/source.ts`(584-600)의 `sendSettingsExport` 결과에 `dependencies`·`environment`를 더하고 `core-source.ts`(739-770)·`fake-source.ts`를 맞춘다.
9. `core/folder/folder_test.ts`의 settings export test(2271, 2338, 2466의 `createSettingsExportService`)에 새 deps(빈 `dependsOn`, 고정 `homeDir`·`platform`, `appExists`)를 넣는다. 단정은 그대로다.

정한 것:

1. 기대는 것을 읽는 일은 `object-graph/closure.ts`가 아니라 core main의 `wiring/export-closure.ts`가 한다: 선언의 참조는 "누가 이것을 가리키나"(`find(q, target)`)만 답하고 "이것이 무엇을 가리키나"를 답하는 칸이 없다. 그 칸을 모든 file 참조에 더하면 이 task 하나가 쓰려고 계약과 wave 3의 다른 task(`object-graph-holes`, `object-export-copies`가 `declare.ts`를 고친다)를 건드린다. 내보낼 항목은 이미 손에 든 file이고, agent 정의와 workflow 정의의 parser는 `core/folder`(바닥)가 import할 수 없는 module에 있다. 그래서 parser를 쓸 수 있는 core main에 두고 service에 `dependsOn`으로 꽂는다.
2. follow-up은 적기만 하고 바로 agent에게 보내지 않는다(cascade의 `clean_up: "later"`와 같다): 받는 쪽에서 적용은 사람이 하는 일이고, 그 workspace의 agent는 follow-up 목록으로 받는다. origin은 `cascade`다(`FOLLOW_UP_ORIGINS`를 늘리면 `object-accounts-impact`가 고치는 `protocol/base/follow-ups.ts`와 겹친다). 쓰는 함수는 cascade.ts의 private 함수를 옮기지 않고 같은 꼴로 새 file에 둔다(cascade.ts는 같은 wave의 `object-accounts-impact`가 고친다. 둘이 merge된 뒤 lead가 하나로 합친다: 보고의 "넘길 줄").
3. 같이 싣는 것은 settings export가 이미 싣는 kind(agent, skill)뿐이고 사람이 고른 것처럼 받는 쪽의 확인(권한 칸, 덮어쓰기)을 그대로 지난다. 앱은 싣지 않는다(release와 folder sync가 실어 같은 id로 온다).
4. 환경 표시는 줄 하나에 하나, 200개까지다: 받는 쪽 agent가 file을 다 뒤지지 않게 하는 목록이고(roadmap 모양 3), 많으면 자리만 알면 된다.
5. lophn이 구조로 아는 자리를 뿌리 기준으로 적는 일(roadmap 모양 3 셋째 줄)은 하지 않는다: 지금 내보내는 항목에는 type이 붙은 경로 칸이 없다(agent, skill, workflow는 자유 글과 code, project command의 명령도 글이다). 찾으면 보고한다.
6. 위험 test는 없다: 이 task는 지우지 않고, 보낸 file 글은 sha256으로 이미 검사되며(`verifyItemFiles`), 받는 쪽의 권한 확인은 지금 test(`folder_test.ts:2271`)가 본다.

## 끝남

- `npm run check`가 통과한다.
- 위험 test: 없음(정한 것 6). 지금 settings export test가 그대로 선다.
- 남지 않음: 지우는 이름이 없다. `git diff`에 보낸 file 글(`files[].content`)을 고치는 code가 없다(roadmap 정한 것 7: 바꿔 쓰지 않는다).

## 보고

`.claude/skills/orchestrate/brief-template.md`의 "보고" 꼴을 따른다.

- 바꾼 file
- 통과한 check
- 등록할 것: 위 "등록할 것" 줄
- 안 쓰게 된 export
- 정한 것: 위 "정한 것" 밖에서 정한 것(절대 경로 꼴의 정규식, 내장 skill을 가린 목록)
- 넘길 줄: `wiring/import-follow-up.ts`와 `cascade.ts`의 `persistFollowUps`가 같은 일이다(lead가 합친다)
- 계약 바꾸기 요청
- **무겁게 짠 것**: `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: follow-up은 바로 agent에게 가지 않는다(정한 것 2). 그 밖에 없으면 "없음"
