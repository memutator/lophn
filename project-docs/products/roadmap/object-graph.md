# object graph: object 사이의 참조와 수명을 한 module이 맡는다

상태: 로드맵. 2026-11-29 사람이 방향을 냈고 planner가 코드 조사 둘(참조와 cascade, process 안의 상태와 내보내는 길)로 정리했다. 계획은 `project-docs/plan/object-graph/`로 열었다. 큰 갈래는 사람이 정했다("정한 것"에 사람이라고 적은 것). "(agent)"는 planner가 정한 것이다. 사람이 정할 것은 남지 않았다.
배경 문서: `project-docs/architecture/{app-call,workspace-session,workflow,job,multi-computer,folder-sync,agent-definition}.md`, change-log `0.23/workspace-lifecycle-platform-update-cascade.yaml`(지금의 cascade 세 단계), `project-docs/products/roadmap/plugin.md`(이 일을 먼저 하게 된 까닭).

## 사람의 말 (원문)

2026-11-29, plugin roadmap에서 "앱이 가진 plugin은 앱을 보관하거나 지우면 어떻게 되나"를 정한 뒤:

> 근데 그러고보니까 내가 이 로드맵에서 가장 먼저하고 싶은 게 있는데 들어볼래?

> lophn에서 다루는 object (뭐라 부를 지 몰라서 걍 오브젝트로 칭함, app, job, workflow, artifact, skill ..) 간의 의존성이라 해야하나,
> 앞서 말한 그런 cascade도 그렇고 export 할 때 platform 대응 같은 것도 그렇고 이걸 하나 중앙화된 모듈이 책임 졌으면 좋겠는데
> 왜냐하면 메모리에서도 좀 자동적으로 정리된다거나

"export 할 때 platform 대응"이 다른 컴퓨터로 내보내기인지 다른 harness로 배포하기인지 물었을 때:

> 둘 다가 맞지 않나? 아 그리고 artifact도 있다

planner가 "메모리"를 process 안에 든 상태로 읽고 초안을 낸 뒤(사람이 말한 것은 agent memory였다):

> 메모리도 좀 object 별로 나눌까?  지금은 그냥 평문으로 저장하나? 메모리 별로 id나 메타데이터 같은 거 두나? 그런 게 없으면 cascade를 어케함

항목으로 나누되 markdown file로 남긴다고 했을 때:

> 아니면 그 메모리를 md 말고 그냥 sqlite로 저장하면 좀 더 쉽지 않을까 우리 데이터 모델대로 쓰게끔 할 수 있지 않을까

내보낼 때의 환경 차이:

> 그리고 근데 그 export 할 때, 홈 경로나 그런 platform 대응은 어떻게 할거임? 프로그램적으로 기억하고 자동치환하는 건 agent를 안 거쳐도 된다는 장점이 있지만 그러면 복잡도가 높아지고 솔직히 그거 platform 대응 분기 코드 작성은 agent가 쉽게 할 수 있을 거 같아서

planner가 "자동치환은 만들지 않는다. program은 환경에 기대는 곳을 찾아 표시하고 받는 쪽 agent에게 넘기며, lophn이 구조로 아는 자리만 뿌리 기준으로 적는다"고 했을 때:

> 그렇게하자

남은 정할 것(정책이 비어 있는 줄의 원칙, 기대는 것이 받는 쪽에 없을 때)의 추천을 보이고:

> 추천대로 ㄱㄱ

## 무엇인가

lophn의 object(app, release, project, session, agent 정의, skill, job, workflow, artifact 등)는 서로를 가리킨다. 하나를 보관하거나 지우거나 이름을 바꾸면 가리키던 쪽을 정리해야 하고, 하나를 밖으로 내보내면 그것이 기대는 것도 따져야 한다. 지금은 이 지식이 지우는 command마다 손으로 적은 목록에 흩어져 있다. 이것을 한 module이 맡는다: 누가 누구에게 기대는지를 선언으로 받고, 정리(cascade), 내보내기, agent memory의 정리, process 안에 든 상태의 정리를 그 선언에서 돌린다.

## 지금 코드 (main `cd98340bf`, 제품 판 0.23.201)

**세 단계의 cascade가 이미 있고, 모두 대상마다 손으로 짰다**(0.23.156).

