// model 호출 횟수 한도 설정을 걷어낸 뒤 기존 `settings.json`에 남은 옛 key를 지우는 data step이다.
import { readFile, rename, stat, writeFile } from "node:fs/promises";
import { err, errorCode, ok, type Result } from "../../../../base/mod.ts";
import type { DataStep } from "../../../storage/migration/mod.ts";

const RETIRED_KEY = "lophn-agent.run.model_attempts";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// 다시 돌아도 같다: key가 없으면 아무것도 쓰지 않는다.
export const dropRetiredModelAttemptsSettingStep: DataStep = {
  id: "settings.model-attempts-drop",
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
      if (!isRecord(settings) || !(RETIRED_KEY in settings)) {
        return ok(undefined);
      }
      const { [RETIRED_KEY]: _gone, ...rest } = settings;
      const mode = (await stat(path)).mode & 0o777;
      await writeFile(`${path}.tmp`, `${JSON.stringify(rest, null, 2)}\n`, {
        mode,
      });
      await rename(`${path}.tmp`, path);
      return ok(undefined);
    } catch {
      return err({
        code: "unavailable",
        message: "settings.json에서 걷어낸 model_attempts key를 지우지 못했다",
      });
    }
  },
};
