// lophn이 내놓는 명령 전체의 표다. binary(`../main.ts`)와 core의 `lophn` tool이 같은 이 목록을 쓴다.
// 명령을 더하려면 명령 file에서 `defineCommand`로 만들고 아래 COMMANDS에 올린다.
import type { WorkspaceKind } from "../../protocol/lophn-agent/workspaces.ts";
import { A2A_COMMANDS } from "./a2a.ts";
import { AGENT_COMMANDS } from "./agent.ts";
import { AGENT_MEMORY_WRITE_COMMANDS } from "./agent-memory.ts";
import { APP_COMMANDS } from "./app.ts";
import { ARTIFACT_COMMANDS } from "./artifact.ts";
import { ASK_COMMANDS } from "./ask.ts";
import { BROWSER_COMMANDS } from "./browser.ts";
import { PROJECT_COMMAND_CLI_COMMANDS } from "./command.ts";
import { FOLLOW_UP_COMMANDS } from "./follow-up.ts";
import { HANDOFF_COMMANDS } from "./handoff.ts";
import { HARNESS_ACCOUNT_COMMANDS } from "./harness-account.ts";
import { IMPACT_COMMANDS } from "./impact.ts";
import { JOB_COMMANDS } from "./job.ts";
import { LOGIN_COMMANDS } from "./login.ts";
import { MACHINE_COMMANDS } from "./machine.ts";
import { PACKAGE_COMMANDS } from "./package.ts";
import { PLUGIN_COMMANDS } from "./plugin.ts";
import { PREVIEW_COMMANDS } from "./preview.ts";
import { PROJECT_COMMANDS } from "./project.ts";
import { PROVIDER_COMMANDS } from "./provider.ts";
import { RELEASE_COMMANDS } from "./release.ts";
import { REMOTE_COMMANDS } from "./remote.ts";
import { RESULT_COMMANDS } from "./result.ts";
import { RUN_COMMANDS } from "./run.ts";
import { SEND_COMMANDS } from "./send.ts";
import { SESSION_COMMANDS } from "./session.ts";
import { SETTINGS_COMMANDS } from "./settings.ts";
import { SKILL_COMMANDS } from "./skill.ts";
import { TAB_COMMANDS } from "./tab.ts";
import { TERMINAL_COMMANDS } from "./terminal.ts";
import type { Command } from "./types.ts";
import { UI_COMMANDS } from "./ui.ts";
import { UPDATE_COMMANDS } from "./update.ts";
import { WAIT_COMMANDS } from "./wait.ts";
import { WORKFLOW_COMMANDS } from "./workflow.ts";
import { WORKTREE_COMMANDS } from "./worktree.ts";

export type {
  Command,
  CommandContext,
  CommandCore,
  CommandDoc,
  CommandEffect,
  CommandResult,
} from "./types.ts";
export { defineCommand } from "./types.ts";

export const COMMANDS: readonly Command[] = [
  ...A2A_COMMANDS,
  ...WAIT_COMMANDS,
  ...PROJECT_COMMAND_CLI_COMMANDS,
  ...AGENT_COMMANDS,
  ...AGENT_MEMORY_WRITE_COMMANDS,
  ...ARTIFACT_COMMANDS,
  ...FOLLOW_UP_COMMANDS,
  ...HANDOFF_COMMANDS,
  ...HARNESS_ACCOUNT_COMMANDS,
  ...IMPACT_COMMANDS,
  ...JOB_COMMANDS,
  ...LOGIN_COMMANDS,
  ...MACHINE_COMMANDS,
  ...ASK_COMMANDS,
  ...APP_COMMANDS,
  ...PLUGIN_COMMANDS,
  ...BROWSER_COMMANDS,
  ...PACKAGE_COMMANDS,
  ...PREVIEW_COMMANDS,
  ...PROJECT_COMMANDS,
  ...PROVIDER_COMMANDS,
  ...RELEASE_COMMANDS,
  ...REMOTE_COMMANDS,
  ...RESULT_COMMANDS,
  ...RUN_COMMANDS,
  ...SEND_COMMANDS,
  ...SESSION_COMMANDS,
  ...SETTINGS_COMMANDS,
  ...SKILL_COMMANDS,
  ...TAB_COMMANDS,
  ...TERMINAL_COMMANDS,
  ...UI_COMMANDS,
  ...UPDATE_COMMANDS,
  ...WORKFLOW_COMMANDS,
  ...WORKTREE_COMMANDS,
];

// 그 workspace 종류의 lophn agent의 `lophn` tool이 싣는 명령이다. 이름순이라 같은 workspace 종류면 같은 bytes다.
export function commandsForWorkspace(kind: WorkspaceKind): readonly Command[] {
  return commandsForCaller(kind).filter((command) => !command.harnessOnly);
}

// 그 workspace 종류의 agent(lophn agent와 harness)가 부를 수 있는 명령이다. harness는 자기 shell에서 binary로 부른다.
export function commandsForCaller(kind: WorkspaceKind): readonly Command[] {
  return COMMANDS.filter((command) =>
    command.workspaces.includes(kind),
  ).toSorted((a, b) => a.name.localeCompare(b.name));
}