- 결정적 정리: 지우는 command가 port로 다른 module의 것을 같은 tx에서 지운다. `appRemnantsEraser`, `agentRemnantsEraser`, `WorkflowLifecycle`.
- 영향 조회: `scanImpact`(`packages/core/main/daemon/wiring/workspace-reader.ts:861-1416`, 555줄)가 "누가 이 대상을 가리키나"를 읽어 지우기 확인 창에 보인다. 아는 참조 종류는 8개다(`DECLARED_REF_KINDS`, `packages/protocol/base/follow-ups.ts:49-58`): 앱 연결, 앱 구독, job의 할 일, job의 때, workflow 참가자·만든 쪽·입력, skill 배포.
- 의미적 인계: program이 고치지 못하는 것(flow code 안의 이름 같은 것)은 follow-up으로 적어 agent에게 넘긴다(`wiring/cascade.ts`, 1052줄). 대상은 app, agent, artifact, workflow 넷이다.

**정리 목록이 함수 아홉에 손으로 나열돼 있다.**

| 함수 | 자리 | 줄 |
|---|---|---|
| `eraseApp` | `core/apps/registration/delete.ts:25-66` | 42 |
| `eraseRemnants` | `wiring/apps-delete.ts:52-102` | 51 |
| `cleanSettings` (설정 다섯을 손으로) | `wiring/apps-delete.ts:178-237` | 60 |
| `cleanFiles` | `wiring/apps-delete.ts:252-270` | 19 |
| `eraseAgentRemnants`와 그 중복 둘 | `wiring/agent-delete.ts:183-199`, `:70-100`, `:135-170` | 17+31+36 |
| `renameLedger`, `deleteLedger` | `wiring/workflows.ts:875-930`, `:932-966` | 56, 35 |
| `strip` (skill 배포 네 자리) | `wiring/skill-deploy.ts:495-545` | 51 |

- 같은 일이 두 번 적힌 곳: session을 지우는 순서(`session/commands.ts:378-414`와 `agent-delete.ts:70-100`), agent의 job 지우기(`agent-delete.ts:135-170`와 부르는 곳 없는 `jobs/commands.ts:336-363`), workflow의 job 지우기·이름 바꾸기(`workflows.ts`의 SQL과 부르는 곳 없는 `jobs/commands.ts:368`, `:385`).
- ledger의 foreign key는 켜져 있지만 module을 건너는 참조는 거의 FK가 아니다. `ON DELETE CASCADE`가 있는 표는 project와 workflow instance의 자식뿐이고, project는 지울 수 없어 실제로 도는 길이 없다.

**앱 지우기 하나의 걸음**(단계 1의 첫 사용자. 2026-11-29 조사, code를 읽은 것이고 돌려 보지 않았다).

| 때 | 하는 일 | 실패하면 |
|---|---|---|
| tx 앞 | 영향을 읽어 둔다(지운 뒤에는 못 읽는다), preview를 멈춘다, 살아 있는 process가 있으면 `unavailable`로 끝낸다(`wiring/apps-delete.ts:145-174`, `wiring/cascade.ts:919-933`) | 아무것도 지우지 않는다 |
| tx 안 | 그 앱 workspace의 session, 그 앱이 보낸 call, 앱 범위의 agent 정의, 그 앱에 묶인 job, sync log(`eraseRemnants`). 이어 blob 참조, annotation, notice, 발행 기록, follow-up, package 주인 비우기, 그리고 표 열 개를 FK 자식부터(`eraseApp`). 기록 event `AppDeleted` | tx가 통째로 되돌아간다. 다만 agent 정의 file과 memory file은 tx 안에서 지워 되돌아가지 않는다(`apps-delete.ts:84`) |
| commit 뒤 | process 안의 desired 상태, skill 배포 네 자리, 앱 폴더, 안 쓰는 bundle file, 지운 session의 file, 설정 다섯 곳(`cleanFiles`) | log만 남기고 지나간다. 다시 하는 장치는 없다 |
| 신호 | `AppRemoved`를 다섯 곳이 듣는다: core의 folder 교환 상태, shell의 창 배치 file과 전역 float, browser 저장소, renderer의 float, 다른 기계의 창 | log만 |
| 그 뒤 | 영향받는 다른 workspace에 follow-up을 쓰고 agent에게 넘긴다(`cascade.ts:603-704`) | log만 |

