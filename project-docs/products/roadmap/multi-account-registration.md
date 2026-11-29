# multi-account-registration: 두 번째 계정을 실수 없이 등록하고, 등록한 계정을 다루기

상태: 구현 중(feat/multi-account-registration). 2026-11-29 사람이 조사를 냈고(`feature-cleanroom` workflow, harness-lab `_report/multi-account-registration/`) planner가 정리했다. "(agent)"는 planner의 기술 결정이다. 제품 결정은 "정한 것"에 있고 열린 제품 질문은 없다.
배경 문서: `project-docs/architecture/{agent-definition,coding-agent,harness-gui,settings}.md`, `project-docs/products/roadmap/{multi-credential,subscription-oauth}.md`, `project-docs/products/change-log/0.23/multi-provider-credentials.yaml`.

## 사람의 말 (원문)

2026-11-29:

> 다중 계정 등록하는 거 조사할건데, omp, t3code, orca, paseo만 조사 대상이야

## 왜

lophn은 provider 하나에 계정·키를 여러 개 넣을 수 있다(v0.23.110). 그런데 등록하는 길이 허술하다.

- 브라우저에 이미 첫 계정이 로그인돼 있으면 `[+ Add account or key]`가 그 계정으로 다시 로그인되고, 새 계정이 생기지 않고 첫 계정을 조용히 갱신한다. 사람은 둘 중 무엇이 일어났는지 알 수 없다.
- 같은 이메일로 개인 조직과 회사 조직에 속한 Anthropic 계정은 두 번째 조직을 넣으면 첫 조직을 덮어쓴다.
- 이름을 붙이거나, 만료된 계정 하나만 다시 로그인하거나, 터미널에서 등록할 길이 없다.

## 지금 코드 (main `cd98340bf`, 코드로 확인)

### 있는 것

- `provider_credentials` 다중 행, provider당 active 1개(partial unique index), `label`·`account`(id, email, organization_id/name, project_id)·`state` 칸(`providers/schema.ts`).
- OAuth: Claude·ChatGPT·Antigravity PKCE loopback(듀얼스택), SuperGrok device code, 원격 기기용 `remote_handoff`(클라이언트 loopback 자동 전달 + 콜백 URL 붙여넣기)(`providers/oauth.ts`, `login.ts`, `renderer/desktop/settings/sign-in.ts`).
- API key: 보호 창 → 임시 secret `provider.<crd>.new.<rand>` → 커밋 후 정식 이름(`oauth-secrets.ts`).
- 등록·전환·삭제는 사람 전용(`actors: ["user"]`). 원격 기기는 완료 직전에 허락을 다시 본다.
- Desktop Settings › Providers: 행 목록, Active, Use, Remove, Disconnect, Add account or key.

### 결함·빈 곳

1. `commands.ts` `sameOAuthAccount`: `account.id`만 비교하고 `organization_id`를 보지 않는다 → 같은 계정의 다른 조직을 덮어쓴다. ChatGPT는 `chatgpt_account_id`(팀 워크스페이스면 여럿이 공유)를 id로 쓰므로 다른 사람 계정을 같은 계정으로 볼 수 있다.
2. 로컬 OAuth 대기 화면은 "Complete sign-in in your browser" 한 줄뿐이다. 링크 복사·콜백 URL 붙여넣기가 없고(원격 기기만 있음), 끝나도 "추가됨"인지 "기존 계정 갱신"인지 알려 주지 않는다. Claude·ChatGPT authorize URL에 `prompt=login`이 없다.
3. `login.ts` `complete()`: 행을 먼저 커밋하고 token을 나중에 쓴다. 쓰기에 실패하면 token 없는 행이 남는다(코드 주석이 인정).
4. `model.ts:33` `order by active desc, …`: Use를 누르면 행이 위로 튄다.
5. `login.ts` OAuth 추가가 `activate: true` 고정. label 입력·이름 바꾸기 command·행별 다시 로그인이 없다.
6. CLI에 provider 명령이 없다.
7. 외부 coding agent(claude-code, codex, opencode, omp, antigravity)는 사람의 기본 CLI 로그인 하나만 쓴다. Settings › Coding agents에 계정 관리가 없다. `harness-gui.md`는 "사람의 CLI 설정 file을 바꾸지 않는다"를 원칙으로 둔다.

