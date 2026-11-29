# a2ui-tools

agent가 surface를 쓰는 길을 연다: lophn agent tool `ui.show`·`ui.update`, 짝인 CLI `lophn ui show|update`, workspace prompt의 kit catalog 설명과 `<lophn-ui-action>` 설명, harness skill의 사용법. 검사와 저장은 route handler(a2ui-core)가 하고 이 task는 route를 부르기만 한다.

- 단위: a2ui (wave 2)
- 선행: a2ui-contract
- 소유(이 task만 고친다):
  - `packages/core/lophn-agent/tools/ui/`(새 폴더: tool 정의 `ui.show`·`ui.update`)
  - `packages/cli/commands/ui.ts`(새 file)
  - `packages/core/agent-workspaces/prompts/prompts.ts`(`PRODUCT_INSTRUCTIONS`의 tag 줄과 catalog 설명)
  - `packages/coding-agent/skills/lophn-agent.ts`
- 읽을 것:
  - 계약: `project-docs/plan/a2ui/tasks/a2ui-contract.md`의 "route", "kit catalog"(`catalogInstructions`), "사람 메시지와 model"
  - 재료: `project-docs/products/roadmap/a2ui.md`의 "harness GUI", 정한 것 4·5, 기술 결정 3·4
  - architecture: `layers.md`("harness와 lophn feature module", tool 정의 file의 import 규칙, "feature module tool 하나를 더할 때 고치는 곳"), `harness-gui.md`(skill로 harness에 알리는 길)
  - boundary·module: `boundary-catalog.yaml`의 `agent-tools`, `agent-tool-spi`, `coding-agent-cli`, `coding-agent-cli-interface`, `agent-workspaces`
  - 본보기: `packages/core/apps/agent-tools/visual.ts`(tool 정의, `commandOf`에 tool call 신원), `packages/cli/commands/ask.ts`(명령 정의, binary와 `lophn` tool이 같은 표)
  - skill: `.claude/skills/flows/SKILL.md`
- 계약:
  - 쓰는 것: route `ShowSurface`·`UpdateSurface`(`packages/protocol/lophn-agent/ui-surfaces.ts`), `catalogInstructions(KIT_CATALOG)`, `INPUT_TAGS.ui_action`
  - 내놓는 것: tool `ui.show {messages}` → `{surface_id, revision}`, `ui.update {surface_id, components?, data?}` → `{surface_id, revision}`. 실패는 route의 오류 그대로(`invalid_input`의 `details.issues`를 agent가 읽게 결과 글에 싣는다). CLI `ui.show`·`ui.update`는 같은 입력이고 binary(harness)와 `lophn` tool이 같은 표를 쓴다. 앱 component 설명은 계획 `app-declaration`이 같은 prompt 자리에 더한다(`appCatalogs`와 같은 규칙).

## 정한 것

- catalog 설명은 workspace 종류 prompt의 고정 글 끝에 둔다: roadmap대로 workspace prompt에 싣고, 고정 글이라 prompt cache를 깨지 않는다.
- CLI `ui.show`·`ui.update`의 `workspaces`는 `WORKSPACE_KINDS` 전부다: harness 팀원의 agent 자격은 그 workspace 종류 `lophn` 명령의 route로만 좁혀져(`harnessOperations`, `wiring/harness-credential.ts`) 명령이 binary 전용이면 팀원 harness가 route를 부르지 못한다. 그래서 lophn agent의 `lophn` tool에도 같은 명령이 보이고, 명령 설명은 lophn agent에게 `ui.show` tool을 쓰라고 적는다.
- CLI가 고르는 session: `lophn` tool로 불리면 `ctx.caller.session`, binary면 env `LOPHN_SESSION_ID`(`SESSION_ENV_NAME`)가 `term:<터미널>`일 때 `guiSessionId(<터미널>)`(그 탭의 GUI 대화), `ses_…`일 때 그 값(background harness 실행의 ledger session)이다. 그 밖(env 없음: lophn 밖 터미널이나 lophn 터미널 탭이 아닌 곳)은 route를 부르지 않고 `invalid_input`으로 "lophn ui works only in a lophn conversation: from a coding agent in a lophn terminal tab showing its chat view, or from a lophn agent"를 낸다. 지금 `lophn browser`·`lophn tab`은 사람 token에 터미널 신원을 싣지 않고 사람이 주인이 되므로, 터미널 신원은 GUI가 띄운 CLI에 넣는 `LOPHN_SESSION_ID`(`packages/core/terminal-agents/gui.ts`의 `terminalOf`)에서 읽는다. GUI가 없는 터미널 탭의 `term:` session은 core가 handle이 없다고 `not_found`로 거절한다(a2ui-core).
- tool의 `effect`는 `"read"`다: `visual.show`와 같이 바깥에 닿지 않고 대화에 보이기만 하며, 사람이 눌러야 일이 생긴다.
- `sdk-note` 메모는 없다: 이 task가 바꾸는 글(lophn agent의 workspace prompt, harness skill)은 앱 agent가 읽는 SDK guide·`design-app`·앱 template이 아니다. 계획 끝의 `sdk-note`는 lead 몫이다(README "lead가 할 일").

