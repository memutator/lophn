// 탭 kind registry. kind를 더하려면 kinds/<kind>.ts를 쓰고 아래 목록에 한 줄을 더한다.
// LayoutTab 타입도 이 목록에서 나온다.
import type { z } from "zod";

import { parsePluginKey } from "../../../../protocol/shell/keybindings.ts";
import { agentKind } from "./agent.ts";
import { agentsKind } from "./agents.ts";
import { appDetailKind } from "./app-detail.ts";
import { appPanelKind } from "./app-panel.ts";
import { appScreenKind } from "./app-screen.ts";
import { artifactKind } from "./artifact.ts";
import { browserKind } from "./browser.ts";
import { documentEditorKind } from "./document-editor.ts";
import { inboxKind } from "./inbox.ts";
import { jobsKind } from "./jobs.ts";
import { tabKindOf as builtinTabKindOf, registerTabKind } from "./kind.ts";
import { pluginKind } from "./plugin.ts";
import { projectSettingsKind } from "./project-settings.ts";
import { searchKind } from "./search.ts";
import { settingsKind } from "./settings.ts";
import { terminalKind } from "./terminal.ts";
import { workflowKind } from "./workflow.ts";

const BUILT_IN_TAB_KINDS = [
  documentEditorKind,
  appPanelKind,
  appScreenKind,
  searchKind,
  agentKind,
  agentsKind,
  browserKind,
  artifactKind,
  workflowKind,
  jobsKind,
  inboxKind,
  projectSettingsKind,
  settingsKind,
  appDetailKind,
  terminalKind,
] as const;

for (const kind of BUILT_IN_TAB_KINDS) registerTabKind(kind);

type Built = (typeof BUILT_IN_TAB_KINDS)[number];

type LayoutOf<K> = K extends { layout: z.ZodType<infer L> } ? L : never;

/** layout 파일의 탭. 등록된 kind와 plugin 탭의 layout 탭 합이다. */
export type LayoutTab = LayoutOf<Built | typeof pluginKind>;

/** 등록된 kind. `plugin.<plugin>.<id>` 꼴 이름은 그 plugin이 지금 있든 없든 plugin 탭이다. */
export function tabKindOf(kind: unknown) {
  return parsePluginKey(kind) === null ? builtinTabKindOf(kind) : pluginKind;
}

export { registerTabKind } from "./kind.ts";
