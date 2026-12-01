// `coding-agent.deployed_skills`를 `{source, harness, scope, account}` 기록으로 옮기는 data step이다.
// - 옛 `{app, skill, machine?}`은 전에 사본을 받던 harness(claude, codex, opencode, pi)마다 `{source: {kind: app, app, skill, machine?}, scope: user, account: all}`이 된다. 사본은 hook이 놓인
//   harness에만 가므로 hook이 없는 harness의 기록은 놓일 때까지 쉬고, 받던 곳은 그대로 계속 받는다.
// - 처음 상태: 같은 harness들에 `lophn-agent-protocol`과 team skill을 user scope·모든 계정으로 넣는다(전에는 한 덩어리 내장 skill을 늘 받고 있었다).
//   사람이 Settings에서 hook을 지워 둔 harness(`terminal-agents/hooks-opt-out.json`)는 뺀다.
import { readFile, rename, stat, writeFile } from "node:fs/promises";
import { err, errorCode, ok, type Result } from "../../../../base/mod.ts";
import {
  CODING_DEPLOYED_SKILLS_SETTING_KEY,
  type HarnessDeployment,
  initialHarnessDeployments,
  sameHarnessDeployment,
} from "../../../../protocol/lophn-agent/skill-settings.ts";
import type { DataStep } from "../../../storage/migration/mod.ts";

// 이 판 전에 skill 사본을 받던 내장 harness다.
const OLD_RECEIVERS = ["claude", "codex", "opencode", "pi"] as const;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

async function optedOut(root: string): Promise<Set<string>> {
  try {
    const parsed: unknown = JSON.parse(
      await readFile(`${root}/terminal-agents/hooks-opt-out.json`, "utf8"),
    );
    return new Set(
      Array.isArray(parsed)
        ? parsed.filter((one): one is string => typeof one === "string")
        : [],
    );
  } catch {
    return new Set();
  }
}

export const codingDeployedSkillsStep: DataStep = {
  id: "settings.coding-deployed-skills-records",
  async run(root): Promise<Result<void>> {
    const path = `${root}/settings.json`;
    try {
      let settings: Record<string, unknown> = {};
      let mode = 0o600;
      try {
        const parsed: unknown = JSON.parse(await readFile(path, "utf8"));
        if (!isRecord(parsed)) return ok(undefined);
        settings = parsed;
        mode = (await stat(path)).mode & 0o777;
      } catch (thrown) {
        if (errorCode(thrown) !== "ENOENT") return ok(undefined);
      }
      const old = settings[CODING_DEPLOYED_SKILLS_SETTING_KEY];
      const held: unknown[] = Array.isArray(old) ? old : [];
      const skip = await optedOut(root);
      const records: HarnessDeployment[] = [];
      for (const one of held) {
        if (!isRecord(one)) continue;
        if (
          typeof one["app"] === "string" &&
          typeof one["skill"] === "string"
        ) {
          for (const harness of OLD_RECEIVERS) {
            records.push({
              source: {
                kind: "app",
                app: one["app"] as never,
                skill: one["skill"],
                // 다른 컴퓨터 앱이면 그 컴퓨터의 id를 그대로 옮긴다.
                ...(typeof one["machine"] === "string"
                  ? { machine: one["machine"] as never }
                  : {}),
              },
              harness,
              scope: "user",
              account: "all",
            });
          }
        }
      }
      for (const harness of OLD_RECEIVERS) {
        if (skip.has(harness)) continue;
        for (const seed of initialHarnessDeployments(harness)) {
          if (!records.some((one) => sameHarnessDeployment(one, seed))) {
            records.push(seed);
          }
        }
      }
      const next = {
        ...settings,
        [CODING_DEPLOYED_SKILLS_SETTING_KEY]: records,
      };
      await writeFile(`${path}.tmp`, `${JSON.stringify(next, null, 2)}\n`, {
        mode,
      });
      await rename(`${path}.tmp`, path);
      return ok(undefined);
    } catch {
      return err({
        code: "unavailable",
        message:
          "settings.json의 coding-agent.deployed_skills를 새 기록으로 옮기지 못했다",
      });
    }
  },
};