### multi-credential 로드맵과 나누기 (agent)

`multi-credential.md`(2026-11-24, 미구현)가 이름 바꾸기·안정 정렬·CLI provider 명령을 함께 적었다. 그 셋은 **등록**에 속하므로 이 로드맵이 가져와 먼저 만든다. multi-credential은 세션별 선택·잠금·비활성 credential 실행 길만 남긴다. 그 문서의 "CLI에 OAuth 로그인까지 넣는지"는 여기서 정한다.

## 다른 제품은 (조사 요지)

oh-my-pi(자체 호출), T3 Code·Orca(외부 CLI를 감싸는 multi-harness), Paseo(설정 파일 위임)를 봤다.

- **등록 단위가 호출 방식으로 갈린다.** 자기가 직접 API를 부르면 provider 아래 여러 행(omp, lophn). 외부 CLI를 감싸면 CLI마다 따로 홈 폴더(`CLAUDE_CONFIG_DIR`, `CODEX_HOME` 등)를 만들어 계정을 가른다(T3, Orca). Paseo는 사람이 설정 파일에 env를 직접 적게 한다.
- **두 번째 계정은 링크 복사로 푼다.** 셋 다 Claude·ChatGPT에 `prompt=login`을 쓰지 못한다. 대신 "링크 복사 → 시크릿 창", 콜백 URL·코드 붙여넣기, device code, 그리고 끝난 뒤 "user@x (조직)으로 로그인됨"을 보여 준다.
- **같은 계정 판정은 (계정, 조직) 두 축.** 이메일이나 id 하나로 보면 조직을 덮어쓴다. 공유 워크스페이스 id가 계정 id 자리에 오면 이메일이 다를 때 다른 계정으로 본다(omp).
- **같은 계정을 다시 넣었을 때**는 갈린다: 조용히 갱신(omp) / 거절하고 "이미 있음"(Orca Claude) / 새 칸으로 또 추가(Orca Codex).
- **다시 로그인은 새 token이 확인될 때까지 옛 token을 지우지 않는다.** 다른 계정으로 로그인되면 거절한다(T3, Orca).
- **외부 CLI 격리는 함정이 많다.** macOS Keychain(HOME을 바꾸면 깨짐), Antigravity의 OS keyring 단일 칸, Codex 로그인이 시작하자마자 기존 `auth.json`을 지움, Windows junction 삭제 사고. 설정·skill·대화 기록을 공유하려면 symlink·병합·소유권 표시가 필요하다.

## 표준을 그대로 가져올 수 없는 곳

1. **lophn 자체 provider를 계정마다 복제(T3)하지 않는다.** agent 정의(`provider/model`)·shown models·endpoint가 provider id에 묶여 있다. 지금의 다중 행을 고친다. (agent)
2. **Orca처럼 사람의 셸 `claude` 명령을 감싸거나 전역 "선택 계정"으로 일반 터미널 동작을 바꾸지 않는다.** `harness-gui.md` 원칙. 외부 CLI 계정을 들이더라도 lophn이 직접 띄우는 harness 프로세스의 env에만 넣는다. (agent)
3. **omp·Paseo처럼 secret을 DB·설정 파일에 평문으로 두지 않는다.** 지금의 보호 창 + `secrets.json` 분리를 그대로 쓴다. (agent)
4. **자동 돌려쓰기, 여러 사람이 쓰는 인증 서버(omp broker)는 들이지 않는다.** v0.23.110 결정과 PRODUCT.md 비목표 그대로. (agent)
5. **vendor CLI의 credential 파일을 읽어 lophn provider로 가져오지 않는다.** `subscription-oauth.md`의 2026-10-25 결정 그대로. (agent)

