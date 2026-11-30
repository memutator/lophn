# 상태

lead만 고친다. `tools/status.py object-graph build`가 `tasks/*.md`에서 id, 단위, wave, 선행을 다시 읽어 표를 만들고, 상태, branch, commit, 기록 칸은 그대로 둔다.

| id | 단위 | wave | 선행 | 상태 | branch | commit | 기록 |
|---|---|---|---|---|---|---|---|
| `object-graph-app-delete` | object-graph | 0 | object-graph-run | merged | object-graph/object-graph-app-delete | dba6bfcd9 |  |
| `object-graph-declare` | object-graph | 0 | 없음 | merged | object-graph/object-graph-declare | fb3c24b39 |  |
| `object-graph-run` | object-graph | 0 | object-graph-declare | merged | object-graph/object-graph-run | ea67c5442 |  |
| `agent-memory-entries` | agent-memory | 1 | 없음 | merged | agent-memory/agent-memory-entries | aae1917d6 | SDK 판은 land rebase에서 1.24.0으로 |
| `object-graph-process-state` | object-graph | 1 | 없음 | merged | object-graph/object-graph-process-state | d2172f0d7 |  |
| `object-kinds-accounts` | object-kinds | 1 | 없음 | merged | object-kinds/object-kinds-accounts | ee4be0c0f | merge 때 module-catalog harness-accounts note 고침 |
| `object-kinds-agent` | object-kinds | 1 | object-kinds-session, object-kinds-job-artifact, agent-memory-entries | merged | object-kinds/object-kinds-agent | 098ad794a |  |
| `object-kinds-job-artifact` | object-kinds | 1 | 없음 | merged | object-kinds/object-kinds-job-artifact | 780f68ff2 | wave 0 land 뒤 merge |
| `object-kinds-session` | object-kinds | 1 | 없음 | merged | object-kinds/object-kinds-session | 83729dec5 | smoke 미완(kit-input/data/overlay), merge 때 확인 |
| `object-kinds-workflow` | object-kinds | 1 | object-kinds-agent | merged | object-kinds/object-kinds-workflow | d045a7c3a |  |
| `agent-memory-screen` | agent-memory | 2 | agent-memory-entries | merged | agent-memory/agent-memory-screen | 10ce37dae |  |
| `object-graph-archive` | object-graph | 2 | 없음 | merged | object-graph/object-graph-archive | c4340b4fd |  |
| `object-export-closure` | object-export | 3 | object-graph-holes | merged | object-export/object-export-closure | fce79243b |  |
| `object-export-copies` | object-export | 3 | object-accounts-impact, object-graph-holes | merged | object-export/object-export-copies | 583a445a2 |  |
| `object-graph-holes` | object-graph | 3 | 없음 | merged | object-graph/object-graph-holes | 9e0491317 |  |
| `object-accounts-impact` | object-kinds | 3 | object-kinds-accounts, object-kinds-workflow, agent-memory-screen | merged | object-kinds/object-accounts-impact | 735b42206 |  |
