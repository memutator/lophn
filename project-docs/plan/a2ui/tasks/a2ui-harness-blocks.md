# a2ui-harness-blocks

harness GUI(Claude Code, Codex, OpenCode, omp, agy)의 대화에 surface를 올린다: 답 글의 `<a2ui>…</a2ui>` 블록을 같은 검사를 거친 surface로 바꾸고(글에서는 뺀다), CLI `lophn ui show|update`가 GUI 탭 session이면 그 탭의 handle로 넘기며(`post_surface`), 화면이 보낸 `send.ui_action`을 그 CLI가 읽을 사람 메시지로 바꾼다.

- 단위: a2ui-harness (wave 3)
- 선행: a2ui-core
- 소유(이 task만 고친다):
  - `packages/core/harness-gui/a2ui-blocks.ts`(새 file: 블록 찾기, 검사, 판 번호, action 글 만들기. adapter 다섯이 같이 쓰는 순수 함수)
  - `packages/core/harness-gui/{claude.ts,codex.ts,opencode.ts,omp.ts}`, `packages/core/harness-gui/acp-client/projector.ts`(agy)
  - `packages/core/main/daemon/wiring/ui-surfaces.ts`(port `guiSurfaces`를 GUI 탭 handle로 잇는다)
- 읽을 것:
  - 계약: `project-docs/plan/a2ui/tasks/a2ui-contract.md`의 "A2UI wire"(renderer→agent `A2uiAction`), "검사", "ACP"(`surfaces`, `post_surface`, `send.ui_action`)
  - 재료: `project-docs/products/roadmap/a2ui.md`의 "harness GUI", "harness 자신의 화면 기능"의 원칙(각 harness GUI는 그 CLI 자신이 하는 대로)
  - architecture: `harness-gui.md`(handle 하나가 탭 하나, 순번은 adapter가 센다, 내보내기 전 redactor), `acp.md`("ledger 밖의 ACP: harness GUI"), `agent-chat.md`
  - boundary·module: `boundary-catalog.yaml`의 `harness-host-core`, `harness-host-interface`, `acp`, `module-catalog.yaml`의 `packages/core/harness-gui`
  - skill: `.claude/skills/harness-gui/SKILL.md`와 `reference.md`(녹화와 fixture)
- 계약:
  - 쓰는 것: `checkSurface`·`foldSurface`·`normalizeSurface`(`packages/protocol/a2ui/`), `AcpSurface`, 입력 `post_surface`·`send.ui_action`, a2ui-core의 port `guiSurfaces`
  - 내놓는 것: harness 답 항목의 `surfaces`(lophn agent와 같은 모양. 화면은 가르지 않는다). 계획 `plugin`의 `plugin-harness-registry`가 adapter 계약에 이 조각을 넣는다(roadmap "맞닿는 곳" 4).

## 정한 것