- ledger는 지움을 trigger로 막고, 지울 때만 "지우는 창"을 연다: 표 `erase_windows`에 표 이름을 넣은 동안만 그 표의 DELETE가 통과하고 tx가 끝나면 닫힌다(`core/storage/ledger/erase.ts:6-23`). 앱 쪽은 다섯 표(`WINDOW_TABLES`), blob 참조는 따로 하나다. project와 package, workflow line은 창 없이 늘 막힌다.
- module을 건너는 길은 셋이다: port(module이 key를 내고 wiring이 구현을 끼운다, `defineTxPort` 10곳), `tx.call`(같은 tx에서 다른 command를 부른다, 부를 수 있게 연 command는 `deleteSession`과 `agentDelete` 둘), afterCommit topic(module마다 글자 상수이고 한데 모은 등록부가 없다). module끼리 직접 import하지 못하게 하는 층 규칙은 check가 잡는다(`tools/check-deps.ts`).
- "보관되면 쉰다"는 읽는 쪽 열다섯 군데가 저마다 앱의 status를 물어 구현한다(job의 `target_unavailable`, agent의 앱 호출 `not_found`, session 열기 `conflict`, 화면 bind·tray·widget의 거절, skill 배포의 `archived` 표시 등).
- 지우기 확인 창이 보이는 것과 실제로 지워지는 것이 어긋난다. 영향 조회는 active인 앱만 읽는데 지울 앱은 늘 보관된 앱이라, 앱 범위 agent 정의와 그 앱 workspace가 만든 job의 수가 늘 0으로 나온다(`wiring/workspace-reader.ts:471`, `:883-896`). 지워지는데 보이지 않는 것: agent 호출 job 가운데 그 앱 workspace를 쓰는 것, 설정 다섯 곳.
- commit 뒤 정리는 같은 요청이 replay로 돌아와도 다시 돈다(`apps-delete.ts:289-290`이 `replayed`를 보지 않는다. agent 지우기와 cascade는 본다).
- 지키는 test: `core/apps/registration/delete_test.ts`(넷), `core/main/daemon/wiring/apps-delete_test.ts`(셋). 영향 조회, `AppRemoved`를 듣는 다섯 곳, 설정 정리의 일부는 test가 없다. flow는 `project-docs/flows/areas/app-runtime.yaml`의 `app-delete`다.

**object를 아는 방식이 넷이다.** 같은 "앱이 사라졌다"를 module마다 다르게 안다: 지우는 command가 직접 부른다(`appsControl.forget`), event를 듣는다(`AppRemoved`를 folder와 shell이, `SessionEnded`를 waits·approvals·host queue·input request가), 읽을 때 대조해 걷는다(tray 값, widget 값), 아무도 치우지 않는다.

**구멍**(grep과 code 읽기로 본 것이고 돌려 확인하지 않았다).

- 지워도 남는 참조: 설정 `shell.keybindings`의 `app.panel:<app>:…` key, `sync.app_policies`, `approvals.permission_rules.projects`, `approvals.workflow_modes`(workflow 이름을 바꾸거나 지워도 그대로), `lophn-agent.call_policy`. 앱이 다른 workspace에 연 session(`sessions.opened_by_app`). artifact를 지워도 남는 annotation. session을 지워도 남는 `runs.session`, `job_runs.session`. agent 정의의 `remote_apps`.
- 지워도 process에 남는 상태: 앱 view 표, 앱 process 감독의 표와 timer·log handle(`core/main/app-supervisor/assembly.ts:328`, `:335`), preview slot, activation이 쥔 backup blob(`core/apps/releases/activation/assembly.ts:183`). 앱 socket 자리는 돌려주는 code가 없고 64개가 끝이다(`core/main/app-supervisor/main.ts:63-72`): core 한 번 뜬 동안 지운 앱까지 합쳐 64번째 앱부터 뜨지 못한다.
- 열린 이슈: `deleted-agent-leaves-open-sessions-broken`(agent를 지운 뒤 열린 session 탭이 먹통).
- 이름으로 가리키는 것: workflow는 바뀌지 않는 id가 없어 이름이 곧 key다. 이름을 바꾸면 표 넷을 SQL로 고치고 설정과 follow-up 글은 놓친다. 앱 선언의 구독은 컴퓨터를 이름으로 적는다.

**agent memory는 평문이고 항목의 단위가 없다**(`architecture/agent-definition.md` "memory").

- file 셋이다: Home의 `memory.md`(모든 workspace가 받는 global memory), workspace마다의 `memory.md`, 사람이 만든 agent마다의 `<data>/agent-memory/<agt id>.md`. 각각 8 KiB까지다(`MEMORY_MAX_BYTES`).
- 쓰는 길은 `agent.memory` tool 하나다. 덧붙이거나, 정확히 한 번 나오는 글을 바꾼다. 항목의 id, 쓴 때, 쓴 session 같은 metadata가 없다.
- object는 글 안에 이름과 id로 적는다(`Mahas (app_…)`). 싣는 때 글에 나온 id마다 지금 이름이나 `deleted`를 풀어 block 끝에 붙이고, agent가 그것을 보고 지운 것의 note를 지운다. file은 program이 고치지 않는다.
- 그래서 지금의 cascade는 둘이다. file째로 지우는 것(agent를 지우면 그 agent memory, 앱을 지우면 그 앱의 workspace memory)과, 남의 memory에 적힌 줄은 남기고 다음에 그 memory를 읽는 agent가 지우게 하는 것이다. 지우기 확인 창의 영향 조회는 memory를 읽지 않는다.
- program이 줄을 지우는 안은 2026-11-10에 버렸다(사람): 자유 글이라 정확히 찾을 수 없고, 사람의 글을 program이 지운다. 지울 때 Home lophn에게 정리를 시키는 안도 버렸다: 지울 때마다 model 호출이 들고 사람이 모르는 사이 memory가 바뀐다.

