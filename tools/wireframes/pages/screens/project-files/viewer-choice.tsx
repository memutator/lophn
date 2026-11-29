// 같은 file을 여는 viewer가 여럿일 때의 고르기. 문서 탭(renderer의 `DocumentView`)이 서고, 가짜 plugin "Slides"가 `shell.file_viewer`의
// md에 등록돼 있다. 고르기(`ViewerChoice`)와 plugin viewer 틀(`PluginFileView`)은 renderer의 것이다.
import { useState } from "react";

import { openProject } from "../../../../../packages/shell/renderer/desktop/router.ts";
import type { PluginRender } from "../../../../../packages/shell/renderer/plugins/converters.ts";
import { createSlotRegistry } from "../../../../../packages/shell/renderer/plugins/registry.ts";
import { SlotRegistryProvider } from "../../../../../packages/shell/renderer/plugins/slot.tsx";
import { click, press, useDrive } from "../../../mock/drive.ts";
import {
  MockDesktop,
  type PaneSpec,
  PROJECT_GROCERY,
} from "../../../mock/mock-desktop.tsx";

const NOTES = {
  key: "/home/mina/Documents/grocery/notes.md",
  kind: "document_editor",
  title: "notes.md",
} as const;
const PANES: readonly PaneSpec[] = [{ tabs: [NOTES], selected: NOTES.key }];

// plugin이 그린 본문. 받는 값 `{path, readOnly, file, settings}` 중 path만 쓴다.
function SlidesBody({ path }: { path: string }) {
  return (
    <div
      style={{
        flex: 1,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: "var(--space-4)",
        padding: "var(--space-8)",
        color: "var(--color-text-secondary)",
        font: "var(--type-body-size) var(--font-sans)",
      }}
    >
      <div
        style={{
          width: 360,
          aspectRatio: "16 / 9",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          border: "var(--border-width) solid var(--color-border-base)",
          borderRadius: "var(--radius-md)",
          background: "var(--color-surface-raised)",
          color: "var(--color-text-primary)",
          fontSize: "var(--type-title-size)",
        }}
      >
        Grocery notes
      </div>
      <span>Slide 1 of 4 · {path.split("/").pop()}</span>
    </div>
  );
}

function fakeRegistry() {
  const registry = createSlotRegistry({ report: () => {} });
  registry.register({
    slot: "shell.file_viewer",
    owner: { kind: "plugin", plugin: "slides", sha256: "0".repeat(64) },
    contribution: "deck",
    title: "Slides",
    priority: 100,
    key: "md",
    render: {
      plugin: "slides",
      name: "Slides",
      sha256: "0".repeat(64),
      contribution: {} as PluginRender["contribution"],
      value: SlidesBody,
    } satisfies PluginRender,
  });
  return registry;
}

function ViewerPage({ pickPlugin }: { pickPlugin: boolean }) {
  const [registry] = useState(fakeRegistry);
  useDrive(async () => {
    await press("[data-viewer-choice]");
    if (pickPlugin) await click('[role="menuitem"]', "Slides");
  });
  return (
    <SlotRegistryProvider registry={registry}>
      <MockDesktop route={openProject(PROJECT_GROCERY)} panes={PANES} />
    </SlotRegistryProvider>
  );
}

/** md 문서 탭 · 고르기 menu. 후보가 둘(내장 Markdown과 plugin Slides)이라 머리 줄 맨 앞에 지금 viewer 이름 단추가 서고 내장에 Built-in 표시가 붙는다. */
export function ViewerChoiceMenu() {
  return <ViewerPage pickPlugin={false} />;
}

/** Slides를 고른 뒤. 본문은 plugin component가 그리고 머리 줄에는 고르기만 있다(Info·저장 상태·Delete 없음). */
export function ViewerPlugin() {
  return <ViewerPage pickPlugin />;
}
