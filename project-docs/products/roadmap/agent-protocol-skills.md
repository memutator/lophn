# coding agent에게 lophn 열기: 바닥 protocol 하나, 주제 skill, harness·층·계정별 배포, 연락처

상태: **끝남.** 계획 `agent-protocol`으로 구현했다(change-log `0.23/agent-protocol.yaml`). 단계 2(session 원천과 자격)도 같은 계획 안에서 했다. Windows 실기는 `WINDOWS-CHECKLIST.md`에 남는다. 이어지는 일(session 활동과 turn 종료)은 roadmap `session-activity.md`로 연다.
배경 문서: `project-docs/architecture/{coding-agent,agent-call,coordinator,harness-gui,terminal-agent,agent-definition}.md`.

## 사람의 말 (원문)

2026-12-01:

> lophn의 기능들을 서드파티 하네스 에이전트한테 열어주는 게 좀 부족한 거 같은데

> lophn에서 coding agnet에게 열 기능들을 주제별로 스킬로 만들고 기존의 lophn built in 스킬 중에 스킬 배포를 업그레이드해서 (각 하네스 별로 스킬 규격에 대한 지침을 추가함, 하네스 별로 분리된 마크다운 파일) 하면 좋을 것 같아
> 앱에서 만든 스킬도 같은 방식으로 배포하고
> 물론 배포한다는 것에 선택은 사용자가 하고

> skill x harness x layer x ( account )
> layer는 뭔말이냐면 전역, 프로젝트 별로 막 대다수의 하네스에서 층을 구분하거든?
> 그리고 홈 폴더 구분으로 멀티 어카운트를 지원하는 하네스들도 있고, 그 기능이 lophn에 있기도하고

> 계정 축을 뺄 이유가 뭔데

> 구격에 대한 규칙은 빌트인을 만드는 개발자 agent의 책임이지 조사하고 넣어야지

> lophn에서 team, workflow에서 쓰는 방식과 기저의 소통 방식은 똑같게 유지해야해 무슨 말인지 알겠지?
> workflow나 team에 관한 추가적인 메타데이터가 있으면 거기다 정책이나 규칙 따위가 얹어지는 느낌이고

> ㅇㅇ 그리고 lophn-agent-protocol로 그걸 기저의 방식들을 설명하는 스킬이 될건데 여기서 중요한 점은 프로젝트 경로를 알고 있으니까
> 해당 project 위치에서 lophn에서 정의된 lophn + coding agent profile 을 담은 연락처 파일을 프로그램이 결정적으로 갱신해야한다는거야

> .claude/skills가 공유되는거면 공유되는거고
> 어짜피 우리도 agent profile 없는 걸 불렀을 때의 처리는 준비되어 있을거 아니야

같은 날 앞선 이야기(session id):

> 우리가 이미 사이드 바에서 에이전트들의 세션이나 세션 상태 같은 정보를 다루잖아 거기를 원천으로 하고 workflow, team 같은 메타데이터는 lophn에서 따로 붙이면 되잖아

> 각 하네스의 고유 uuid를 쓰는 방식은 안 돼? / 어짜피 지금 카드에 harness 같은 메타데이터는 들어가는 거 아니야?

## 왜

lophn은 coding agent(Claude Code, Codex 등)에게 `lophn` CLI와 skill로 기능을 연다(`coding-agent.md` 결정 "MCP bridge가 아니라 CLI", 사람 2026-11-04). 그런데 실제로 온전히 쓰이는 조합이 좁다. project의 GUI 탭으로 연 Claude Code·Codex·OpenCode만 된다.

