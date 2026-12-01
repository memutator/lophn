// 전역 `projects.folder`와 `projects.worktrees_folder`를 걷어낸 뒤 기존 `settings.json`에 남은 옛 key를 지우는 data step이다.
import { readFile, rename, stat, writeFile } from "node:fs/promises";
import { err, errorCode, ok, type Result } from "../../../../base/mod.ts";
import type { DataStep } from "../../../storage/migration/mod.ts";

const RETIRED_KEYS = ["projects.folder", "projects.worktrees_folder"] as const;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// 다시 돌아도 같다: 지울 key가 없으면 아무것도 쓰지 않는다.
export const dropRetiredProjectsSettingsStep: DataStep = {
  id: "settings.projects-settings-drop",
  async run(root): Promise<Result<void>> {
    const path = `${root}/settings.json`;
    try {
      let text: string;
      try {
        text = await readFile(path, "utf8");
      } catch (thrown) {
        if (errorCode(thrown) === "ENOENT") return ok(undefined);
        throw thrown;
      }
      let settings: unknown;
      try {
        settings = JSON.parse(text);
      } catch {
        // 사람이 고칠 파일이다. 옮길 수 없으면 그대로 둔다.
        return ok(undefined);
      }
      if (!isRecord(settings)) {
        return ok(undefined);
      }
      if (!RETIRED_KEYS.some((key) => key in settings)) {
        return ok(undefined);
      }
      const next: Record<string, unknown> = { ...settings };
      for (const key of RETIRED_KEYS) {
        delete next[key];
      }
      const mode = (await stat(path)).mode & 0o777;
      await writeFile(`${path}.tmp`, `${JSON.stringify(next, null, 2)}\n`, {
        mode,
      });
      await rename(`${path}.tmp`, path);
      return ok(undefined);
    } catch {
      return err({
        code: "unavailable",
        message: "settings.json에서 걷어낸 projects 설정 key를 지우지 못했다",
      });
    }
  },
};
