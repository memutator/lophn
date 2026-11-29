# object-graph

- 목표: object 사이의 참조와 수명(보관, 지움, 이름 바꿈)을 선언으로 받아 정리, 미리 보기, 신호를 돌리는 module을 만들고, 지우는 command마다 손으로 적은 정리 목록을 그 선언으로 옮긴다. agent memory를 항목으로 나눠 ledger에 둔다.
- 재료: `project-docs/products/roadmap/object-graph.md`(정한 것 1~9, "지금 코드"의 앱 지우기 걸음 표), `project-docs/architecture/{app-call,workspace-session,workflow,job,agent-definition,layers}.md`, change-log `0.23/workspace-lifecycle-platform-update-cascade.yaml`, 이슈 `app-socket-slot-never-released`, `deleted-agent-leaves-open-sessions-broken`.
- 범위 밖: object를 한 저장소로 모으기, module을 건너는 DB foreign key, project 지우기, 새 내보내기 길(artifact 공유). plugin의 수명 선언은 계획 `app-declaration`과 `plugin`이 이 module 위에 적는다.
- 단위: `object-graph`(module과 선언), `object-kinds`(종류마다 옮기기), `agent-memory`, `object-export`.

## 정한 것

roadmap의 "정한 것"을 따른다. 이 계획에서 더 정한 것:

- 바닥(선언의 꼴, 실행, 앱 지우기 옮기기)은 서로 기대는 일이라 **한 줄**로 한다: worker 하나가 순서대로 하고 lead가 이어 붙인다. 그 뒤부터 병렬이다. (planner-persona "어떻게 할지 고르기")
- 옮기는 동안 무엇이 지워지고 남는지는 바꾸지 않는다. 구멍은 wave 3에서 정책(정한 것 8)으로 메운다.
- ledger 표와 설정의 참조는 선언이 먼저다. check는 선언 없이 id 꼴 이름을 가진 칸을 찾아 묻는다(roadmap 모양 2).

## 순서

| wave | task | 하는 일 |
|---|---|---|
| 0 (한 줄) | `object-graph-declare` | 선언의 꼴(종류, 참조와 정책, 정리 등록), module 자리와 port, object가 사라졌다는 신호 하나. 조사: 종류와 참조 표를 roadmap 조사에서 확정 |
| 0 (한 줄) | `object-graph-run` | 지우기와 보관의 실행(tx 안 처리, commit 뒤 정리, 다시 하기), 미리 보기 |
| 0 (한 줄) | `object-graph-app-delete` | 앱 지우기의 목록 넷과 `strip`, `AppRemoved`를 듣는 곳을 선언으로 옮긴다. 지키는 test: `delete_test.ts`, `apps-delete_test.ts` |
| 1 | `object-kinds-agent` | agent 정의 지우기. 중복 둘을 지운다. 이슈 `deleted-agent-leaves-open-sessions-broken` |
| 1 | `object-kinds-workflow` | workflow 정의에 id를 주고 이름 바꿈·지움을 옮긴다. `renameLedger`, `deleteLedger` |
| 1 | `object-kinds-session` | session 지움과 보관, `SessionEnded`를 듣는 곳 |
| 1 | `object-kinds-job-artifact` | job, artifact(와 annotation) |
| 1 | `object-kinds-accounts` | provider 계정과 harness 계정(0.23.204에서 손으로 짠 정리) |
| 1 | `object-graph-process-state` | object에 딸린 process 안의 표를 선언으로. socket 자리 이슈 |
| 1 | `agent-memory-entries` | memory 표와 항목, `agent.memory` tool, 싣는 글, rewind, 지금 file 옮기기 |
| 2 | `agent-memory-screen` | Agents 탭의 memory 칸을 항목 목록으로 |
| 2 | `object-graph-archive` | "보관되면 쉰다"를 읽는 열다섯 군데를 선언의 정책으로 |
| 3 | `object-graph-holes` | 정책이 비어 있던 줄 메우기(정한 것 8), 고아 찾기, 빠진 선언을 잡는 check |
| 3 | `object-export-closure` | 내보낼 때 같이 갈 것 계산, `settings export`가 기대는 것을 보임, 환경에 기대는 곳 표시와 follow-up |
| 3 | `object-accounts-impact` | 계정을 지우거나 이름을 바꾸기 전의 영향 보이기와 확인, workflow에 넘기는 follow-up, 계정이 사라진 background harness turn 멈춤 |
| 3 | `object-export-copies` | skill 배포 기록 네 자리를 "원본의 사본" 참조로 모은다. 받는 곳(harness의 계정 폴더마다) 선언 |

