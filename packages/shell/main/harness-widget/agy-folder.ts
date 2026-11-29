// agy가 대화마다 artifact를 쓰는 폴더(`~/.gemini/antigravity-cli/brain/<대화>/`). 이 폴더 안 file source는 agy의 generative UI
// skill이 쓴 HTML일 수 있어 Tailwind URL과 agy 테마 변수를 받는다. core의 `agent-embed.ts`와 같은 규칙의 shell main 쪽 사본이다
// (shell tsc는 core를 보지 않는다).
import { homedir } from "node:os";
import { join, sep } from "node:path";

export const agyBrainRoot = (home: string): string =>
  join(home, ".gemini", "antigravity-cli", "brain");

/** `root`(realpath)가 어느 agy 대화의 artifact 폴더 안인가. */
export function isAgyFolder(root: string, home: string = homedir()): boolean {
  const brain = agyBrainRoot(home) + sep;
  return root.startsWith(brain) && root.length > brain.length;
}
