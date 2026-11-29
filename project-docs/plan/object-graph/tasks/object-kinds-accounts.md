# object-kinds-accounts

0.23.204(multi-account)에서 손으로 짠 계정 지우기를 그래프로 옮긴다: provider 계정(`crd_`)과 그 secret(`provider.<crd>.*`, 같이 지운다), harness 계정(기록 한 줄, 계정 폴더, symlink, macOS Keychain 항목. active면 기본으로 내리고, 도는 process가 잡고 있으면 `profile_in_use`로 막는다)을 종류로 등록하고, session의 계정 고정을 참조(남기고 "대상 없음", 읽는 쪽이 turn을 멈춘다)로 선언한다.

- 단위: object-kinds (wave 1)
- 선행: 없음
- 소유(이 task만 고친다):
  - `packages/core/harness-accounts/{commands.ts,sign-in.ts,sign-in_test.ts,layout.ts,objects.ts}`
  - `packages/core/main/daemon/wiring/harness-accounts.ts`
  - `packages/core/lophn-agent/providers/{commands.ts,commands_test.ts,login.ts,objects.ts}`
  - `packages/core/lophn-agent/session/credential-pin.ts` (session → provider 계정·harness 계정 참조)
- 읽을 것:
  - architecture: `project-docs/architecture/agent-definition.md`(provider 연결, 계정), `coding-agent.md`·`harness-gui.md`(harness 계정 폴더), `workspace-session.md`(session의 계정 고정), `workflow.md`(step·참가자의 계정)
  - 제품 결정: `project-docs/products/roadmap/object-graph.md` "다른 roadmap과 맞닿는 곳"의 multi-account 표, change-log `project-docs/products/change-log/0.23/multi-account-registration.yaml`
  - boundary·module: `boundary-catalog.yaml`의 `harness-accounts`, `models`, `secrets`, `module-catalog.yaml`의 `packages/core/harness-accounts`(base와 protocol만 쓴다), `packages/core/lophn-agent`
- 계약:
  - 쓰는 것: `object-graph-declare`의 꼴(kind `provider_account`·`harness_account`, `keep` 정책, `ObjectCleanup`), `object-graph-run`의 실행. `profile_in_use`는 `block` 정책이 아니라 tx 앞 검사로 남는다.
  - 내놓는 것: 두 kind와 session의 계정 고정 참조의 선언. 계정 폴더·symlink·Keychain 정리와 secret 정리는 `ctx.objects.cleanup` 등록이 된다. harness 계정 폴더를 ledger보다 먼저 지우는 지금 순서(폴더를 지우다 멈춰도 새 session이 반쯤 지운 폴더로 뜨지 않는다)는 지킨다. workflow 정의 → 계정 참조는 `object-kinds-workflow`가 선언한다. 계정 지우기·이름 바꿈의 영향 확인 창, 계정 갈래의 `hand_off`, background harness turn의 멈춤은 `object-accounts-impact`가 한다.
- 등록할 것(lead가 고친다): `packages/core/main/daemon/object-declarations.ts`, `project-docs/flows/`.

## 할 일

1. `packages/core/lophn-agent/providers/objects.ts`를 새로 만든다: `PROVIDER_ACCOUNT_DECLARATIONS`의 kind `provider_account`. 근거: roadmap "다른 roadmap과 맞닿는 곳" 표(종류로 등록, secret은 같이 지운다), `object-graph-declare`의 `ObjectKindDeclaration`.
   - `lives: "ledger"`, `lifecycle: ["delete", "rename"]`. 보관이 없어 `status`를 두지 않는다.
   - `label(q, id)`: `provider_credentials` 행의 label, 없으면 `account`의 이메일, 없으면 `key_hint`. 행이 없으면 null.
   - `erase(tx, id)`: 그 credential의 `provider_credential_model_blocks` 행과 `provider_credentials` 행을 지운다(지금 `removeCredential`의 두 delete 그대로).
2. `packages/core/harness-accounts/objects.ts`를 새로 만든다: `HARNESS_ACCOUNT_DECLARATIONS`의 kind `harness_account`. 근거: 같은 표(종류로 등록, "지움을 막는다"와 commit 뒤 정리의 예), `module-catalog.yaml`의 `packages/core/harness-accounts`(base와 protocol만 쓴다: 이 file은 `core/object-graph/declare.ts`의 type만 가져온다).
   - `lives: "ledger"`, `lifecycle: ["delete", "rename"]`, `label`은 label, 없으면 이메일. `erase`는 `harness_accounts` 행 하나를 지운다(지금 `remove` handler의 delete).
