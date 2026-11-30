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
    - `mentions/search`의 handler(새 wiring `mentions`). `file`: lophn session은 `sessionFoldersOf(...).folders`에서 data root 아래의 것(workspace의 `skills/`·`tools/`·`artifacts/`·`workflows/`, Home의 plugin 폴더)을 뺀 것이고 그래서 Home session은 후보가 없다, harness 탭 session(`ses_<터미널 ULID>`)은 그 탭의 `cwd`, `workspace` 입력은 그 workspace에서 연 session이 받을 폴더(Home은 폴더가 없어 빈 답). `cli`: wave 3이 채울 자리이고 지금은 `{candidates: []}`. 없는 session·handle은 `not_found`.
    - 후보: `kind` `file`|`folder`, `id` 절대 경로, `uri` `file://<절대 경로>`, `name` 찾은 폴더 기준 상대 경로(폴더는 `/`로 끝), `detail` 그 file의 폴더.
    - `packages/core/projects/search/`가 이름 찾기 함수를 내보낸다(wave 3 `mention-cli-items`는 import하지 않는다).
    - lophn agent의 model 입력: 글 block의 `file` 언급마다 지금 `resource_link`와 같은 `Link: <name> <uri>` 줄이 글 뒤에 붙는다(wave 3 `mention-plugin-source`가 같은 함수에 내용 tag를 더한다).

`work.ts`의 걷기(`.gitignore`, `.git`, 폴더 밖 symlink를 따르는 것)를 file과 폴더를 같이 내게 열어 이름 찾기 하나를 짓는다: 이름 정확 → 이름 앞부분 → 이름 조각 → 경로 조각 순, 같으면 짧은 경로가 위. 결과는 `limit`(20)까지이고, 걷기에 기한과 개수 상한을 두어 넘으면 찾은 만큼 답한다(roadmap "기한 5초"보다 짧게, 숫자는 worker가 정한다). 같은 사람·같은 session의 새 요청이 오면 앞선 걷기를 멈춘다. index나 cache는 두지 않는다(roadmap "하지 않는 것"). handler를 다는 새 wiring을 쓰고 `ROUTES`·`REMOTE_ALLOWED_ROUTES`·`WIRINGS` 등록은 "등록할 것"으로 낸다(다른 컴퓨터의 창이 그 session의 컴퓨터에 부른다). `input-text.ts`의 `bodyOf`가 file 언급을 `Link:` 줄로 낸다(지난 이력도 같은 함수라 같은 bytes). 위험 test 후보: 후보는 그 session의 폴더 안 것뿐이다(폴더 밖을 가리키는 symlink, `.gitignore`가 뺀 경로, `.git`은 나오지 않는다), 결과는 `limit`을 넘지 않는다, 다른 session의 폴더는 섞이지 않는다.

## 할 일

