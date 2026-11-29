import { spawn } from "node:child_process";
import { err, ok } from "../../base/mod.ts";
import { platformEntry } from "../install-and-update/mod.ts";
import { nodeCommand } from "../supervision/security/node-command.ts";
import { backendEnv } from "./backends.ts";
import type { UiBuilder } from "./bundle.ts";

const UI_BUILD = platformEntry(import.meta.url, "pluginUiBuild");
const BUILD_LIMIT_MS = 60_000;

// `ui-build.ts`를 자식 process로 돌려 묶음을 받는다.
export function nodeUiBuilder(
  base: Readonly<Record<string, string | undefined>> = process.env,
): UiBuilder {
  return ({ dir, ui }) =>
    new Promise((resolve) => {
      const launch = nodeCommand(UI_BUILD, [dir, ui]);
      const child = spawn(launch.command, launch.args, {
        cwd: dir,
        env: { ...backendEnv(base), ...launch.env },
        stdio: ["ignore", "pipe", "pipe"],
      });
      let stdout = "";
      let stderr = "";
      child.stdout.setEncoding("utf8").on("data", (chunk) => {
        stdout += chunk;
      });
      child.stderr.setEncoding("utf8").on("data", (chunk) => {
        stderr += chunk;
      });
      const timer = setTimeout(() => child.kill("SIGKILL"), BUILD_LIMIT_MS);
      let settled = false;
      const done = (
        result: ReturnType<UiBuilder> extends Promise<infer R> ? R : never,
      ) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(result);
      };
      child.on("error", (thrown) => done(err(thrown.message)));
      child.on("close", (code) => {
        if (code !== 0) {
          done(
            err(stderr.trim().slice(0, 500) || `ui build exited with ${code}`),
          );
          return;
        }
        try {
          const built = JSON.parse(stdout) as {
            js: string | null;
            css: string | null;
          };
          done(
            built.js === null
              ? err("ui build produced no ui.js")
              : ok({ js: built.js, css: built.css }),
          );
        } catch {
          done(err("ui build returned invalid output"));
        }
      });
    });
}