## 제안 설계 — lophn 자체 provider (agent)

1. **같은 계정 판정**: `sameOAuthAccount`를 spec §2.1 `sameOAuthIdentity`로 바꾼다. 조직이 둘 다 있으면 같아야 하고, 새 쪽에만 조직이 있으면 옛 행(조직 없음)을 그 조직으로 올리는 것만 허용, 새 쪽에 조직이 없으면 조직 있는 행을 덮지 않는다. id가 같아도 이메일이 다르면 다른 계정. `project_id`가 둘 다 있고 다르면 다른 계정.
2. **두 번째 계정 길**: 로컬 OAuth 대기 화면에도 `Copy sign-in link`와 "다른 계정은 링크를 시크릿 창이나 다른 브라우저 프로필에서 여세요" 안내, 접이식 콜백 URL 붙여넣기(원격용 `signInCallback` 길을 로컬에도)를 둔다. device code는 코드 복사 버튼. 잘못된 state의 콜백은 400을 주고 대기를 끝내지 않는다.
3. **결과 알림**: 추가 결과에 `outcome: "added" | "updated"`와 확정된 계정(이메일·조직 이름)을 싣고 화면·CLI가 "추가됨 / 기존 계정 갱신됨"을 보여 준다.
4. **token 먼저 저장**: OAuth도 API key처럼 임시 secret에 먼저 쓰고 → 행 커밋 → 정식 이름으로 옮긴다. 기동 때 남은 `provider.*.new.*`를 지운다.
5. **안정 정렬**: `logged_in_at ASC, id ASC`. 표시 이름은 label이 있으면 label + (이메일·조직 또는 key hint)를 늘 함께.
6. **이름 바꾸기**: `RenameProviderCredential`(label만, 64자, 빈 값은 null, 세션·secret 무영향). 추가 다이얼로그에 선택적 Label.
7. **행별 다시 로그인**: `ReauthenticateProviderCredential`(대상 credential 지정). 새 token이 다른 계정이면 옛 token을 그대로 두고 `conflict`(`account_mismatch`). 같으면 token·만료·상태만 갱신, label 유지.
8. **CLI `lophn provider list|add|use|rename|reauth|remove|disconnect`**: 사람 전용, agent 셸에서 안 보임, `--on`. API key는 숨김 프롬프트·`--api-key-stdin`·`--api-key-env`만. `<cred>`는 `crd_` id → id 앞머리 → label → email, 둘 이상 맞으면 `invalid`(ambiguous)와 후보 목록. 출력에 secret 없음.
9. **안내 한 줄**: 두 번째 구독 계정 추가 때 "계정 인증은 이 컴퓨터에만 저장되고, lophn이 계정을 자동으로 바꾸지 않습니다"를 비차단으로 보인다.

## 정한 것

