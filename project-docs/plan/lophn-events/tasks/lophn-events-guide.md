# lophn-events-guide

앱 agent와 lophn agent가 읽는 지침을 새 `lophn` event 목록에 맞춘다: 앱 SDK guide(선언의 구독, `@lophn/agent`, `@lophn/flow`), `sdk-note`대로 SDK 판과 `migrate-sdk` 메모, job·monitor·flow를 가르치는 내장 skill과 prompt, `architecture/event.md`.

- 단위: lophn-events (wave 3)
- 선행: lophn-events-conversation, lophn-events-apps, lophn-events-work, lophn-events-window, lophn-events-outside, lophn-events-listeners. 실제로 나는 event와 바뀐 검사를 적는다.
- 소유(이 task만 고친다):
  - `packages/sdk/{declaration,agent,flow}/{guide.md,package.json}`
  - `packages/sdk/{app-ui,app-ui-native}/package.json`
  - `packages/core/agent-workspaces/skills/migrate-sdk`
  - `packages/core/agent-workspaces/skills/write-workflow/SKILL.md`
  - `packages/core/agent-workspaces/prompts/{home,project}.md`
  - `packages/core/apps/packages/template/app/{lophn.ts.tmpl,package.json.tmpl,AGENTS.md.tmpl}`
  - `tests/support/app/sample/lophn.ts.tmpl`
  - `tests/support/app/local/{lophn.ts.tmpl,package.json.tmpl}`
  - `tools/wireframes/package.json`
  - `project-docs/architecture/event.md`
- 읽을 것:
  - skill: `.claude/skills/sdk-note/SKILL.md`(판, pin, 메모, Instruction diff, `lophn.supported_from`)
  - architecture: `project-docs/architecture/event.md`(비목표, 모델의 "앱 event", 지키는 것 33), `project-docs/architecture/ui-kit.md`("앱 SDK 판과 지원 하한")
  - 제품 결정: `project-docs/products/roadmap/plugin.md` 모양 3 "듣기"와 정한 것 13, 이 계획의 `README.md`
  - boundary·module: `project-docs/boundary-catalog.yaml`의 `sdk-api`, `app-spi`. `project-docs/module-catalog.yaml`의 `packages/sdk`, `packages/core/agent-workspaces`
  - 본보기: `packages/core/agent-workspaces/skills/migrate-sdk/declaration-4.11.0.md`(session event를 더한 판의 메모)
- 계약:
  - 쓰는 것: `packages/protocol/events/lophn.ts`의 목록(이름, payload, `to`), wave 2가 merge된 plan branch의 실제 동작, `lophn-events-listeners`가 바꾼 검사와 오류 글
  - 내놓는 것: guide가 `lophn` source에서 들을 수 있는 이름과 payload, 보이는 범위(call 정책, private), 놓치면 read로 맞춘다는 약속을 한 곳에 적고 다른 guide와 skill은 그곳을 가리킨다. SDK code는 바꾸지 않는다(이름과 payload는 guide에 적는다). `event.md`는 비목표의 "앱 event", 모델의 "앱 event", 지키는 것 33을 새 목록과 route의 `emits`에 맞춘다(`job.md`, `workflow.md`는 lead가 고친다).

## 할 일

1. 판을 정한다(근거: `sdk-note` 1). 다른 계획(`a2ui`의 `a2ui-contract`)이 `@lophn/agent`를 1.23.0으로 올리므로 숫자를 이 brief에서 정하지 않는다. 일을 시작할 때 `packages/sdk/{declaration,agent,flow,app-ui,app-ui-native}/package.json`의 `version`을 읽고 그 다음 판을 쓴다.
   - `@lophn/declaration`, `@lophn/agent`, `@lophn/flow`: minor(guide가 바뀌고 앱과 flow가 쓸 수 있는 이름이 늘었다).
   - `@lophn/app-ui`, `@lophn/app-ui-native`: patch. 둘은 `@lophn/declaration`을 정확한 판으로 의존해 pin만 바뀐다(`declaration-6.2.0.md`가 같이 움직인 본보기).
   - plan branch에서 `packages/protocol/apps/declaration/*.ts`가 바뀌었는지 `git diff <계획 시작> -- packages/protocol/apps/declaration`으로 본다. 바뀌었으면 그 file은 `@lophn/declaration` 사본에 vendor되므로(`packages/core/apps/packages/vendor.ts`) 바뀐 동작을 declaration 메모에 적는다.
