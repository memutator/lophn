import { readFile } from "node:fs/promises";
import { err, errorCode, ok } from "../../../base/mod.ts";
import {
  agentIdSchema,
  DEFAULT_HARNESS_CHOICE,
  type HarnessLaunch,
  harnessLaunchOf,
} from "../../../protocol/lophn-agent/mod.ts";
import { openConnection } from "../../storage/ledger/mod.ts";
import type { DataStep } from "../../storage/migration/mod.ts";
import { parseAgentFile } from "./definition-file.ts";
import { agentSlotOf } from "./store.ts";

export const agentHarnessLaunchStep: DataStep = {
  id: "agents.session-harness-launch",
  async run(root) {
    const opened = openConnection(`${root}/lophn.db`);
    if (!opened.ok) return opened;
    const ledger = opened.value;
    try {
      const launches = new Map<string, HarnessLaunch | undefined>();
      const rows = ledger.sql.all(
        "select agent, harness from sessions where harness is not null and harness_launch is null group by agent, harness",
        [],
      );
      for (const row of rows) {
        const agent = agentIdSchema.safeParse(row["agent"]);
        const harness = String(row["harness"]);
        if (agent.success && !launches.has(agent.data)) {
          const slot = agentSlotOf(root, agent.data);
          const text = await readFile(
            `${slot.folder}/${slot.file}`,
            "utf8",
          ).catch((error) => {
            if (errorCode(error) === "ENOENT") return "";
            throw error;
          });
          const definition = parseAgentFile(text, { agent: agent.data });
          launches.set(
            agent.data,
            definition.ok
              ? harnessLaunchOf(definition.value, DEFAULT_HARNESS_CHOICE)
              : undefined,
          );
        }
        const launch = launches.get(String(row["agent"]));
        ledger.sql.run(
          "update sessions set harness_launch = ? where agent = ? and harness = ? and harness_launch is null",
          [
            JSON.stringify(
              launch?.harness === harness
                ? launch
                : { key: DEFAULT_HARNESS_CHOICE, harness },
            ),
            row["agent"],
            harness,
          ],
        );
      }
      return ok(undefined);
    } catch (error) {
      return err({
        code: "unavailable",
        message: `could not preserve existing harness launch settings: ${String(error)}`,
      });
    } finally {
      ledger.close();
    }
  },
};
