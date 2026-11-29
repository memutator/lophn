import type { HarnessGuiAdapter } from "../harness-gui/adapter.ts";
import { createHarnessRegistry, type HarnessRegistry } from "./registry.ts";

const HANDOFF = {
  claude: "restart",
  omp: "restart",
  antigravity: "restart",
  codex: "shared",
  opencode: "shared",
} as const;

// test용 등록이다: 내장 harness와, GUI가 있는 다섯의 껍데기 adapter(전환 길만 진짜)뿐이고 plugin은 없다.
export function testHarnessRegistry(): HarnessRegistry {
  return createHarnessRegistry({
    builtinGui: Object.fromEntries(
      Object.entries(HANDOFF).map(([id, handoff]) => [
        id,
        { handoff, catalogScope: "global" } as unknown as HarnessGuiAdapter,
      ]),
    ),
    plugins: () => null,
    failures: () => null,
    readFile: () => new Uint8Array(),
  });
}
