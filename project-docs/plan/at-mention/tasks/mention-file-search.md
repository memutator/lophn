# mention-file-search

core가 session의 폴더 아래 file과 폴더를 이름으로 찾아 `mentions/search`의 `file` 후보로 답한다. 모든 session(lophn agent, harness GUI 탭, 다른 컴퓨터의 session)이 이 찾기 하나를 쓴다(정한 것 5). lophn agent가 file 언급을 model 입력에서 받는 줄도 이 task다.

- 단위: mention (wave 2)
- 선행: `mention-contract`.
- 소유(이 task만 고친다):
  - `packages/core/projects/search/`
  - `packages/core/main/daemon/wiring/mentions.ts` (새 file)
  - `packages/core/main/daemon/wiring/mentions_test.ts` (새 file)
  - `packages/core/lophn-agent/run-loop/{input-text,input-text_test}.ts`
- 읽을 것:
  - 계획: `project-docs/plan/at-mention/README.md`("뼈대를 쓰며 정한 것"의 계약)
  - roadmap: `project-docs/products/roadmap/at-mention.md` 모양 2("file과 폴더"), 모양 4("다른 컴퓨터의 session을 볼 때"), 모양 5의 lophn agent 줄, "조사"의 "찾기가 타자를 막는다", "하지 않는 것"(index·cache 없음)
  - architecture: `project-docs/architecture/harness-gui.md`("화면이 보는 coding session", 지키는 것 4), `project-docs/architecture/agent-chat.md`(지키는 것 15)
  - 계약 정본: `project-docs/plan/at-mention/tasks/mention-contract.md`의 "내놓는 것"(언급, route `mentions/search`)
  - 본보기(code): `packages/core/projects/search/work.ts`(`files()`: gitignore·symlink·`.git`을 따르는 걷기), `packages/core/main/daemon/workspace-folders-glue.ts`(`sessionFoldersOf`), `packages/core/terminal-agents/coding-sessions.ts`(`list()`의 `cwd`, `rewindPreview`), `packages/core/main/daemon/wiring/terminal-agents.ts`(coding session read handler를 다는 꼴), `packages/core/lophn-agent/run-loop/input-text.ts`(`bodyOf`)
  - boundary·module: `project-docs/module-catalog.yaml`의 `packages/core/projects`, `packages/core/main`
- 계약:
  - 쓰는 것: `mentionsSearch`·`MentionCandidate`·`MENTION_SEARCH_LIMIT_MAX`(`packages/protocol/acp/mentions.ts`), `Mention`(`content-block.ts`), `ctx.terminalAgents.coding`(`packages/core/main/daemon/wiring/context.ts`), `sessionFoldersOf`
  - 내놓는 것:
    - `mentions/search`의 handler(새 wiring `mentions`). `file`: lophn session은 `sessionFoldersOf(...).folders`, harness 탭 session(`ses_<터미널 ULID>`)은 그 탭의 `cwd`, `workspace` 입력은 그 workspace에서 연 session이 받을 폴더(Home은 폴더가 없어 빈 답). `cli`: wave 3이 채울 자리이고 지금은 `{candidates: []}`. 없는 session·handle은 `not_found`.
    - 후보: `kind` `file`|`folder`, `id` 절대 경로, `uri` `file://<절대 경로>`, `name` 찾은 폴더 기준 상대 경로(폴더는 `/`로 끝), `detail` 그 file의 폴더.
    - `packages/core/projects/search/`가 이름 찾기 함수를 내보낸다(wave 3 `mention-cli-items`는 import하지 않는다).
    - lophn agent의 model 입력: 글 block의 `file` 언급마다 지금 `resource_link`와 같은 `Link: <name> <uri>` 줄이 글 뒤에 붙는다(wave 3 `mention-plugin-source`가 같은 함수에 내용 tag를 더한다).

`work.ts`의 걷기(`.gitignore`, `.git`, 폴더 밖 symlink를 따르는 것)를 file과 폴더를 같이 내게 열어 이름 찾기 하나를 짓는다: 이름 정확 → 이름 앞부분 → 이름 조각 → 경로 조각 순, 같으면 짧은 경로가 위. 결과는 `limit`(20)까지이고, 걷기에 기한과 개수 상한을 두어 넘으면 찾은 만큼 답한다(roadmap "기한 5초"보다 짧게, 숫자는 worker가 정한다). 같은 사람·같은 session의 새 요청이 오면 앞선 걷기를 멈춘다. index나 cache는 두지 않는다(roadmap "하지 않는 것"). handler를 다는 새 wiring을 쓰고 `ROUTES`·`REMOTE_ALLOWED_ROUTES`·`WIRINGS` 등록은 "등록할 것"으로 낸다(다른 컴퓨터의 창이 그 session의 컴퓨터에 부른다). `input-text.ts`의 `bodyOf`가 file 언급을 `Link:` 줄로 낸다(지난 이력도 같은 함수라 같은 bytes). 위험 test 후보: 후보는 그 session의 폴더 안 것뿐이다(폴더 밖을 가리키는 symlink, `.gitignore`가 뺀 경로, `.git`은 나오지 않는다), 결과는 `limit`을 넘지 않는다, 다른 session의 폴더는 섞이지 않는다.

## 할 일

(살 단계에서 채운다)

## 끝남

(살 단계에서 채운다)

## 보고

- 바꾼 file
- 통과한 check
- 등록할 것: `packages/protocol/registry.ts`의 `ROUTES`에 `mentionsSearch`, `packages/protocol/remote/allowlist.ts`의 `REMOTE_ALLOWED_ROUTES`에 `mentionsSearch`, `packages/core/main/daemon/assembly.ts`의 `WIRINGS`에 새 wiring, 그 밖 목록 file
- 안 쓰게 된 export(남이 쓰던 것은 지우지 않는다)
- 정한 것: 문서에 답이 없어 worker가 정한 것(기한, 개수 상한, 순위의 세부)
- 넘길 줄: 남의 file을 최소로 맞춘 곳
- 계약 바꾸기 요청: 고정된 계약을 바꿔야 하면 고치지 말고 여기 적는다
- **무겁게 짠 것**: 가장 단순한 구현(AGENTS.md "속도")보다 무겁게 짠 곳마다 `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: 지금 안 되는 동작과 고치려면 필요한 것. 없으면 "없음". 기대되는 것: `cli` 갈래는 wave 3 전까지 비어 있다
