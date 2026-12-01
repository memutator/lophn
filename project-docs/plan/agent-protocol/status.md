# 상태

lead만 고친다. `tools/status.py agent-protocol build`가 `tasks/*.md`에서 id, 단위, wave, 선행을 다시 읽어 표를 만들고, 상태, branch, commit, 기록 칸은 그대로 둔다.

| id | 단위 | wave | 선행 | 상태 | branch | commit | 기록 |
|---|---|---|---|---|---|---|---|
| `ap-ask-memory` | ap | 1 | 없음 | merged | ap/ap-ask-memory | 6dc75f86b |  |
| `ap-contacts` | ap | 1 | 없음 | merged | ap/ap-contacts | b9487c209 |  |
| `ap-harness-skills` | ap | 1 | 없음 | merged | ap/ap-harness-skills | ad5f73c5d |  |
| `ap-workflow-calls` | ap | 1 | 없음 | merged | ap/ap-workflow-calls | 360994d45 |  |
| `ap-skill-deploy` | ap | 2 | ap-harness-skills, ap-contacts | merged | ap/ap-skill-deploy | 2e9de94ba |  |
| `ap-skill-split` | ap | 3 | ap-workflow-calls, ap-ask-memory, ap-skill-deploy | merged | ap/ap-skill-split | 98d14d617 |  |
| `sid-store` | sid | 4 | 없음 | merged | sid/sid-store | a8af924ff |  |
| `sid-runtime` | sid | 5 | sid-store | merged | sid/sid-runtime | 6dc68e1ba |  |
| `sid-address` | sid | 6 | sid-runtime | merged | sid/sid-address | 69c892f48 |  |
| `sid-identity` | sid | 7 | sid-address | merged | sid/sid-identity | ecae2f4aa |  |
