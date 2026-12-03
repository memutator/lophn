# 상태

lead만 고친다. `tools/status.py model-redesign build`가 `tasks/*.md`에서 id, 단위, wave, 선행을 다시 읽어 표를 만들고, 상태, branch, commit, 기록 칸은 그대로 둔다.

| id | 단위 | wave | 선행 | 상태 | branch | commit | 기록 |
|---|---|---|---|---|---|---|---|
| `mr-agent` | mr-agent | 1 | 없음 | merged | refactor/mr-agent | ecf35f660 | merged (106 tests + 527 wireframes pass) |
| `mr-inbox` | mr-inbox | 1 | 없음 | merged | refactor/mr-inbox | 584dc3407 | merged (49 test files pass) |
| `mr-layout` | mr-layout | 1 | 없음 | merged | refactor/mr-layout | e2d5fa51b | merged (432 shell tests pass) |
| `mr-machine` | mr-machine | 1 | 없음 | running | refactor/mr-machine | - | core·CLI·mobile·vault 완료, 데스크톱 Transfers UI 마무리 중 |
| `mr-workflow` | mr-workflow | 1 | 없음 | merged | refactor/mr-workflow | e3deab281 | merged (63 tests pass) |