- (사람, 2026-11-29) 범위는 lophn 자체 provider 등록 고치기 + lophn이 띄우는 외부 coding agent의 계정 분리까지. 사람은 처음부터 하네스 계정 분리를 하려고 T3 Code·Orca·Paseo를 조사 대상에 넣었다("우리 lophn agent provider만 할거면 omp만 보면 되는데").
- (사람, 2026-11-29) 외부 coding agent는 Claude Code와 Codex만 한다("claude code, codex만 하자"). OpenCode·omp·Antigravity는 하지 않는다. 구조는 각 CLI의 설정 폴더 지정(`CLAUDE_CONFIG_DIR`, `CODEX_HOME`)을 lophn이 띄울 때만 넣는 방식(사람이 설명을 듣고 "그렇게하고").
- (사람, 2026-11-29) 이 기능의 가장 큰 목적은 workflow에서 계정을 돌려쓰는 것(round-robin 등). 정책은 lophn이 만들지 않고 사람이 workflow로 만든다. lophn은 바탕만 둔다: 쓸 계정 바꾸기(activate)와 세션마다 계정 지정. 원문: "우리가 자체적으로 사용자가 정책을 정하고 우리는 그냥 activate, 특정 세션에서 crendeital 지정하기만 두고 그 사이는 사용자가 만들 수도 있을 거 같아서".
- (사람, 2026-11-29) workflow 정의·flow 코드·agent의 spawn이 세션의 계정을 지정할 수 있다. 고른 계정은 workflow 화면에 보인다.
- (사람, 2026-11-29) 전역 "쓸 계정"(activate)도 workflow·agent가 바꿀 수 있다. 목적: lophn CLI로 사람이 round-robin을 프로그램으로 짜고, agent도 고를 수 있게. 예: Masup(app_01m68zc050efye67mjbehas1ed)의 한도 소진 event를 coordinator agent가 듣고 계정을 바꾸거나, 시작할 때 한도를 보고 agent가 고른다. 원문: "그건 그냥 프로그램적으로 처리해도 되겠지만 이걸 굳이 agent에게 막을 이유는 없어보여".
- (사람, 2026-11-29) Claude Code·Codex 계정 폴더는 로그인과 실행 상태만 계정마다 따로 두고, skill·설정·MCP·지난 대화 기록은 기본 폴더와 공유한다(Orca 방식). 사람은 처음에 "공유 안 하는 게 표준"으로 들었으나 정정 설명(Orca는 둘 다 공유, T3는 Codex만 공유, Paseo는 관리 안 함)을 듣고 골랐다("a로 하고 구현으로 넘겨").
- (agent, 2026-11-29) 11-24 `multi-credential.md`의 세션별 선택·잠금·비활성 credential 실행 길도 이 로드맵이 함께 만든다(사람의 목적인 workflow 돌려쓰기에 꼭 필요). 그 문서의 남은 질문은 이렇게 닫는다: fork는 원래 세션의 계정을 물려받는다(같은 계정이어야 cache가 산다). 시작한 세션에서 다른 provider의 모델로 바꾸면 새 provider는 그때의 active로 고정한다(모델이 바뀌면 cache는 어차피 새로 시작). Composer는 모델 선택 옆 계정 칩, 계정이 하나면 숨긴다.
- (agent, 2026-11-29) 위 결정에 따라 agent에게 여는 것은 계정 목록·상태 읽기, activate, 세션 계정 지정이다. 계정 등록·다시 로그인·삭제·연결 해제는 사람 전용으로 둔다(비밀값 입력과 데이터 삭제는 사람의 권한).
- (사람, 2026-11-29) 이미 등록된 계정으로 "계정 추가"를 끝내면 거절하고 "이미 있는 계정(이메일 · 조직). 다른 계정은 링크를 시크릿 창에서" 안내. 갱신은 행별 "다시 로그인"으로. 일치한 행이 `revoked`·`rejected`면 그 행을 갱신하고 "갱신됨"(spec §2.3 엄격 모드). lophn provider와 Claude Code·Codex 계정에 똑같이.
- (사람, 2026-11-29) 두 번째 이후 계정은 기본으로 activate하지 않고, 추가 창·CLI에 "바로 사용"(`--activate`)을 둔다. 첫 연결은 그대로 active.
- (사람, 2026-11-29) CLI에 구독 OAuth 로그인까지 넣는다(링크 출력 + loopback 대기 + 콜백 URL 붙여넣기, device code).
- (사람, 2026-11-29) 시작한 세션의 계정은 바꾸지 않는다. 계정을 지정하지 않고 시작한 세션은 첫 턴 때의 activate로 고정하고, 그 뒤 activate가 바뀌어도 그 세션은 그대로다(multi-credential 로드맵 "사람이 정할 것" 1번도 이것으로 정해짐). 이유(사람): prompt cache가 계정마다 따로라 도중에 바꾸면 캐시가 사라지고 지난 맥락 전부가 비싼 input token으로 다시 매겨진다. 프록시들도 세션 도중에는 바꾸지 않는다.