1. **대부분의 harness는 lophn이 있다는 것을 모른다.** 지침은 skill 사본 하나로만 가고, 사본을 받는 harness는 25개 가운데 넷(claude, codex, pi, opencode)이다. 나머지 21개는 `skill_dir: null`이다(`packages/protocol/coding-agent/harness-adapter.ts`). 거기에는 lophn이 직접 돌리는 내장 runtime인 omp와 Antigravity도 들어 있다. harness agent의 prompt에 지침을 넣는 길도 없다.
2. **지침이 한 덩어리이고 사람이 고르지 않는다.** 내장 `lophn-agent` skill(`packages/coding-agent/skills/lophn-agent.ts`) 하나에 팀·다른 컴퓨터·브라우저·터미널·화면이 다 있고, skill 폴더가 있는 harness에 hook 상태와 상관없이 늘 동기화된다. 앱 skill은 `--to harness` 한 대상이라 hook이 놓인 harness 전부에 한꺼번에 가고, 전역 층(사람 home)에만 간다. lophn 계정 폴더는 skill 폴더를 기본 폴더에 link로 같이 써서 계정마다 다르게 둘 수 없다(`coding-agent.md` "Claude Code·Codex 계정").
3. **소통의 바닥이 둘이다.** team은 call(`agent_calls` 행)로 일을 주고 turn 끝 마지막 글이 결과로 저절로 돌아간다. 아직 안 끝난 일은 wait(`wake`·`monitor`)로 결과를 미룬다. workflow는 step 메시지(`kind: step`, call 행 없음)로 일을 주고 결과는 별도 명령 `lophn workflow report <instance> <task> <text> --next`로 내며, 끝나지 않은 일은 따로 만든 `step_stalled` 판정으로 잡는다(`workflow.md` 모델·지키는 것 21). 같은 문제(turn 끝 ≠ 일 끝)를 두 길로 푼다. 그래서 지침도 둘로 갈린다.
4. **자격과 받기가 GUI 팀원에 묶여 있다.** turn 자격 env(`LOPHN_AGENT_CREDENTIAL_FILE`)는 GUI가 띄운 CLI(project 팀원일 때, `terminal-agents/gui.ts`)와 background harness 실행(`background.ts`)에만 간다. 그래서 다음 경우는 팀 명령이 `unauthorized`이고 메시지도 받지 못한다.
   - 사람이 lophn 터미널에서 그냥 친 TUI
   - GUI에서 TUI로 바꾼 뒤의 같은 대화(TUI 실행 값에 자격 env가 없다, `claude.ts` `tuiCommand`)
   - Home·앱 workspace의 GUI 탭
   - turn hook이 없는 harness

   한 탭의 대화에 id도 넷이다: `trm_`, `term:trm_`, 화면용 `ses_<탭 ULID>`(ledger 행 없음, validator를 통과하려고 만든 것), 팀원 `ses_`(ledger 행).
5. **lophn agent에게만 있는 기능이 있다.** 부모·사람에게 묻기·승인 받기(`ask` tool. harness에는 명령이 없고, background harness의 질문·승인은 자동 거절된다)와 memory 쓰기(`agent.memory`. CLI `lophn agent memory`는 읽기만)다. skill은 CLI에 있는 것만 가르칠 수 있다.

## 정한 것

### 제품 (사람)

1. **lophn이 coding agent에게 여는 기능을 주제별 skill로 나누고, 앱 skill과 같은 길로 배포한다. 무엇을 배포할지는 사람이 고른다.** (사람, 2026-12-01) 지금처럼 묻지 않고 `lophn-agent`를 깔아 두는 것은 없앤다.
2. **배포 단위는 skill × harness × layer × account다.** (사람) layer는 그 harness의 전역(사람 home)과 project 층이다. account는 home 폴더로 계정을 가르는 harness의 계정이고 lophn의 계정 기능과 맞물린다. 계정 축은 처음부터 넣는다(사람: "계정 축을 뺄 이유가 뭔데").
3. **harness별 규격은 개발자가 조사해서 넣는다.** 내장 `deploy-skill`에 harness마다 분리한 md를 둔다. (사람)
4. **소통의 바닥은 하나다. team과 workflow는 그 위에 얹는 메타데이터와 정책이다.** (사람) workflow를 call 위로 옮기는 일도 이 범위다(사람: "ㅇㅇ").
5. **바닥을 설명하는 skill은 `lophn-agent-protocol`이다.** (사람)
6. **lophn 프로그램이 project 위치마다 연락처 파일을 결정적으로 갱신한다.** 그 위치에서 부를 수 있는 lophn agent와 coding agent profile이 실린다. (사람)
7. **lophn은 그 층의 폴더에 쓰기만 하고 저장소 정책에 관여하지 않는다.** `.claude/skills`가 저장소로 공유되면 공유되는 것이다. 연락처가 다른 컴퓨터로 퍼져 거기 없는 agent를 부르면 기존 처리대로 `not_found`다. (사람)
8. **agent 대화 하나 = session 기록 하나 = 주인 하나.** 사이드바·탭·폰·`session list`·team·workflow가 모두 이 기록만 읽는다. 기록의 id는 lophn agent와 같은 `ses_` 하나이고, harness 자신의 session id는 기록 안의 사슬(만듦·들여옴·이어 열기·fork)이자 찾기 열쇠다. 같은 harness session id는 기록 하나만 갖는다. 터미널에서 친 TUI 대화는 hook이 알린 harness id로 기록에 들여온다. harness는 카드의 칸이지 id의 접두가 아니다. (사람, 2026-12-01. 처음에는 "harness id를 그대로 id로"였으나 Orca·Paseo·T3 Code가 모두 자기 id + harness id 사슬로 가는 이유(resume·fork·`/new`로 harness id가 바뀌고, CLI가 뜨기 전에도 기록이 있어야 한다)를 보고 "추천대로"로 바꿨다. 세션 원천을 한 곳으로 모으는 것이 이 일에서 가장 중요하다: "세션 관리의 책임, 세션 데이터의 원천을 한 군데로 모은다는 게 가장 중요한 거였는데")

