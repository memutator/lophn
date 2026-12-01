# object-graph

lophn의 object(앱, release, project, session, agent 정의, job, workflow 정의, artifact, annotation, memory 항목, provider 계정, harness 계정)는 서로를 가리킨다. 하나를 지우거나 보관하거나 이름을 바꾸면 가리키던 쪽도 정리해야 한다. object graph는 이 일을 맡는 module 하나다. 가리키는 쪽 module이 "이 칸은 저 object를 가리키고, 저 object가 지워지면 이렇게 한다"를 선언으로 내고, 지우는 command는 자기 검사를 마친 뒤 그래프를 한 번 부른다. 그러면 그래프가 같은 tx 안에서 선언을 따라 걷고, commit 뒤에 file·secret·process 안 상태를 정리하고, 지운 object마다 신호를 하나 낸다. 지우기 확인 창은 같은 선언으로 무엇이 같이 지워지고 무엇이 남는지를 미리 읽는다.

## 문제

전에는 지우는 command마다 다른 module에서 같이 지울 것의 목록을 손으로 적었다. 앱 지우기 하나에 목록이 넷이었고, 설정 다섯 곳과 skill 배포 네 자리는 따로 돌았다. agent 지우기는 session 지우는 순서를 한 벌 더 베껴 가졌다. workflow 이름 바꾸기는 표 넷을 SQL로 고쳤고 설정과 follow-up 글은 놓쳤다. 그래서 이런 일이 났다.

- 새 종류나 새 칸을 더한 사람이 지울 때의 정리를 잊으면 지운 대상을 가리키는 행과 설정이 조용히 남는다. 같은 slug로 만든 새 앱이 지운 앱의 고정, 배포, 단축키를 물려받는다.
- 지우기 확인 창이 따로 짠 조회라 실제로 지워지는 것과 어긋났다(지울 앱은 늘 보관된 앱인데 조회는 active인 앱만 읽어, 앱 범위 agent와 job이 늘 0개로 보였다).
- commit 뒤 정리(앱 폴더, 정의 file, secret)가 실패하면 log만 남고 다시 하는 길이 없었다. tx 안에서 file을 지운 곳은 tx가 되돌아가도 file이 돌아오지 않았다(grant가 있는 앱의 지우기가 늘 abort되면서 그때마다 그 앱의 agent 정의와 memory를 잃었다).
- process 안의 표(앱마다의 상태, timer, 자식 process handle)는 지운 앱의 key를 영영 쥐었다. 앱 socket 자리는 돌려주지 않아 core 한 번 뜬 동안 64번째 앱부터 뜨지 못했다.
- "앱이 사라졌다"를 module마다 다른 길로 알았다(직접 부르기, 종류마다의 event, 읽을 때 대조, 아무도 치우지 않음).

## 목표와 비목표

- 목표: 참조와 정책은 가리키는 쪽이 한 번 선언하고, 지우기·보관·이름 바꿈과 미리 보기가 모두 그 선언을 읽는다. 지우는 command는 자기 행과 자기 검사만 안다.
- 목표: 지우기는 한 tx다. tx가 실패하면 아무것도 지워지지 않는다(되돌릴 수 없는 file은 tx 밖, commit 뒤에 지운다). commit 뒤 정리가 실패하면 process 안에서 다시 하고, core가 그사이 꺼져도 다음 기동이 이어서 한다.
- 목표: 다른 object의 id를 담는 ledger 칸이 선언 없이 생기면 test가 잡는다.
- 비목표: object를 한 표나 한 저장소로 모으기. 종류마다 사는 곳(ledger 표, file, 설정, 메모리)은 그대로다.
- 비목표: module을 건너는 DB foreign key. file·설정·메모리에 사는 object가 많아 FK로는 닿지 않는다.
- 비목표: program이 고치지 못하는 참조(flow code 안의 이름, 다른 앱의 선언, skill 글)를 고치는 것. 그 줄은 지금처럼 follow-up으로 agent에게 넘긴다(`architecture/app-call.md`의 cascade).
- 비목표: "가리키는 대상이 없어 보이는 것"을 찾아 지우는 고아 찾기. 이유는 "결정"에 있다.
- 비목표: 내보낼 때 home 경로나 OS 차이를 program이 바꿔 쓰는 것. 찾아서 표시만 하고 받는 쪽 agent가 고친다("결정").