- wave 1은 wave 0이 plan branch에 합쳐진 뒤 연다. 선언을 모으는 등록 file은 lead가 합친다.
- wave 1 안의 차례: `object-kinds-session`, `object-kinds-job-artifact`, `agent-memory-entries`, `object-kinds-accounts`, `object-graph-process-state` 다섯이 같이 돌고, 그 뒤 `object-kinds-agent`, 그 뒤 `object-kinds-workflow`다(같은 file을 고친다).
- wave 3 안의 차례: `object-graph-holes`와 `object-accounts-impact`가 먼저이고, `object-export-closure`는 holes 뒤, `object-export-copies`는 둘 다의 뒤다(같은 file을 고친다).
- `agent-memory-entries`와 `agent-memory-screen` 사이에 main에 올리지 않는다(그사이 화면이 지운 file을 가리킨다).
- task merge의 검사(사람, 2026-11-30): 기계 memory가 모자라 check:full이 세 번 끊긴 뒤, task마다의 merge는 그 task가 바꾼 것만 보는 빠른 check(`npm run check --base <plan HEAD>`) 한 번과 core 기동, renderer build로 한다. check:full 전체는 land에서만 돈다. worker도 check:full 대신 빠른 check를 돌리고, 화면을 고친 task만 wireframes smoke를 따로 돈다.
- land는 둘이다(사람, 2026-11-29, planner가 전함): wave 2 뒤에 한 번(중간 land, `LOPHN_LAND_SKIP_E2E=1 land.sh object-graph`로 e2e 없이)과 계획 끝에 한 번(e2e까지). wave 0 뒤에는 올리지 않는다(`app-declaration`은 아직 열지 않았다). land를 기다리는 동안 다음 task worker는 띄우고 plan branch에 합치는 것만 land 뒤로 미룬다. 다른 계획의 land가 도는 동안은 worker를 셋까지 돌린다. rebase에서 `tests/e2e/oauth_test.ts`가 부딪히면 main의 것을 받는다.
- 뼈대를 쓰며 정한 것: `SessionEnded`는 이유 넷을 가진 runtime event로 남기고 "사라졌다"는 신호 하나는 지움에만 낸다. 끊긴 정리를 다시 하는 것은 process 안에서만 하고 기동 사이의 것은 고아 찾기가 걷는다. 고아 찾기는 기동 때 돈다(명령은 열지 않는다). workflow 정의에 id를 주는 migration은 이 계획에서 한다. 내보낼 때 기대는 것은 CLI와 workflow 내보내기 창에 보인다. wave 2와 3의 brief는 뼈대만 있고 그 wave를 열 때 살을 채운다.
- `object-kinds-accounts`와 `object-export-copies`는 0.23.204(multi-account)의 code를 본다.
- 살을 채우며 정한 것: 종류 선언에 `prepare`(참조보다 먼저 돈다. session이 turn을 끊는 자리)와 file 안의 참조 꼴을 둔다. file에 사는 종류(agent 정의, workflow, artifact)는 file을 읽는 길을 품은 factory로 선언한다. 미리 보기는 지움, 보관, 이름 바꿈 셋이다. workflow 이름을 바꾼 뒤 살아 있는 것(job 줄, desk, sidebar)은 id로 지금 이름을 읽고 기록(지난 instance, session origin)은 쓴 때의 이름을 보인다. job의 run은 job과 같이 지워지는 지금 동작을 둔다. memory 항목이 가리키는 object 하나에 정책 둘(그것만 가리키면 같이 지움, 다른 것도 가리키면 남김)을 참조 둘로 적는다. `object-kinds-workflow`는 쓰는 곳(CLI, 화면)까지 한 task다.
- wave 2·3의 살을 채우며 정한 것(lead, 2026-11-29): archive는 다른 kind의 기록이 앱·project를 따라 쉬는 곳(job, session·agent workspace 검사)만 선언의 정책으로 옮기고, 앱 module이 자기 입력을 거절하는 곳은 그 kind의 규칙으로 둔다. `agent.memory` 항목으로 옮긴 뒤 Home `memory.md`는 없다. skill 배포 기록 가운데 workspace `extensions.json`과 agent 정의의 것은 지금처럼 commit 뒤 정리로 거둔다(tx 안에서 file을 걸러 쓰면 지우기가 실패할 때 보관된 앱의 배포가 사라진다). 내보낼 때 이 컴퓨터에 있는 agent·skill 의존은 같이 싣고 결과에 보인다. 빠진 선언을 잡는 check는 core를 불러야 해 test로 둔다.
- wave 0의 세 task는 `assembly.ts`, `team-modules.ts`, 선언 등록 file(`object-declarations.ts`)을 직접 고친다(한 줄이라 겹치지 않는다). wave 1부터 그 file은 lead가 합친다.

## 다른 계획과

- `app-declaration`의 "앱이 가진 plugin은 앱의 상태를 따른다"는 wave 0 뒤에 선다.
- `lophn-events`도 `packages/protocol/events/`의 목록을 고친다. 그 목록 file은 두 lead가 등록만 더한다.
- 다른 계획과 같은 file을 고치는 곳(`status.py ready`가 도는 task와 겹치면 내지 않는다. land 때 rebase로 두 쪽을 다 남긴다):
  - `lophn-events`: `packages/core/jobs/{commands.ts,ports.ts}`, `packages/cli/commands/job.ts`, `wiring/{jobs,waits,folder,session-lifecycle}.ts`, `lophn-agent/session/lifecycle.ts`, `lophn-agent/providers/commands.ts`, `protocol/apps/apps.ts`, `protocol/lophn-agent/providers.ts`, `protocol/coding-agent/harness-accounts.ts`, `workspace-window.tsx`.
  - `plugin`: `workspace-window.tsx`, `shell/left-sidebar*.ts(x)`, `shell/main/workspace/kinds/`, `run-loop/prepare.ts`, `wiring/harness.ts`, `terminal-agents/{member,background,skill-sync}.ts`.
- `@lophn/agent`의 판을 세 task가 올린다(`a2ui-contract`, `agent-memory-entries`, `lophn-events-guide`. 지금 1.22.0). 먼저 main에 올라간 쪽이 1.23.0이고, 뒤에 올리는 쪽은 land 앞에 다음 판으로 고친다(메모 file 이름, pin, lock).

## 사람이 정할 것

없다.

## lead가 할 일

- wave 0을 worker 하나에게 맡기고 SendMessage로 잇는다. 끝나면 독립 review를 따로 띄운다.
- merge 때마다: `project-docs/flows/`, 선언 등록 file.
- 끝났을 때: `architecture/`에 object graph 문서를 새로 쓰고 `app-call.md`의 "보관한 앱과 지우기", `agent-definition.md`의 memory, `workflow.md`(workflow id)를 고친다. change-log 항목. 이슈 둘을 닫는다.