## 구현 범위

구현자는 이 절, 위 "정한 것"·"제안 설계", 그리고 `../harness-lab/_report/multi-account-registration/spec.md`만 본다. 아래 Claude Code·Codex 동작은 각 CLI의 공개 동작으로 적었다(다른 제품 코드를 볼 필요 없음). 순서는 A → B → C → D를 권하지만 구현자가 정한다.

### A. lophn 자체 provider 등록 고치기

위 "제안 설계" 1~9를 그대로 만든다. 더해서:
- 중복 OAuth 추가는 `conflict`(`duplicate_account`, 기존 계정 이메일·조직 이름 포함). 일치한 행이 `revoked`·`rejected`면 그 행 갱신 + `outcome: "updated"`(spec §2.3-2 엄격 모드).
- `AddProviderCredential`·OAuth 추가 입력에 `activate`(기본 false)와 `label`. `ConnectProvider`(첫 연결)는 늘 active. `login.ts`의 `activate: true` 고정을 없앤다.
- 화면: 행마다 `[Rename]`, OAuth 행에 `[Re-authenticate]`, 추가 창에 Label·"바로 사용" 체크, 대기 화면에 Copy sign-in link·콜백 URL 붙여넣기, 완료 토스트에 "추가됨 / 갱신됨 + 이메일(조직)".
- 원격 OAuth revocation은 하지 않는다(lophn이 아는 발급자에 표준 revocation endpoint 확인이 안 됨, 첫 판 범위 밖).

### B. 세션마다 계정 고정 (lophn agent loop)

`multi-credential.md` "제안 설계 — 기술" 1~11을 만든다. 거기 적은 막는 곳(`secret-refs.ts`의 `active = 1`, `providers.endpoint` 한 칸, `resolve.ts`·`model-list.ts`·`acp-build.ts`·`status.ts`가 전역 active를 읽음)을 푼다. 정할 것은 위 "정한 것"대로:
- 지정 없이 시작한 세션은 첫 턴 접수 때의 active로 고정(`credential_source: default_snapshot`). 지정은 첫 턴 전까지만. 이후 activate가 바뀌어도 그 세션은 그대로.
- 고정한 계정이 지워졌거나 `revoked`·`rejected`·`usage_wait`이면 다른 계정으로 넘어가지 않고 사유(와 `until`)를 담은 오류로 턴을 멈춘다(fail-closed).
- fork는 계정을 물려받는다. 다른 provider 모델로 바꾸면 새 provider는 그때의 active로 고정.
- Composer: 모델 선택 옆 계정 칩, 계정이 하나면 숨김. 시작한 세션에서는 읽기 전용.

### C. Claude Code·Codex 계정 (lophn이 띄울 때만)

모델:
- 계정 레지스트리를 core에 둔다(harness별 행: id, harness, label, email, organization/workspace id·이름, active, 상태, 만든 때). secret은 lophn이 갖지 않는다. 로그인 정보는 CLI가 계정 폴더에 쓴다.
- "기본 계정"(System default, 사람의 `~/.claude`·`~/.codex`)은 늘 있고 지울 수 없다. lophn은 그 폴더를 바꾸지 않는다.
- 추가 계정 폴더: `<data>/harness-accounts/<claude|codex>/<account_id>/`. 기본 폴더와 어느 쪽으로도 겹치지 않음을 realpath로 확인. 초기화 맨 끝에 소유 표시 file(`profile-owner.json`, 0600). 표시가 없거나 다르거나 경로 중간에 symlink가 있으면 쓰기·지우기 거부. 일시적 읽기 오류는 `indeterminate`로 보고 아무것도 지우지 않는다(spec §2.4-1).
- 띄울 때: Claude는 `CLAUDE_CONFIG_DIR=<계정 폴더>`만 넣고 `HOME`은 바꾸지 않는다(macOS Keychain). Codex는 `CODEX_HOME=<계정 폴더>`. 기본 계정이면 아무것도 넣지 않는다. 적용 대상은 lophn이 띄우는 harness GUI 탭·background harness agent·`--coding` handoff 탭뿐이고, 사람의 일반 터미널과 셸 함수는 건드리지 않는다. `harness-gui/claude.ts`가 `process.env.CLAUDE_CONFIG_DIR`로 사용자 폴더를 읽는 곳(4169행 부근)은 세션의 계정 폴더를 받도록 바꾼다.
- 세션 고정: harness 세션도 시작할 때 계정이 정해지고 바뀌지 않는다(지정 없으면 그 harness의 active). resume는 같은 계정 폴더로.

