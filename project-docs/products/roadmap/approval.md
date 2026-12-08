# approval: 남은 것

상태: 로드맵. 2026-10-20 사람이 approval을 다시 설계하라고 했고, 계획 `approval-simplify`가 그 대부분을 만들었다(change-log `project-docs/products/change-log/0.6/approval-assignment-and-shell-rules.yaml`). 지금 모양은 `project-docs/architecture/approval.md`다: 할당이 허락이고, 묻는 길은 기다리는 turn 하나이고, 실행 때 묻는 것은 shell 규칙의 `ask`뿐이며, turn mode(attended, unattended, skip)가 물을지를 정한다. 이 문서에는 아직 만들지 않은 것만 남긴다.
2026-10-28: 계획 `remove-role`이 role을 없앴다. agent는 lophn과 사람이 만든 agent이고 session이 workspace(home, project, app)를 갖는다(`products/AGENT.md`, changelog `0.9.0`). 아래에서 Project Manager는 그 project workspace의 session, App Engineer는 그 앱 workspace의 session, Operator는 사람이 만든 agent로 읽는다.
배경 문서: `project-docs/architecture/approval.md`, `project-docs/architecture/coding-agent.md`, `project-docs/products/roadmap/problem-ticket.md`, `project-docs/products/roadmap/headless-schedule.md`, `project-docs/products/roadmap/coordinator.md`.

## 남은 것

### reaction이 연 turn의 mode

- 지금은 attended다(`approval-simplify`). 사람이 없을 때 앱 문제로 열린 App Engineer가 shell `ask`에 걸리면 기다린다.
- 사람이 따로 더 고민하기로 했다(2026-10-20). 남은 reaction `ReleaseActivationFailed`를 `ae-builds`가 지웠다. 지금 session을 여는 reaction은 coding session 끝 알림 하나이고 그 흐름이 막혀 있어 이 항목은 열 일이 없다.

## 하지 않는 것

- **OS sandbox.** 조사한 다섯 harness 가운데 기본으로 켜는 것은 Codex뿐이다. shell 규칙은 실수를 줄일 뿐 경계가 아니다.
- **LLM 판정(guardian, smart).** 판정은 program이 결정적으로 하고, 결정은 사람과 할당이 한다.
- **timeout.** attended에서는 사람이 대기 목록에서 답하고, unattended에서는 묻지 않는다.
- **명령 parser(tree-sitter)와 위험 명령 regex 사전.** prefix 규칙과 짧은 기본 목록으로 시작했다.
- **CLI `--dangerously-skip-permissions`.** CLI가 여는 run은 처음부터 unattended라 묻지 않는다(`headless-run`).
- **unattended coding agent의 물음에 규칙으로 답하기.** 2026-10-20에 hook으로 받아 shell 규칙으로 답하기로 했으나 2026-12-07 사람이 접었다: 규칙을 harness 물음에 맞춰 키우는 것이 유지보수가 무겁다. 터미널 없는 harness는 처음부터 묻지 않게 띄운다(`architecture/approval.md` 결정, `architecture/harness-gui.md` "background 모드").