## 모델

```
 지우는 command (앱·agent·session·job·memory 항목·계정 …)
   자기 검사(권한, 보관됐나, 도는 process, revision) ─▶ 그래프 remove(kind, id)            ── 같은 tx ──
       1 막는 참조 걷기: 같이 지울 닫힌 집합 전체에서 "지움을 막는다" 참조가 하나라도 있으면 conflict, 아무것도 쓰지 않는다
       2 object마다: 준비 걸음 → 남의 참조(선언 목록 순서) → 자기 참조 → 자기 행
            같이 지운다: 가리키는 쪽이 object면 그 object를 같은 길로 지운다(되풀이), 아니면 그 행을 지운다
            뗀다: 칸을 비운다 · 남긴다 / agent에게 넘긴다: tx 안에서 쓰지 않는다
       3 지운 object마다 지운 일지 object_removals에 한 줄
   commit ───────────────────────────────────────────────────────────────────────────────
   commit 뒤 (main thread, 같은 요청의 replay에는 돌지 않는다)
       process 안 owned 표에서 그 key를 뺀다(drop: timer 끄기, 자식 process 정리)
       그 kind의 "지움 뒤" 정리를 차례로 한 번씩(file, secret, supervisor) ─ 실패하면 5초·1분·10분 뒤 다시
       설정 참조: 그 object의 설정 줄을 빼는 쓰기를 object마다 한 번
       ObjectRemoved {subject: id, kind} 를 object마다 (정리가 실패해도 낸다)
       정리와 설정이 다 된 object의 일지 줄을 지운다

 기동 뒤(ready를 막지 않는다): 일지에 남은 줄만 다시 정리한다. 같은 id로 다시 생긴 object의 줄은 정리 없이 버린다

 지우기 확인 창 ── impact.read ── 그래프 preview(delete | archive | rename): 같은 선언을 쓰지 않고 읽는다
```

### 종류

- 종류(kind)는 닫힌 목록 열셋이다: `app`, `release`, `project`, `session`, `agent`, `skill`, `job`, `workflow`, `artifact`, `annotation`, `memory_entry`, `provider_account`, `harness_account`. 신호와 process 안 표가 kind를 검사하므로 새 종류는 이 목록을 고친다. object는 kind와 id 글자 한 쌍으로 가리킨다(id 꼴이 종류마다 다르다. artifact는 workspace와 이름이 key다).
- 종류마다 선언하는 것: 사는 곳(ledger, file, 설정, 메모리), 할 수 있는 수명 동작(보관, 되살림, 지움, 이름 바꿈), 이름을 읽는 길(없으면 없는 object), 보관하는 종류면 지금 상태, 참조보다 먼저 할 준비 걸음(session은 도는 turn을 끊고 받은 call을 닫는다), 마지막에 자기 행을 지우는 걸음.
- 지금 할 수 있는 것: app은 보관·되살림·지움·이름 바꿈, project는 보관·되살림·지움, session은 보관·되살림·지움, agent·workflow·provider 계정·harness 계정은 지움·이름 바꿈, job·artifact·annotation·memory 항목은 지움이다. release는 수명 동작이 없고 앱과 같이 지워진다. skill은 아직 선언하지 않았다.
- file에 사는 종류(agent 정의, artifact)는 그 file을 읽는 길을 품은 값으로 선언한다. workflow 정의는 폴더에 살지만 id는 ledger 표 `workflow_definitions`의 행이라 ledger 종류다(`architecture/workflow.md`).
- 선언은 module마다 낸 값을 core main이 한 목록으로 모아 그래프에 넘긴다. 그래프는 feature module을 import하지 않는다(`architecture/layers.md`). 목록의 순서가 뜻을 가진다: 한 object를 지울 때 남의 참조는 이 순서로 돈다. 앱 지우기는 그 앱 workspace의 session → 앱이 보낸 call → 앱 범위 agent → 앱에 묶인 job → 앱 자신의 참조 → 앱 행 순서다.

