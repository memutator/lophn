# harness GUI 실행 경계: 세 OS에서 채팅을 열고 같은 탭에서 TUI와 오간다

상태: 1~3단계 구현. Windows 설치본과 macOS 실기 확인이 남았다. Codex 전환 방식은 2026-12-01 사람이 정했다.
대상: 내장 다섯(Claude Code, Codex, OpenCode, omp, Antigravity)과 GUI를 선언한 plugin harness. Windows에서 막힌 것이 출발점이지만, 고치는 곳은 세 OS가 같이 쓰는 실행 경계다.
배경 문서: [harness-gui.md](../../architecture/harness-gui.md)(지키는 것 5·6·9·10·14, toggle) · [platform.md](../../architecture/platform.md)(child tree 끄기) · [plugin.md](../../architecture/plugin.md#harness-붙이기)

## 왜

사람은 Windows에서도 설치하고 로그인한 CLI를 lophn 채팅으로 열고, 같은 탭에서 그 CLI의 TUI로 돌아가고 싶어 한다. 막히는 곳은 세 군데다.

- **CLI를 띄우지 못한다.** 내장 adapter와 plugin backend가 각자 CLI를 spawn한다. npm으로 설치한 `codex.cmd`는 PowerShell에서는 실행되지만, 이 PC에서 adapter처럼 bare spawn하면 `ENOENT`, `.cmd`를 직접 spawn하면 `EINVAL`이었다. 다른 harness도 launcher 형태에 따라 같은 문제를 만날 수 있다. [내장 spawner](../../../packages/core/terminal-agents/spawner.ts#L57) · [plugin spawner](../../../packages/core/plugins/harness/spawn.ts#L9)
- **TUI로 전환하지 못한다.** Windows foreground 감지(shell pid 아래 process tree)는 이미 있다. 하지만 PTY host의 `signal`은 Linux만 되고, 그래서 전환 요청이 Windows 전체에서 `unsupported_os`로 막힌다. [이슈](../../issues/windows-hook-cmd-tui-toggle.yaml) · [TUI 전환](../../../packages/core/harness-gui/index.ts#L242)
- **Codex 연결이 Unix socket에 묶여 있다.** 모델 조회, 탭 없는 실행, 채팅 탭이 모두 `codex app-server --listen unix://…`를 쓴다. 앞의 둘은 lophn만 붙고, 탭은 TUI도 같은 app-server에 붙는다(`--remote`). Windows에서 Codex 바이너리를 직접 띄운 검증에서는 app-server가 임시 socket 폴더를 거절했다. 폴더 권한 검사 때문인지 Unix socket 자체 때문인지는 확인하지 않았다. [Codex adapter](../../../packages/core/harness-gui/codex.ts#L1002)

세 문제 가운데 둘의 뿌리는 Windows가 아니라 **TUI 전환 방식**에 있다. 지금 core는 GUI→TUI 전환 때 PTY에 셸 명령 문자열을 쳐 넣고, TUI→GUI 전환 때는 foreground에 signal을 보낸 뒤 foreground가 바뀌는 것을 본다(`harness-gui.md` 지키는 것 5). 이 방식에서 다음 문제가 나온다.

1. **명령 문자열이 셸 문법에 묶인다.** OpenCode는 `OPENCODE_PASSWORD="$(cat '…')" opencode …`를, Codex는 `--cd "$PWD"`를 친다. 둘 다 bash 문법이다([OpenCode](../../../packages/core/harness-gui/opencode.ts#L3386)). fish에서 GUI `!`가 이미 실패한다는 것도 같은 문제다(`harness-gui.md` 팀원 절). 셸이 하나 늘 때마다 adapter마다 분기가 는다. plugin 계약의 `tui_command`도 문자열이다.
2. **비밀값을 안전하게 넘기기 어렵다.** PowerShell에서 `$env:X=…; cmd`로 넘기면 그 셸 env에 남아, 뒤에 치는 명령마다 OpenCode password가 따라간다.
3. **"끝났다"는 판단이 틀릴 수 있다.** signal은 Linux에서만 보낼 수 있다. plugin spawner는 Windows에서 `child.kill()`만 한다([spawn.ts](../../../packages/core/plugins/harness/spawn.ts#L53)). 그래서 `.cmd` launcher로 띄운 CLI는 `cmd.exe`만 죽고 진짜 CLI(node)는 살아 있을 수 있다. 이것을 "끝났다"로 읽고 TUI를 띄우면 한 CLI session을 두 process가 쓰게 된다(지키는 것 6 위반).

## 다른 제품은

- **Paseo**: daemon과 plugin SDK가 Windows CLI 실행 규칙을 같이 쓴다. 표준 ACP agent는 공통 helper에 붙이고, SDK나 자체 protocol이 있는 agent는 직접 adapter를 둔다. lophn의 "core spawner + plugin backend" 모양과 맞는다. [Windows 실행 코드](https://github.com/getpaseo/paseo/blob/8f696db2f26a3382db7709e601d2fc07c83d6fa9/packages/plugin/src/server/process-internal/windows-command.ts#L4-L36) · [provider plugin](https://paseo.sh/docs/plugins/providers)
- **T3 Code**: provider instance 하나 안에서 여러 thread가 Codex app-server 하나를 같이 쓴다. lophn은 탭마다 계정·cwd·agent 자격이 달라 같은 모양을 쓸 수 없다. 기동 비용이 실제 병목으로 확인되기 전에는 따르지 않는다. [Codex 공유 실행](https://github.com/pingdotgg/t3code/blob/b2e3df65165713c8fca2e86ce4845adc103030ff/apps/server/src/orchestration-v2/Adapters/CodexAdapterV2.ts#L1907-L1911)

## 정한 것 (agent)

1. **셸에는 lophn 함수 한 줄만 친다.** GUI→TUI 전환 때 core가 치는 글은 시작 층 함수 호출 한 줄(예: `__lophn_tui <일회용 id>`)뿐이다.
   - 그 함수는 `lophn hook`으로 탭의 hook socket(Windows는 named pipe, 이미 있음)에서 실행 파일·인자·env를 값으로 받는다. 그리고 CLI를 자기 자식으로 띄워 터미널 입출력을 넘긴다.
   - 함수는 `--gui` 함수가 이미 있는 셸(bash·zsh·fish·PowerShell 7·5.1, 지키는 것 10)에 같이 둔다.
   - 얻는 것: 셸 문법 분기가 없어진다. 비밀값이 화면·history·셸 env·명령 인자 어디에도 남지 않는다. 사람이 셸에서 export한 env는 그대로 이어받는다. TUI를 끝내면 그 셸 prompt로 돌아온다. launcher가 CLI 자식을 관리하고 시작·종료를 core에 알린다.
   - 잃는 것: history의 앞 공백 제외 옵션이 꺼져 있으면 실제 CLI 명령 대신 짧은 lophn 줄이 남는다.
   - 근거: 문자열을 셸 문법별로 만드는 길은 셸이 늘 때마다 모든 adapter와 plugin에 분기가 생긴다. PTY에 직접 띄우는 길은 사람이 셸에서 바꾼 env를 잃고, TUI가 끝난 뒤 셸로 돌아오지 못한다.
2. **adapter와 plugin 계약은 TUI 명령을 값으로 낸다.** 내장 adapter의 `tuiCommand`와 plugin 계약의 `tui_command`를 문자열에서 `{command, args, env}` 또는 "지금 열 수 없는 이유"로 바꾼다. 이유가 오면 core는 전환을 막고 그 이유를 보인다(예: Codex 대화가 아직 없으면 resume할 수 없다. 지금은 터미널에 `printf`로 이유를 찍는다, 이슈 `codex-tui-command-publish-recursion`). `tuiCommand`는 값만 돌려주고 publish·commit하지 않는다. shared run은 publish마다 이 값을 읽기 때문이다. env에 든 비밀값(OpenCode password, Codex 연결 token)은 launcher에게만 가고 PTY에 치는 글에는 실리지 않는다. 이것은 plugin 계약의 모양을 바꾸므로 AGENTS.md와 `sdk-note` skill대로 `PLUGIN_CONTRACT_VERSION`, `contract.lock.json`, `plugin-<x.y.z>.md` 메모를 같은 변경에서 고친다.
3. **launcher가 시작한 TUI는 hook socket으로 종료한다.**
   - core가 열린 연결로 종료를 요청한다. launcher는 POSIX에서 자식 tree에 SIGTERM을 보내고 유예 뒤 남은 process를 끈다. Windows에서는 tree를 종료한다. 새 process는 launcher가 종료를 확인한 뒤에만 시작한다. shared에서는 이 요청이 TUI client에만 닿는다.
   - 사람이 직접 친 TUI를 처음 넘길 때는 adapter의 종료 입력을 쓰고 foreground에서 떠나기를 기다린다. 셸 prompt에 뒤늦게 닿아도 셸을 종료하지 않는 키를 쓰고 실제 CLI의 빈 입력, 초안, 진행 중 turn에서 확인한다.
   - PTY foreground가 셸로 돌아오면 TUI 표시를 내린다. Ctrl+Z로 멈춘 launcher의 자식은 기존 launch에 묶여 있어 중복 실행되지 않는다. 종료 요청을 읽을 수 있도록 필요하면 `fg`로 다시 올린다.
   - 앞 process의 종료를 확인하지 못하면 전환 실패로 알린다. 이 경계로 `windows-hook-cmd-tui-toggle`을 닫는다.

4. **CLI 실행 규칙은 한 곳에 두고 plugin도 같은 코드를 쓴다.**
   - 실행 파일 찾기(PATHEXT), npm `.cmd` shim 풀기, 인자 전달, process tree째 끄기를 core의 순수 규칙 하나에 둔다(`platform.md` 목표).
   - shim은 `cmd.exe`를 거치지 않고, shim이 가리키는 실제 실행 파일(node script)을 찾아 직접 띄운다. `cmd.exe` 인자 quoting 문제와 "launcher만 죽는" 문제가 같이 없어진다.
   - plugin backend는 이 규칙을 SDK로 받아 쓴다(Paseo와 같은 모양).
   - CLI를 못 찾은 경우와 찾았지만 실행에 실패한 경우를 나눠 보인다.
   - 사람이 설정한 command, login env, cwd, 계정 env는 그대로 둔다(지키는 것 9).
5. **Codex의 모델 목록과 탭 없는 실행은 stdio로 연다.** 둘 다 lophn만 붙는 연결이라 server와 socket이 필요 없다.
6. **사람이 직접 친 `claude`·`codex` 같은 CLI는 launcher로 감싸지 않는다.** 감싸면 모든 TUI를 lophn이 쥐게 되지만, lophn이 고장 나면 사람의 CLI도 같이 안 뜬다. "사람의 CLI는 그대로 둔다"(`harness-gui.md` 비목표)를 지킨다. 직접 친 TUI를 처음 GUI로 넘길 때 한 번 restart하는 지금 동작을 유지한다.

## 정한 것 (사람)

1. **Codex 탭은 turn이 도는 중에 GUI↔TUI를 오가도 작업이 이어지는 경험을 지킨다.** (사람, 2026-12-01: "추천대로")
   - 탭 전용 app-server에 GUI와 Codex TUI가 같이 붙는 shared를 유지한다. 바꾸는 것은 listen 주소뿐이다. 지금도 unix socket 위 WebSocket이라, 세 OS 모두 인증 token을 붙인 loopback WebSocket 하나로 옮긴다.
   - 안고 가는 위험: Codex 문서가 TCP WebSocket을 실험적 transport로 적어 두어서 Codex 판이 오를 때 깨질 수 있다.
   - 버린 길: Codex도 stdio로 열고 전환 때 재시작하기. 전환 때 도는 turn과 background 작업이 끊겨 Linux·macOS에서도 지금보다 나빠진다.
   - 3단계 검증(loopback 전환 재현, 도는 turn·승인 유지, token을 env로 넘기기)이 실패하면 이 결정을 사람에게 다시 묻는다.

## 단계

### 1. launcher와 종료 확인 (정한 것 1·2·3)

- 시작 층 함수, `lophn hook`의 TUI 모드, 값으로 된 TUI 명령, 내장 adapter와 plugin 계약을 같이 바꾼다.
- launcher가 연 TUI에는 hook socket으로 종료를 요청한다. 직접 연 TUI는 adapter 입력으로 종료를 요청한다. Windows 전환 차단을 푼다.
- restart harness(Claude, omp, Antigravity, `restart` plugin)는 세 OS에서 같은 길로 전환한다. Windows의 OpenCode는 password를 env로 받은 TUI가 공유 server에 붙는다.
- 여기서 셸의 시작 층이 받은 일회용 ID로 실행한다. 키 입력이 남아 뒤늦게 셸을 닫는 경우를 막는다.

### 2. 실행 규칙 하나 (정한 것 4·5)

- core spawner와 plugin SDK가 같은 실행 규칙을 쓴다.
- Windows `.cmd`·`.bat`과 공백·한글 경로를 다룬다.
- Codex 모델 목록과 탭 없는 실행을 stdio로 옮긴다.

### 3. Codex 탭 transport (정한 것 (사람) 1)

- 먼저 지원하는 Codex 판에서 확인한다. loopback WebSocket + token으로 `codex --remote` 전환이 재현되는가. 실행 중인 turn과 승인이 이어지는가. token을 명령 인자가 아니라 env로 넘길 수 있는가.
- 통과하면 세 OS 모두 그 주소로 옮긴다. 실패하면 사람에게 다시 묻는다.

## 어디서 개발하고 확인하나

Windows PC가 필요한 것은 마지막 실기 확인뿐이다. 정한 것 1·3으로 Windows에만 있는 코드가 실행 규칙(정한 것 4)과 PowerShell 시작 층 함수로 줄기 때문이다.

- **Linux에서 짜고 test한다**: launcher와 `lophn hook`의 TUI 모드, 값으로 된 TUI 명령과 plugin 계약, Claude·omp의 키 입력 끄기, Codex stdio와 loopback WebSocket. 이것들은 세 OS에서 같은 코드다. fish 전환도 여기서 확인한다.
- **Linux에서 win32 규칙을 test한다**: PATHEXT 찾기, npm `.cmd` shim 풀기, 인자 quoting, tree 끄기 명령은 platform과 file system을 인자로 받는 순수 규칙이라(`platform.md`) win32를 넣어 test한다. shim test 입력은 실제 npm이 만든 `.cmd` file을 녹화해 쓴다.
- **Windows CI**: `os.yml`의 windows runner가 `check:full`과 core 기동을 돈다. 경로와 `.cmd` 실행 회귀를 잡는다. push(`ci/**`)와 실행은 사람에게 묻는다. runner에는 로그인한 CLI와 대화형 TUI가 없어 전환 자체는 확인하지 못한다.
- **Windows 실기(사람의 PC, 끝에 한 번)**: ConPTY에서 키 입력이 TUI에 닿는지, PowerShell 7·5.1 함수, npm으로 설치한 실제 CLI, Codex `--remote` 전환, 설치본 경로. `platform-ipc`처럼 루트 `WINDOWS-CHECKLIST.md`에 항목을 더해 확인한다. 미확인을 통과로 쓰지 않는다.

## 끝남

- 설치본 Windows에서 내장 다섯과 표준 ACP plugin 하나의 새 채팅이 열린다. `.exe`와 `.cmd` launcher, PowerShell 7·5.1의 `--gui`, 공백·한글이 든 경로를 확인한다. 사용 중인 계정과 cwd로 열린다. CLI를 못 찾은 것과 실행에 실패한 것이 구분되어 보인다.
- 세 OS에서 GUI↔TUI 전환이 같은 session으로 이어진다. 비밀값은 PTY에 친 글, 셸 env, process 목록 어디에도 없다. 끄기에 실패하거나 전환을 취소해도 기존 session과 보내지 않은 입력을 잃지 않고, TUI를 둘 띄우지 않는다. fish에서도 전환이 된다.
- shared harness는 전환 중에도 같은 server에서 작업과 승인 요청을 이어 간다. 사람이 직접 친 TUI를 처음 넘기는 동작은 따로 확인한다.
- Windows의 팀원 탭과 탭 없는 harness 실행이 지정된 계정과 실행 환경을 쓴다. 탭·plugin·core가 끝나면 각자 띄운 process tree를 정리한다.
- 이슈 `windows-hook-cmd-tui-toggle`을 닫고, `harness-gui.md`(지키는 것 5, Windows toggle 없음 줄, toggle 표의 끄는 길)와 `plugin.md`를 고친다.

## 구현 확인

- Linux의 Codex 0.172.0에서 실제 app-server·TUI와 로컬 가짜 provider로 확인했다. 무작위 loopback port로 열렸고 token이 없거나 틀리면 거절했다. `--remote-auth-token-env`로 같은 turn을 이어 받아 전환 전후에 들어온 승인 요청을 보았고, 원래 GUI connection에서 승인을 거절하면 TUI에도 turn 종료가 보였다. TUI가 끝난 뒤 GUI connection은 남았다.
- Linux bash PTY에서 hook socket으로 시작한 가짜 TUI가 terminal I/O와 셸 env를 이어받고, 종료한 뒤 셸로 돌아오는 것을 확인했다. 탭 key·generation·일회용 ID 검사와 npm shim·PATHEXT 규칙은 unit test로 확인했다.
- Windows 설치본, ConPTY, PowerShell 7·5.1, 실제 계정으로 여는 내장 harness 및 표준 ACP plugin 확인은 [Windows checklist](../../../WINDOWS-CHECKLIST.md)에 남겼다. macOS와 fish 실기는 미확인이다.

### 직접 실행한 TUI의 종료 입력 확인

Linux PTY에서 CLI를 직접 띄운 뒤 확인했다. 진행 중 turn은 로컬 가짜 provider로 만들었다.

| CLI | 종료 입력 | 빈 입력 | 미전송 초안 | 진행 중 turn |
|---|---|---|---|---|
| Claude Code 2.1.332 | Ctrl+C 최대 세 번 | 종료 | 초안을 지우고 종료. 전송 없음 | turn 중단 뒤 종료 |
| omp 18.8.7 | Ctrl+C 최대 세 번 | 종료 | 초안을 지우고 종료. 전송 없음 | turn 중단 뒤 종료 |
| OpenCode 2.1.4 | Ctrl+X, q | 종료 | 초안이 남고 TUI가 열린 채 전환 실패 | turn 중단 뒤 종료 |
| Codex 0.172.0 | Ctrl+C 최대 세 번 | 종료 | 초안을 지우고 종료. 전송 없음 | turn 중단 뒤 종료 |

- launcher가 소유한 Codex shared TUI에 SIGTERM을 보냈을 때 app-server와 원래 GUI 연결은 살아 있었고 실행 중이던 같은 turn이 완료됐다. 승인이 대기 중일 때도 원래 GUI 연결에서 그 요청에 답할 수 있었다.
- Linux bash PTY에서 Ctrl+Z 뒤 foreground가 셸로 보이고 launcher 소유권이 남는 것을 확인했다. 종료 요청을 건 뒤 `fg`로 재개하면 CLI가 SIGTERM을 받고, 종료에 응답하지 않는 자식도 정리됐다. 셸 prompt와 history의 `ignorespace` 설정이 유지됐다.
- 새로 연 중첩 bash와 tmux에는 launcher 함수가 없어서 전환 요청이 5초 뒤 실패하고 기존 foreground가 유지됐다. nix develop과 poetry shell은 실기 미확인이다.
