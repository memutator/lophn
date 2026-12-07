// Source Control 패널. 진짜 SourceControlPanel을 오른쪽 sidebar 칸 폭(기본 폭과 넓힌 폭)에 그린다.
// 상태는 fake core(`fakeSourceControlCore`)가 답하는 `source_control/status`로 정하고, 열린 menu·거르기는 mount 뒤 눌러 만든다.
import { useMemo } from "react";

import { PROJECT_GROCERY } from "../../../../../packages/shell/renderer/desktop/dev-mock/ids.ts";
import {
  SourceControlPanel,
  type SourceControlPanelDeps,
} from "../../../../../packages/shell/renderer/workspace/source-control/panel.tsx";
import { createSourceControlStore } from "../../../../../packages/shell/renderer/workspace/source-control/store.ts";
import {
  type WorktreeUi,
  WorktreeUiContext,
} from "../../../../../packages/shell/renderer/workspace/worktrees/context.tsx";
import {
  type CheckoutRef,
  checkoutKey,
  createSourceControlSource,
} from "../../../../../packages/shell/renderer/workspace/worktrees/source.ts";
import {
  click,
  press,
  type as typeText,
  useDrive,
} from "../../../mock/drive.ts";
import {
  fakeSourceControlCore,
  fakeWorktrees,
  SC_FOLDER,
  SC_STATUS,
  SC_WORKTREE,
} from "../../../mock/source-control-data.ts";

const noop = () => {};

export type SourceControlShow =
  | keyof typeof SC_STATUS
  | "notGit"
  | "filter"
  | "menu"
  | "tree";

const STATUS_OF: Record<SourceControlShow, keyof typeof SC_STATUS | null> = {
  dirty: "dirty",
  clean: "clean",
  conflict: "conflict",
  worktree: "worktree",
  readOnly: "readOnly",
  notGit: null,
  filter: "dirty",
  menu: "dirty",
  tree: "dirty",
};

const FOLDER: CheckoutRef = { kind: "folder", path: SC_FOLDER };
const WORKTREE: CheckoutRef = { kind: "worktree", id: SC_WORKTREE };

function Column({
  show,
  width,
  commits,
}: {
  show: SourceControlShow;
  /** 칸 폭(space token 식). */
  width: string;
  /** Commits와 Untracked 섹션을 펼친 채 그린다. */
  commits: boolean;
}) {
  const deps = useMemo((): SourceControlPanelDeps => {
    const name = STATUS_OF[show];
    const store = createSourceControlStore();
    const checkout = show === "worktree" ? WORKTREE : FOLDER;
    store.update(checkoutKey(checkout), {
      view: show === "tree" ? "tree" : "flat",
      // 좁은 칸은 패널의 기본 접힘(Commits, Untracked) 그대로, 넓은 칸은 다 펼친다.
      folded: new Set(commits ? [] : ["commits", "untracked"]),
      draft: show === "dirty" ? "Split the weekly plan by category" : "",
    });
    return {
      store,
      active: checkout,
      worktrees: fakeWorktrees(show === "notGit"),
      core: fakeSourceControlCore(name === null ? null : SC_STATUS[name]),
      events: null,
      remote: show === "readOnly",
      openDiff: noop,
      openFile: noop,
      revealInExplorer: noop,
      ...(show === "worktree"
        ? {
            linkedWorkflows: (id: string) =>
              id === SC_WORKTREE
                ? [
                    {
                      id: "wfi_fakeworktreerun",
                      workflow: "feature-build",
                      title: "Workflow ↔ Source Control linkage",
                      running: true,
                    },
                  ]
                : [],
            onOpenWorkflowRun: noop,
          }
        : {}),
    };
  }, [show, commits]);
  const ui = useMemo(
    (): WorktreeUi => ({
      project: PROJECT_GROCERY,
      machine: null,
      here: true,
      readOnly: false,
      folders: [SC_FOLDER],
      worktrees: deps.worktrees,
      sourceControl: createSourceControlSource(deps.core),
      openCreate: noop,
      openRemove: noop,
      openRename: noop,
      agentChoices: [],
      openAgent: noop,
      openTerminal: noop,
      showInSourceControl: noop,
      revealInExplorer: noop,
      openDiff: noop,
      openFile: noop,
    }),
    [deps],
  );
  return (
    // shell 틀의 오른쪽 칸(`.right`)과 같은 안쪽 여백이다.
    <div
      style={{
        display: "flex",
        flex: "none",
        flexDirection: "column",
        boxSizing: "border-box",
        width,
        minHeight: 0,
        padding: "var(--space-2) var(--space-4) var(--space-4)",
      }}
    >
      <WorktreeUiContext.Provider value={ui}>
        <SourceControlPanel
          project={PROJECT_GROCERY}
          folders={[SC_FOLDER]}
          deps={deps}
        />
      </WorktreeUiContext.Provider>
    </div>
  );
}

export function SourceControlScene({ show }: { show: SourceControlShow }) {
  useDrive(async () => {
    if (show === "filter") {
      await click('[data-sc-head="filter"]');
      await typeText("[data-sc-filter]", "receipt");
    } else if (show === "menu") {
      await press('[data-sc-head="more"]');
    }
  }, [show]);
  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        display: "flex",
        gap: "var(--space-9)",
        background: "var(--color-surface-shell)",
        color: "var(--color-text-primary)",
        fontFamily: "var(--font-sans)",
      }}
    >
      {/* 오른쪽 sidebar의 기본 폭과 사람이 넓힌 폭. */}
      <Column
        show={show}
        width="calc(var(--space-12) * 4 + var(--space-9))"
        commits={false}
      />
      {show === "menu" || show === "filter" ? null : (
        <Column show={show} width="calc(var(--space-12) * 7)" commits />
      )}
    </div>
  );
}
