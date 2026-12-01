// CLI가 어느 자리에서 불렸는지. 탭 shell과 그 아래 process는 탭 표지(`LOPHN_TERMINAL=<trm_>`), core가 띄운 background harness는 기록
// (`LOPHN_SESSION_ID=<ses_>`)를 가진다. core는 그 자리가 turn 중인 harness면 agent로, 아니면 사람으로 처리한다(control connect).
import {
  SESSION_ENV_NAME,
  TERMINAL_ENV_NAME,
} from "../../../protocol/lophn-agent/session-tag.ts";
import { AGENT_SHELL_ENV } from "../../../protocol/lophn-agent/tool-lists.ts";

type Env = { get(name: string): string | undefined };

export function placeOf(env: Env): string | undefined {
  const terminal = env.get(TERMINAL_ENV_NAME);
  if (terminal !== undefined && terminal !== "") return terminal;
  const session = env.get(SESSION_ENV_NAME);
  return session !== undefined && session !== "" ? session : undefined;
}

// lophn agent의 shell(shell.run, ACP terminal) 안이다. 거기서는 `lophn` tool을 쓴다.
export function inAgentShell(env: Env): boolean {
  return env.get(AGENT_SHELL_ENV) === "1";
}
