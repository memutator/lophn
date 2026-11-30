# 상태

lead만 고친다. `tools/status.py at-mention build`가 `tasks/*.md`에서 id, 단위, wave, 선행을 다시 읽어 표를 만들고, 상태, branch, commit, 기록 칸은 그대로 둔다.

| id | 단위 | wave | 선행 | 상태 | branch | commit | 기록 |
|---|---|---|---|---|---|---|---|
| `mention-contract` | mention | 1 | 없음 | merged | mention/mention-contract | 87b008cea |  |
| `mention-adapters` | mention | 2 | mention-contract | todo |  |  |  |
| `mention-bubbles` | mention | 2 | mention-contract | todo |  |  |  |
| `mention-composer` | mention | 2 | mention-contract | todo |  |  |  |
| `mention-file-search` | mention | 2 | mention-contract | todo |  |  |  |
| `mention-cli-items` | mention | 3 | mention-adapters, mention-file-search | todo |  |  |  |
| `mention-plugin-source` | mention | 3 | mention-composer, mention-bubbles, mention-file-search | todo |  |  |  |