1. **걷기를 폴더까지 연다** (`packages/core/projects/search/work.ts`): `files()`의 몸을 file과 폴더를 같이 내는 generator(`entries(walk, dir, rel, rules)`, `{abs, rel, dir: boolean}`)로 옮기고 `files()`는 그 위에서 file만 거른다. 내용 검색 `scan`의 결과와 순서는 그대로다. 지키는 규칙도 그대로다: `.git`(`isSkippedName`), `.gitignore`가 뺀 경로(폴더는 `<path>/`로 본다), 등록 폴더 밖을 가리키는 symlink(`symlinkEscapesRoot`), symlink 폴더는 훑지 않고 후보로도 내지 않는다, `relativePathSchema`를 지나지 않는 이름. 걷는 중에 `AbortSignal`이 서면 멈춘다. 근거: roadmap 모양 2 "gitignore를 따라 걷고", "지금 코드"의 "`files()`는 export되지 않는다". code: 걷기 규칙은 `search_test.ts`의 "gitignore가 뺀 파일, .git 안, 연결 폴더 밖으로 나가는 symlink는 결과에 없다"가 이미 본다.
2. **이름 찾기** (새 file `packages/core/projects/search/names.ts`, `packages/core/projects/search/mod.ts`에서 export): `searchNames({ folders, query, limit, signal }, { clock })` → `{ candidates: MentionCandidate[] }`. 순위는 basename 정확 → basename 앞부분 → basename 조각 → 상대 경로 조각이고 같은 순위면 짧은 경로, 그다음 경로 순이다. 비교는 `model.ts`의 `normalizeQuery`(NFC, 대소문자)를 쓴다. 빈 query는 얕은 경로부터 경로 순이다(Claude의 `file_suggestions`가 빈 query에 맨 위 폴더의 것을 낸 것과 같다, README "녹화로 확인한 것"). 걷기에 기한과 본 항목 수 상한을 두고 넘으면 그때까지 찾은 것으로 답한다(숫자는 worker가 정한다. 화면의 기한 5초보다 짧게, 예: 1.5초와 20,000개). 시각은 `ctx.clock`을 받는다(AGENTS.md "시각은 인자로"). 후보 꼴: `kind` `file`|`folder`, `id`는 등록 폴더 경로와 상대 경로를 이은 절대 경로, `uri`는 `pathToFileURL(id).href`(OpenCode 녹화가 같은 꼴을 보냈다), `name`은 찾은 폴더 기준 상대 경로(폴더는 `/`로 끝), `detail`은 그 file의 폴더(맨 위면 칸 없음). 폴더가 여럿이고 같은 상대 경로가 둘이면 `detail`에 폴더 이름을 앞세운다. index·cache는 두지 않는다. 근거: 위 일 문단, roadmap "조사"의 "찾기가 타자를 막는다", "하지 않는 것", 계약 정본의 file 언급 꼴.
3. **찾을 폴더 고르기** (새 file `packages/core/main/daemon/wiring/mentions.ts`): 입력마다 폴더 목록을 낸다.
   - harness 탭 session(`ses_<터미널 ULID>`): `ctx.terminalAgents.coding.list()`에서 그 `session`의 줄의 `cwd` 하나(`packages/core/terminal-agents/coding-sessions.ts`의 `row()`가 `cwd: report.cwd`를 싣는다).
   - lophn session: `ledgerSnapshot(ctx.ledgerPath, …)`(`packages/core/lophn-agent/session/rewind/files.ts`, 본보기 `wiring/approvals.ts`의 `sessionFoldersOf` 호출)에서 `sessionFoldersOf(lookup, ctx.root.path, session).folders` 가운데 data root(`ctx.root.path`) 밖의 것만 쓴다. 그 목록은 file tool의 쓰기 폴더라 workspace의 data 폴더(`skills/`, `tools/`, `artifacts/`, `workflows/`, Home은 plugin 폴더까지, `packages/core/agent-workspaces/workspace/workspace-folders.ts`의 `workspaceScope`)가 섞여 있다. 그러면 Home session은 빈 목록이다. `sessions` 표에 그 id가 없으면 `not_found`(`sessionFoldersOf`는 없는 session에도 빈 목록을 돌려준다).
   - `workspace` 입력(첫 말 전의 새 lophn 대화): project는 `projectFolderPaths(sql, id)`(`packages/core/projects/lookups.ts`), 앱은 `appSourcePath`와 `appFolderPaths`(`packages/core/apps/lookups.ts`), `null`(Home)은 빈 목록. 없는 project·앱은 `not_found`.
   근거: 위 "내놓는 것", README "Home에는 file 후보가 없다", 계약 정본 route의 `workspace` 갈래.
4. **handler와 wiring** (같은 file): `mentionsWiring: WiringFactory`(name `mentions`)가 `build`에서 `reads: (reads) => reads.set("mentions/search", handler)`를 낸다(본보기 `wiring/terminal-agents.ts`의 `reads`). handler는 `mentionsSearch.input`으로 parse하고(틀리면 `invalid_input`), `source: "file"`이면 3의 폴더로 2를 돌려 `{candidates}`를, `source: "cli"`이면 `{candidates: []}`를 낸다(wave 3 자리). 같은 `ctx.principal`과 같은 session(또는 workspace)의 앞선 걷기는 `AbortController`로 멈춘다(Map 하나, 끝나면 지운다). ledger를 읽지 못하면 `unavailable`. handler 몸은 deps(`codingCwd(session)`, `sessionFolders(session)`, `workspaceFolders(workspace)`, `clock`)를 받는 함수로 따로 두어 test가 가짜를 넣는다. 근거: 계약 정본 route의 "답하는 쪽", `write-test` "handler 하나(가짜 저장소)".
5. **lophn agent의 model 입력** (`packages/core/lophn-agent/run-loop/input-text.ts`의 `bodyOf`): `"text"` 갈래에서 글 줄 뒤에 `block.mentions` 가운데 `source: "file"`인 것마다 `Link: <name> <uri>` 줄을 더한다(`uri`가 없으면 `file://`+`id`, 같은 `uri`는 한 번). `resource_link`의 줄과 같은 꼴이라 agent가 file tool로 읽는 습관이 같다. 받은 turn과 뒤 turn의 이력이 같은 함수를 지나 같은 bytes다. 근거: roadmap 모양 5 "lophn agent: 지금처럼 경로를 받고 file tool로 읽는다", 위 "내놓는 것".
6. **flows**: 계약 task가 `project-docs/flows/areas/sessions.yaml`에 쓴 `route:mentions/search` flow를 handler에 맞춘다: `code`에 `packages/core/main/daemon/wiring/mentions.ts`·`packages/core/projects/search/names.ts`, steps(폴더 고르기, 걷기 기한, 앞선 걷기 멈춤, `cli`는 빈 답), outcome `ok`·`not_found`·`unavailable`, handler가 내지 않는 `forbidden`만 `declared_only`에 남긴다. 새 test file `packages/core/main/daemon/wiring/mentions_test.ts`를 `project-docs/flows/tests/core-rest.yaml`에 그 outcome으로 올린다. `node tools/flows.ts check`. 근거: `.claude/skills/flows/SKILL.md` "route의 errors … handler에 실패 갈래".
7. 아래 위험 test를 쓰고 `ELECTRON_RUN_AS_NODE=1 node_modules/electron/dist/electron --test packages/core/projects/search/search_test.ts packages/core/main/daemon/wiring/mentions_test.ts packages/core/lophn-agent/run-loop/input-text_test.ts` 뒤 `npm run check`. check가 지나려고 등록 file에 더할 줄은 없다(wiring이 `WIRINGS`에 없어도 컴파일되고 test는 handler 함수를 바로 부른다). 등록은 아래 "등록할 것"으로 낸다.