- 블록 해석과 검사는 adapter 밖 순수 함수 하나에 두고 adapter는 답 글을 넘기기만 한다: 다섯 adapter가 같은 규칙을 쓰고 plugin이 adapter 계약을 열 때 옮길 것이 하나다.
- harness의 판 번호와 "답했나"는 handle이 쥔 상태(`surfaceStates`)로 본다: harness 대화는 ledger에 없다.
- adapter는 handle의 상태를 읽지 못한다(`AcpSessionHandle`에 `state()`가 없다). 그래서 run마다 `SurfaceBook` 하나를 쥐고, 자기가 publish한 surface와 받은 action으로만 고친다. 그 책은 handle 상태의 `surfaceStates`와 같은 값이다(handle은 adapter가 낸 갱신만 접는다). core 쪽(`wiring/ui-surfaces.ts`)은 `AcpHandle.state()`가 있어 `surfaceStates`로 직접 읽는다.
- GUI session에서 누가 정하나(계약 "GUI(harness) session에서 누가 정하나"): `lophn ui show|update`의 판 번호와 접기·검사는 core가 정하고(a2ui-core의 handler가 `guiSurfaces.latest`를 base로 접는다), 블록의 판 번호와 "마지막 판이고 아직 답하지 않았나"는 adapter의 책이 정한다. 이 task는 port 셋을 handle에 잇고 adapter의 책을 짓는다.
- 블록 안 글은 A2UI 메시지의 JSON 배열이거나 한 줄에 메시지 하나(JSONL)다: A2UI 메시지는 봉투 하나가 메시지 하나이고 둘 다 받으면 skill의 꼴에 매이지 않는다.
- code fence(```) 안의 `<a2ui>`는 글로 둔다: 예를 보인 글이지 화면이 아니다.
- 검사를 지나지 못한 블록은 글에 그대로 남긴다: harness CLI에는 `invalid_input`을 돌려줄 길이 없고, 사람이 그 답을 잃지 않는다.
- 흐르는 글(`writing_streamed`)에서는 블록을 거르지 않는다: 글 offset을 바꾸면 `reread`가 선다(`acp.md` 지키는 것 3). 저장되는 `message_recorded`에서 블록이 surface로 바뀐다.
- CLI에 보내는 action 글은 화면이 만든 한 줄(`content`) 뒤에 `<lophn-ui-action surface=… revision=… action=…>` tag(`INPUT_TAGS.ui_action`)이고, tag 안은 `A2uiAction` JSON(`name`, `surfaceId`, `sourceComponentId`, `timestamp`, `context`)이다: lophn agent와 같은 tag 이름과 속성을 쓰고, 계약이 harness adapter가 A2UI 꼴로 답할 때 쓰라고 둔 `A2uiAction`을 그 안에 싣는다. harness skill(a2ui-tools 소유)이 같은 꼴을 말해야 한다(보고).
- 받지 못하는 action(모르는 surface, 마지막 판이 아님, 이미 답함)은 버리고 대화에 바뀌는 것이 없다(계약). 판이 이어지지 않는 `post_surface`도 같다: core가 `latest`로 접은 판이라 어긋나면 그 사이 handle이 바뀐 것이고, 다음 `ui update`가 새 `latest`로 다시 접는다.
- `post_surface`의 surface는 agent message 항목 하나(`message_added`, actor agent, content 없음, `surfaces: [surface]`, 지금 turn, `complete: true`)로 낸다: 계약의 항목 칸이 message의 `surfaces`뿐이고, CLI가 tool로 부른 surface는 그 turn의 agent 쪽 줄이다.

## 할 일

1. `packages/core/harness-gui/a2ui-blocks.ts`(새 file, 순수, IO 없음. 시각은 인자). 근거: 계약 "A2UI wire", "검사", "ACP", 이 brief의 정한 것.
   - `SurfaceBook`: surface마다 마지막 판(`revision`, `SurfaceState`)과 답한 판. `createSurfaceBook()`.
   - `takeBlocks(text, book) → {text, surfaces: AcpSurface[]}`: fence 밖의 `<a2ui>…</a2ui>`마다 메시지를 읽어 `checkSurface(messages, {catalogs: [KIT_CATALOG], base})`(첫 메시지가 `createSurface`가 아니고 책에 그 `surfaceId`가 있으면 `base`는 그 마지막 판, 이미 있는 id의 `createSurface`는 거절). 지나면 `revision`은 새 surface면 1, 아니면 마지막 판 + 1이고 `normalizeSurface`로 `AcpSurface`를 만들어 책에 적고 블록을 글에서 뺀다(앞뒤 빈 줄 정리). 못 지나면 그대로 둔다.
   - `takePosted(surface, book) → AcpSurface | null`: `post_surface`의 판이 책과 이어지고(`revision`이 1이고 처음 보는 id이거나 마지막 판 + 1) `checkSurface`를 지나면 책에 적는다.
   - `takeAction(input, book, at) → {cliText, ui_action} | null`: `send.ui_action`이 책의 마지막 판이고 아직 답하지 않았으면 답한 판으로 적고 CLI 글(정한 것)과 항목 칸 `{surface, revision, component, action}`을 낸다.
   - `readAction(text) → {text, ui_action} | null`: 지난 대화를 다시 읽을 때 사람 글 끝의 tag를 떼어 한 줄과 항목 칸으로 되돌린다(잠김이 다시 열어도 남는다).
2. adapter 다섯이 같은 함수를 부른다(`harness-gui` skill "다섯 다 본다"). 근거: roadmap "harness GUI", `harness-gui.md` 지키는 것 11·18.
   - agent 글을 저장하는 곳(live와 지난 대화 읽기 둘 다)에서 글을 `takeBlocks`에 넘기고 `body.content`는 남은 글(비면 빈 배열), `body.surfaces`는 나온 surface다: `claude.ts`의 `onAssistant`와 transcript 읽기, `codex.ts`의 `record`와 thread 읽기, `opencode.ts`의 `message_recorded` 두 곳(지금 977·2224 줄 근처), `omp.ts`의 `message_recorded`(613 줄 근처), `acp-client/projector.ts`의 `closeStream`과 replay.
   - 사람 입력 `send`에 `ui_action`이 있으면 `takeAction`: null이면 그 입력을 버린다(항목도 CLI 글도 없다), 아니면 사람 메시지 항목(`message_added`)의 `content`는 받은 그대로(한 줄), `ui_action` 칸을 채우고, CLI에는 `cliText`를 보낸다. claude `handle`의 `send`, codex·opencode·omp의 `send`, projector `handleInput`의 `send`(`onSend`)다. 줄에 서는 길(다음 turn, steer)도 같은 글이다(`queue.ts`를 고치지 않고 넣는 글만 바꾼다).
   - 지난 대화의 사람 글은 `readAction`을 먼저 본다(claude transcript, codex thread, opencode message, omp session, projector `flushReplayUserText`).
   - 입력 `post_surface`: `takePosted` 뒤 정한 것의 agent message 항목, null이면 버린다.
   - 책은 run마다 하나이고 `session_reset`(다른 CLI session을 열 때)에 새로 만든다. 다시 읽기가 책을 다시 채운다.
3. `packages/core/main/daemon/wiring/ui-surfaces.ts`: a2ui-core가 기본값으로 둔 port `guiSurfaces`의 세 일을 GUI 탭 handle로 바꿔 끼운다(모양은 계약 "GUI(harness) session에서 누가 정하나"와 a2ui-core 할 일 6 그대로). session으로 handle을 찾는 것은 `acp/send`가 coding session을 handle로 넘기는 것과 같은 길(`ctx.peek.terminalAgents`)이다. 근거: 계약 "route"(`message`가 null인 GUI session), `harness-gui.md` "읽고 보내기"·"팀원".
   - `latest(session, surface_id)`: handle이 없으면 `undefined`, 있으면 `surfaceStates(handle.state().items)`의 그 surface 마지막 판(`AcpSurface`), 없는 surface면 `null`.
   - `allowed(session, caller)`: 사람이면 true, agent면 caller의 session이 그 탭에 묶인 팀원 session일 때만 true(`terminal-agents`의 팀원 묶음), 그 밖은 false.
   - `post(session, surface)`: `handle.input({type: "post_surface", session, key, surface})`. handle이 없으면 `not_found`, terminal-agents가 아직 없으면 `unavailable`.
4. 밖으로 나가는 redaction이 `surfaces` 안 글까지 거르는지 확인만 한다(`terminal-agents/coding-sessions.ts`의 `redact`는 "값 안의 모든 글"을 거른다). 고칠 것이 없어야 한다. 근거: `acp.md` 지키는 것 7, `harness-gui.md` 지키는 것 29.
5. test 둘: `packages/core/harness-gui/a2ui-blocks_test.ts`(순수 함수, 표로. 아래 위험 test 앞의 둘)와 `packages/core/main/daemon/wiring/ui-surfaces_test.ts`(`allowed` 판정. 권한 경계라 write-test 기준에 든다). adapter test와 새 녹화는 만들지 않는다(규칙은 이 함수 하나에 있다).
6. `project-docs/flows/`(`flows` skill): 새 entry는 없다. `areas/harness.yaml`의 `harness-gui-input`에 "`send.ui_action`은 adapter가 마지막·답하지 않은 판일 때만 tag 글로 CLI에 보내고, 아니면 버리고 대화는 그대로" step과 outcome `action-dropped`, "`post_surface`는 판이 이어지면 agent 줄의 surface로 낸다" step과 `code`에 `packages/core/harness-gui/a2ui-blocks.ts`. agent 글을 그리는 flow(`harness-gui-publish`)에 "`<a2ui>` 블록은 검사를 지나면 surface, 아니면 글" step. a2ui-core가 쓴 `ui show|update` route flow의 GUI 갈래에 "`latest`가 base, `allowed`가 false면 `forbidden`, handle이 없으면 `not_found`"가 handle에서 정해진다는 step과 `code`에 `wiring/ui-surfaces.ts`. `tests/core-rest.yaml`에 새 test file 둘과 `covers`.

## 끝남

- `npm run check`가 통과한다.
- 위험 test: "검사를 지나지 못한 `<a2ui>` 블록은 surface가 되지 않고 답 글에 그대로 남으며, 지난 블록은 글에서 빠지고 이어진 판 번호의 surface가 된다."
- 위험 test: "adapter의 책에서 마지막 판이 아니거나 이미 답한 판의 action은 버려지고(CLI 글도 항목도 없다), 마지막 판의 첫 action만 받아 그 판을 답한 판으로 적는다."
- 위험 test: "`guiSurfaces.allowed`는 사람과 그 탭에 묶인 팀원 session에만 true이고 다른 agent session은 false다."(`wiring/ui-surfaces_test.ts`, 가짜 handle과 팀원 묶음)
- 남지 않음: 없음(새 모양만 더한다).

## 보고

- 바꾼 file
- 통과한 check. 무엇으로 확인했는지(test, gallery)와 실제 앱·CLI에서는 못 봤다는 것, 사람이 CLI마다 해 볼 것(`harness-gui` skill "확인": 무엇을 치고 무엇이 보여야 하는지)
- 등록할 것: `project-docs/flows/`(위 할 일 6)
- 안 쓰게 된 export(남이 쓰던 것은 지우지 않는다)
- 정한 것: 문서에 답이 없어 worker가 정한 것
- 넘길 줄: 남의 file을 최소로 맞춘 곳
- 계약 바꾸기 요청: 고정된 계약을 바꿔야 하면 고치지 말고 여기 적는다. harness skill(a2ui-tools)이 action tag 안 `A2uiAction` 꼴을 말하는지도 적는다
- **무겁게 짠 것**: 가장 단순한 구현(AGENTS.md "속도")보다 무겁게 짠 곳마다 `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: 지금 안 되는 동작과 고치려면 필요한 것. 없으면 "없음"(흐르는 동안 블록 글이 보이는 것은 여기 적는다)