**내보내는 길은 의존을 거의 모른다.**

| 길 | 같이 가야 할 것을 아는가 | 받는 쪽 차이 | 사본의 기록과 뒷정리 |
|---|---|---|---|
| `lophn settings export`(agent, skill, project command, 권한 규칙, workflow) | 모른다. agent 정의가 가리키는 skill·앱·MCP를 싣지도 검사하지도 않는다(`core/folder/settings-export.ts:363-493`) | 다루지 않는다 | file로 남고 원본이 바뀌어도 건드리지 않는다 |
| skill 배포(lophn agent와 harness) | 앱과 그 공개 skill만 | harness마다 자리가 다르고(`skill_dir`, 4곳만 있다) 꼴은 같다 | 기록이 네 자리에 따로 있다. 앱을 지우면 `strip`이 네 자리를 돈다. 보관하면 사본만 지운다 |
| harness hook 설치 | 해당 없음 | harness마다 꼴 7가지, OS 분기 있음 | 우리 항목만 지운다 |
| 앱 source가 다른 컴퓨터로(folder-sync) | 안다. `@me` package를 따라가 싣고 받는 쪽이 검사한다(`core/folder/apps/packages.ts:99-132`, `take-in.ts:55-117`) | build를 옮기지 않고 받는 쪽이 source에서 다시 짓는다 | 앱을 지워도 폴더에 쓴 file은 남는다 |
| agent 정의를 harness runtime으로 | 해당 없음 | adapter 다섯이 따로 옮긴다. option 이름도 제각각이다 | 해당 없음 |
| artifact | 내보내기가 없다(다른 컴퓨터에서 읽기 전용으로 연다) | | |

## 본

Kubernetes가 object를 다루는 꼴이다. 기대는 쪽이 주인을 적고(`ownerReferences`), 주인이 지워지면 garbage collector가 딸린 것을 정책대로 지우거나 떼고, object 밖의 것을 치워야 하는 쪽은 지워지기 앞에 불릴 정리(`finalizer`)를 등록한다. DB의 foreign key와 `ON DELETE`를 표 밖(file, 설정, 메모리, 다른 기계)까지 넓힌 것이다.

## 모양 (추천)

### 1. 선언 셋

- **종류.** object 종류마다 id의 꼴, 사는 곳(ledger 표, file, 설정, 메모리), 할 수 있는 수명 동작(보관, 되살림, 지움, 이름 바꿈)을 등록한다.
- **참조.** 기대는 쪽이 적는다: "job의 할 일은 앱 하나에 기댄다". 참조마다 무엇으로 가리키는지(id인가 이름인가)와 대상이 바뀔 때의 정책을 적는다.

  | 대상이 | 고를 수 있는 정책 |
  |---|---|
  | 지워질 때 | 같이 지운다 / 지움을 막는다 / 뗀다(칸을 비운다) / 남기고 "대상 없음"으로 보인다 / agent에게 넘긴다 |
  | 보관될 때 | 쉰다(되살리면 이어진다) / 그대로 둔다 |
  | 이름이 바뀔 때 | 따라간다 / agent에게 넘긴다 |

  지금 흩어진 것이 이 표의 칸이다: `source_gone`과 `target_unavailable`은 "남기고 보인다"와 "쉰다", `packages.owner_app`을 비우는 것은 "뗀다", follow-up은 "agent에게 넘긴다"다.
- **정리.** 종류마다 "이 object가 사라질 때 할 일"을 등록한다: tx 안에서 지울 행, commit 뒤에 지울 file과 설정, process 안의 상태, 창에 보낼 신호.

### 2. module이 하는 일

