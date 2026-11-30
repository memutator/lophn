// `approvals.workflow_modes`의 key를 `<project id>/<workflow 이름>`에서 workflow 정의 id로 옮긴다. 지움이 내는 것은 id뿐이라
// 이름 key는 설정 참조가 찾을 수 없고, id key면 이름을 바꿔도 따라갈 것이 없다.
// 정의 id는 `workflows.definition-ids`가 준다(그 step 뒤에 돈다). 값(참가자 key -> mode)은 그대로다.
import { readFile, rename, stat, writeFile } from "node:fs/promises";
import { err, errorCode, ok, type Result } from "../../../../base/mod.ts";
import { idSchema } from "../../../../protocol/base/ids.ts";
import { WORKFLOW_MODES_SETTING_KEY } from "../../../../protocol/approvals/mod.ts";
import { workflowFolder } from "../../../../protocol/workflows/mod.ts";
import { openConnection } from "../../../storage/ledger/mod.ts";
import type { DataStep } from "../../../storage/migration/mod.ts";
import { definitionIdOf } from "../../../workflows/definitions.ts";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const unavailable = (): Result<never> =>
  err({
    code: "unavailable",
    message: "settings.json의 workflow 권한 단계 key를 id로 옮기지 못했다",
  });

// 다시 돌아도 같다: id 꼴 key는 그대로이고 바뀐 것이 없으면 file을 쓰지 않는다. project가 없거나 폴더를 읽다 오류가 난 key는
// 그대로 둔다(사람의 설정을 추측으로 지우지 않는다). project는 있는데 그 이름의 정의가 없는 key만 지운다(그 workflow는 이미 없다).
export const workflowModesByIdStep: DataStep = {
  id: "approvals.workflow-modes-by-id",
  async run(root): Promise<Result<void>> {
    const path = `${root}/settings.json`;
    let text: string;
    try {
      text = await readFile(path, "utf8");
    } catch (thrown) {
      return errorCode(thrown) === "ENOENT" ? ok(undefined) : unavailable();
    }
    let settings: unknown;
    try {
      settings = JSON.parse(text);
    } catch {
      return ok(undefined);
    }
    if (!isRecord(settings)) return ok(undefined);
    const modes = settings[WORKFLOW_MODES_SETTING_KEY];
    if (!isRecord(modes)) return ok(undefined);

    const opened = openConnection(`${root}/lophn.db`);
    if (!opened.ok) return unavailable();
    const next: Record<string, unknown> = {};
    let changed = false;
    try {
      for (const [key, value] of Object.entries(modes)) {
        const slash = key.indexOf("/");
        const project = key.slice(0, slash);
        const name = key.slice(slash + 1);
        if (slash < 0 || !idSchema("prj").safeParse(project).success) {
          next[key] = value;
          continue;
        }
        const id = definitionIdOf(opened.value.sql, project, name);
        if (id !== null) {
          next[id] = next[id] ?? value;
          changed = true;
          continue;
        }
        const folder = await stat(workflowFolder(root, project, name)).then(
          () => "exists" as const,
          (thrown) => (errorCode(thrown) === "ENOENT" ? "gone" : "unknown"),
        );
        const projectState = await stat(`${root}/projects/${project}`).then(
          () => "exists" as const,
          (thrown) => (errorCode(thrown) === "ENOENT" ? "gone" : "unknown"),
        );
        if (projectState === "exists" && folder === "gone") {
          changed = true;
          continue;
        }
        next[key] = value;
      }
    } catch {
      return unavailable();
    } finally {
      opened.value.close();
    }
    if (!changed) return ok(undefined);
    try {
      settings[WORKFLOW_MODES_SETTING_KEY] = next;
      const mode = (await stat(path)).mode & 0o777;
      await writeFile(`${path}.tmp`, `${JSON.stringify(settings, null, 2)}\n`, {
        mode,
      });
      await rename(`${path}.tmp`, path);
      return ok(undefined);
    } catch {
      return unavailable();
    }
  },
};
