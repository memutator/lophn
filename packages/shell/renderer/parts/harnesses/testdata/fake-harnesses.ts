// gallery와 test가 쓰는 가짜 `coding_agents/list`. 내장 가운데 GUI가 서는 다섯과 없는 둘, plugin harness 하나다.
import type { HarnessSettingsView } from "../../../../../protocol/coding-agent/coding-agents.ts";

function line(
  id: string,
  label: string,
  over: Partial<HarnessSettingsView> = {},
): HarnessSettingsView {
  return {
    harness_id: id,
    label,
    owner: { kind: "builtin" },
    icon_svg: null,
    commands: [id],
    session_prompt: null,
    gui: null,
    runtime: null,
    discovery: "detected",
    version: "1.0.0",
    version_result: "verified",
    can_deliver_messages: true,
    ...over,
  };
}

const RESTART = { handoff: "restart", catalog_scope: "global" } as const;
const SHARED = { handoff: "shared", catalog_scope: "global" } as const;

export const FAKE_HARNESSES: readonly HarnessSettingsView[] = [
  line("claude", "Claude Code", {
    gui: RESTART,
    runtime: "claude-code",
    session_prompt: ["{prompt}"],
  }),
  line("codex", "Codex", { gui: SHARED, runtime: "codex" }),
  line("opencode", "OpenCode", { gui: SHARED, runtime: "opencode" }),
  line("omp", "Oh My Pi", { gui: RESTART, runtime: "omp" }),
  line("antigravity", "Antigravity", {
    gui: RESTART,
    runtime: "antigravity",
  }),
  line("pi", "pi"),
  line("cursor", "Cursor"),
];
