// agy가 대화마다 artifact를 쓰는 폴더 안의 root인가. 규칙은 core와 같은 `protocol/acp/agy-folder.ts` 하나다.
// brain 폴더는 core처럼 realpath로 푼다($HOME이 symlink인 기계에서 file source의 root(realpath)와 맞아야 한다).
import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

import {
  AGY_BRAIN_SEGMENTS,
  insideAgyFolder,
} from "../../../protocol/acp/agy-folder.ts";

export const agyBrainRoot = (home: string): string =>
  join(home, ...AGY_BRAIN_SEGMENTS);

// 푼 brain 폴더는 home마다 한 번 쥔다. 폴더가 아직 없으면(푸는 데 실패하면) 쥐지 않고 다음에 다시 푼다.
const resolved = new Map<string, string>();
function brainOf(home: string): string {
  const known = resolved.get(home);
  if (known !== undefined) return known;
  const brain = agyBrainRoot(home);
  try {
    const real = realpathSync(brain);
    resolved.set(home, real);
    return real;
  } catch {
    return brain;
  }
}

/** `root`(realpath)가 어느 agy 대화의 artifact 폴더 안인가. */
export function isAgyFolder(root: string, home: string = homedir()): boolean {
  return insideAgyFolder(brainOf(home), root);
}
