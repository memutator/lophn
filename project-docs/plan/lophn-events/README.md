# lophn-events

- 목표: 밖에서 들을 수 있는 `lophn` event를 넓힌다. 듣는 쪽 다섯(앱, 기계가 가진 plugin, event로 도는 job, `lophn monitor --event`, workflow flow)이 같은 목록을 쓰게 한다.
- 재료: `project-docs/products/roadmap/plugin.md`(모양 3 "듣기", 정한 것 13), `project-docs/architecture/{event,job,workflow,agent-call,attention}.md`.
- 범위 밖: 저장되는 event, 구독자 cursor, replay. core가 event를 듣고 일하는 것. hook(계획 `plugin`).
- 단위: `lophn-events`.

## 정한 것

- 새 event는 모두 밖에 내는 알림이다(`lophn` source의 앱 event). 저장하지 않고 core가 듣고 일하지 않으며 화면 갱신에 쓰지 않는다.
- 안의 event를 그대로 내보내지 않고 밖에 내는 이름(`turn.ended` 꼴)으로 옮긴다. payload는 id와 종류만 싣는다. 보이는 범위는 `session.*`와 같다.
- 화면 신호(`StateChanged`, `AcpUpdated` 등)와 쏟아지는 것(`ModelOutputStreamed`, `TerminalOutputAppended`)은 열지 않는다.
- 없는 event는 route 선언으로 낸다(`changes` 선언과 같은 꼴). 듣는 쪽이 없는 event는 내지 않는다.
- workflow event에는 지금 flow와 job의 고리 끊는 규칙을 건다.

## 순서

| wave | task | 하는 일 |
|---|---|---|
| 1 | `lophn-events-names` | 계약: 밖에 내는 이름 목록과 payload schema, route의 event 선언 칸, 듣는 쪽이 같이 쓰는 목록 하나 |
| 2 | `lophn-events-conversation` | turn, 받은 메시지, tool call, 권한 물음과 질문, compact |
| 2 | `lophn-events-apps` | 앱의 생성·보관·지움·시작·멈춤·못 씀, release와 preview, rewind, activation 동의, notice, lophn의 새 판 |
| 2 | `lophn-events-work` | job 차례의 시작과 끝·놓친 차례, workflow의 시작·step 넘김·사람 차례·끝·report, project의 생성과 보관, project command, worktree |
| 2 | `lophn-events-window` | 창의 열림·닫힘·focus, 보고 있는 workspace, 탭의 열림과 닫힘, 자리를 비움과 돌아옴(shell이 알리고 core가 낸다) |
| 2 | `lophn-events-outside` | 다른 컴퓨터의 붙음과 끊김, 받은 file·mail·handoff, 계정 상태와 쓸 계정의 바뀜 |
| 2 | `lophn-events-listeners` | job의 때, `monitor`, flow의 `onEvent`가 새 목록을 받는다(지금 session 5개) |
| 3 | `lophn-events-guide` | 앱 SDK guide와 `sdk-note`, `architecture/event.md` |

- wave 2의 task는 내는 module이 서로 다르다. 이름 목록 file은 wave 1이 고정하고 그 뒤로 lead만 고친다. wave 1은 이름 목록에 더해 core의 내는 길(commit 뒤 모으기, port, check)까지 만든다.
- 뼈대를 쓰며 정한 것: "lophn의 새 판"은 core가 새 판으로 떴다는 뜻이다. project는 지울 수 없어 보관 event를 낸다. 자리를 비움과 돌아옴은 shell이 알리지 않고 core가 지금 있는 표에서 낸다. 지금 있는 `session.*`의 payload는 그대로 둔다. 터미널 탭의 coding agent에는 대화 event가 없다.
- 알려진 한계: workflow event는 사람이 시작한 instance의 것만 job과 flow에 간다(지금 고리 끊는 규칙 그대로). 앱과 plugin은 다 받는다. agent 정의·skill·MCP의 바뀜과 artifact의 event는 이 계획에 없다.

## 다른 계획과

- 어느 계획에도 기대지 않는다. `object-graph`와 `packages/protocol/events/`의 목록 file이 겹친다(등록만).
- 기계가 가진 plugin이 듣는 길은 계획 `plugin`이 이 목록 위에 단다(`plugin-events`가 wave 1을 기다린다. wave 1이 끝나면 main에 올린다).
- land(사람, 2026-11-29, planner가 전함): 중간 land(wave 1)는 e2e 없이(`LOPHN_LAND_SKIP_E2E=1`) 올리고 land를 기다리며 wave를 멈추지 않는다. 계획의 마지막 land는 e2e까지 돈다. 다른 계획의 land가 도는 동안 worker는 셋까지다.
- wave 2의 `conversation`·`listeners`·`outside`는 `object-graph`의 running task(`object-kinds-session`, `object-kinds-job-artifact`, `object-kinds-accounts`)와 소유가 겹친다. 이 계획이 먼저 올라가므로 겹쳐도 띄운다.
- `object-graph`와 같은 file을 고치는 곳이 열 군데쯤 있다(그 계획 README의 목록). 이 계획이 작아 먼저 올라가고 그쪽이 rebase한다.
- `@lophn/agent`의 판을 세 task가 올린다(`a2ui-contract`, `agent-memory-entries`, `lophn-events-guide`. 지금 1.22.0). 먼저 main에 올라간 쪽이 1.23.0이고, 뒤에 올리는 쪽은 land 앞에 다음 판으로 고친다(메모 file 이름, pin, lock).

## 사람이 정할 것

없다.

## lead가 할 일

- merge 때마다 `project-docs/flows/`.
- 끝났을 때: `architecture/event.md`(비목표와 "앱 event", 지키는 것 33), `job.md`, `workflow.md`. change-log 항목(`platform_note`가 필요한지 `tools/records.ts check`로 본다).
