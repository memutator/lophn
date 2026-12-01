// process 표지: 앱이 process 목록에서 대화나 탭의 process를 찾는 환경 변수다. 의존이 없어 terminal-host(PTY를 띄우는 process)도 쓴다.
// secret이 아니다. `LOPHN_SESSION_ID`는 `ses_…` process(agent의 shell, headless CLI)에만 있고 session 목록의 `session`과 같다.
// 터미널 탭의 shell과 그 아래 모든 process(TUI CLI, GUI가 띄운 CLI)는 탭 표지 `LOPHN_TERMINAL=<trm_…>`만 가진다. 목록 한 줄의
// `terminal.tab`과 같다. CLI는 이 값으로 lophn 터미널 탭 안인지 본다(명단을 바꾸는 명령을 거절한다). agent session 안인지는 이
// 값으로 보지 않는다(`LOPHN_AGENT_SHELL`이 그 표시다).
export const SESSION_ENV_NAME = "LOPHN_SESSION_ID";
export const TERMINAL_ENV_NAME = "LOPHN_TERMINAL";
