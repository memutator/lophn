# multi-credential: provider마다 여러 계정·키를 두고, lophn 세션마다 시작 전에 고른다

상태: 로드맵 초안. 2026-11-24 사람이 방향을 냈고 조사(`feature-cleanroom` workflow, harness-lab `_report/multi-credential/`)를 바탕으로 planner가 정리했다. "(agent)"라고 적은 것은 planner의 기술 결정이다. 제품 결정은 "사람이 정할 것"에 남아 있다.
배경 문서: `project-docs/architecture/{agent-definition,settings,workspace-session}.md`, `project-docs/products/roadmap/subscription-oauth.md`, `project-docs/products/change-log/0.23/multi-provider-credentials.yaml`.

## 사람의 말 (원문)

2026-11-24:

> multi harness들 조사해서 다중 credential 등록 및 선택 activate, session 별 선택 (cli 및 gui, lophn session만, 세션이 시작하기 전에만 ㄱㄴ)

## 왜

한 provider(Anthropic, OpenAI 등)에 회사 계정·개인 구독·API key를 같이 두는 사람이 많다. 지금 lophn은 여러 개를 등록하고 Settings에서 "지금 쓸 것"(active) 하나를 고를 수는 있지만, 그 선택이 모든 lophn 세션에 한꺼번에 걸린다. 세션마다 "이 대화는 회사 계정으로"를 고를 수 없고, active를 바꾸면 이미 열린 대화도 다음 턴부터 다른 계정으로 나간다(prompt cache가 깨지고 과금이 섞인다). CLI에서는 등록·전환 자체를 할 수 없다.

## 지금 코드 (main `e2962312f`)

### 이미 있는 것 (v0.23.110, `multi-provider-credentials.yaml`)

- `provider_credentials` 표: provider마다 여러 행, provider당 active 정확히 1개(partial unique index). `label`, `key_hint`, `account`, `state`, `reported_models` 등이 행마다 있다(`packages/core/lophn-agent/providers/schema.ts`).
- core command: 추가(같은 OAuth 계정은 upsert), 전역 active 전환, 삭제(마지막 1개는 `conflict`, active를 지우면 최근 행 승격), 연결 해제, 상태 기록(`RecordProviderAvailability`는 이미 credential id를 받는다). 모두 사람 전용.
- OAuth refresh는 credential id마다 직렬화(`oauth-refresh.ts`).
- Desktop Settings › Providers: credential 행 목록, Active 뱃지, Use, Remove, Add account or key.
- 이전 결정: 전환은 사람이 손으로 한다. 429·쿼터에 따른 자동 전환은 무음 유료 과금과 cache 깨짐 때문에 기각.

### 비어 있는 것

1. CLI: provider·credential 명령이 없고, `agent run`·`session`에 credential 지정이 없다.
2. 이름 바꾸기: `label` 칸은 있지만 고치는 command·화면이 없고, OAuth 로그인 때 이름을 받지 않는다.
3. 세션별 선택: `sessions`, `OpenSession`, ACP meta·input, Composer 어디에도 없다.
4. 비활성 credential로는 실행할 수 없다(아래 "막는 곳").
5. `architecture/agent-definition.md`가 아직 provider당 credential 1개 모델을 적고 있다.

### 막는 곳 (코드로 확인)

- `providers/secret-refs.ts`: secret을 보낼 수 있는 목적지를 `c.active = 1`로만 계산한다. 비활성 credential의 secret은 나가지 못한다.
- `providers.endpoint`는 한 칸이고 active 전환 때 덮어쓴다. OpenAI는 OAuth(ChatGPT backend)와 API key(api.openai.com)의 endpoint가 달라 두 세션이 동시에 다른 credential을 쓰면 엇갈린다.
- `provider.credential`(전역 active)을 직접 읽는 곳: `models/resolve.ts:124`(모델 해석·auth header·billing route), `resolve.ts:394`(턴 중 재검증이 전역 active id와 비교 → active를 바꾸면 다른 세션의 턴이 멈춘다), `providers/model-list.ts`(모델 목록 동기화가 active만), `daemon/wiring/acp-build.ts:1203`(고를 수 있는 모델 계산), `session/status.ts`(`/status`).
- GUI 새 채팅은 첫 메시지 전까지 세션이 없는 draft(`session === null`)다. "시작 전"은 draft와 "열렸지만 턴이 없는 세션" 둘을 다 뜻해야 한다.

## 다른 제품은 (조사 요지)

multi-harness 7종(Orca, T3 Code, Happy, Emdash, Paseo, GooeyPi, herdr)과 자체 agent loop 3종(oh-my-pi, OpenCode, Hermes)을 봤다. 세션마다 계정을 고르는 곳은 T3 Code·Happy·oh-my-pi 셋이다.

- 기본은 사람이 손으로 고르는 active다. 자동 돌려쓰기(pool)는 소수(oh-my-pi, Hermes, Happy의 smart 모드)다.
- 세션에 고정한 계정을 못 쓰게 되면(삭제·만료·한도) 다른 계정으로 조용히 넘어가지 않고 멈춘다(fail-closed). 회사 계정 대화가 개인 유료 키로 새는 사고를 막는다.
- 세션 중 계정 바꾸기를 피하거나 무겁게 만든다(prompt cache와 과금 경계). Paseo는 시작 후 잠그고, T3·Happy는 재시작·요약 handoff를 거친다.
- 계정이 1개면 고르는 칩을 숨긴다. 이름 바꾸기는 아무것도 끊지 않는다. 목록 순서는 전환해도 튀지 않는다. CLI는 이름이 둘 이상 맞으면 임의로 고르지 않고 실패한다.
- 목록·CLI 출력에 secret 원문을 싣지 않는다(OpenCode·Paseo는 실어서 반면교사).

