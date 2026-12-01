// 내장 탭 kind 열아홉의 등록 목록(slot `shell.tab_kind`). kind를 더하려면 kinds/<kind>.ts(x)를 쓰고 아래 목록에 한 줄을 더한다.
// `plugins/builtins.ts`가 이 목록을 창의 slot registry에 올린다. 읽는 쪽(`tabKindOf`)은 registry.ts다: 이 file은 kind 화면들을
// import하므로 registry를 읽는 쪽과 한 file에 두면 import가 서로 돌아 물린다.
import type { SlotRegistration } from "../../../../protocol/plugins/mod.ts";

import { agentKind } from "./agent.tsx";
import { agentsKind } from "./agents.tsx";
import { appDetailKind } from "./app-detail.tsx";
import { appPanelKind } from "./app-panel.tsx";
import { appPreviewKind } from "./app-preview.tsx";
import { appScreenKind } from "./app-screen.tsx";
import { artifactKind } from "./artifact.tsx";
import { browserKind } from "./browser.tsx";
import { browserDevtoolsKind } from "./browser-devtools.tsx";
import { documentEditorKind } from "./document-editor.tsx";
import { gitDiffKind } from "./git-diff.tsx";
import { inboxKind } from "./inbox.tsx";
import { jobsKind } from "./jobs.tsx";
import type { TabKindDef } from "./kind.ts";
import { pageViewKind } from "./page-view.tsx";
import { projectSettingsKind } from "./project-settings.tsx";
import { searchKind } from "./search.tsx";
import { settingsKind } from "./settings.tsx";
import { terminalKind } from "./terminal.tsx";
import { workflowKind } from "./workflow.tsx";

const builtinTabKinds = (): readonly TabKindDef[] => [
  documentEditorKind,
  gitDiffKind,
  appPanelKind,
  appScreenKind,
  appPreviewKind,
  terminalKind,
  searchKind,
  agentsKind,
  agentKind,
  browserKind,
  browserDevtoolsKind,
  artifactKind,
  workflowKind,
  jobsKind,
  inboxKind,
  projectSettingsKind,
  settingsKind,
  appDetailKind,
  pageViewKind,
];

/** registry가 처음 쓰일 때 한 번 부른다. kind 화면들이 slot registry를 import하므로 module을 읽을 때 만들지 않는다. */
export function builtinTabKindRegistrations(): readonly SlotRegistration[] {
  return builtinTabKinds().map(
    (kind): SlotRegistration => ({
      slot: "shell.tab_kind",
      owner: { kind: "builtin" },
      contribution: `builtin:${kind.kind}`,
      priority: 0,
      key: kind.kind,
      render: kind,
    }),
  );
}
