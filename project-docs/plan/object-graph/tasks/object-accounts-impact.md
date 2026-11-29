# object-accounts-impact

provider 계정과 harness 계정을 지우거나 이름을 바꿀 때의 영향을 그래프에서 읽어 보이고 넘긴다: `impact.read`가 계정에 답하고 Settings의 두 Remove가 그 영향으로 확인 창을 띄우며, 계정을 가리키는 workflow 정의(이름 참조, `hand_off`)를 follow-up으로 agent에게 넘기고, 고정한 harness 계정이 지워진 session의 background turn을 다른 읽는 쪽과 같은 글로 멈춘다.

- 단위: object-kinds (wave 3)
- 선행: object-kinds-accounts, object-kinds-workflow, object-graph-archive, agent-memory-screen. 계정 kind와 session 고정 참조(accounts), workflow 정의 → 계정 참조(workflow), `wiring/harness.ts`(archive), i18n `agents.ts`의 key(memory-screen) 위에 서고, `cascade.ts`·`workspace-reader.ts`를 workflow 뒤에 이어 고친다.
- 소유(이 task만 고친다):
  - `packages/protocol/lophn-agent/follow-ups.ts` (`impactTargetSchema`의 계정 갈래), `packages/protocol/base/follow-ups.ts` (`DECLARED_REF_KINDS`의 `workflow_account`)
  - `packages/protocol/lophn-agent/providers.ts`, `packages/protocol/coding-agent/harness-accounts.ts` (지우기 입력의 `clean_up`)
  - `packages/core/main/daemon/wiring/workspace-reader.ts` (`scanImpact`의 계정 갈래)
  - `packages/core/main/daemon/wiring/{cascade.ts,cascade_test.ts}` (`createDeleteCascadeWriter`의 계정 갈래. test는 새 file)
  - `packages/core/main/daemon/wiring/harness.ts` (background session의 `env`), `packages/core/harness-accounts/launch.ts`, `packages/core/main/daemon/wiring/harness-accounts.ts` (`known`), `packages/core/terminal-agents/{member.ts,background.ts}` (env가 실패하면 turn 앞에서 멈춤)
  - `packages/shell/renderer/desktop/settings/connections/{accounts-section.tsx,source.ts,core-source.ts}`, `packages/shell/renderer/desktop/settings/providers/{provider-list.tsx,settings-source.ts,core-source.ts}` (Remove 확인 창)
  - `packages/design/i18n/catalog/agents.ts` (여러 task가 key만 더하는 file)
- 읽을 것:
  - architecture: `project-docs/architecture/settings.md`(Providers·Coding agents 계정 화면), `coding-agent.md`·`harness-gui.md`(계정 폴더, 사람의 기본 폴더), `workspace-session.md` "session의 계정", `workflow.md`(step·참가자의 `credential`), `ui-kit.md`
  - 제품 결정: `project-docs/products/roadmap/object-graph.md` "다른 roadmap과 맞닿는 곳"의 multi-account 표(workflow 정의 → 계정은 이름 참조: 선언하고, 지우거나 이름을 바꿀 때 영향 조회에 나오게 하며, 고치는 일은 agent에게 넘긴다. session → 계정은 읽는 쪽이 turn을 멈춘다), 모양 2 "미리 보기", 정한 것 5(의미적 인계는 지금의 cascade가 한다)
  - change-log `project-docs/products/change-log/0.23/workspace-lifecycle-platform-update-cascade.yaml`(영향 조회와 인계의 세 단계), `0.23/multi-account-registration.yaml`
  - 본보기(화면): `packages/shell/renderer/shell/delete-app-dialog.tsx`와 `cascade-delete-confirm.tsx`(`useImpact`, `CascadeDeleteActions`, `CascadeImpactDetails`), `ui-design` skill
  - boundary·module: `boundary-catalog.yaml`의 `harness-accounts`, `models`, `core`(follow-ups), `shell`, `module-catalog.yaml`의 `packages/core/main`, `packages/core/terminal-agents`, `packages/shell/renderer`
