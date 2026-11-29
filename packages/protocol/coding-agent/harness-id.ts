import { z } from "zod";

// 내장 harness다. 닫힌 목록이 아니다.
export const HARNESS_IDS = [
  "claude",
  "codex",
  "opencode",
  "pi",
  "omp",
  "cursor",
  "copilot",
  "kimi",
  "kiro",
  "antigravity",
  "grok",
  "droid",
  "amp",
  "devin",
  "qwen",
  "qoder",
  "hermes",
  "muse",
  "codebuddy",
  "command-code",
  "prime-agent",
  "mimocode",
  "cline",
  "letta",
  "kilo",
] as const;

const BUILTIN_ID = "[a-z][a-z0-9-]{0,63}";
const PLUGIN_ID = "plugin\\.[a-z][a-z0-9-]{0,63}\\.[a-z][a-z0-9-]{0,63}";

// 켜진 plugin의 harness(`plugin.<plugin>.<contribution id>`)다. 탭 kind·command id와 같은 꼴이라 내장 id와 겹칠 수 없다.
export const pluginHarnessIdSchema = z
  .string()
  .regex(new RegExp(`^${PLUGIN_ID}$`));

// 내장 id(`claude`)이거나 plugin의 id다. 있는지는 core의 `HarnessRegistry`에 묻는다.
export const harnessIdSchema = z
  .string()
  .regex(new RegExp(`^(?:${BUILTIN_ID}|${PLUGIN_ID})$`));

export type HarnessId = string;