### 참조와 정책

- 참조는 가리키는 쪽이 선언한다: 이름(`<module>.<표>.<칸>` 꼴, 고유), 가리키는 쪽 kind(행이 object가 아니면 없음), 대상 kind, id로 가리키나 이름으로 가리키나, 자리(ledger 표와 칸, JSON 안이면 그 길, file이면 사람이 읽는 자리, 설정이면 key), 그리고 대상이 바뀔 때의 정책 셋이다. 이름으로 가리키는 참조는 이름 바꿈 정책이 꼭 있어야 한다.
- 꼴은 셋이다. ledger 참조와 file 참조는 tx 안에서 돈다. 설정 참조는 설정이 main thread에만 있어 commit 뒤에 돈다.
- 정책은 닫힌 목록에서 고른다.

  | 대상이 | 정책 |
  |---|---|
  | 지워질 때 | 같이 지운다(cascade) / 지움을 막는다(block. `conflict`, `details.reason: "blocked"`, `details.by`는 막은 참조 이름들) / 뗀다(detach. 칸을 비운다) / 남긴다(keep. 읽는 쪽이 "대상 없음"으로 본다) / agent에게 넘긴다(hand_off. follow-up) |
  | 보관될 때 | 쉰다(pause. 되살리면 이어진다) / 그대로 둔다(keep) |
  | 이름이 바뀔 때 | 따라간다(follow) / agent에게 넘긴다(hand_off) |

- 정책이 비어 있던 줄은 원칙 하나로 정했다: 기록(run, job run, workflow instance, 대화)은 남기고 "지워진 대상"으로 보인다. 설정과 배치처럼 대상 없이는 뜻이 없는 것은 같이 지운다. 앱을 지우면 단축키의 앱 panel key, `sync.app_policies`, 권한 규칙의 앱 tool 줄이 같이 지워진다. workflow를 지우면 `approvals.workflow_modes`의 그 workflow 줄이 지워진다. artifact를 지우면 거기 단 annotation이 지워진다. 앱이 다른 workspace에 연 session은 남는다(그 대화는 그 workspace의 것이다).
- memory 항목은 대상 하나에 정책 둘을 참조 둘로 적는다: 그 대상만 가리키는 항목은 같이 지우고(보관이면 싣지 않고 쉰다), 다른 것도 가리키는 항목은 남겨 그 대상을 지운 것으로 싣는다(`architecture/agent-definition.md`의 memory).
- 보관은 다른 kind의 기록이 앱·project를 따라 쉬는 곳만 선언의 정책이다(job의 대상, session·agent의 workspace 검사). 읽는 쪽은 그래프에 그 object가 active인지, 보관됐는지, 없는지를 묻는다. 앱 module이 보관된 앱의 입력(화면 bind, tray, widget, release 준비)을 거절하는 것은 그 kind의 규칙으로 둔다.

- 보관한 project는 사람만 영구히 지울 수 있다. project workspace의 session, 범위 agent, job, workflow 정의의 id, annotation과 project memory는 선언을 따라 같이 지운다. 진행 중인 workflow와 worktree 생성·삭제는 지움을 막는다. 지운 project의 workflow는 새로 시작하거나 기존 instance에서 이어 갈 수 없다. commit 뒤에는 project command의 실행과 runtime 상태를 정리한다. 끝난 workflow instance와 run 기록, 등록 폴더와 Git worktree, project data 폴더에 있는 workflow 파일·artifact·지침은 남긴다.