- **지우기와 보관.** 대상에 기대는 것을 따라가 정책대로 한 tx에서 처리하고, commit 뒤 등록된 정리를 부른다. 지우는 command는 자기 것만 지우고 나머지는 선언이 한다.
- **미리 보기.** 지우기 앞에 무엇이 같이 지워지고 무엇이 쉬고 무엇이 agent에게 넘어가는지 보인다. 지금 `scanImpact`가 넷에 대해 하는 일을 모든 종류에 대해 선언에서 낸다.
- **신호 하나.** object가 사라지면 종류와 id를 실은 신호 하나가 난다. 지금 `AppRemoved`, `WorkflowRemoved`, `SessionEnded`로 나뉜 것을 듣는 쪽이 같은 꼴로 받는다.
- **process 안에 든 상태.** object id를 key로 드는 표(core와 shell main의 `Map`, timer, 자식 process handle)는 "이 표는 app에 딸렸다"를 적어 만든다. 그 object가 사라지면 그 key가 저절로 빠진다. 손으로 구독하지 않는다.
- **고아 찾기.** 선언을 다 알므로 "대상이 없는 참조"를 한 번에 찾을 수 있다. 기동 때나 점검 명령으로 돌려, commit 뒤 정리가 도중에 끊겨 남은 것을 걷는다.
- **빠진 선언을 check가 잡는다.** 다른 object의 id를 담는 칸이 참조로 선언되지 않았으면 check가 선다. 새 종류를 더할 때 잊지 못한다. 지금 code에서 기계적으로 되는 것은 절반이다(2026-11-29 조사).
  - protocol의 zod schema는 된다: id 칸에 종류 표시(`idSchema("app")`)가 붙어 있다(protocol에 916곳).
  - ledger 표는 안 된다: schema가 SQL 글이고 칸은 `TEXT`뿐이다. id로 보이는 칸 가운데 FK가 걸린 것은 표본에서 28%였다. job의 할 일과 때처럼 JSON 안에 든 id는 SQL이 모른다.
  - 설정은 안 된다: 앱 id를 담는 칸이 그냥 문자열이다(`shell.quick_launch` 등).
  - 그래서 ledger 표와 설정은 선언이 먼저다: 선언에 "이 표의 이 칸은 app을 가리킨다"를 적고, check는 선언 없이 id 꼴 이름을 가진 칸(`app`, `session`, `release` 등)을 찾아 묻는다.

### 3. 내보내기

내보내기는 같은 그래프를 반대로 읽는다: "이것이 기대는 것".

- **같이 갈 것.** agent 정의를 내보내면 그것이 기대는 skill, 앱, MCP 설정이 나온다. 실을 수 있는 것은 싣고, 다른 길로 가는 것(앱은 release로 간다)과 받는 쪽에 없는 것은 보인다.
- **받는 곳의 사정은 받는 곳이 적는다.** 다른 컴퓨터와 harness는 둘 다 "받는 곳"이다. 받는 곳 종류마다 무엇을 어느 자리에 어떤 꼴로 받는지를 한 군데에 적는다(지금 `skill_dir`과 hook 꼴이 harness 표에 있는 것처럼). 내보내는 code마다 가르지 않는다.
- **사본은 원본에 기대는 object다.** harness에 놓인 skill 사본, 다른 컴퓨터에 보낸 설정은 "원본의 사본"이라는 참조를 갖는다. 원본을 지우거나 바꿀 때의 뒷정리가 다른 cascade와 같은 길을 탄다. skill 배포 기록 네 자리가 이 참조 하나로 모인다.
- **환경 차이(home 경로, OS, 깔린 것)는 agent가 맞춘다**(사람, 2026-11-29). program이 보낸 쪽 경로를 기억해 받는 쪽 경로로 바꿔 쓰는 장치는 만들지 않는다. 내보내는 것의 대부분이 자유 글과 code(skill의 script, flow code, project command의 명령, MCP를 띄우는 명령, 권한 규칙의 경로 무늬)라 program이 정확히 바꿀 수 없고, 틀리게 바꾸면 조용히 깨진다. 다른 OS로 보내는 일은 드물고 agent가 그 자리에서 고치는 값은 작다(`PRODUCT.md` 3절: 책임은 일마다 근거를 따져 나눈다). program이 하는 일은 둘로 줄인다(agent).
  - **찾아서 표시한다.** 내보낼 때 환경에 기대는 것으로 보이는 곳을 글자 검색으로 찾아 목록으로 싣는다: 보낸 쪽 home 경로가 든 줄, 그 밖의 절대 경로, 보낸 쪽 OS. 고치지 않는다.
  - **받는 쪽 agent에게 넘긴다.** 받는 쪽에서 적용할 때 그 목록을 follow-up으로 그 workspace의 agent에게 넘긴다(지금 cascade의 의미적 인계와 같은 길). agent가 고치고 사람이 본다. 목록이 있어 agent가 file을 다 뒤지지 않는다.
  - lophn이 구조로 아는 자리는 처음부터 절대 경로로 적지 않는다: project 폴더는 project의 신원으로, data root와 home 아래는 그 뿌리 기준으로 적는다(harness 표의 `skill_dir`이 home 기준인 것과 같다). 이것은 바꿔 쓰기가 아니라 적는 꼴이고, type이 붙은 경로 칸에만 한다.
  - lophn 자신이 다루는 차이(harness마다의 자리와 hook 꼴, OS별 실행)는 지금처럼 program의 표가 한다.
