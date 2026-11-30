import { join } from "node:path";
import type { AcpDialect } from "../../../protocol/acp/dialect.ts";
import type { Contribution } from "../../../protocol/plugins/mod.ts";
import { createStandardDialect } from "../../harness-gui/acp-client/standard-dialect.ts";

export type HarnessContribution = Extract<Contribution, { kind: "harness" }>;

// 선언의 `gui.acp`로 짓는 표준 방언이다. 명령의 `./`로 시작하는 인자는 승인한 사본(`dir`) 기준이다: 사본 밖 file을 돌리지 않는다.
// TUI는 선언의 첫 명령이고 대화를 잇는 인자는 `terminal.session.resume`이다.
export function declaredAcpDialect(
  plugin: string,
  contribution: HarnessContribution,
  dir: string,
): AcpDialect {
  const gui = contribution.gui;
  if (gui === null || !("acp" in gui)) {
    throw new Error(`harness ${contribution.id} has no gui.acp`);
  }
  return createStandardDialect({
    id: `plugin.${plugin}.${contribution.id}`,
    label: contribution.label,
    command: gui.acp.command.map((arg) =>
      arg.startsWith("./") ? join(dir, arg) : arg,
    ),
    tui: contribution.terminal.commands[0] as string,
    resume: contribution.terminal.session.resume,
  });
}