3. `packages/core/lophn-agent/session/credential-pin.ts`에 `SESSION_ACCOUNT_REFERENCES: ObjectDeclarations`를 더한다: session의 계정 고정 둘. 근거: roadmap 표의 "session → 계정(고정)"(정책은 남기고 대상 없음, 읽는 쪽이 turn을 멈춘다), `workspace-session.md` "session의 계정".
   - `lophn-agent.sessions.credentials`: `from: "session"`, `to: "provider_account"`, `by: "id"`, `table: "sessions"`, `column: "credentials.$.*.credential"`, `on_delete: "keep"`, `on_archive: "keep"`. `find`는 `json_each(credentials)`의 `credential`이 대상인 session(label은 session 제목, 없으면 id).
   - `lophn-agent.sessions.harness_account`: `to: "harness_account"`, `column: "harness_account"`, 나머지는 위와 같다.
   - tx 안에서는 아무것도 쓰지 않는다(`keep`). 읽는 쪽은 지금 그대로다: lophn session은 `models/resolve.ts`가 `credential_removed`로 멈추고, 저장된 harness session을 다시 열면 `terminals/routes.ts`가 `not_found`("The account this session started with was removed")로 멈춘다. 이 둘은 고치지 않는다.
4. provider 계정 지우기를 그래프로 옮긴다. 근거: 계약 "내놓는 것"(secret 정리는 `ctx.objects.cleanup` 등록), roadmap 정한 것 5(무엇이 지워지고 남는지 바꾸지 않는다).
   - `packages/core/lophn-agent/providers/commands.ts`의 `removeCredential`: 사람 검사, provider·revision 검사, `not_found`, 마지막 credential의 `conflict`는 그대로 두고, 두 delete를 `tx.port(objectGraph).remove({kind: "provider_account", id: target.id})`로 바꾼다. 실패면 그대로 돌려준다. active 승계와 `bumpRevision`은 그 뒤 그대로 한다.
   - 같은 file의 `disconnect`: 검사 뒤 그 provider의 credential마다 그래프로 지우고, 그 뒤 `providers` 행을 지운다. model 선택과 사용자 정의 model 정보는 지금처럼 남긴다.
   - `renameCredential`: label이 바뀌면 `tx.port(objectGraph).rename({kind: "provider_account", id}, {from: <옛 표시 이름>, to: <새 표시 이름>})`를 부른다(이름으로 가리키는 참조가 있으면 정책을 탄다. 지금 tx 안에서 쓰는 것은 없다).
   - `packages/core/lophn-agent/providers/login.ts`: `removeCredential` 처리기(commit 뒤 `removeProviderTokens`)를 지우고, `providerSecretsCleanup(secrets): ObjectCleanup`을 낸다: `kind: "provider_account"`, `name: "lophn-agent.provider_secrets"`, `on: "removed"`, `run(id)`는 `removeProviderTokens(secrets, id)`, `preview(id)`는 그 credential의 secret 이름이 있으면 `{label: "saved sign-in or key", count: 1}`. `disconnect` 처리기는 credential마다의 `removeProviderTokens`를 지우고 `rememberId`와 provider를 읽지 못했을 때의 `removeProviderTokens(deps.secrets, provider)`만 남긴다(provider는 kind가 아니다).
   - 넘길 줄 `packages/core/main/daemon/wiring/lophn-agent.ts`: `withProviderLogin`을 만드는 build에서 `ctx.objects.cleanup(providerSecretsCleanup(ctx.secretStore))` 한 줄. 이 file은 다른 brief의 소유가 아니다. replay(같은 요청을 다시 보냄)에 secret을 지우지 않는 것은 `object-graph-run`의 commit 뒤 실행이 지킨다.
