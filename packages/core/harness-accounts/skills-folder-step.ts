// 계정 폴더의 `skills`를 폴더째 link에서 진짜 폴더로 옮기는 data step이다. 옛 판은 계정 폴더의 `skills`를 기본 폴더의 `skills`로 통째 link했다.
// 이제는 진짜 폴더에 기본 폴더의 skill마다 link를 둔다(`layout.ts`의 `linkSkillsFolder`). 지우는 것은 link 하나뿐이고 link가 가리키던 사람의 폴더는
// 건드리지 않는다. 소유 표시가 있는 계정 폴더만 고치고, 한 계정을 못 옮겨도 멈추지 않는다: 띄우기 전마다 도는 동기화가 같은 일을 한다.
import { lstat, readdir, readlink } from "node:fs/promises";
import { join, resolve } from "node:path";
import { errorCode, ok, type Result } from "../../base/mod.ts";
import type { DataStep } from "../storage/migration/mod.ts";
import { linkSkillsFolder } from "./layout.ts";

const OWNER_MARKERS = ["profile-owner.json", "profile-owner.linked.json"];

async function lstatOrNull(path: string) {
  try {
    return await lstat(path);
  } catch (thrown) {
    if (errorCode(thrown) === "ENOENT") return null;
    throw thrown;
  }
}

async function namesIn(path: string): Promise<string[]> {
  try {
    return await readdir(path);
  } catch {
    return [];
  }
}

export const accountSkillsFolderStep: DataStep = {
  id: "harness-accounts.skills-folder",
  async run(root): Promise<Result<void>> {
    for (const harness of ["claude", "codex"]) {
      const base = join(root, "harness-accounts", harness);
      for (const id of await namesIn(base)) {
        const folder = join(base, id);
        try {
          const owned = (
            await Promise.all(
              OWNER_MARKERS.map((name) => lstatOrNull(join(folder, name))),
            )
          ).some((info) => info?.isFile() === true);
          const skills = join(folder, "skills");
          const info = owned ? await lstatOrNull(skills) : null;
          if (info === null || !info.isSymbolicLink()) continue;
          await linkSkillsFolder(
            folder,
            resolve(folder, await readlink(skills)),
          );
        } catch {
          // 이 계정은 다음 동기화가 맞춘다.
        }
      }
    }
    return ok(undefined);
  },
};