### 이름 바꿈

- 따라가는 ledger 참조는 같은 tx에서 고치고, 따라가는 설정 참조는 commit 뒤에 고친다. agent에게 넘기는 참조(workflow 정의 안의 계정 이름 등)는 follow-up이 된다.
- 참조를 id로 두면 따라갈 것이 없다. workflow 정의는 그래서 ledger id를 받았다. 이름을 바꿔도 job, desk, sidebar는 id로 지금 이름을 읽고, 기록(지난 instance, session origin)은 쓴 때의 이름을 보인다.

### commit 뒤 정리

- tx 밖의 것(file, secret, 자식 process, supervisor의 상태)을 치우는 일은 kind마다 이름 붙은 정리로 등록한다. 지움 뒤, 보관 뒤, 되살림 뒤에 돌 수 있고, 되풀이해도 같은 결과여야 한다. 등록된 것: 앱 폴더와 안 쓰는 bundle file, 앱의 skill 배포 기록, app supervisor의 그 앱 상태(socket 자리 포함), agent 정의 file과 옛 avatar image, agent의 MCP secret, session의 tool 결과와 되돌리기 file, workflow의 창 배치, provider 계정의 secret, harness 계정 폴더(와 macOS Keychain 항목).
- 지우기 command의 응답 앞에 첫 시도를 기다린다. 실패하면 process 안에서 5초, 1분, 10분 뒤 다시 하고 그래도 실패하면 log를 남기고 멈춘다. 같은 요청의 replay에는 돌지 않는다(그사이 다시 만든 것을 지우지 않는다).
- 지운 일지 `object_removals`(kind, id, 지운 때)는 지우기 tx가 지운 object마다 한 줄씩 같이 쓴다. 그 object의 지움 뒤 정리와 설정 줄 정리가 다 되면 main thread가 줄을 지운다. 그래서 남은 줄은 "지웠는데 정리를 다 못 한 object"이고, 그 밖의 뜻은 없다.
- 기동 뒤 한 번, 남은 줄의 정리를 다시 한다. 줄의 object가 다시 있으면(끊은 provider를 같은 id로 다시 이은 경우) 정리하지 않고 줄만 버린다. 이때는 `ObjectRemoved`를 다시 내지 않는다(신호는 지울 때 났다). 기동을 막지 않는다.

### 사본은 원본의 참조다

- 다른 곳에 놓인 사본의 기록도 원본을 가리키는 참조다. 앱 skill의 배포 기록(`{app, skill}`)이 그렇다: 설정에 있는 두 자리(전역 `lophn-agent.extensions.deployed_skills`, harness `coding-agent.deployed_skills`)는 앱을 가리키는 설정 참조라 앱을 지우면 다른 설정 줄과 같은 길로 commit 뒤에 빠진다. file에 있는 두 자리(workspace `extensions.json`, agent 정의의 `deployed_skills`)는 앱의 commit 뒤 정리가 거둔다(tx 안에서 file을 걸러 쓰면 지우기가 되돌아갈 때 보관한 앱의 배포가 사라진다). 미리 보기는 그 정리의 수를 "skill deployments in workspaces and agent definitions"로 싣는다. 보관은 기록을 모두 두고 읽기가 받는 쪽에 닿지 않게 한다(되살리면 다시 닿는다).

### 내보내기