- artifact의 내보내기는 지금 없다. 열 때 이 틀에 얹는다.

### 4. 이름으로 가리키지 않는다

참조는 바뀌지 않는 id로 한다. workflow 정의에 id를 준다(지금은 폴더 이름이 key라 이름을 바꿀 때마다 표 넷과 설정을 고친다). 봉인된 앱 선언처럼 고칠 수 없는 곳의 이름 참조는 예외로 선언하고 이름이 바뀔 때의 정책을 적는다.

### 5. agent memory를 항목으로 나눠 ledger에 둔다

memory를 object별 file로 가르지 않고 **항목**으로 가르고, markdown file이 아니라 ledger의 표에 둔다(사람, 2026-11-29).

- 항목 하나는 note 하나다: id, 범위(global, workspace, agent. 지금 file 셋과 같다), 글, 쓴 때, 쓴 session, 그리고 **가리키는 object의 목록**. 가리키는 object는 글 안의 id가 아니라 칸으로 적는다. 쓸 때 그 id가 있는 object인지 검사한다.
- object별로 가르지 않는 까닭: note 하나가 object 여럿을 말하거나("이 앱의 보고는 저 project의 workflow가 쓴다") 아무것도 가리키지 않는다(사람의 선호). 범위 셋은 "누가 읽나"이고 그대로 둔다.
- 표에 두면 쉬워지는 것:
  - cascade가 object를 지우는 것과 같은 tx의 일이 된다. file이면 commit 뒤에 file을 고쳐 써야 하고, 그사이 agent가 같은 file에 쓰면 겹친다.
  - 참조가 type이 붙은 칸이라 다른 참조와 같은 선언, 같은 check를 탄다(모양 2).
  - tool이 "정확히 한 번 나오는 글을 찾아 바꾸기"에서 "항목을 더하기, 고치기, 지우기"가 된다. agent는 싣는 글에서 항목 id를 본다.
  - 싣는 글은 표에서 만든다. 가리키는 object의 지금 이름을 그 자리에 풀어 적으므로 끝에 풀이 줄을 따로 붙이지 않는다.
- 정책은 다른 참조와 같은 표에서 고른다.
  - 대상이 지워질 때: 그 대상만 가리키는 항목은 같이 지운다. 다른 것도 가리키는 항목은 남기고 그 대상을 `deleted`로 싣는다.
  - 대상이 보관될 때: 그 대상만 가리키는 항목은 싣지 않고 쉰다. 되살리면 다시 싣는다.
  - 지우기 미리 보기에 "memory 항목 몇 개가 이것을 가리킨다"가 나온다.
- 지켜야 하는 지금의 약속:
  - **rewind.** 지금은 memory 쓰기가 file 쓰기와 같은 길로 쓰기 전 내용을 남겨 rewind가 되돌린다(`agent-definition.md` 53). 표로 옮기면 항목의 고친 이력을 남겨 같은 약속을 지킨다.
  - **크기.** file마다 8 KiB인 한도는 범위마다 항목 글의 합으로 센다.
  - **session 첫 turn에 고정.** 싣는 글은 session 첫 turn에 한 번 만들어 쥔다(prompt cache). 그대로다.
  - **사람이 보고 고친다.** Agents 탭의 memory 칸이 글 상자에서 항목 목록으로 바뀐다(항목마다 고치고 지운다).
- 옮기기: schema step으로 표를 만들고 data step이 지금 `memory.md`와 `agent-memory/*.md`를 문단이나 목록 줄마다 항목으로 넣는다. 글 안의 `(app_…)` 꼴 id는 가리키는 object 칸으로 옮긴다. 옮긴 뒤 file은 지운다.
- 2026-11-10에 "program이 memory 줄을 지우지 않는다"로 정한 까닭 둘 가운데 "정확히 찾을 수 없다"는 항목과 칸으로 풀린다. "사람의 글을 program이 지운다"는 남는다: 미리 보기에 보이고, 앱 지우기는 사람만 하는 걸음이며, 지워지는 것은 그 대상만 가리키는 항목뿐이라는 것으로 답한다.
- 잃는 것: 사람이 disk에서 바로 열어 보는 markdown file이 없어진다. 보는 길은 Agents 탭과 명령이다.
- 열지 않는 것: 자동 추출, 주기 정리, 검색, 일부만 골라 싣기(`agent-definition.md` 비목표 그대로). 항목과 칸은 그 일들의 바닥이 되지만 이 roadmap의 일이 아니다.

