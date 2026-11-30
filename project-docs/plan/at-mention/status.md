# 상태

lead만 고친다. `tools/status.py at-mention build`가 `tasks/*.md`에서 id, 단위, wave, 선행을 다시 읽어 표를 만들고, 상태, branch, commit, 기록 칸은 그대로 둔다.

| id | 단위 | wave | 선행 | 상태 | branch | commit | 기록 |
|---|---|---|---|---|---|---|---|
| `mention-contract` | mention | 1 | 없음 | merged | mention/mention-contract | 87b008cea |  |
| `mention-adapters` | mention | 2 | mention-contract | merged | mention/mention-adapters | ea725df35 |  |
| `mention-bubbles` | mention | 2 | mention-contract | merged | mention/mention-bubbles | f6db26d9a |  |
| `mention-composer` | mention | 2 | mention-contract | merged | mention/mention-composer | 15e7b513d |  |
| `mention-file-search` | mention | 2 | mention-contract | merged | mention/mention-file-search | 32fb2b089 |  |
| `mention-cli-items` | mention | 3 | mention-adapters, mention-file-search | merged | mention/mention-cli-items | b98110a56 |  |
| `mention-plugin-source` | mention | 3 | mention-composer, mention-bubbles, mention-file-search | merged | mention/mention-plugin-source | 6b5a46e71 |  |
