// harness마다의 GUI adapter 표. 계약(`HarnessGuiAdapter`)은 `protocol/acp/gui-session.ts`, 그 계약을 process를 건너는 메시지로 옮기는 것은
// `messages/`다. 내장은 같은 process에서 메시지의 두 끝을 곧바로 잇는다.
import type { GuiHarness, HarnessGuiAdapter } from "../../protocol/acp/mod.ts";
import { antigravityAdapter } from "./antigravity.ts";
import { claudeAdapter } from "./claude.ts";
import { codexAdapter } from "./codex.ts";
import { builtinGuiAdapter } from "./messages/builtin.ts";
import { ompAdapter } from "./omp.ts";
import { opencodeAdapter } from "./opencode.ts";

export type {
  HarnessCatalogResult,
  HarnessGuiAdapter,
  HarnessGuiCarry,
  HarnessGuiRun,
  HarnessLaunchConfig,
} from "../../protocol/acp/mod.ts";

export const HARNESS_GUI_ADAPTERS: Record<GuiHarness, HarnessGuiAdapter> = {
  claude: builtinGuiAdapter("claude", claudeAdapter),
  codex: builtinGuiAdapter("codex", codexAdapter),
  opencode: builtinGuiAdapter("opencode", opencodeAdapter),
  omp: builtinGuiAdapter("omp", ompAdapter),
  antigravity: builtinGuiAdapter("antigravity", antigravityAdapter),
};
