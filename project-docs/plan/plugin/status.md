# 상태

lead만 고친다. `tools/status.py plugin build`가 `tasks/*.md`에서 id, 단위, wave, 선행을 다시 읽어 표를 만들고, 상태, branch, commit, 기록 칸은 그대로 둔다.

| id | 단위 | wave | 선행 | 상태 | branch | commit | 기록 |
|---|---|---|---|---|---|---|---|
| `plugin-contract` | plugin | 1 | 없음 | merged | plugin/plugin-contract | 0640f7810 |  |
| `plugin-body` | plugin | 2 | plugin-contract | merged | plugin/plugin-body | 97b9cb160 |  |
| `plugin-registry` | plugin | 2 | plugin-contract | merged | plugin/plugin-registry | 3e8dc6350 |  |
| `plugin-settings-list` | plugin | 2 | plugin-contract | merged | plugin/plugin-settings-list | d966c7a57 |  |
| `plugin-events` | plugin | 3 | plugin-body | merged | plugin/plugin-events | d42759512 |  |
| `plugin-hook-points` | plugin-hook | 3 | plugin-body | merged | plugin-hook/plugin-hook-points | 4892a9474 |  |
| `plugin-places-files` | plugin-places | 3 | plugin-registry | merged | plugin-places/plugin-places-files | f0b89cee3 |  |
| `plugin-places-panels` | plugin-places | 3 | plugin-registry, plugin-body | merged | plugin-places/plugin-places-panels | 4bf517c98 |  |
| `plugin-places-session-row` | plugin-places | 3 | plugin-places-sidebar-view, plugin-places-panels | merged | plugin-places/plugin-places-session-row | 84eda0774 |  |
| `plugin-places-sidebar-view` | plugin-places | 3 | plugin-registry | merged | plugin-places/plugin-places-sidebar-view | a2bfc8cde |  |
| `plugin-conversation-frame` | plugin-conversation | 4 | plugin-registry, plugin-places-session-row | merged | plugin-conversation/plugin-conversation-frame | 2366a6b15 |  |
| `plugin-conversation-rows` | plugin-conversation | 4 | plugin-registry, plugin-conversation-frame | merged | plugin-conversation/plugin-conversation-rows | fef3d2a06 |  |
| `plugin-harness-registry` | plugin-harness | 4 | plugin-contract | merged | plugin-harness/plugin-harness-registry | 545a256be |  |
| `plugin-harness-registry-messages` | plugin-harness | 4 | plugin-harness-registry | merged | plugin-harness/plugin-harness-registry-messages | 4701d19e5 |  |
| `plugin-harness-registry-screens` | plugin-harness | 4 | plugin-harness-registry | merged | plugin-harness/plugin-harness-registry-screens | 8980ef49a |  |
| `plugin-authoring` | plugin | 5 | plugin-harness-load | merged | plugin/plugin-authoring | 27ff1e255 |  |
| `plugin-harness-load` | plugin-harness | 5 | plugin-harness-registry, plugin-harness-registry-messages, plugin-body | merged | plugin-harness/plugin-harness-load | 42e5639a7 |  |