## 끝남

- `npm run check`가 통과한다. `node tools/flows.ts check`가 통과한다.
- 기존 `packages/core/projects/search/search_test.ts`가 그대로 통과한다(내용 검색의 결과와 순서가 같다).
- 위험 test(`packages/core/main/daemon/wiring/mentions_test.ts`, 임시 폴더, handler 함수에 가짜 session 둘): "다른 컴퓨터의 창이 물어도 후보는 그 session의 폴더 안 것뿐이다: 폴더 밖을 가리키는 symlink, `.gitignore`가 뺀 경로, `.git` 안, 다른 session의 폴더, data root 아래의 폴더는 나오지 않고 결과는 `limit`을 넘지 않는다". `mentions/search`는 다른 컴퓨터의 기기 자격으로도 불리는 read라(`REMOTE_ALLOWED_ROUTES`) 폴더 밖 이름이 새면 그 기기에 사람의 file 이름이 보인다. 앞선 걷기 멈춤, 순위, 기한은 test하지 않는다(위험이 아니다).
- `input-text_test.ts`는 새 test를 두지 않고 "받은 turn의 입력과 뒤 turn의 history는 call, reaction, 실패 답에서 같은 글이다"의 입력에 file 언급이 든 text block 하나를 더한다(바뀐 `bodyOf`도 같은 bytes를 내는지 같은 test가 본다).
- 남지 않음: 없음(지우거나 바꾸는 이름이 없다). 걷기 규칙(gitignore, `.git`, symlink)은 `work.ts`의 generator 하나에만 있다: `grep -rn "symlinkEscapesRoot" packages/core/projects/search`가 `work.ts`만 가리킨다.

## 보고

- 바꾼 file
- 통과한 check
- 등록할 것: `packages/protocol/registry.ts`의 `ROUTES`에 `mentionsSearch`(`./acp/mentions.ts`에서 import, `acpDraft` 옆), `packages/protocol/remote/allowlist.ts`의 `REMOTE_ALLOWED_ROUTES`에 `mentionsSearch`("// 대화" 묶음, `acpDraft` 옆), `packages/core/main/daemon/assembly.ts`의 `WIRINGS`에 `mentionsWiring`(`terminalAgentsWiring` 뒤: `ctx.terminalAgents`를 쓴다). 필요 없는 것: 창의 allowlist(`packages/shell/main/desktop/core/allowlist.ts`는 `ALL_ROUTES`의 read를 다 받는다), `RUNTIME_MACHINE_ROUTES`(runtime이 부르지 않는다), `tools/check-reads.ts`의 `PUBLISHED_OUTSIDE_ROUTES`(`reads`가 없다)
- 안 쓰게 된 export(남이 쓰던 것은 지우지 않는다)
- 정한 것: 문서에 답이 없어 worker가 정한 것(기한, 개수 상한, 순위의 세부)
- 넘길 줄: 남의 file을 최소로 맞춘 곳
- 계약 바꾸기 요청: 고정된 계약을 바꿔야 하면 고치지 말고 여기 적는다
- **무겁게 짠 것**: 가장 단순한 구현(AGENTS.md "속도")보다 무겁게 짠 곳마다 `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: 지금 안 되는 동작과 고치려면 필요한 것. 없으면 "없음". 기대되는 것: `cli` 갈래는 wave 3 전까지 비어 있다