공유(사람 결정: 로그인·실행 상태만 따로):
- Claude: 계정 폴더 안에 따로 둘 것 = `.claude.json`, `.credentials.json`, 숨김 항목 전부, `sessions/`(살아 있는 process 목록), `cache`, `daemon*`, `debug`, `ide`, `logs`, `statsig`, `telemetry`, `server.lock`, `remote-control`, `agent-memory*`. 기본 폴더로 symlink(Windows는 디렉터리 junction) = 대화 기록 `projects`, `session-env`, `file-history`, `shell-snapshots`, `todos`, `paste-cache`, `tasks`, `plans`, `transcripts`, `history.jsonl`, 그리고 위 목록 밖의 일반 폴더(`skills`, `plugins`, `commands`, `agents` 등). `CLAUDE.md`는 복사하지 않고 `@~/.claude/CLAUDE.md` 한 줄 import file로. `settings.json`은 symlink하지 않고 3-way 병합: 계정 폴더 밖 형제 file에 기본 `settings.json` 최상위 키별 SHA-256만 기록, 지난 동기화 뒤 기본에서 바뀐 키만 계정 쪽에 덮고 계정에서 바뀐 키(예: `/model`)는 둔다. `.claude.json`에서는 계정과 무관한 키(테마·`mcpServers`·`env`·onboarding 완료, 프로젝트별 `allowedTools`·신뢰 표시)만 기본에서 가져오고 `oauthAccount` 등 계정 키는 건드리지 않는다.
- Codex: 따로 둘 것 = `auth.json`, `auth.lock`, `models_cache.json`(그리고 `log`, `memories`, `tmp`). `auth.json`이 symlink면 즉시 오류로 멈춘다. 나머지는 기본 폴더로 symlink: `sessions`, `archived_sessions`, `sqlite`, `shell_snapshots`, `worktrees`, `skills`, `plugins`, `cache`, `logs`, `prompts`, `hooks`, `themes`, `AGENTS.md`, `rules` 등. `config.toml`은 Claude `settings.json`처럼 3-way 병합한 계정 file이다: Codex가 hook trust를 `$CODEX_HOME/hooks.json` 경로 key로 찾으므로 기본에서 trust한 hook을 계정 경로 key로도 적고, 그 key가 기본 file에 쓰이지 않게 한다. `mcp-oauth-locks`·`thread-writer-locks`는 계정 폴더가 먼저 만든 것이면 교체하되, `thread-writer-locks` 안에 살아 있는 `*.lock`이 있으면 지우지 않고 다음 기동으로 미룬다. 기본 `config.toml`이 API key 전용 custom `model_provider`면 OAuth 계정 추가를 미리 거절.
- Windows: 디렉터리는 junction, file symlink가 안 되면 복사하고 표시를 남긴다. junction을 만들기 전에 소유 표시 이름을 바꿔 옛 판이 재귀 삭제로 junction을 따라가지 못하게 한다.
- lophn hook 설치와 `lophn harness sync-skills`는 기본 폴더와 모든 계정 폴더에 같이 건다(공유 symlink로 이미 같으면 쓰지 않는다).