- 내보내기는 같은 의존을 반대로 읽는다: "이것이 기대는 것". `settings export send`는 고른 항목(agent 정의, workflow 등)이 기대는 것(정의의 skill, 배포한 skill의 앱, workflow 참가자의 agent)을 따라가 실을 수 있는 agent와 skill은 같이 싣고(`added`), 다른 길로 가는 앱은 `other_path`(release와 folder sync), 이 컴퓨터에서 찾지 못한 것은 `not_found`로 결과와 batch에 적는다. 고른 항목 자신은 `carried`다.
- 환경에 기대는 곳은 고치지 않고 찾아서 표시한다: 보낸 쪽 home 경로가 든 줄, 그 밖의 절대 경로, workflow의 계정 줄(`home_path`, `absolute_path`, `account`. 200개까지, 넘치면 잘렸다고 적는다)과 보낸 쪽 OS·home이 batch에 실린다.
- 받는 쪽 `apply`는 적용한 항목이 기대는데 이 컴퓨터에 없는 것을 `missing`으로 돌려주고 막지 않는다. 표시된 줄이나 `missing`이 있으면 그 workspace의 agent가 볼 follow-up 하나를 cascade와 같은 길로 쓴다. 이 칸이 없던 옛 batch도 그대로 읽힌다.

### 신호와 process 안 표

- `ObjectRemoved`는 남지 않는 event다. subject는 object id, payload는 `{kind}`다. commit 뒤 지운 object마다 하나를 정리가 실패해도 낸다. shell main(창 배치 file, browser 저장소, 앱 view), core의 folder 교환 상태, renderer(열린 탭, desk, 전역 float)가 듣는다. 다른 컴퓨터 workspace의 창은 그 컴퓨터가 보낸 신호를 받는다. `SessionEnded`는 session이 더 돌지 않게 된 runtime event(이유 넷)로 따로 남고, "사라졌다"는 신호는 지움에만 난다(`architecture/event.md`).
- process 안에서 object id를 key로 드는 표는 "이 표는 이 kind에 딸렸다"를 적어 owned 표로 만든다. 그 object가 지워지면 key가 저절로 빠지고 등록한 drop(timer 끄기, 자식 process 정리)이 불린다. core main은 그래프가, shell main은 `ObjectRemoved`를 받는 구독 하나가, app supervisor는 core의 forget 요청이 뺀다. 앱의 desired 상태, preview, view 표, activation이 쥔 상태, supervisor의 log handle과 memory 관찰이 이 표다. socket 자리는 비어 있는 가장 작은 번호를 주고, 자식 process가 끝난 것을 확인한 뒤(또는 띄우기 앞에서 실패했을 때) 돌려준다.

### 미리 보기

- 지우기, 보관, 이름 바꿈 앞에 같은 선언을 쓰지 않고 읽는다. 지우기는 실제 지우기와 같은 닫힌 집합을 걷는다. 결과는 참조마다의 줄(결과: 같이 지움, 막힘, 뗌, 남김, 넘김, 쉼, 따라감. 수와 예 다섯)과, 결과·kind마다 object를 한 번씩만 센 수다. 한 object가 참조 둘에 걸려도(조건 둘에 맞는 job, 앱과 agent로 닿는 session) 한 번이다. 설정 줄과 정리의 미리 보기(예: "saved sign-in or key")도 줄로 싣는다.
- 앱, project, agent, provider 계정, harness 계정의 지우기 확인 창(`impact.read`)이 이것으로 "바로 지워지는 것"을 보이고, agent에게 넘기는 줄은 지금 cascade의 follow-up 길(지금 정리 / 나중에)로 보인다.

### 빠진 선언을 잡는 test

- 기동 때 registry가 선언을 한 번 검사하고 틀리면 core가 뜨지 않는다: kind가 두 번 선언됨, 참조 이름이 겹침, 이름으로 가리키는데 이름 바꿈 정책이 없음, 그래프로 지우는 kind에 자기 행 지우기가 없음, 떼는 정책에 떼는 걸음이 없음, 따라가는 정책에 고치는 걸음이 없음. 정리의 이름은 겹치지 않고 참조 이름과도 겹치지 않으며 선언된 kind여야 한다.
- 빠진 선언은 test가 잡는다. 실제 기동과 같은 적용기로 빈 ledger에 모든 schema step을 적용한 뒤, 이름이 object 종류(`app`, `session`, `credential` 등)이거나 어느 종류든 가리킬 수 있는 칸(`workspace_id`, `owner*`, `target*`, `subject`)을 모두 찾는다. 참조로 선언되지 않았고 이유와 함께 빠진 목록에도 없는 칸이 하나라도 있으면 실패한다. 설정과 file 안의 참조는 칸 이름으로 가릴 수 없어 이 test 밖이다.