### 기술 (agent)

1. **소통의 바닥: call 하나.**
   - workflow step도 call이다. 메타데이터 `{instance, task}`가 붙는다. step 메시지(`kind: step`)의 별도 길을 없앤다.
   - step의 결과는 그 call의 결과다(turn 끝 마지막 글). 다음 step 고르기(`--next`)와 `refs`·`data`는 결과에 싣는 메타데이터이고, workflow engine이 그것을 정책대로 처리한다(task 더하기, 합류).
   - turn 끝이 일 끝이 아닌 경우는 team과 같은 바닥의 wait 하나로 푼다. `step_stalled`는 "결과도 wait도 없이 turn이 끝났다"는 바닥의 판정을 workflow가 정책으로 읽는 것이 된다.
   - 다른 컴퓨터의 step(`machine-a2a.md`의 call·reply mail)은 이미 call 모양이라 같은 길에 맞춘다.
   - 근거: 사람 제품 4. 같은 문제를 두 길로 푸는 것을 하나로 줄인다.
2. **바닥에 없던 명령을 더한다.**
   - `lophn ask`: 부모(팀) 또는 사람(사람이 연 root)에게 묻기·승인 받기. lophn agent의 `ask` tool과 같은 길(`questions.ask`)이다.
   - memory 쓰기: `agent.memory`의 add·update·remove를 CLI로.
   - 근거: skill은 CLI에 있는 것만 가르칠 수 있다. 이 둘이 빠져 있다.
3. **skill 묶음.**
   - `lophn-agent-protocol`: 바닥. 받은 메시지의 tag, 보내기(`spawn`·`message`·`resume`), 결과가 돌아오는 법, 묻기(`ask`)와 답하기(`ask answer`), 기다리기(`wake`·`monitor`), 닿는 session(`session list`), 연락처 파일을 읽는 법.
   - 정책 skill: team(닿는 범위, 팀 크기·깊이, `peer`/`stage`, `session end`), workflow(step을 받았을 때 결과에 실을 것, `workflow add`). 바닥을 다시 설명하지 않는다.
   - 주제 skill: 다른 컴퓨터(`--on`·`send`·`handoff`), 브라우저(tab·browser·login·secret), 터미널, 화면(ui), 앱(앱 명령·preview), 자동화(workflow·job 만들기), project(worktree·project 명령), memory.
   - 지금 `lophn-agent` skill은 이 묶음으로 나뉘어 사라진다.
   - **lophn agent도 같은 skill을 원본으로 쓴다.** 둘 다 같은 `lophn` 명령 표를 쓰므로 지침도 한 벌이다. lophn agent에게는 내장 skill로(`skill.read`), coding agent에게는 배포한 사본으로 간다.
