// 오래 사는 harness process(터미널 GUI 탭과 background 실행의 CLI)는 env가 띄울 때 정해져 turn마다 자격을 env로 줄 수 없다.
// 그래서 env에는 secret이 아닌 file 경로를 두고, core가 turn이 열릴 때 그 turn의 자격을 그 file에 쓰고 turn이 끝나면 지운다.
// `lophn` CLI는 이 env가 있으면 그 file을 읽어 agent 자격으로 부른다.
export const AGENT_CREDENTIAL_FILE_ENV = "LOPHN_AGENT_CREDENTIAL_FILE";

// 터미널 탭 shell의 env에도 이 경로가 있다(그 탭에서 띄운 harness는 무엇이든 물려받고, core가 hook으로 turn이 열릴 때 쓴다). 탭 shell의
// 시작 층은 shell 자신의 pid를 이 env로 낸다. CLI의 부모 process(`process.ppid`)가 이 pid면 사람이 shell에서 직접 친 `lophn`이라 자격 file을
// 쓰지 않고 사람 자격으로 돈다. 중첩 shell·tmux·`$(…)`·script 안은 부모가 달라 agent로 본다.
export const TAB_SHELL_PID_ENV = "LOPHN_SHELL_PID";

// 사람이 GUI 탭에서 `!`로 친 명령은 사람의 것이다(`!lophn tab open`처럼 사람 자격으로 부른다). adapter가 직접 띄우면 file 경로를 비운 env로
// 띄우고(`PERSON_SHELL_ENV`), CLI·server가 띄우는 shell이면 명령 앞에 이 글을 붙인다. 화면과 다시 그리기에서는 사람이 친 명령의 줄에서만,
// 맨 앞(shell 껍데기 `<shell> -lc '…'` 안의 맨 앞 포함)의 것만 뗀다. fish는 `unset`을 모른다(알려진 한계: bash·zsh·sh만 된다).
export const PERSON_SHELL_ENV: Readonly<Record<string, string>> = {
  [AGENT_CREDENTIAL_FILE_ENV]: "",
};
export const PERSON_SHELL_PREFIX = `unset ${AGENT_CREDENTIAL_FILE_ENV}; `;

// 껍데기 안 맨 앞이나 맨 앞의 `unset …; `(명령을 나눠 보이는 CLI는 `unset … && `로 잇는다).
const LEADING_PERSON_SHELL = new RegExp(
  `^((?:\\S*/)?\\w+ -l?c ['"]?)?unset ${AGENT_CREDENTIAL_FILE_ENV}(?:; | && )`,
);

export function withoutPersonShell(command: string): string {
  return command.replace(LEADING_PERSON_SHELL, "$1");
}