- 계약:
  - 쓰는 것: `object-graph-declare`의 `ObjectPreview`(`action`에 `rename`이 더해진 꼴)와 `ObjectGraphMain.preview`, `object-graph-run`의 실행, `object-kinds-accounts`의 kind `provider_account`·`harness_account`와 `lophn-agent.sessions.credentials`·`lophn-agent.sessions.harness_account` 참조, `object-kinds-workflow`의 workflow 정의 → provider 계정·harness 계정 참조(`by: "name"`, `hand_off`), `packages/core/follow-ups/mod.ts`의 `insertFollowUp`(origin `cascade`).
  - 내놓는 것: `impact.read`의 계정 target(`{kind: "provider_account", credential, action?}`, `{kind: "harness_account", account, action?}`, `action`은 `"delete" | "rename"`이고 없으면 delete), 계정 지우기 route의 `clean_up` 입력, 계정 지우기·이름 바꿈 뒤의 follow-up, background harness turn의 멈춤.
- 등록할 것(lead가 고친다): `project-docs/flows/`(route 결과·오류가 바뀌는 flow).

## 할 일

1. `impact.read`의 target에 계정을 더한다. 근거: roadmap multi-account 표("영향 조회에 나오게"), declare 정한 것("미리 보기는 route를 새로 열지 않고 `impact.read`가 `immediate`를 그것에서 만든다").
   - `packages/protocol/lophn-agent/follow-ups.ts`의 `impactTargetSchema`에 `{kind: "provider_account", credential: idSchema("crd"), action: z.enum(["delete", "rename"]).optional()}`와 `{kind: "harness_account", account: idSchema("hac"), action: …optional()}`를 더한다.
   - `packages/protocol/base/follow-ups.ts`의 `DECLARED_REF_KINDS`에 `workflow_account`(workflow 정의의 step·참가자 `credential`이 그 계정을 가리킨다)를 더한다.
2. `packages/core/main/daemon/wiring/workspace-reader.ts`의 `scanImpact`에 계정 갈래를 더한다. 근거: 같은 file의 workflow 갈래(같은 꼴의 출력), 모양 2 "미리 보기".
   - `target_label`은 kind 선언의 `label`(없으면 `not_found`).
   - `immediate`는 `ctx.objects.preview(q, ref, action)`의 groups에서 만든다: 정리(`harness-accounts.folder`, `lophn-agent.provider_secrets`)는 "계정 폴더", "저장된 로그인·key"로, `kept`인 session 고정은 "이 계정을 쓰는 session N개는 남고 다음 turn에서 멈춘다"로. 글은 이웃 갈래처럼 영어 한 줄씩이다.
   - `impact.declared`는 workflow 정의 → 계정 참조의 전체 목록이다(preview의 `examples`는 다섯까지라 쓰지 않는다): `OBJECT_DECLARATIONS`에서 그 참조(이름은 `object-kinds-workflow`가 정한 것)의 `find`를 불러 workflow마다 `{kind: "workflow_account", workspace: {kind: "project", id}, workspace_name, label: <workflow 이름>, detail: <step·참가자 이름>}`. workflow의 project를 찾는 길은 그 선언이 주는 것을 쓴다(없으면 보고의 "계약 바꾸기 요청").
   - 권한 검사(`isImpactReaderAllowed`: 사람과 Home agent)는 그대로다.