4. **배포 기록과 동기화.**
   - 배포 기록 한 줄은 `{skill, harness, layer, account}`이다. skill은 lophn 주제 skill이나 앱 public skill이다. layer는 `global` 또는 project 위치다. account는 기본 home 또는 lophn 계정이고, "모든 계정 같게"도 둔다.
   - lophn agent 쪽 배포 층(`global` / `workspace` / `agent`, `agent-definition.md`)과 같은 말로 층을 쓴다.
   - 쓰는 일은 지금처럼 코드(`lophn harness sync-skills`)가 한다. harness 등록에 harness마다 층·계정별 skill 자리와 꼴을 값으로 둔다. 앱 release가 바뀌면 사본이 저절로 따라가고, 취소하면 표시(`.lophn-shared`)가 있는 우리 사본만 지운다.
   - 경로 같은 사실은 harness 등록의 값 하나가 원천이다. `lophn harness status`가 harness·층·계정마다 실제로 쓰는 자리를 보여 준다.
   - 계정: 계정 폴더의 skill 폴더를 통째 link에서 진짜 폴더로 바꾼다. 사람의 기본 skill은 항목마다 link로 두고 lophn 사본은 계정마다 둔다. 이미 만든 계정 폴더는 data step으로 옮긴다. lophn이 아는 계정은 lophn이 만든 계정 폴더뿐이다.
5. **harness별 md.**
   - `deploy-skill/harnesses/<harness>.md`다. 그 harness가 skill(또는 그에 해당하는 지침)을 어떤 꼴로 받는지, 이름·설명 제약, 부속 파일 지원, 새 skill을 언제 알아보는지, 지원하지 않는 층·계정을 적는다. 경로는 적지 않는다(기술 4).
   - lophn agent가 사람의 배포를 돕고 설명할 때, `write-skill`이 여러 harness에서 통하는 skill을 쓸 때 읽는다.
   - harness가 판을 올려 규격이 바뀌면 고치는 것도 개발자의 일이다.
   - `deploy-skill`은 앱 agent가 읽는 내장 skill이라 바꿀 때 `migrate-sdk` 메모를 쓴다(AGENTS.md).
6. **연락처 파일.**
   - 위치: lophn이 아는 checkout 위치마다 둔다. project의 폴더마다, lophn worktree마다, 앱 source 폴더다. Home은 정해진 폴더가 없어 두지 않는다. 앱 source의 `.lophn/`은 release 묶음에 들어가므로, 파일 이름과 자리는 계획에서 release 묶음과 겹치지 않게 정한다.
   - 내용: 그 위치의 workspace에서 부를 수 있는 agent다. handle, 이름, 한 줄 설명(agent card), 종류(lophn agent / coding agent와 그 harness), 부르는 법(`lophn spawn <handle>`). 그 workspace에서만 보이는 범위 agent도 넣는다. session은 수시로 바뀌므로 넣지 않는다(`lophn session list`).
   - 갱신: agent 정의가 생기거나 바뀌거나 지워질 때, 즐겨찾기 coding agent가 바뀔 때, plugin harness가 켜지거나 꺼질 때, worktree가 생길 때 다시 만든다. 같은 입력이면 같은 byte가 나오도록 정렬을 고정한다. lophn 표시가 있는 파일만 덮고, 표시 없는 같은 이름의 파일은 건드리지 않는다.
   - 자격 없이 읽힌다. 그래서 자격이 없는 agent도 누구를 부를 수 있는지 안다.
7. **session 원천과 자격(사람 제품 8).**
   - coding agent 대화의 id는 그 harness의 session id 그대로다. 화면용 `ses_<탭 ULID>`, `term:` session id, 팀원 전용 ledger 행의 `ses_`를 없앤다. 탭은 `trm_`(자리)로만 부른다.
   - id 모양으로 종류를 가리는 검사를 색인 조회로 바꾼다. OpenCode session id도 `ses_`로 시작한다. lophn agent는 `ses_` 그대로다. 같은 id가 두 harness에 생기면 색인이 둘째를 받지 않고 오류로 알린다.
   - team·workflow 메타데이터(부모·자식, workflow 출처, 메시지 줄, turn 자격, call 기록)는 그 id를 열쇠로 붙인다. 이미 있는 팀원 행은 migration으로 옮긴다.
   - 사이드바에 있는 대화는 TUI든 GUI든 팀의 일원이다. turn 자격은 TUI의 turn(hook이 알리는 turn 경계)에도 쓰고, GUI→TUI 전환의 실행 값에도 자격 env를 싣는다.

## 정할 것 (사람)