2. `packages/sdk/declaration/guide.md`에 `lophn`이 내는 event를 적는 곳 하나를 만든다(근거: 계약 "내놓는 것", `plugin.md` 모양 3 "듣기", `event.md` 33).
   - `subscriptions` 항목의 괄호("lophn이 내는 event는 session lifecycle의 `session.started|running|waiting|idle|ended`(`@lophn/agent` guide)와 `data.changed`다 …")를 새 절을 가리키는 한 줄로 바꾸고, 같은 file에 절 "lophn이 내는 event"를 새로 쓴다.
   - 절에 적는 것: merge된 `packages/protocol/events/lophn.ts`의 `LOPHN_EVENTS` 이름 하나하나와 payload 칸, 언제 나는지(wave 2 보고의 "알려진 미완 동작"에 든 것은 그렇게 적는다). 보이는 범위: 그 앱 workspace에서 call 정책으로 닿는 workspace의 일만 오고, private workspace의 앱은 Home의 일(창, 연결, 계정, 판)도 받지 못하며, `call.settled`와 `data.changed`는 그 앱 하나에만 온다. 대화 event(turn, 받은 메시지, tool call, 권한 물음, 질문, compact)는 lophn·harness session만 내고 터미널 탭의 coding agent는 `session.*`만 낸다. payload는 id와 종류뿐이고 글은 싣지 않는다. 약속은 앱 event와 같다(선언한 구독, 한 번 전달, 저장 없음, 다른 컴퓨터와 폰에는 가지 않음). 놓치면 다시 오지 않으니 켤 때 지금 상태를 앱이 읽을 수 있는 read(`sessions.list`, `worktrees()` 등)로 한 번 읽고 event로 고친다. 목록에 없는 `lophn` 이름의 구독은 release 준비에서 거절된다(`lophn-events-listeners`가 정한 오류 글을 옮긴다).
3. `packages/sdk/agent/guide.md`: `SESSION_EVENTS` 줄과 session lifecycle의 "상태가 바뀔 때" 단락에, session 안의 일(위 대화 event)도 `lophn` event로 오며 이름과 payload는 `@lophn/declaration` guide의 그 절에 있다는 한 줄을 더한다. `SessionInfo`와 다섯 이름의 설명은 그대로 둔다(`session.*` payload는 바뀌지 않는다).
4. `packages/sdk/flow/guide.md`의 `onEvent` 줄과 `packages/core/agent-workspaces/skills/write-workflow/SKILL.md`의 `onEvent` bullet을 고친다(근거: `workflow.md` 32·33, 계약 "쓰는 것"의 listeners 검사).
   - `source: "lophn"`은 "session event"가 아니라 `@lophn/declaration` guide 절의 이름 가운데 job도 쓸 수 있는 것(`call.settled`, `data.changed` 빼고)이고, 목록에 없는 이름은 subscribe가 `invalid_input`으로 실패한다(flow log에 한 줄).
   - 받지 않는 것: 닿지 못하는 workspace의 일, 사람이 열지 않은 session의 일, 자기 instance의 `workflow.*` event.
   - 알려진 한계: `workflow.*` event는 사람이 시작한 instance의 것만 job과 flow에 간다. job, 상위 workflow, agent가 시작한 instance의 event는 앱과 기다림(`lophn monitor`)만 받는다.
   - write-workflow의 `` `@lophn/flow` (v<판>) exports `` 줄을 새 판으로 바꾼다.
