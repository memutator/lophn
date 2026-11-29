# 상태

lead만 고친다. `tools/status.py lophn-events build`가 `tasks/*.md`에서 id, 단위, wave, 선행을 다시 읽어 표를 만들고, 상태, branch, commit, 기록 칸은 그대로 둔다.

| id | 단위 | wave | 선행 | 상태 | branch | commit | 기록 |
|---|---|---|---|---|---|---|---|
| `lophn-events-names` | lophn-events | 1 | 없음 | merged | lophn-events/lophn-events-names | bc5c96b7a | main f81b3c2c6 |
| `lophn-events-apps` | lophn-events | 2 | lophn-events-names | running | lophn-events/lophn-events-apps |  |  |
| `lophn-events-conversation` | lophn-events | 2 | lophn-events-names | review | lophn-events/lophn-events-conversation | b90d87db7 |  |
| `lophn-events-listeners` | lophn-events | 2 | lophn-events-names | running | lophn-events/lophn-events-listeners |  |  |
| `lophn-events-outside` | lophn-events | 2 | lophn-events-names | todo |  |  |  |
| `lophn-events-window` | lophn-events | 2 | lophn-events-names | running | lophn-events/lophn-events-window |  |  |
| `lophn-events-work` | lophn-events | 2 | lophn-events-names | merged | lophn-events/lophn-events-work | ad7ce46db | land 뒤 merge |
| `lophn-events-guide` | lophn-events | 3 | lophn-events-conversation, lophn-events-apps, lophn-events-work, lophn-events-window, lophn-events-outside, lophn-events-listeners | todo |  |  |  |