### 6. 그대로 두는 것

- 의미적 인계(follow-up). program이 고치지 못하는 것은 여전히 agent가 고친다. 이 module은 "넘긴다"는 정책으로 그것을 부를 뿐이다.
- 지금의 동작. 옮기는 동안 무엇이 지워지고 무엇이 남는지는 바꾸지 않는다. 구멍으로 적은 것만 정책을 정해 메운다.

## 정한 것

1. object 사이의 참조, cascade, 내보내기, agent memory의 정리를 한 module이 맡는다. 이 일을 plugin보다 먼저 한다. (사람, 2026-11-29)
2. 내보내기는 다른 컴퓨터로 가는 것과 다른 harness에 놓는 것을 둘 다 다룬다. artifact도 대상이다. (사람, 2026-11-29)
3. 참조는 기대는 쪽이 선언하고, 정책은 닫힌 목록에서 고른다. (agent) Kubernetes와 DB foreign key가 모인 꼴이다.
4. 빠진 선언은 check가 잡는다. (agent) 같은 실수(새 종류를 더하고 정리를 잊는 것)를 문장이 아니라 check로 막는다.
5. 의미적 인계는 그대로 두고 지금의 동작을 바꾸지 않으며 옮긴다. (agent)
6. agent memory를 항목으로 나눠 ledger의 표에 둔다. 가리키는 object는 칸으로 적는다. (사람, 2026-11-29: "md 말고 sqlite로, 우리 데이터 모델대로") 2026-11-10의 "program이 memory 줄을 지우지 않는다"를 고친다. rewind, 크기 한도, 첫 turn 고정은 그대로 지킨다(agent).
7. 내보낼 때의 환경 차이(home 경로, OS)는 받는 쪽 agent가 맞춘다. program이 경로를 기억해 자동으로 바꿔 쓰지 않는다. (사람, 2026-11-29) program은 환경에 기대는 곳을 찾아 표시하고 follow-up으로 넘기며, lophn이 구조로 아는 자리만 뿌리 기준으로 적는다(agent가 내고 사람이 받음).
8. 정책이 비어 있던 줄은 원칙 하나로 정한다: 기록은 남기고 "지워진 대상"으로 보인다. 설정과 배치처럼 대상 없이는 뜻이 없는 것은 같이 지운다. (사람이 추천을 받음, 2026-11-29)
   - session을 지워도 run과 job run 기록은 남는다. 앱을 지우면 단축키·sync 정책·권한 규칙·call 정책의 그 앱 줄은 지워진다. workflow를 지우면 그 workflow의 승인 mode 설정은 지워진다.
   - artifact를 지우면 거기 단 annotation은 같이 지운다.
   - 앱이 다른 workspace에 연 session은 남긴다. 그 대화는 그 workspace의 것이다.
9. 내보낼 때 기대는 것이 받는 쪽에 없어도 막지 않고 알리고 보낸다. 받는 쪽에서 그 줄이 "대상 없음"으로 보이고 대상이 나중에 오면 이어진다. (사람이 추천을 받음, 2026-11-29)

## 사람이 정할 것

없다.

## 단계

| 단계 | 하는 일 |
|---|---|
| 1 | module의 바닥: 종류·참조·정리의 선언, 지우기와 보관의 실행, 미리 보기, 신호 하나. 첫 사용자로 앱 지우기를 옮긴다(목록 넷, 172줄이 선언으로 간다) |
| 2 | agent 정의, workflow, session, artifact, job, provider 계정, harness 계정을 옮긴다. 중복과 부르는 곳 없는 함수를 지운다. workflow 정의에 id를 준다 |
| 3 | process 안에 든 상태: object에 딸린 표를 선언으로 만들고 저절로 빠지게 한다. 남는 것으로 본 표를 옮긴다(이슈 `app-socket-slot-never-released`) |
| 3' | agent memory: 표와 항목, `agent.memory` tool(더하기·고치기·지우기), 싣는 글 만들기, rewind, Agents 탭의 항목 목록, 지금 file 옮기기, 참조로 선언. `architecture/agent-definition.md`를 같이 고친다 |
| 4 | 구멍 메우기(정한 것 8의 정책), 고아 찾기, 빠진 선언을 잡는 check |
| 5 | 내보내기: 같이 갈 것 계산, 받는 곳의 선언, 사본을 참조로. skill 배포 기록 네 자리를 모은다. `settings export`가 기대는 것을 보이고, 환경에 기대는 곳을 찾아 받는 쪽 agent에게 넘긴다 |