등록·다시 로그인·지우기:
- 추가: 새 폴더 준비 → Claude `claude auth login --claudeai`(env `CLAUDE_CONFIG_DIR`), Codex `codex login`(env `CODEX_HOME`, 헤드리스·원격은 `codex login --device-auth`)를 core가 띄운다. 링크 복사: Claude는 계정 폴더에 0700 가짜 `BROWSER` 스크립트를 두어 URL을 file로 받는다(Windows host 제외). Codex는 stderr의 `https://auth.openai.com/...` URL을 읽는다. 원격 기기에서는 Claude pasted-code(CLI stdout의 code 링크를 보여 주고 받은 code를 stdin에), Codex device code를 쓴다.
- 계정 확인: Claude는 `<폴더>/.claude.json`의 `oauthAccount`(`emailAddress`, `organizationUuid`, `organizationName`), Codex는 `auth.json`의 `tokens.id_token` JWT(email, `chatgpt_account_id`, workspace 이름·id, plan). 같은 계정 판정은 (이메일 소문자, 조직/워크스페이스 id). 중복이면 새 폴더를 지우고 `duplicate_account`. 이메일이 안 읽히면 실패로 폴더 정리.
- 다시 로그인: Codex는 `codex login`이 시작하자마자 기존 `auth.json`을 지우므로 `<폴더>/.reauth-staging`에 `config.toml`만 복사해 거기서 로그인하고, 성공·계정 일치일 때만 `auth.json`을 0600 atomic write로 바꾼다. Claude는 CLI가 폴더에 직접 쓰므로 시작 전에 `.credentials.json`(macOS면 해당 Keychain 항목)을 떠 두고, 다른 계정으로 로그인되면 되돌린 뒤 `account_mismatch`.
- 지우기: active면 먼저 기본 계정으로 내림 → symlink/junction을 하나씩 unlink → 폴더 삭제. Codex는 공유된 대화 기록을 지우지 않는다. 폴더가 실행 중 process에 잠겨 있으면 레지스트리를 지우지 않고 `conflict`(`profile_in_use`). macOS Claude는 Keychain 항목 `Claude Code-credentials-<sha256(NFC(폴더 경로))[:8]>`를 realpath와 `~`·`$HOME`·끝 `/` 표기 변형까지 지운다.
- 등록·다시 로그인·지우기는 한 줄로 직렬화하고, 새 요청이 오면 기다리던 로그인을 먼저 취소한다.
- 화면: Settings › Coding agents의 Claude Code·Codex 아래에 계정 목록(기본 계정 + 추가 계정, 등록 순), Active, Use, Rename, Re-authenticate, Remove, Add account(Label·"바로 사용"·링크 복사). 새 harness 탭을 열 때 계정이 둘 이상이면 계정 칩.

### D. 프로그램과 agent가 쓰는 길

- CLI `lophn provider list|add|use|rename|reauth|remove|disconnect`(A의 8, OAuth 포함)와 같은 꼴의 `lophn harness account list|add|use|rename|reauth|remove [--harness claude|codex]`.
- 권한: `list`(상태·`until` 포함, secret 없음)와 `use`(activate)는 user와 agent 모두. `add`·`reauth`·`rename`·`remove`·`disconnect`는 사람 전용, agent 셸에서 안 보임.
- 세션 계정 지정: `OpenSession`·`lophn agent run`·`lophn spawn`·`lophn session open`에 `--credential <provider 계정>`과 harness 계정 지정(`--account`). workflow는 YAML `steps.<name>.credential`·`participants.<key>.credential`, `@lophn/flow` `agent({ credential })`. 받는 값은 CLI 식별자 규칙(id, id 앞머리, label, email; 둘 이상이면 `invalid` ambiguous). agent와 workflow도 지정할 수 있다(사람 결정). task가 고른 계정은 workflow Run 화면과 task 행에 보인다.
- 원격: 모두 `--on`으로 그 컴퓨터의 계정을 다룬다(계정은 컴퓨터마다 따로).
- 이벤트는 이번에 만들지 않는다: 한도 소진은 Masup(app_01m68zc050efye67mjbehas1ed)의 `quota.reset`·한도 event를 정책이 듣는다.