3. 계정 지우기·이름 바꿈의 `hand_off`를 follow-up으로 넘긴다. 근거: roadmap 정한 것 5("hand_off의 실행은 지금의 cascade가 한다"), `cascade.ts`의 app·agent 갈래.
   - `packages/protocol/lophn-agent/providers.ts`의 `removeProviderCredential` 입력과 `packages/protocol/coding-agent/harness-accounts.ts`의 `removeHarnessAccount` 입력에 `clean_up: cleanUpModeSchema.optional()`을 더한다(app·agent 지우기와 같은 칸). 생략이면 지금 `resolveCleanUpMode`대로다.
   - `packages/core/main/daemon/wiring/cascade.ts`의 `createDeleteCascadeWriter`에 갈래 넷: `removeProviderCredential`, `removeHarnessAccount`는 지우기 앞에 `scanTargetImpact`(1의 target, action delete)로 영향을 읽고, 성공하고 replay가 아니면 `runDeleteCascade`로 workflow가 있는 project마다 follow-up을 쓴다. `renameProviderCredential`, `renameHarnessAccount`는 바꾸기 앞에 action rename으로 읽고 성공하면 clean_up `later`로 같은 길을 탄다. `sourceRefOf`에 `provider_account:<crd>`, `harness_account:<hac>`. 인계 글(`buildDeleteHandoffBody` 꼴)은 "계정 <label>이 지워졌다/이름이 <새 이름>으로 바뀌었다. 이 workflow의 step·참가자 `credential`이 그 계정을 <옛 이름>으로 가리킨다. 다른 계정으로 바꾸거나 새 이름으로 고친다"를 말한다.
   - `disconnectProvider`는 갈래에 넣지 않는다(아래 "정한 것").
4. 고정한 harness 계정이 지워진 session의 background turn을 멈춘다. 근거: roadmap multi-account 표("고정한 계정이 지워지면 다른 계정으로 넘어가지 않고 그 session의 turn을 멈춘다"), `terminals/routes.ts`의 같은 판정과 글.
   - `packages/core/harness-accounts/launch.ts`: `HarnessAccountLaunch`에 `known(runtime, account): boolean`(account가 null이면 true, 아니면 레지스트리에 그 harness의 행이 있다)을 더하고 `envOf` 주석의 "계정이 지워졌어도 그 폴더를 가리킨다"를 "부르는 쪽이 `known`으로 먼저 본다"로 고친다.
   - `packages/core/main/daemon/wiring/harness-accounts.ts`: `known`을 ledger snapshot으로 구현한다.
   - `packages/core/main/daemon/wiring/harness.ts`의 `env(session)`: `Result<Record<string, string>>`를 돌려준다. 행의 `harness_account`가 있고 `known`이 false면 `err({code: "not_found", message: "The account this session started with was removed. Add it again in Settings › Coding agents to continue this session."})`(`terminals/routes.ts`와 같은 글). `prepare`·`envOf`는 그 뒤에만 부른다.
   - `packages/core/terminal-agents/member.ts`의 `env?` type을 `Promise<Result<Readonly<Record<string, string>>>>`로, `background.ts`는 실패면 보내기 앞에서 `failBeforeSend`로 그 글과 함께 끝낸다(까닭 값은 이웃의 `unconfigured`를 쓴다). GUI 탭 팀원(`member.ts`의 다른 부름)도 같은 결과를 따른다.
5. Settings의 두 Remove가 영향을 보이는 확인 창을 띄운다. 근거: `settings.md`의 계정 화면, 본보기 `delete-app-dialog.tsx`(영향이 1곳 이상이면 `[Delete & clean up now]`·`[Delete only]`, 없으면 확인 하나), `ui-design` skill.
   - `ui-design` skill대로 `tools/wireframes/pages/screens/settings.tsx`의 Providers 줄과 Coding agents Accounts 줄에 Remove 확인 창 frame을 먼저 더하고 옮긴다(이 file은 계획 `plugin`의 `plugin-settings-list`도 고친다. 보고의 "넘길 줄").
   - `connections/accounts-section.tsx`: menu의 [Remove]가 곧바로 지우지 않고 확인 창을 연다. 창은 `useImpact({kind: "harness_account", account})`의 `immediate`와 `CascadeImpactDetails`를 보이고, 고른 `clean_up`으로 `source.removeAccount(account, cleanUp)`를 부른다. `connections/source.ts`·`core-source.ts`가 `clean_up`을 싣는다. 지우지 못하면(`profile_in_use` 등) 창 안에 그 글을 보인다.
   - `providers/provider-list.tsx`: [Remove]도 같은 꼴(`{kind: "provider_account", credential}`), `providers/settings-source.ts`·`core-source.ts`의 `removeCredential`이 `clean_up`을 싣는다.
   - 글은 `packages/design/i18n/catalog/agents.ts`에 key만 더한다(이웃 `settings.*` key 꼴).
   - Rename 창은 바꾸지 않는다(아래 "정한 것").