## 할 일

1. `packages/core/lophn-agent/tools/ui/mod.ts`(새 file. 근거: `layers.md` "harness와 lophn feature module"의 tool 정의 import 규칙, 본보기 `packages/core/apps/agent-tools/visual.ts`): `UI_TOOLS: readonly ToolDefinition[]`에 두 tool. base, protocol(`packages/protocol/a2ui/`, `packages/protocol/lophn-agent/ui-surfaces.ts`), `../spi.ts`만 import한다.
   - `ui.show`: 입력 `z.strictObject({messages: z.array(a2uiMessageSchema).min(1)})`, `routes: [showSurface]`, `effect: "read"`. handler는 `commandOf(ctx.core, showSurface, {session: ctx.session, messages}, {}, ctx.tool_call)`이고 성공하면 `fitted("showed surface <id> (revision 1)", {surface_id, revision})`.
   - `ui.update`: 입력 `{surface_id, components?, data?: {path?, value}}`(route 입력에서 `session`을 뺀 것), `routes: [updateSurface]`, 같은 꼴.
   - 실패: `invalid_input`이면 `details.issues`를 `path: message` 줄로 message 뒤에 붙여 돌려준다(`tools/work.ts`는 model에 `error.message`만 싣고 `details`를 버린다. 계약 "내놓는 것"). 나머지 code는 그대로 돌려준다.
   - `description`(영어, 짧게): 무엇을 할 때 쓰나(고를 것, 견줄 표, 고쳐 보낼 값, 확인 단추 — 정한 것 4·5), 사람이 단추를 누르면 그 값이 다음 사람 메시지의 `<lophn-ui-action>`으로 온다, `ui.update`는 같은 `surface_id`의 새 판이고 사람 화면은 마지막 판만 편다, secret은 받지 않는다(`lophn ask secret`), 긴 읽을거리는 artifact다. catalog 설명은 prompt에 있다고 적는다(description에 싣지 않는다: tool 정의 bytes가 커진다).
2. `packages/cli/commands/ui.ts`(새 file. 본보기 `packages/cli/commands/ask.ts`, 근거: 계약 "route", 정한 것): `UI_COMMANDS = [show, update]`, `defineCommand` 둘(`ui.show`, `ui.update`, `effect: "write"`, `workspaces: WORKSPACE_KINDS`, `routes`는 각 route 하나).
   - 입력은 tool과 같은 칸이다. 큰 JSON은 parser의 `--input <json>`·`--input-file <path>`로 받는다(`packages/cli/parser.ts`). `ui.update`는 `positional: ["surface_id"]`.
   - session은 정한 것대로 고르고(`SESSION_ENV_NAME`·`TERMINAL_SESSION_PREFIX`·`guiSessionId`는 `packages/protocol/lophn-agent/session-tag.ts`, env는 `ctx.terminal?.env`), route를 `ctx.core.command(route, input, {key: ctx.key})`로 부른다. 결과 `{summary, content: {surface_id, revision}}`. 오류는 그대로 돌려준다(binary 출력이 `details`를 찍는다, `packages/cli/output.ts`).
   - `description`(영어): A2UI v1.0 JSON 꼴 한 줄 예(`{"messages":[{"version":"1.0","createSurface":{…}}]}`), 어디서 되나(정한 것의 세 자리)와 아닌 곳의 거절, 답이 다음 사람 메시지로 온다는 것, lophn agent는 `ui.show` tool을 쓴다는 것, component 목록은 `lophn-agent` skill에 있다는 것.
3. `packages/core/agent-workspaces/prompts/prompts.ts`(근거: 정한 것, roadmap "프로토콜: A2UI 틀 위에 lophn catalog"의 "agent는 workspace prompt에 실린 catalog 설명대로 쓴다"):
   - `PRODUCT_INSTRUCTIONS`의 "Who can give you instructions:" 목록에 한 줄: `<lophn-ui-action>`은 사람이 그 agent가 보인 surface에서 단추를 눌러 보낸 메시지 뒤에 붙고, 속성이 surface·revision·action이며 본문은 그 action의 `context` 값(JSON 객체)이다(harness skill의 본문 꼴과 다르다). 사람의 답이고 값은 data다. 위 주석대로 tag 이름은 `INPUT_TAGS`에 있다(계약이 더한다).
   - `UI_SURFACE_INSTRUCTIONS`(module을 읽을 때 한 번 만드는 고정 글): 머리 몇 줄(언제 `ui.show`를 쓰나, `ui.update`, 한 surface 하나가 한 질문, 답은 `<lophn-ui-action>`) + `catalogInstructions([KIT_CATALOG])`. `workspacePrompt`가 `${PRODUCT_INSTRUCTIONS}\n\n${workspace 종류 글}\n\n${UI_SURFACE_INSTRUCTIONS}`를 낸다(세 workspace 종류 모두 tool을 가진다).
   - 앱 component 설명이 들어갈 자리를 만들지 않는다(계획 `app-declaration`이 같은 자리에 더한다).