## 지키는 것

1. 기동 때 정리는 지움에서 짐작하지 않는다. 지운 일지(지우기와 같은 tx에 쓴 줄)에 있는 object의 등록된 정리만 다시 한다. 폴더, secret, 설정 값을 훑어 "ledger에 없으니 지운 것"으로 보지 않는다. 새 ledger, 복구한 ledger, data root를 옮긴 직후에는 지운 일이 없는 것과 같고 아무것도 지우지 않는다.
2. 선언으로 옮기는 일은 무엇이 지워지고 무엇이 남는지를 바꾸지 않는다. 바뀐 것은 정책이 비어 있던 줄을 정한 것뿐이고(위 "참조와 정책"의 원칙), 그것은 따로 정해 적는다.
3. 지우기는 command의 tx 하나다. 막는 참조가 닫힌 집합 어디에라도 있으면 아무것도 쓰지 않고 `conflict`다. 걸음 하나가 실패하면 그 오류를 그대로 돌려주고 tx 전체가 되돌아가며 신호도 정리도 없다.
4. tx 안에서 file과 secret을 지우지 않는다. file에 사는 종류의 file(agent 정의와 그 image)과 workflow 폴더는 tx가 commit된 뒤에 지운다. tx가 되돌아가면 file은 그대로다.
5. 지우는 걸음은 부른 쪽의 자격에 기대지 않는다. 사람이 앱을 지우든, agent 지우기가 그 agent의 session을 같이 지우든, memory route가 부르든 같은 kind는 같은 걸음으로 지워진다. 그래프는 지우는 route를 다시 부르지 않고 kind의 걸음을 직접 부른다. 권한 검사는 처음 부른 command가 한다.
6. `ObjectRemoved`를 듣는 곳은 모두 payload의 kind로 거른다. kind마다 id 꼴이 달라 subject만 보면 다른 kind의 object를 놓친다(예: workflow 신호에 같은 글자의 탭을 닫는다).
7. commit 뒤 정리는 되풀이해도 같은 결과다. 같은 요청의 replay에는 돌지 않는다. 한 object의 설정 줄은 object마다 한 번에 써서 두 object가 같은 key를 고쳐도 앞의 변경을 덮지 않는다.
8. 지운 일지 줄은 그 object의 지움 뒤 정리와 설정 줄 정리가 다 됐을 때만 지운다. 하나라도 실패하면 줄이 남아 다음 기동이 다시 한다.
9. 미리 보기는 실제 지우기와 같은 선언과 같은 닫힌 집합을 읽고 쓰지 않는다. object 수는 kind마다 한 번씩만 센다.
10. 다른 object의 id를 담는 ledger 칸은 참조로 선언하거나 이유와 함께 빠진 목록에 둔다. 칸이 없어지면 그 줄도 지운다.
11. process 안의 owned 표는 지운 object의 key를 쥐지 않는다. 앱 socket 자리는 그 자리를 쥔 자식 process가 살아 있는 동안 돌려주지 않는다(같은 앱이 다시 뜨면 같은 경로를 쓴다).

## 경계와 계약