5. `packages/core/agent-workspaces/prompts/{home,project}.md`에 `lophn` event 이름을 적은 줄이 있으면 guide 절을 가리키게 고친다. 2026-11-29 main에는 그런 줄이 없다. 없으면 고치지 않는다.
6. pin을 고친다(근거: `sdk-note` 2의 grep): `packages/core/apps/packages/template/app/{lophn.ts.tmpl,package.json.tmpl,AGENTS.md.tmpl}`(`sdk_dependencies`, `file:.lophn/sdk/<part>/<판>`, guide 경로 예), `tests/support/app/sample/lophn.ts.tmpl`, `tests/support/app/local/{lophn.ts.tmpl,package.json.tmpl}`, `tools/wireframes/package.json`(`@lophn/app-ui`), `packages/sdk/declaration/guide.md`의 예(`sdk_dependencies`). `packages/sdk/app-ui/package.json`과 `packages/sdk/app-ui-native/package.json`의 `version`과 `@lophn/declaration` pin은 소유 밖이라 그 줄만 고치고 "넘길 줄"에 적는다.
7. `packages/core/agent-workspaces/skills/migrate-sdk/`에 메모 다섯을 쓴다(근거: `sdk-note` 3, 본보기 `declaration-4.11.0.md`와 `app-ui-2.28.1.md`): `declaration-<새 판>.md`(Breaking: no, 같이 옮길 `@lophn/app-ui`·`@lophn/app-ui-native` 판, `lophn.ts`의 구독 한 줄 예와 `subscribe("lophn", "turn.ended", …)` 예, guide diff의 `## Instruction diff`), `agent-<새 판>.md`, `flow-<새 판>.md`(guide와 write-workflow diff의 `## Instruction diff`, 알려진 한계), `app-ui-<새 판>.md`, `app-ui-native-<새 판>.md`(pin만). Instruction diff는 `git diff <변경 전 commit> -- <지침 file>`로 뽑는다. 메모에는 lophn 저장소 path, 계획·task 이름을 쓰지 않는다.
8. `lophn.supported_from`은 바꾸지 않는다: 판만 더한 minor·patch이고 옛 판으로 봉인한 release는 그대로 뜬다(`sdk-note` 4).
9. `project-docs/architecture/event.md`를 새 목록에 맞춘다(근거: 계약 "내놓는 것", `plugin.md` 정한 것 13).
   - 첫 단락과 비목표: core도 `lophn` event를 넓게 내되 밖에 내는 알림뿐이고(저장하지 않고 core가 듣고 일하지 않고 화면 갱신에 쓰지 않는다) 화면 신호와 쏟아지는 것은 열지 않는다는 것.
   - 모델 "앱 event": source `lophn`의 목록이 protocol의 한 file(이름, payload schema, `to`, `from`, scope)이고 듣는 쪽 다섯이 그것을 쓴다. 안의 event를 밖에 내는 이름으로 옮기는 규칙. 상태를 바꾸는 route는 정의의 `emits`에 적고 core가 commit 뒤 낸다(command는 writer Worker가 `changes`와 같이 모으고 memory·upload는 입구가 낸다). route 밖의 일은 core가 port로 낸다. 안 구독자(job, 기다림, flow)가 받는 이름(`to: "reach"`)과 scope, 고리 규칙(사람이 연 session, 사람이 시작한 instance, job 자신, 기다림은 자기 session).
   - 지키는 것 33을 다시 쓴다: 이름이 `session.*` 다섯이 아니라 목록이고, `to: "reach"`의 audience는 event의 scope에 call 정책으로 닿는 앱이며, 구독자가 없으면 내지도 기록하지도 않는다. 지키는 것 17 뒤에 `emits`를 더하거나, 번호를 바꾸지 않게 새 번호(39)로 "route가 낼 event는 `emits`에 적고, 되돌아간 tx와 replay는 내지 않으며, check가 route에서 내는 이름마다 선언이 있는지 본다"를 둔다.
   - 경계와 계약의 "앱 event(core가 낸 `session.*`도 같은 전달 길)"를 `lophn` event로 고친다.
   - 결정에 한 줄: 2026-11-29 `lophn` event를 넓게 열었다(사람), 세 규칙과 route의 `emits`, 목록의 `from`(agent).
   - 열린 것: workflow event가 사람이 시작한 instance의 것만 job과 flow에 가는 한계, 터미널 탭 coding agent의 대화 event가 없음, 아직 내지 않는 것(agent 정의·skill·MCP의 바뀜, artifact의 생성과 고침).
   - `job.md`, `workflow.md`는 고치지 않는다(lead).
10. `node tools/check-sdk-notes.ts`를 돌리고, `npm install`로 `package-lock.json`을 다시 만든 뒤 깨끗한 worktree에서 `npm ci`가 되는지 본다(`sdk-note` 5).

`project-docs/flows/`: route, CLI 명령, tool, SDK export, 내장 skill, test file을 더하거나 지우지 않으므로 고칠 줄이 없다.

정한 것:

- 이름과 payload를 적는 한 곳은 `@lophn/declaration` guide다: 모든 앱이 그 SDK를 갖고 구독을 거기서 선언하며, 어느 workspace의 agent든 `package.read @lophn/declaration`으로 읽는다(`ui-kit.md` "kit guide"). `@lophn/agent`는 쓰지 않는 앱이 있다.

## 끝남

- `npm run check`가 통과한다. `node tools/check-sdk-notes.ts`가 통과한다.
- 위험 test: 없음(지침과 판만 바꾼다).
- 남지 않음: 올린 part마다 `grep -rn '"@lophn/<part>", version: "<옛 판>"\|sdk/<part>/<옛 판>\|"@lophn/<part>": "<옛 판>"' packages tests tools --exclude-dir=migrate-sdk`가 0줄이다. `grep -n "lophn이 내는 event는 session lifecycle" packages/sdk/declaration/guide.md`가 0줄이다. `grep -rn "lophn session events\|session event(" packages/sdk/flow/guide.md packages/core/agent-workspaces/skills/write-workflow/SKILL.md`가 0줄이다.
- 깨끗한 worktree에서 `npm ci`가 된다.
- guide 절의 이름 수가 merge된 `LOPHN_EVENTS`의 이름 수와 같다.

## 보고

`.claude/skills/orchestrate/brief-template.md`의 "보고"를 따른다. 등록할 것: `package-lock.json`(`npm install`로 다시 만든다), `lophn.supported_from`이 바뀌면 그 자리.

- 바꾼 file
- 통과한 check(`npm run check`, `node tools/check-sdk-notes.ts`, `npm ci`)
- 판: part마다 `옛 판 → 새 판`(`@lophn/declaration`, `@lophn/agent`, `@lophn/flow`, `@lophn/app-ui`, `@lophn/app-ui-native`). lead가 change-log 항목의 `change`에 옮긴다
- 등록할 것: 위 목록
- 안 쓰게 된 export
- 정한 것
- 넘길 줄
- 계약 바꾸기 요청
- **무겁게 짠 것**: `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: guide에 "아직 안 된다"고 적은 event가 있으면 그 이름과 이유