## 표준을 그대로 가져올 수 없는 곳

1. **provider를 계정마다 복제하는 모델(T3·Happy)은 쓰지 않는다.** lophn은 이미 provider 아래 여러 행이고, agent 정의(`provider/model`)·shown models·endpoint 규칙이 provider id에 묶여 있다. 복제하면 이것들이 계정 수만큼 갈라진다. (agent)
2. **세션 중 계정 전환(T3·Happy의 handoff)은 들이지 않는다.** 사람이 "시작하기 전에만"으로 정했다.
3. **자동 돌려쓰기는 들이지 않는다.** v0.23.110의 결정 그대로다.
4. **외부 coding agent 세션(claude-code, codex 등)은 대상이 아니다.** 사람이 "lophn session만"으로 정했다. 그 세션은 각 CLI의 계정을 쓴다.

## 제안 설계

### 기술 (agent)

1. **저장**: `provider_credentials`는 그대로 쓰고, `sessions`에 바인딩 칸 `credential`(credential id, nullable)과 `credential_source`(`explicit | default_snapshot`)를 더한다. 바인딩은 그 세션이 지금 쓰는 모델의 provider에 대해서다.
2. **비활성 credential 실행 길을 연다**: `secret-refs.ts`에서 `active = 1` 조건을 빼고, `state != 'revoked'` + 그 credential의 kind로 파생한 endpoint(`endpointForCredential`) origin과 정확히 맞을 때만 secret을 보낸다. `resolveModel`·턴 중 재검증·`model-list`·`acp-build`·`status`는 전역 active 대신 "세션이 해석한 credential"을 받는다. 턴 중 재검증은 그 credential이 아직 있고 revoked가 아니고 `logged_in_at`이 같은지만 본다(전역 active가 바뀌어도 다른 세션의 턴이 멈추지 않는다). 상태 기록에는 실제로 쓴 credential id를 넘긴다.
3. **endpoint는 credential마다 파생**한다. `providers.endpoint`는 사람이 설정한 endpoint(사용자 지정 base URL)만 뜻하고 active 전환이 덮어쓰지 않는다.
4. **모델 목록은 credential마다**: 추가 직후 그 credential의 `reported_models`를 채우고, 세션(또는 draft)이 고른 credential 기준으로 고를 수 있는 모델을 계산한다.
5. **잠금은 core가 강제한다**: `OpenSession`이 선택적 credential을 받고, `ChangeSessionCredential`은 lophn 세션(`harness === null`)·`lifecycle === open`·턴 0건·접수된 메시지 0건일 때만 된다. harness 세션은 `invalid`, 시작된 세션은 `conflict`. 첫 메시지 접수와 같은 트랜잭션에서 잠긴다.
6. **fail-closed**: 고정한 credential이 지워졌거나 `revoked`·`rejected`·`usage_wait`이면 다른 credential로 넘어가지 않고 사유(와 `until`)를 담은 오류로 턴을 멈춘다.
7. **이름 바꾸기**: `RenameProviderCredential`(label만, 비파괴), OAuth 로그인 입력에도 선택적 label.
8. **목록 순서**: 등록 순(`logged_in_at ASC, id ASC`) 안정 정렬. 전환해도 행이 움직이지 않는다.
9. **CLI 식별자**: `crd_` id, id 앞머리, label, email(대소문자 무시 정확 일치). 둘 이상 맞으면 `invalid`(ambiguous)와 후보 목록. API key는 평문 인자 없이 숨김 프롬프트·`--api-key-stdin`·`--api-key-env`. 출력에 secret 없음.
10. **CLI 권한**: provider 명령군은 사람 전용(`actors: ["user"]`, `workspaces: []`), agent 셸에서 보이지 않는다. 세션의 `--credential`도 사람이 시작하는 길(사람 터미널의 `lophn agent run`·`session open`)에서만 받는다.
11. **원격 컴퓨터**: credential은 컴퓨터마다 따로다. 원격 세션의 Composer는 그 컴퓨터 core가 내려준 목록으로 고른다. CLI는 공통 `--on`.

## 사람이 정할 것

1. **credential을 고르지 않고 시작한 세션**: 첫 턴 때의 active로 고정(추천) / 매 턴 그때의 active를 따름(지금 동작).
2. **시작한 세션에서 다른 provider의 모델로 바꿀 때**: 허용하고 새 provider는 그때의 active로 고정 / 막음 / 그 외.
3. **fork·workflow·job·agent 사이 호출**: fork가 원래 세션의 계정을 물려받는지, fork 직후 다시 고를 수 있는지, workflow·job·agent 호출이 계정을 지정할 수 있는지.
4. **Composer 배치**: 모델 선택 옆 계정 칩(추천) / 모델 선택 팝업 안.
5. **CLI에 OAuth 로그인까지 넣는지**: 넣음(추천) / API key·조회·전환·이름·삭제만, OAuth는 화면에서만.

## 조사 문서

- `../harness-lab/_report/multi-credential/README.md`: 범위, 판정 표, 업계 표준과 갈리는 축
- `../harness-lab/_report/multi-credential/lophn.md`: 지금 lophn과의 대조, "lophn에 들일 때"
- `../harness-lab/_report/multi-credential/spec.md`: clean-room 명세(구현자가 읽는 유일한 조사 문서)