- boundary: `object-graph`(component). 선언은 소유 module(`apps`, `lophn-agent`, `jobs`, `workflows`, `projects`, `router`, `follow-ups`, `approvals`, `config`, `runs`, `harness-accounts`)이 낸다.
- tx port: 지우기·보관·되살림·이름 바꿈(지우는 command가 자기 검사 뒤 부른다)과 상태 읽기(active, archived, missing. Tx와 읽기 snapshot이 같이 쓴다).
- route `objects.remove`: core 안 machine 자격(principal `machine:object-graph`) 하나만 낸다. Tx가 없는 memory route가 file에 사는 kind를 지울 때 writer를 지나는 길이다. lophn과 내장 coding agent는 받지 않는다(`forbidden`). changes는 비어 있고 지운 것은 `ObjectRemoved`가 알린다.
- event: `ObjectRemoved`(남지 않는 event, payload `{kind}`).
- 저장: ledger 표 `object_removals`(schema step `object-graph.removals`).
- 미리 보기 모양: action, 대상(kind, id, 이름), 참조마다의 줄(결과, 참조 이름, 가리키는 쪽 kind, 수, 예), 결과·kind마다의 object 수.

## 결정

- object 사이의 참조와 수명은 한 module이 맡고 plugin보다 먼저 한다. 이유: 앱을 보관하거나 지울 때 앱이 가진 plugin을 어떻게 할지가 선언 한 줄이 되고, memory도 같은 선언으로 정리된다. (사람, 2026-11-29)
- 참조는 가리키는 쪽이 선언하고 정책은 닫힌 목록에서 고른다. 이유: 새 칸을 더하는 쪽이 그 정리를 가장 잘 알고, 닫힌 목록이라 미리 보기와 test가 모든 경우를 안다. Kubernetes의 ownerReferences와 DB foreign key의 `ON DELETE`를 표 밖까지 넓힌 꼴이다. 버린 안: 지우는 command마다 목록(지금까지의 것), SQL을 만들어 주는 선언(칸이 JSON 안에 있거나 지우는 창을 여는 곳이 많아 맞지 않는다). (agent)
- 선언은 module마다 값으로 내고 core main이 모은다. 이유: 그래프가 feature module을 import하면 층 규칙이 깨진다. 목록의 순서로 지우는 순서를 정한다. (agent)
- 옮기는 동안 무엇이 지워지고 남는지는 바꾸지 않는다. 정책이 비어 있던 줄만 따로 정한다. (agent)
- 정책이 비어 있던 줄은 "기록은 남기고 대상 없음으로 보인다. 설정과 배치는 같이 지운다"로 정한다. (사람이 추천을 받음, 2026-11-29)
- 빠진 선언은 문장이 아니라 test로 잡는다. 이유: 같은 실수(새 종류를 더하고 정리를 잊음)를 지침으로 막지 못했다. ledger 표의 칸은 SQL 글이라 type이 없어 선언이 먼저고, test는 core의 모든 schema step을 적용해야 해 check가 아니라 test다. (agent)
- 신호는 `ObjectRemoved` 하나이고 `SessionEnded`는 runtime event로 남긴다. 이유: 듣는 쪽이 같은 꼴로 받고, session이 멈춘 것(끝남, 보관)과 지워진 것은 듣는 쪽이 하는 일이 다르다. 종류마다의 신호(`AppRemoved`, `WorkflowRemoved`)는 지웠다. (agent)
- commit 뒤 정리는 process 안에서 세 번 다시 하고, 기동 사이에 끊긴 것은 지운 일지로 다음 기동이 이어 한다. 버린 안: 기동 때 고아 찾기(ledger에 행이 없는 id 꼴 폴더·secret·설정 값을 지운다). review가 실제 기동으로 재현했다: 새 ledger나 복구한 ledger로 뜨면 모든 앱 폴더(앱 source 포함), tool 결과, harness 계정 폴더, provider secret, 앱 설정을 지우고, 기동 직후 시작한 sign-in의 폴더와 token도 지울 수 있었다. 일지는 "지운 일이 있었다"는 사실만 믿는다(이슈 `orphan-sweep-deleted-by-absence`). (agent, review 뒤 2026-11-30)
- agent 정의 file은 tx 안이 아니라 commit 뒤에 지운다. 이유: tx 안에서 지우면 tx가 되돌아가도 file이 돌아오지 않는다. grant가 있는 앱의 지우기가 늘 abort될 때 그 앱의 agent 정의와 memory를 지우기 시도마다 잃었다(이슈 `app-delete-fails-with-grants`). 정리가 세 번 실패하면 정의 file이 남아 그 agent가 목록에 다시 서지만 일지가 다음 기동에 다시 지운다. (agent)
- process 안의 표는 kind에 딸린 owned 표로 만들고 손으로 구독하지 않는다. 이유: 지운 앱의 key를 쥔 표가 여럿이었고 socket 자리는 64개에서 끝났다(이슈 `app-socket-slot-never-released`). (agent)
- 보관은 다른 kind의 기록이 앱·project를 따라 쉬는 곳만 선언의 정책으로 옮기고, 앱 module이 자기 입력을 거절하는 곳은 그 kind의 규칙으로 둔다. 이유: 거절은 그 command의 검사라 참조가 아니다. (agent, 2026-11-29)
- agent memory를 항목으로 나눠 ledger 표에 두고 가리키는 object를 칸으로 적는다. 이유: 자유 글 file이면 cascade가 줄을 정확히 찾을 수 없다. (사람, 2026-11-29: "md 말고 sqlite로, 우리 데이터 모델대로")
- workflow 정의의 id는 ledger에 두고 `workflow.yaml`에 쓰지 않는다. (사람, 2026-11-30. `architecture/workflow.md`)
- 내보낼 때 기대는 것 가운데 실을 수 있는 agent와 skill은 묻지 않고 같이 싣고 결과에 `added`로 보인다. 이유: 받는 쪽에서 빠진 agent를 하나씩 다시 보내게 하는 것보다 싣고 알리는 쪽이 사람의 걸음이 적다. (agent: lead, 2026-11-29)
- 내보낼 때 home 경로, OS 같은 환경 차이를 program이 기억해 바꿔 쓰지 않는다. 찾아서 표시하고 받는 쪽 agent에게 follow-up으로 넘긴다. 이유: 내보내는 것의 대부분이 자유 글과 code라 program이 정확히 바꿀 수 없고 틀리게 바꾸면 조용히 깨진다. (사람, 2026-11-29. roadmap 정한 것 7)
- 기대는 것이 받는 쪽에 없어도 막지 않고 알리고 보낸다. 받는 쪽에서 그 줄이 "대상 없음"으로 보이고 대상이 나중에 오면 이어진다. (사람이 추천을 받음, 2026-11-29. roadmap 정한 것 9)

## 열린 것

- skill은 kind로 선언하지 않았다(id가 없고 file을 사람과 agent가 직접 고친다). 배포 기록은 앱을 가리키는 참조로 다룬다.
- harness 폴더에 놓인 skill 사본(harness 등록의 `skills` 자리)은 배포 sync가 다시 맞추고 그래프의 참조가 아니다.
- artifact를 지우는 memory route는 폴더를 먼저 지우고 그래프를 부른다(annotation을 지운다). 그래프가 실패하면 폴더는 이미 없고 log만 남는다.
- harness 계정은 폴더를 ledger보다 먼저 지운다(지우다 멈춰도 새 session이 반쯤 지운 폴더로 뜨지 않게). 같은 폴더 지우기를 commit 뒤 정리로도 등록해 끊긴 것을 다시 한다.
- 빠진 선언 test의 목록에 "미확인"으로 둔 칸이 있다(session을 지워도 남는 기록 칸 여럿, `runs.job`, `app_remote_calls.caller_app`, `workflow_instances.flow_agent`). 지금은 남기고, 정책을 keep으로 선언할지 정하지 않았다.
- 세 번 다시 해도 실패한 정리는 다음 기동까지 기다린다. core를 오래 켜 두면 그동안 남는다.