6. 위험 test를 쓴다(`write-test`). 준비는 SQLite 하나, 임시 project 폴더 하나(workflow 정의 하나가 step `credential`로 계정 label을 적는다)와 가짜 follow-up 받는 쪽이다.
   - `packages/core/main/daemon/wiring/cascade_test.ts`(새 file): provider 계정을 `clean_up: "later"`로 지우면 그 project에 follow-up 하나가 생기고, 같은 요청을 다시 보내면(replay) 둘째가 생기지 않는다. 입력(writer 앞 처리기)부터 follow-up 행까지 한 번 잇는다.
   - background 멈춤은 test하지 않는다(사용자 data·권한·secret이 아니고, 같은 판정이 `terminals/routes.ts`에 있다).
7. `project-docs/flows/`. 근거: `flows` skill. 이 task가 고친다: `areas/agents.yaml`의 `impact-read`(target 계정 둘, action), `areas/harness.yaml`의 `harness-account-remove`·`harness-account-rename`(follow-up, `clean_up`), `harness-background-turn`(outcome `account-removed`: `code` 없이 turn이 보내기 앞에서 끝남, `observe: [ledger:turns, response]`), `areas/models.yaml`의 `provider-remove-credential`·`provider-rename-credential`(follow-up), Settings 확인 창의 `ui:` flow(계정 Remove), 새 test file의 `tests/<group>.yaml` 줄. route 이름은 바뀌지 않아 등록과 상관없이 check가 본다.

### 정한 것

- 이름 바꿈의 follow-up은 늘 `later`로 쓰고 Rename 창에 영향 창을 더하지 않는다: 이름 바꿈은 지우지 않아 되돌릴 수 있고, 바로 넘길지 묻는 창을 하나 더 두면 Rename이 무거워진다. 사람은 follow-up 목록과 Home agent로 본다.
- `disconnectProvider`는 계정 갈래에 넣지 않는다: 지금 확인 창(사람 결정 증거)을 따로 거치는 길이고, 그 provider의 모든 계정을 지운다. 그 영향은 provider 단위 확인 창의 일이라 이 task 밖이다(보고의 "알려진 미완 동작").
- CLI `lophn impact read`에 계정 kind를 더하지 않는다: 계정 지우기·이름 바꿈은 사람만 하고(Settings·`lophn provider`·`lophn harness account`), 그 명령의 영향 표시는 이 계획의 요구가 아니다.
- background 멈춤의 글은 `terminals/routes.ts`의 글과 같다: 같은 사실(session이 시작한 계정이 지워졌다)을 사람이 한 글로 본다.

## 끝남

- `npm run check`가 통과한다.
- 위험 test: "workflow 정의가 label로 가리키는 provider 계정을 `clean_up: later`로 지우면 그 workflow의 project에 follow-up 하나가 생기고, 같은 요청을 다시 보내도 둘째가 생기지 않는다"
- 남지 않음: `grep -rn "계정이 지워졌어도 그 폴더를 가리킨다" packages`가 0줄이다.
- (화면) `npm run wireframes`가 되고, gallery의 Settings page가 계정 Remove 확인 창 frame을 그린다.

## 보고

`.claude/skills/orchestrate/brief-template.md`의 "보고" 꼴을 따른다.

- 바꾼 file
- 통과한 check
- 등록할 것: lead가 고칠 목록 file(생겼으면)
- 안 쓰게 된 export
- 정한 것: 위 "정한 것" 밖에서 정한 것
- 넘길 줄: 5의 `tools/wireframes/pages/screens/settings.tsx`, 그 밖에 소유 밖에서 최소로 맞춘 곳
- 계약 바꾸기 요청: 2에서 workflow의 project를 찾을 길이 선언에 없으면
- **무겁게 짠 것**: `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: provider Disconnect의 확인 창은 계정 영향(workflow 정의 수)을 보이지 않는다. 그 밖에 생긴 것