1. **처음 상태.** 배포는 사람이 고른다. 그런데 아무것도 고르지 않은 채 두면, 사람이 찾아 켜기 전까지 coding agent는 lophn을 모른다.
   - **(추천)** Settings › Coding agents에서 hook을 놓을 때 고르는 목록을 보이고, `lophn-agent-protocol`과 team skill을 미리 체크해 둔다. 사람이 끄면 끈다.
   - 아무것도 체크하지 않는다.
2. **TUI로 보이는 대화에 온 메시지.** lophn이 TUI 입력칸에 밀어 넣으면 사람이 치는 글과 섞인다.
   - **(추천)** 줄에 세워 두고 탭에 표시만 한다. GUI로 바꾸면 전달된다. 보낸 쪽은 대기 중을 본다.
   - TUI에 쳐 넣어 바로 전달한다.
3. **skill을 받지 않는 harness.** 조사 결과를 보고 정한다. 다른 지침 자리(project 지침 파일 등)가 있으면 그 꼴로 쓸지, "지원 안 함"으로 두고 화면에서 막을지.

## 구현 범위

### 먼저 할 조사

25개 harness마다 다음을 공식 문서와 실제 설치본으로 확인해 표로 만든다. 그 표가 harness 등록의 값과 harness별 md의 원천이다.
- skill(또는 그에 해당하는 지침)을 받는가
- 전역·project 층마다 어디서 어떤 꼴로 읽는가
- 계정을 무엇으로 가르는가(home 환경 변수 등)
- 이름·설명·크기 제약, 새 skill을 언제 알아보는가

### 단계

1. **바닥 하나** (기술 1·2): workflow step을 call 위로 옮기고, `lophn ask`와 memory 쓰기 명령을 더한다. 바뀌는 문서: `agent-call.md`, `workflow.md`.
2. **session 원천과 자격** (기술 7): harness session id를 열쇠로 하는 색인과 메타데이터, 자격과 받기를 사이드바 session 단위로 바꾼다. 바뀌는 문서: `terminal-agent.md`, `harness-gui.md`, `workspace-session.md`, `agent-call.md`. 크면 별도 계획으로 연다.
3. **skill 묶음** (기술 3): `lophn-agent-protocol`, 정책 skill, 주제 skill을 쓰고 `lophn-agent`를 지운다. lophn agent의 내장 skill과 원본을 하나로 둔다.
4. **배포** (기술 4·5): 배포 기록 `{skill, harness, layer, account}`, harness 등록의 층·계정 값, `sync-skills`, 계정 폴더 skill 구조와 data step, `deploy-skill`의 harness별 md, Settings › Coding agents의 고르는 화면. 바뀌는 문서: `coding-agent.md`, `agent-definition.md`.
5. **연락처 파일** (기술 6).

1과 3은 서로 기댄다(바닥 skill은 바닥이 하나일 때 맞는다). 2는 1과 따로 갈 수 있다. 4는 조사가 끝나야 harness 값을 채운다.

### 만들지 않는 것

- MCP로 기능을 여는 길(`coding-agent.md` 결정 유지).
- 저장소 정책(git에 넣을지)을 lophn이 정하는 것.
- 사람이 직접 `CODEX_HOME` 등을 바꿔 쓰는 계정의 배포.

## 끝나면

- 사람이 Settings › Coding agents에서 skill × harness × layer × account를 골라 배포하고 취소한다. 앱 skill과 lophn 주제 skill이 같은 화면, 같은 명령으로 간다. 앱 release가 바뀌면 사본이 저절로 따라간다.
- 지원하는 harness 모두가, 고른 층과 계정에서 lophn 지침을 읽는다. omp와 Antigravity도 포함한다.
- project의 폴더, worktree, 앱 source 폴더마다 연락처 파일이 있고, agent 정의가 바뀌면 같은 내용으로 다시 써진다.
- team과 workflow가 같은 call·결과·wait 위에서 돈다. `workflow report`라는 별도 길이 없다.
- TUI로 쓰는 agent와 GUI→TUI 전환 뒤의 agent도 팀 명령을 쓰고, 다른 agent가 그 대화를 harness session id로 찾는다.
- coding agent가 `lophn ask`로 부모나 사람에게 묻고, memory를 쓴다.