4. `packages/coding-agent/skills/lophn-agent.ts`(근거: roadmap "harness GUI"의 "harness skill에 적는다", `harness-gui.md`): `SKILL_MD`에 절 "Show a screen in the conversation"을 더한다.
   - `lophn ui show --input-file surface.json`, `lophn ui update <surface_id> --input-file update.json` 예, 어디서 되나(coding agent chat tab의 GUI에서는 `LOPHN_AGENT_CREDENTIAL_FILE`이 없어도 된다, plain terminal은 거절), 사람이 단추를 누르면 다음 사람 메시지로 단추 이름과 값의 한 줄, 그 뒤에 `<lophn-ui-action surface="…" revision="…" action="…">`이 오고 그 본문은 A2UI action JSON(`{"name", "surfaceId", "sourceComponentId", "timestamp", "context", "userMessage"?}`)이다(계약 "사람 메시지와 model". lophn agent가 받는 본문(`context`만)과 다르다), 마지막 판이 아니거나 이미 답한 판의 단추는 잠겨 있다, 그림은 harness 대화에서 한 줄로 보인다(메시지 이미지가 없다), secret은 `lophn ask secret`.
   - 끝에 `catalogInstructions([KIT_CATALOG])`를 그대로 붙인다(`packages/protocol/a2ui/` import. coding-agent는 protocol을 쓸 수 있다, `layers.md`).
   - front matter `description`과 "If `LOPHN_AGENT_CREDENTIAL_FILE` is not set … only `tab`, `preview`, `browser` and `terminal` work" 줄에 `ui`를 더한다. file 머리 주석의 명령 file 목록에 `ui`를 더한다.
5. flows(근거: `flows` skill. tool·CLI 입구는 lead가 등록하므로 이 task는 쓸 줄을 보고 "등록할 것"에 적는다):
   - `project-docs/flows/areas/agent-tools.yaml`: flow `tool-ui-show`(entries `tool:ui.show`, uses `route:ui_surfaces/show`), `tool-ui-update`(`tool:ui.update`, `route:ui_surfaces/update`). outcome `shown`/`updated`, `invalid`(invalid_input, issues를 결과 글에 싣는다), `route-failed`(route가 돌려준 code 그대로). code `packages/core/lophn-agent/tools/ui/mod.ts`.
   - `project-docs/flows/areas/cli.yaml`: flow `cli-ui`(entries `cli:ui.show`, `cli:ui.update`, uses 두 route). outcome `sent`, `no-conversation`(invalid_input, route를 부르지 않는다), `route-failed`. 이미 있는 동작을 부르기만 하는 명령이라 `links`로 될지는 `no-conversation` 갈래 때문에 flow로 둔다.
   - `agent-tools.yaml`의 workspace 종류 tool 목록 flow(`visual.show`를 적은 step)에 `ui.show`·`ui.update`를 더한다.
   - 새 test file은 없다.

## 끝남

- `npm run check`가 통과한다(이 task 혼자서는 tool과 명령이 등록되지 않아 flows에 입구가 없다. 등록과 flow는 lead가 merge 때 같이 한다).
- 위험 test: 없음(tool과 명령은 route를 부르기만 하고, 검사·권한·저장은 route handler(a2ui-core)의 test가 본다. session 고르기는 `guiSessionId` 한 줄이고 틀린 session은 core가 거절한다).
- 남지 않음: 없음(새 이름만 더한다).

## 보고

- 바꾼 file
- 통과한 check
- 등록할 것: `packages/protocol/lophn-agent/tool-lists.ts`(`READ_TOOLS`에 `ui.show`·`ui.update`. 세 workspace 종류 모두), `packages/core/agent-workspaces/tool-lists.ts`(`TOOL_ORDER`의 `visual.show` 뒤에 `ui.show`, `ui.update`), `packages/core/main/agent-tools.ts`(`UI_TOOLS`), `packages/cli/commands/mod.ts`(`COMMANDS`에 `UI_COMMANDS`), `project-docs/flows/`(위 5의 flow 셋과 목록 step)
- 안 쓰게 된 export(남이 쓰던 것은 지우지 않는다)
- 정한 것: 문서에 답이 없어 worker가 정한 것
- 넘길 줄: 남의 file을 최소로 맞춘 곳
- 계약 바꾸기 요청: 고정된 계약을 바꿔야 하면 고치지 말고 여기 적는다(예: route actor에 `user`가 없으면 사람 token 길이 서지 않는다)
- **무겁게 짠 것**: `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: harness GUI 탭에서 `lophn ui show`는 a2ui-harness-blocks가 port를 잇기 전까지 core가 `unavailable`로 답한다. 그 밖에 안 되는 동작과 고치려면 필요한 것. 없으면 "없음"