1이 바닥이고 2, 3, 3'은 서로 기대지 않는다. 5는 1 위에 선다. plugin(`roadmap/plugin.md`)은 1 뒤에 시작할 수 있다: "앱이 가진 plugin은 앱의 상태를 따른다"가 선언 한 줄이 된다.

## 다른 roadmap과 맞닿는 곳 (2026-11-29 검수)

같은 날 다른 session이 쓴 `multi-account-registration.md`(구현 중, branch `feat/multi-account-registration`)와 `roadmap/a2ui.md`(초안)가 object 종류와 참조를 더한다. 이 module이 받을 것들이다.

**multi-account-registration이 더하는 것**

| 종류·참조 | 그 roadmap이 정한 것 | 이 module에서 |
|---|---|---|
| provider 계정(`crd_`)과 그 secret(`provider.<crd>.*`) | 등록·지움은 사람만 | 종류로 등록. 지울 때 secret은 "같이 지운다" |
| harness 계정(Claude Code, Codex): 기록 한 줄, 계정 폴더 `<data>/harness-accounts/…`, symlink, macOS Keychain 항목 | 지우기 순서를 손으로 정함(active면 기본으로 내림, symlink를 하나씩 끊음, 폴더 지움). 도는 process가 잡고 있으면 `profile_in_use`로 거절 | 종류로 등록. "지움을 막는다"와 commit 뒤 정리의 예다 |
| session → 계정(고정) | 고정한 계정이 지워지거나 못 쓰게 되면 다른 계정으로 넘어가지 않고 그 session의 turn을 멈춘다 | 참조로 선언. 정책은 "남기고 대상 없음"이고 읽는 쪽이 turn을 멈춘다 |
| workflow 정의의 step·참가자 → 계정, flow code의 `agent({credential})`, `lophn spawn --credential` | 받는 값이 id, id 앞머리, label, email 가운데 무엇이든 된다 | **이름으로 가리키는 참조다**(모양 4의 예외). 계정 이름을 바꾸거나 지우면 정의가 조용히 어긋난다. 참조로 선언하고, 계정을 지우거나 이름을 바꿀 때 영향 조회에 나오게 하며, 고치는 일은 agent에게 넘긴다 |
| skill 사본과 hook이 놓이는 자리 | 기본 폴더와 모든 계정 폴더에 건다 | 모양 3의 "받는 곳"이 harness가 아니라 harness의 계정 폴더마다다. 계정 폴더를 지우면 그 사본은 폴더와 함께 사라진다 |

- 계정은 컴퓨터마다 따로다(그 roadmap). workflow를 다른 컴퓨터로 내보내면 정의 안의 계정 참조는 받는 쪽에서 뜻이 없거나, 같은 label이 다른 계정을 가리킨다. 내보낼 때 "환경에 기대는 곳"으로 표시해 받는 쪽 agent에게 넘긴다(정한 것 7의 길).
- 그 branch가 먼저 land된다. 계정을 지우는 정리는 거기서 손으로 짠 채 들어오고, 단계 2에서 옮길 종류에 provider 계정과 harness 계정이 더해진다.

**a2ui가 더하는 것**

- 대화의 `ui_surface` 조각이 앱 부품을 가리킨다(앱과 부품 이름). 앱을 지우거나 보관해도 지난 대화의 surface는 남는다. 정한 것 8의 원칙 그대로다: 기록은 남기고 그 부품 자리를 "앱 없음"으로 그린다. 지금 `app_card`가 하는 것과 같고, `app_card`는 a2ui에서 surface로 옮겨진다.
- 앱 선언에 `components[]`가 생기고 `card` 자리가 없어진다. 앱 release가 부품을 빼면 그 부품을 쓴 지난 surface가 같은 길로 "부품 없음"이 된다.

## 하지 않는 것

- object를 한 표나 한 저장소로 모으기. 종류마다 사는 곳은 그대로다(표, file, 설정, 메모리).
- module을 건너는 DB foreign key로 바꾸기. file과 설정과 메모리에 사는 object가 많아 FK로는 닿지 않는다.
- 지금 없는 내보내기를 새로 열기(artifact 공유 등).
- project 지우기. 지금 project는 지울 수 없고 이 일이 그것을 바꾸지 않는다.
