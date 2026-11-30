# Windows에서 coding agent 채팅과 TUI 전환

2026-11-30 로드맵. 구현 계획은 아직 열지 않았다. Windows에서 Claude Code, Codex, OpenCode, omp, Antigravity와 GUI를 제공하는 외부 플러그인을 다룬다. Linux와 macOS에서도 같은 실행 경계를 쓴다. [기존 harness GUI 설계](../../architecture/harness-gui.md) · [플러그인 계약](../../architecture/plugin.md#harness-붙이기)

## 왜

사용자는 Windows에서도 설치하고 로그인한 CLI를 lophn 채팅으로 열고, 같은 탭에서 그 CLI의 TUI로 돌아가고 싶다. 새 채팅을 여는 일과 실행 중인 TUI를 넘겨받는 일에는 서로 다른 실패 원인이 있다.

- **프로세스 시작**. 내장 adapter와 플러그인 backend가 각각 CLI를 spawn한다. npm 설치의 `codex.cmd`는 PowerShell에서 실행되지만, 이 PC에서 adapter와 같은 bare spawn은 `ENOENT`, `.cmd` 직접 spawn은 `EINVAL`이었다. 다른 harness도 launcher 형태에 따라 같은 문제를 만날 수 있다. [내장 spawner](../../../packages/core/terminal-agents/spawner.ts#L57) · [플러그인 spawner](../../../packages/core/plugins/harness/spawn.ts#L9)
- **TUI 전환**. Windows foreground 감지는 이미 있다. 전환 요청은 Windows 전체를 막고, PTY의 foreground signal은 Linux만 지원한다. adapter는 재개 명령을 문자열로 만들어 PTY에 치는데, OpenCode의 `$(cat …)`처럼 PowerShell에서 그대로 실행할 수 없는 문법이 들어 있다. [Windows 전환 이슈](../../issues/windows-hook-cmd-tui-toggle.yaml) · [TUI 전환](../../../packages/core/harness-gui/index.ts#L242) · [OpenCode 재개 명령](../../../packages/core/harness-gui/opencode.ts#L3386)
- **Codex 연결**. 모델 조회, background 실행, 채팅 탭이 Unix socket을 사용한다. 앞의 두 경로는 lophn만 연결하며, 탭은 TUI도 같은 app-server에 연결한다. Windows에서 Codex 바이너리를 직접 띄운 검증에서도 app-server가 임시 Unix socket 폴더를 거절했다. lophn이 소유하는 hook·browser bridge의 Windows named pipe는 앞선 platform IPC 작업에서 이미 다뤘다. [Codex adapter](../../../packages/core/harness-gui/codex.ts#L1002) · [platform IPC 로드맵](platform-ipc.md)

## 비교와 추천

- **Paseo**는 daemon과 플러그인 SDK가 Windows CLI 실행 규칙을 공유한다. 표준 ACP는 공통 helper에 붙이고 SDK나 자체 프로토콜이 있는 agent는 직접 adapter를 둔다. 세션별 실행 환경과 여러 종류의 CLI를 유지하는 lophn에 이 구조가 잘 맞는다. [Windows 실행 코드](https://github.com/getpaseo/paseo/blob/8f696db2f26a3382db7709e601d2fc07c83d6fa9/packages/plugin/src/server/process-internal/windows-command.ts#L4-L36) · [provider 플러그인](https://paseo.sh/docs/plugins/providers)
- **T3 Code**는 ACP Registry에서 agent를 설치할 수 있고, 일부 내장 provider는 바이너리와 로그인까지 관리한다. Codex app-server를 provider 인스턴스 안에서 여러 thread가 공유해 기동 비용을 나눈다. lophn에 같은 공유 범위를 도입하려면 탭별 계정·cwd·agent 자격의 일부를 thread 단위로 옮겨야 한다. 이 비용은 실제 기동 시간이나 메모리가 병목으로 확인될 때 다시 비교한다. [ACP Registry](https://github.com/pingdotgg/t3code/blob/main/docs/user/providers-acp.md) · [관리형 Antigravity](https://github.com/pingdotgg/t3code/blob/main/docs/user/providers-antigravity.md) · [Codex 공유 실행](https://github.com/pingdotgg/t3code/blob/b2e3df65165713c8fca2e86ce4845adc103030ff/apps/server/src/orchestration-v2/Adapters/CodexAdapterV2.ts#L1907-L1911) · [lophn 세션별 환경](../../../packages/core/terminal-agents/background.ts#L785)

추천은 **CLI 실행과 TUI 전환의 공통 경계를 고치고, 각 CLI의 공식 연결 방식과 세션 소유권을 유지하는 것**이다. 화면은 lophn ACP를 쓰고, 내장 harness와 플러그인은 같은 등록과 adapter 계약을 쓴다. 사용자가 이미 쓰는 설정·로그인·CLI 세션에 이어 붙는다.

## 단계

### 1. 공통 CLI 실행과 Windows 채팅 진입

- 내장 adapter와 플러그인 backend가 CLI 실행 파일 탐색과 인자 전달 규칙을 같이 쓴다. 기존 Windows 탐색과 `.cmd`·`.bat` 처리 코드를 재사용한다. 사용자 설정의 command, 로그인 환경, cwd, 계정 환경을 유지한다. CLI를 못 찾는 경우와 찾았지만 실행에 실패하는 경우를 구분해 보여 준다.
- Claude는 Agent SDK, omp는 `rpc-ui` stdio, Antigravity와 표준 ACP 플러그인은 ACP stdio, OpenCode는 HTTP·SSE를 사용한다. Claude GUI의 `!`는 Windows에서도 사용 중인 셸로 실행한다. OpenCode의 `--stdio`는 서버 시작 정보와 수명을 다루며 채팅 연결은 HTTP·SSE다.
- Codex 모델 목록과 탭 없는 실행은 stdio로 옮긴다. Windows의 새 Codex 채팅은 3단계에서 전환 방식과 함께 연결을 정한다.

### 2. 같은 탭에서 TUI 종료와 재개

- adapter는 재개할 실행 파일, 인자, 환경을 값으로 넘긴다. 이 변경은 내장 adapter와 플러그인 메시지 계약에 함께 적용한다. 활성 셸에 전달하는 방법은 터미널 호스트가 맡는다. OpenCode 서버 password와 Codex의 공유 연결에 필요한 토큰은 명령 인자나 화면에 보이는 입력에 싣지 않는다.
- Claude·omp·Antigravity와 `restart` 플러그인은 기존 프로세스 종료를 확인한 뒤 같은 CLI 세션을 다른 화면에서 연다. 같은 CLI 세션에 writer는 하나다. 종료가 확인되지 않으면 전환을 실패로 표시하고 둘째 프로세스를 열지 않는다. 전환으로 멈출 turn·background 작업을 알리고, 전송되지 않은 입력은 보존한다.
- OpenCode의 공유 서버를 유지하고, Windows에서도 인증을 전달한 TUI가 같은 세션에 붙게 한다. 이미 같은 서버에 붙은 탭의 뷰 전환과 독립 TUI를 처음 인계받는 경우를 검증한다. 독립 TUI 인계는 Codex와 OpenCode도 기존 프로세스 종료 확인이 필요하다.
- 지원 조건은 실제 전환에 필요한 동작으로 판정한다. ACP 플러그인이 지원하는 기능과 CLI 버전에 맞춰 채팅 열기, 세션 재개, TUI 전환을 표시한다.

### 3. Codex 공유 탭에서 Unix socket 걷어내기

**추천은 실행을 유지하는 전환을 보존하는 것**이다. 탭 전용 app-server에 채팅과 Codex TUI가 붙는 구조를 유지하고, 모든 OS에서 인증된 loopback WebSocket 하나를 쓰는 방향을 검증한다. 연결이 끊겨도 작업 상태와 승인 응답이 현재 클라이언트에서 어떻게 이어지는지 확인한다. OpenCode는 이미 제공하는 HTTP·SSE 경계를 쓴다. [Codex remote TUI와 인증](https://learn.chatgpt.com/docs/app-server#connect-the-cli-terminal-ui) · [OpenCode 서버](https://opencode.ai/docs/cli/web/#standalone)

유지보수 비용이 더 낮은 선택은 **Codex도 전부 stdio로 열고 전환할 때 같은 세션 ID로 재시작하는 것**이다. Windows·macOS·Linux에서 Claude 등과 같은 전환 모델을 쓰지만, 현재 Codex 탭에서 유지되던 turn과 background 작업은 중단될 수 있다. loopback 연결로 기존 전환을 재현할 수 없거나 지원하는 Codex 버전의 비용이 크면 이 사용자 경험 차이를 놓고 결정한다. OS마다 Unix socket과 TCP를 운영하는 비용도 이 판단에 포함한다.

## 끝남 기준

- 설치본 Windows에서 내장 다섯과 표준 ACP 플러그인 하나의 새 채팅이 열린다. PowerShell 설정과 `--gui` 경로를 포함해 `.exe`와 `.cmd` launcher, 공백·한글이 있는 경로, CLI 실행 실패를 확인한다. 사용 중인 계정과 cwd로 열리고 실패하면 원인을 볼 수 있다.
- `restart` 전환은 종료 확인 뒤 같은 세션에 이어지고, 종료 실패나 전환 취소 때 기존 세션과 보내지 않은 입력을 잃지 않는다. 공유 전환을 유지하는 harness는 같은 서버에서 작업과 권한 요청을 이어 간다. 독립 TUI를 처음 가져오는 동작은 별도로 확인한다.
- Windows의 팀원 탭과 탭 없는 harness 실행이 지정된 계정과 실행 환경을 쓰고, 탭·플러그인·core 종료 시 각자 시작한 프로세스를 정리한다. Linux와 macOS의 기존 전환도 확인한다.

현재 검증 범위는 Codex CLI 0.172.0의 Windows transport 초기화까지다. stdio `initialize`에 응답했고, 인증된 loopback WebSocket 클라이언트 두 개가 같은 서버에서 초기화됐으며 토큰 없는 연결은 `401`이었다. 실제 모델 호출, `codex --remote` 전환, 실행 중 turn·승인 유지, 나머지 harness의 Windows 채팅은 이번 조사에서 검증하지 않았다. Codex 문서는 TCP WebSocket을 실험적 transport로 명시한다. [Codex transport 문서](https://learn.chatgpt.com/docs/app-server#protocol)