5. harness 계정 지우기를 그래프로 옮긴다. 근거: 계약("harness 계정 폴더를 ledger보다 먼저 지우는 지금 순서는 지킨다"), `sign-in.ts` 머리 주석의 지우기 순서, `harness-gui.md`·`coding-agent.md`(사람의 기본 폴더를 바꾸지 않는다).
   - `packages/core/harness-accounts/commands.ts`의 `remove`: 사람 검사와 `pick`은 그대로, delete를 `tx.port(objectGraph).remove({kind: "harness_account", id})`로 바꾼다. `rename`은 label이 바뀌면 `tx.port(objectGraph).rename(...)`을 부른다.
   - `packages/core/harness-accounts/sign-in.ts`의 `remove`(writer 앞): 한 줄 직렬화, 지정 값 풀기, `inUse`면 `conflict`(`profile_in_use`), active면 기본으로 내리기, 그 다음 `deps.layout.remove`, 그 다음 command는 지금 순서 그대로다.
   - `packages/core/main/daemon/wiring/harness-accounts.ts`: 계정 폴더와 Keychain을 지우는 일을 함수 하나(`removeAccountFiles(id)`)로 모아 `layout.remove`와 정리 등록이 같이 쓴다. build에서 `ctx.objects.cleanup({kind: "harness_account", name: "harness-accounts.folder", on: "removed", run: removeAccountFiles, preview})`를 등록한다. `run`은 행이 지워진 뒤라 harness를 모르므로 Claude Code·Codex 두 자리 모두에 `removeAccountFolder`(없으면 끝난 일, 소유 표시가 다르면 손대지 않는다)를 부르고, Claude 자리면 Keychain 항목을 지운다. writer 앞에서 이미 지웠으면 아무것도 하지 않는다. `preview`는 계정 폴더가 있으면 `{label: "account folder", count: 1}`.
   - `packages/core/harness-accounts/layout.ts`는 필요할 때만 고친다(두 자리를 부르는 데 이미 있는 `accountFolder`·`removeAccountFolder`로 되면 그대로 둔다).
6. 계정을 가리키는 다른 것은 이 task에서 선언하지 않는다. 근거: 계약("workflow 정의 → 계정 참조는 `object-kinds-workflow`가 선언한다"), "등록할 것"의 목록 file.
   - workflow 정의의 step·참가자 → 계정(이름 참조, 지움·이름 바꿈은 `hand_off`)은 `object-kinds-workflow`가 선언한다. 그 선언이 들어오면 이 task의 kind 위에서 계정 지우기 미리 보기에 "workflow 정의 몇 개"가 저절로 나온다. 이 task가 할 일은 kind에 `rename`을 두고 rename handler가 그래프를 지나게 하는 것(4·5)까지다. 영향을 확인 창에 보이는 일, 계정 갈래의 `hand_off`(follow-up), background harness turn의 멈춤은 `object-accounts-impact`의 일이다. 여기서 하지 않는다.
   - 저장된 harness session 기록(`<data>/terminal-agents/sessions/<project>.json`의 `harness_account`)은 file 안의 참조라 `LedgerReference`·`SettingsReference`로 적을 수 없다. 읽는 쪽이 지금처럼 멈춘다(3).
   - 계정은 컴퓨터마다 따로라 내보내는 것이 없다. 이 kind들에 내보내기 선언을 두지 않는다.
7. 넘길 줄 `project-docs/module-catalog.yaml`의 `packages/core/harness-accounts` note에서 "base와 protocol만 쓴다"를 "base, protocol과 `core/object-graph`의 선언 type만 쓴다"로 고치고 `objects.ts`(kind 선언)를 더한다(이 file은 `object-graph-declare`의 소유다). 근거: AGENTS.md 문서 표(module ↔ boundary), 2.
8. 위험 test를 쓴다(`write-test`). 준비는 SQLite 하나와 임시 폴더(가짜 기본 폴더 포함)다. 사람의 `~/.claude`·`~/.codex`를 쓰지 않는다. 입력(writer 앞 처리기와 command)부터 그래프 실행과 commit 뒤 정리까지 한 번 잇는다.
   - `packages/core/harness-accounts/sign-in_test.ts`에 하나를 더한다: Claude 계정 둘(하나는 active, 공유 link가 가짜 기본 폴더를 가리킨다)과 그 계정을 고정한 session 행을 두고 active 계정을 지운다.
   - `packages/core/lophn-agent/providers/commands_test.ts`에 하나를 더한다: credential 둘과 각각의 secret(`provider.<crd>`, `.refresh`, `.meta`), 지울 credential을 고정한 session 행을 두고 지운 뒤 commit 뒤 정리를 돌린다.
