# 상태

lead만 고친다. `tools/status.py app-declaration build`가 `tasks/*.md`에서 id, 단위, wave, 선행을 다시 읽어 표를 만들고, 상태, branch, commit, 기록 칸은 그대로 둔다.

| id | 단위 | wave | 선행 | 상태 | branch | commit | 기록 |
|---|---|---|---|---|---|---|---|
| `app-declaration-shape` | app-declaration | 1 | 없음 | merged | app-declaration/app-declaration-shape | 8136c203c |  |
| `app-declaration-screen` | app-declaration | 2 | app-declaration-shape | merged | app-declaration/app-declaration-screen | d4f25c5a1 |  |
| `app-declaration-components` | app-declaration | 3 | app-declaration-shape, app-declaration-screen | merged | app-declaration/app-declaration-components | 7d3cde03a |  |
| `app-declaration-places` | app-declaration | 3 | app-declaration-shape, app-declaration-screen | merged | app-declaration/app-declaration-places | e7999dc60 |  |
| `app-declaration-release` | app-declaration | 4 | app-declaration-places, app-declaration-components | merged | app-declaration/app-declaration-release | 7e00c1278 |  |
