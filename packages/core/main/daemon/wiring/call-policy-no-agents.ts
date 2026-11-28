// agent 쌍 규칙(`agents`)을 읽는 곳이 없어지면서 schema에서 빠졌다. 엄격한 schema라 옛 key 하나가 settings 전체를 거절시키므로
// `settings.json`의 call 정책에서 `agents`를 지운다.
import { readFile, rename, stat, writeFile } from "node:fs/promises";
import { err, errorCode, ok, type Result } from "../../../../base/mod.ts";
import { CALL_POLICY_SETTING_KEY } from "../../../../protocol/lophn-agent/call-policy.ts";
import type { DataStep } from "../../../storage/migration/mod.ts";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// 다시 돌아도 같다: `agents`가 없으면 아무것도 쓰지 않는다.
export const callPolicyNoAgentsStep: DataStep = {
  id: "settings.call-policy-no-agents",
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
      if (!isRecord(settings)) return ok(undefined);
      const policy = settings[CALL_POLICY_SETTING_KEY];
      if (!isRecord(policy) || !("agents" in policy)) return ok(undefined);
      const { agents: _agents, ...rest } = policy;
      settings[CALL_POLICY_SETTING_KEY] = rest;
      const mode = (await stat(path)).mode & 0o777;
      await writeFile(`${path}.tmp`, `${JSON.stringify(settings, null, 2)}\n`, {
        mode,
      });
      await rename(`${path}.tmp`, path);
      return ok(undefined);
    } catch {
      return err({
        code: "unavailable",
        message: "settings.json의 call 정책에서 agents를 지우지 못했다",
      });
    }
  },
};
