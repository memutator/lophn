# 상태

lead만 고친다. `tools/status.py a2ui build`가 `tasks/*.md`에서 id, 단위, wave, 선행을 다시 읽어 표를 만들고, 상태, branch, commit, 기록 칸은 그대로 둔다.

| id | 단위 | wave | 선행 | 상태 | branch | commit | 기록 |
|---|---|---|---|---|---|---|---|
| `a2ui-contract` | a2ui | 1 | 없음 | merged | a2ui/a2ui-contract | c282b47e2 |  |
| `a2ui-core` | a2ui | 2 | a2ui-contract | merged | a2ui/a2ui-core | 278bb0764 |  |
| `a2ui-tools` | a2ui | 2 | a2ui-contract | merged | a2ui/a2ui-tools | a77109dd0 |  |
| `a2ui-phone-kit` | a2ui-phone | 2 | a2ui-contract | merged | a2ui-phone/a2ui-phone-kit | 2a03a430a |  |
| `a2ui-web-renderer` | a2ui-web | 2 | a2ui-contract | merged | a2ui-web/a2ui-web-renderer | a332821e0 |  |
| `a2ui-harness-blocks` | a2ui-harness | 3 | a2ui-core | merged | a2ui-harness/a2ui-harness-blocks | e7e756448 |  |
| `a2ui-phone-conversation` | a2ui-phone | 3 | a2ui-phone-kit, a2ui-core | merged | a2ui-phone/a2ui-phone-conversation | 3b353cc4c |  |
| `a2ui-web-conversation` | a2ui-web | 3 | a2ui-web-renderer, a2ui-core | merged | a2ui-web/a2ui-web-conversation | 02618aa99 |  |
| `a2ui-harness-widget` | a2ui-harness | 4 | a2ui-harness-blocks, a2ui-web-conversation, a2ui-phone-conversation | merged | a2ui-harness/a2ui-harness-widget | daed65689 |  |
