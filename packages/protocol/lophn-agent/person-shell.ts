// harness의 `lophn`은 탭 표지(`LOPHN_TERMINAL`)로 자리를 알려 turn 중이면 agent로 처리된다. 사람이 GUI 탭에서 `!`로 친 명령은 turn이 도는 중에도
// 사람의 것이다(`!lophn tab open`처럼 사람 자격으로 부른다). adapter가 직접 띄우면 표지를 비운 env로 띄우고(`PERSON_SHELL_ENV`), CLI·server가
// 띄우는 shell이면 명령 앞에 이 글을 붙인다. 화면과 다시 그리기에서는 사람이 친 명령의 줄에서만, 맨 앞(shell 껍데기 `<shell> -lc '…'` 안의
// 맨 앞 포함)의 것만 뗀다. fish는 `unset`을 모른다(알려진 한계: bash·zsh·sh만 된다).
import { TERMINAL_ENV_NAME } from "./session-tag.ts";

export const PERSON_SHELL_ENV: Readonly<Record<string, string>> = {
  [TERMINAL_ENV_NAME]: "",
};
export const PERSON_SHELL_PREFIX = `unset ${TERMINAL_ENV_NAME}; `;

// 껍데기 안 맨 앞이나 맨 앞의 `unset …; `(명령을 나눠 보이는 CLI는 `unset … && `로 잇는다).
const LEADING_PERSON_SHELL = new RegExp(
  `^((?:\\S*/)?\\w+ -l?c ['"]?)?unset ${TERMINAL_ENV_NAME}(?:; | && )`,
);

export function withoutPersonShell(command: string): string {
  return command.replace(LEADING_PERSON_SHELL, "$1");
}
