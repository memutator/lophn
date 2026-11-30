import process from "node:process";
import { mergeCliEnv } from "../../../base/os/mod.ts";
import { BACKEND_DROPPED_ENV } from "../../../protocol/plugins/mod.ts";
import { createCliProcesses } from "../../supervision/responsiveness/cli-processes.ts";

export function createPluginCliProcesses() {
  return createCliProcesses((given) => {
    const env = mergeCliEnv(process.platform, process.env, undefined);
    const base = Object.fromEntries(
      Object.entries(env).filter(([name]) => !BACKEND_DROPPED_ENV.test(name)),
    );
    return mergeCliEnv(process.platform, base, given);
  });
}