9. `project-docs/flows/`. 근거: `flows` skill "동작 순서·조건이 바뀜", "test file을 더하거나 지움".
   - `areas/harness.yaml`의 `harness-account-remove`: steps의 "그 뒤 레지스트리 행을 지운다"를 "그 뒤 command가 그래프로 지운다(행, session의 계정 고정은 남는다). commit 뒤 정리 `harness-accounts.folder`가 폴더와 Keychain을 다시 확인한다(이미 지웠으면 아무것도 하지 않는다)"로. `harness-account-rename` steps에 그래프의 이름 바꿈 한 줄.
   - `areas/models.yaml`의 `provider-remove-credential`: "쓰기 앞 처리기가 commit 뒤 해당 credential의 secret 값을 지운다"를 "그래프로 지우고(그 credential을 고정한 session은 남는다), commit 뒤 정리 `lophn-agent.provider_secrets`가 secret 값을 지운다"로. `provider-disconnect`: credential마다 그래프로 지우고 commit 뒤 같은 정리가 secret을 지운다는 줄을 더하고 "secret 값은 이 route가 지우지 않는다" 줄을 그에 맞춘다. `provider-rename-credential`에 그래프의 이름 바꿈 한 줄.
   - `tests/core-rest.yaml`의 `sign-in_test.ts` covers에 `harness-account-remove:ok`, `tests/lophn-agent.yaml`의 `commands_test.ts` covers에 `provider-remove-credential:removed`.

### 정한 것

- `profile_in_use`는 tx 앞 검사로 남기고 `block` 정책으로 적지 않는다: 도는 process를 OS에서 찾는 검사라 ledger 참조의 `find`로 셀 수 없고, `block`으로 바꾸면 오류의 `details.reason`이 `blocked`로 바뀐다(앱 지우기의 "살아 있는 process 검사"를 tx 앞에 남긴 것과 같다).
- 계정 폴더는 writer 앞에서 지우고, 같은 함수를 commit 뒤 정리로도 등록한다: 순서(폴더 → 레지스트리)를 지키면서 정리가 선언에 보이고 미리 보기와 다시 하기를 탄다. 두 번째는 이미 없는 폴더라 아무것도 하지 않는다.
- 정리의 `run(id)`는 두 harness 자리를 다 본다: 행이 지워진 뒤라 harness를 알 수 없고, 소유 표시가 맞는 폴더만 지우므로 다른 자리를 건드리지 않는다.
- 계정의 이름 바꿈도 그래프를 지나게 한다: workflow 정의가 계정을 label로 가리켜(이름 참조) 이름 바꿈이 그 참조의 정책을 타야 한다.

## 끝남

- `npm run check`가 통과한다.
- 위험 test:
  - "active harness 계정을 지우면 그 계정의 레지스트리 행과 계정 폴더만 없어지고, 사람의 기본 폴더와 그 안의 공유 대화 기록, 다른 계정 폴더는 byte 그대로이며, 그 계정을 고정한 session 행은 남고 그 harness의 active는 기본 로그인이다"(`sign-in_test.ts`)
  - "provider 계정을 지우면 그 계정의 secret 셋만 지워지고 다른 계정의 secret은 남으며, 그 계정을 고정한 session 행은 남아 다음 turn이 다른 계정으로 넘어가지 않는다"(`commands_test.ts`)
- 남지 않음: `grep -rn "delete from harness_accounts\|delete from provider_credentials \|delete from provider_credential_model_blocks" packages tests`가 `harness-accounts/objects.ts`, `providers/objects.ts`, `providers/commands.ts`의 `replaceModelBlocks`(block 교체), 낸 data step `wiring/opencode-go-merge.ts` 밖에서 0줄이다. `grep -n "async function removeCredential" packages/core/lophn-agent/providers/login.ts`가 0줄이다.

## 보고

`.claude/skills/orchestrate/brief-template.md`의 "보고" 꼴을 따른다.

- 바꾼 file
- 통과한 check
- 등록할 것: `packages/core/main/daemon/object-declarations.ts`에 `PROVIDER_ACCOUNT_DECLARATIONS`, `HARNESS_ACCOUNT_DECLARATIONS`, `SESSION_ACCOUNT_REFERENCES`
- 안 쓰게 된 export
- 정한 것: 위 "정한 것" 밖에서 정한 것
- 넘길 줄: 4의 `wiring/lophn-agent.ts`, 7의 `project-docs/module-catalog.yaml`
- 계약 바꾸기 요청
- **무겁게 짠 것**: `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: `object-accounts-impact`가 맡은 셋(확인 창의 영향, 계정 `hand_off`, background harness turn 멈춤) 밖에서 생긴 것. 없으면 "없음"