### 만들지 않는 것

- 자동 돌려쓰기·한도에 따른 자동 전환(정책은 사람이 workflow로).
- 시작한 세션의 계정 바꾸기, 요약 handoff.
- OpenCode·omp·Antigravity 계정, 사람 일반 터미널의 `claude`·`codex` 감싸기, vendor credential file을 lophn provider로 가져오기.
- 원격 OAuth revocation, 계정 import/export, 여러 사람 공유 인증 서버.

### 바꿀 architecture 문서

- `agent-definition.md`(provider당 credential 여럿, 세션 고정), `settings.md`(Providers·Coding agents 계정 화면), `workspace-session.md`(세션 credential·harness 계정 칸과 잠금), `coding-agent.md`·`harness-gui.md`(계정 폴더 env, hook·sync-skills가 계정 폴더에도, "사람의 CLI 설정을 바꾸지 않는다"의 범위: 기본 폴더는 안 바꾸고 lophn data 안 계정 폴더만), `workflow.md`(step·participant·`agent()`의 credential), `agent-call.md`(spawn의 계정 지정). `multi-credential.md`는 이 로드맵으로 합쳤다고 표시. change-log 항목.

### 끝남 기준

1. 같은 이메일의 두 Anthropic 조직이 두 행으로 남는다. 같은 계정으로 다시 Add하면 `duplicate_account`이고 기존 행은 그대로다.
2. 로컬 대기 화면에서 링크를 복사해 다른 브라우저로 두 번째 계정을 넣을 수 있고, 토스트가 "추가됨 + 이메일(조직)"을 보인다. 추가해도 active는 그대로(체크하면 바뀜).
3. OAuth token 저장이 실패해도 token 없는 행이 남지 않는다. Use를 눌러도 행 순서가 그대로다.
4. 다시 로그인을 다른 계정으로 끝내면 `account_mismatch`이고 옛 token이 그대로 쓰인다(lophn provider, Claude, Codex 셋 다).
5. agent가 `lophn provider use`로 active를 바꾼 뒤 새 세션은 새 계정, 이미 턴이 있던 세션은 옛 계정으로 다음 턴을 보낸다. 고정 계정이 `usage_wait`이면 그 세션 턴은 사유와 함께 멈춘다.
6. workflow step에 `credential`·harness 계정을 적으면 그 task 세션이 그 계정으로 열리고 Run 화면에 보인다. `lophn spawn --credential`도 같다.
7. Claude Code·Codex 두 번째 계정을 lophn에서 등록하고, 그 계정으로 연 탭이 기본 계정과 같은 skill·MCP·대화 목록을 보면서 다른 계정으로 돈다. `~/.claude`·`~/.codex`의 파일은 바뀌지 않는다(공유 symlink 대상 안의 대화 기록 추가 제외). 계정을 지워도 `~/.claude`·`~/.codex`가 남는다.
8. agent 셸에서 `provider add|remove`, `harness account add|remove`가 보이지 않는다. 출력 어디에도 secret이 없다.
9. `npm run check`가 통과한다.

## 조사 문서

- `../harness-lab/_report/multi-account-registration/README.md`: 범위, 판정 표, 업계 표준과 갈리는 축
- `../harness-lab/_report/multi-account-registration/lophn.md`: 지금 lophn과의 대조, "lophn에 들일 때"
- `../harness-lab/_report/multi-account-registration/spec.md`: clean-room 명세(구현자가 읽는 유일한 조사 문서)
