// workflow 탭 gallery. 실제 WorkflowPage를 Workspace 없이 세운다(card만 같은 모양으로 두른다).
// 바탕은 fake source가 정하고 사람이 하는 것(dialog 열기, 입력 채우기)은 drive가 한다. 화면에 gallery 전용 prop은 없다.
import { useMemo, useState } from "react";
import { createEventClient } from "../../../../../packages/shell/renderer/desktop/connection/events/client.ts";
import { createFakeSource } from "../../../../../packages/shell/renderer/desktop/connection/events/fake-source.ts";
import { EventsProvider } from "../../../../../packages/shell/renderer/desktop/connection/events/hooks.tsx";
import { ContentCard } from "../../../../../packages/shell/renderer/shell/content-card.tsx";
import type { FaceOf } from "../../../../../packages/shell/renderer/workflow/model.ts";
import { WorkflowPage } from "../../../../../packages/shell/renderer/workflow/workflow-page.tsx";
import {
  FAKE_WORKFLOW_INSTANCES,
  FAKE_WORKFLOWS,
  fakeWorkspaceSource,
} from "../../../../../packages/shell/renderer/workspace/fake-source.ts";
import { workflowTab } from "../../../../../packages/shell/renderer/workspace/kinds/workflow.tsx";
import { PaddedTab } from "../../../../../packages/shell/renderer/workspace/padded-tab.tsx";
import type { WorkspaceSource } from "../../../../../packages/shell/renderer/workspace/source.ts";
import {
  type WorktreeUi,
  WorktreeUiContext,
} from "../../../../../packages/shell/renderer/workspace/worktrees/context.tsx";
import { createSourceControlSource } from "../../../../../packages/shell/renderer/workspace/worktrees/source.ts";
import { click, type, useDrive } from "../../../mock/drive.ts";
import {
  fakeSourceControlCore,
  fakeWorktrees,
  SC_FOLDER,
  SC_STATUS,
  SC_WORKTREE,
} from "../../../mock/source-control-data.ts";

const noop = () => {};

// FAKE_WORKFLOW_INSTANCES의 순서: running, humanTurn, notHanded, restarted, ended, stopped,
// 그 뒤에 nightly-flow의 도는 것, program_exited로 닫힌 것, 켜질 때 닫힌 것,
// 그 뒤에 다른 컴퓨터로 넘긴 step이 거기서 사람을 기다리는 것, 거기서 돌지 못한 것, 가져간 turn이 report 없이 끝난 것,
// 선언적 inputs의 것, durable flow의 것, 서로 대신하는 step이 있는 feature-build의 것, 끝에 task 16개의 사고 run.
// 앞의 fixture는 옛 run을 task로 옮긴 모양이다(fake-workflow-tasks.ts).
const [
  RUNNING,
  HUMAN_TURN,
  NOT_HANDED,
  RESTARTED,
  ENDED,
  STOPPED,
  FLOW_RUNNING,
  FLOW_EXITED,
  FLOW_RESTARTED,
  REMOTE_HELD,
  REMOTE_FAILED,
  REMOTE_TURN_ENDED,
  ,
  FLOW_BLOCKED,
  CHOICE_RUN,
  INCIDENT_RUN,
] = FAKE_WORKFLOW_INSTANCES.map((detail) => detail.instance.id);

const PROJECT = FAKE_WORKFLOWS[0].project;

// 참가자 agent의 얼굴. 실제 창은 agent 목록에서 읽는다.
const FACES: Readonly<Record<string, ReturnType<FaceOf>>> = {
  lophn: {
    name: "lophn",
    avatar: { kind: "character", shape: "square", color: "coral" },
  },
  "Eval analyst": {
    name: "Eval analyst",
    avatar: { kind: "character", shape: "arch", color: "sage" },
  },
  "builder-neon": {
    name: "builder-neon",
    avatar: { kind: "character", shape: "round", color: "blue" },
  },
  reviewer: {
    name: "reviewer",
    avatar: { kind: "character", shape: "pear", color: "lavender" },
  },
};
const faceOf: FaceOf = (handle) => FACES[handle];

/** workflow 탭 한 개가 선 창. 본문은 실제 card처럼 여백 없이 붙고 page가 스스로 여백을 둔다. */
function WorkflowWindow({
  name,
  instance = null,
  source: given,
  asking = false,
  withWorktreeUi = false,
}: {
  name: string;
  /** 탭이 처음 고른 run. 없으면 workflow 화면이다. */
  instance?: string | null;
  source?: WorkspaceSource;
  /** step을 받은 session이 사람의 답을 기다린다. */
  asking?: boolean;
  /** StartBox Workspace & branch와 RunView worktree 바를 그리기 위한 fake WorktreeUi. */
  withWorktreeUi?: boolean;
}) {
  const source = useMemo(() => {
    const base = given ?? fakeWorkspaceSource();
    if (!withWorktreeUi) return base;
    return {
      ...base,
      async workflows(project: string) {
        const res = await base.workflows(project);
        if (!res.ok) return res;
        return {
          ...res,
          value: res.value.map((item) => ({
            ...item,
            folder: `/Users/me/.lophn/projects/${project}/workflows/${item.name}`,
            has_doc: true,
          })),
        };
      },
      async workflowInstance(id: string) {
        const res = await base.workflowInstance(id);
        if (!res.ok) return res;
        return {
          ok: true as const,
          value: {
            ...res.value,
            instance: {
              ...res.value.instance,
              worktree_id: SC_WORKTREE,
            },
            worktrees: [
              {
                id: SC_WORKTREE,
                branch: "wt/split-plan",
                label: "split-plan",
                path: "/Users/me/.lophn/worktrees/grocery-wt",
                status: "ready" as const,
                provenance: "managed" as const,
              },
            ],
          },
        };
      },
    };
  }, [given, withWorktreeUi]);
  const worktreeUi = useMemo((): WorktreeUi | null => {
    if (!withWorktreeUi) return null;
    const core = fakeSourceControlCore(SC_STATUS.worktree);
    return {
      project: PROJECT,
      machine: null,
      here: true,
      readOnly: false,
      folders: [SC_FOLDER],
      worktrees: fakeWorktrees(false),
      sourceControl: createSourceControlSource(core),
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
    };
  }, [withWorktreeUi]);
  const client = useMemo(() => createEventClient(createFakeSource()), []);
  const [selected, setSelected] = useState(instance);
  const tab = workflowTab(name);
  const pageBody = (
    <PaddedTab bare>
      <WorkflowPage
        project={PROJECT}
        workflow={name}
        instance={selected}
        source={source}
        faceOf={faceOf}
        dotOf={() => (asking ? "waiting" : "working")}
        onInstance={setSelected}
        onOpenArtifact={noop}
        onOpenFile={noop}
        onOpenSession={noop}
      />
    </PaddedTab>
  );
  return (
    <EventsProvider client={client}>
      <div
        style={{
          position: "absolute",
          inset: 0,
          display: "flex",
          flexDirection: "column",
          padding: "var(--space-4)",
          background: "var(--color-surface-shell)",
        }}
      >
        <ContentCard
          panes={[
            {
              key: tab.key,
              crumbs: ["phroner", tab.title],
              body:
                worktreeUi === null ? (
                  pageBody
                ) : (
                  <WorktreeUiContext.Provider value={worktreeUi}>
                    {pageBody}
                  </WorktreeUiContext.Provider>
                ),
            },
          ]}
          focus="a"
          deskLabel="Main"
          onFocus={noop}
          onAction={noop}
          onEmptyAction={noop}
        />
      </div>
    </EventsProvider>
  );
}

export const Home = () => <WorkflowWindow name="eval-loop" />;
export const Empty = () => <WorkflowWindow name="paper-review" />;
export const Running = () => (
  <WorkflowWindow name="eval-loop" instance={RUNNING} />
);
export const Asking = () => (
  <WorkflowWindow name="eval-loop" instance={RUNNING} asking />
);
export const HumanTurn = () => (
  <WorkflowWindow name="eval-loop" instance={HUMAN_TURN} />
);
export const Ended = () => <WorkflowWindow name="eval-loop" instance={ENDED} />;
export const Stopped = () => (
  <WorkflowWindow name="eval-loop" instance={STOPPED} />
);
export const NotHanded = () => (
  <WorkflowWindow name="eval-loop" instance={NOT_HANDED} />
);
export const Restarted = () => (
  <WorkflowWindow name="eval-loop" instance={RESTARTED} />
);
export const RemoteHeld = () => (
  <WorkflowWindow name="eval-loop" instance={REMOTE_HELD} />
);
export const RemoteFailed = () => (
  <WorkflowWindow name="eval-loop" instance={REMOTE_FAILED} />
);
export const RemoteTurnEnded = () => (
  <WorkflowWindow name="eval-loop" instance={REMOTE_TURN_ENDED} />
);

// 서로 대신하는 step(조사를 Claude Code가 하거나 Antigravity가 한다)이 있는 workflow.
export const Choice = () => <WorkflowWindow name="feature-build" />;

export function ChoiceSettings() {
  // 둘째 선택지를 고르고 그 단계의 설정을 편다.
  useDrive(async () => {
    await click('[data-choice="research-antigravity"] input');
    await click('[data-stage^="research"] [data-settings-toggle]');
  });
  return <WorkflowWindow name="feature-build" />;
}

export function StartLater() {
  // 셋째 단계의 설정을 펴고 거기서 시작하게 한다.
  useDrive(async () => {
    await click('[data-stage="build"] [data-settings-toggle]');
    await click("[data-start-here]");
  });
  return <WorkflowWindow name="feature-build" />;
}

export function RunSettings() {
  // step에 붙지 않은 입력은 Run settings에 접혀 있다. 그것을 편다.
  useDrive(async () => {
    await click("[data-run-settings] [data-settings-toggle]");
  });
  return <WorkflowWindow name="experiment-suite" />;
}

export const FlowBlocked = () => (
  <WorkflowWindow name="nightly-flow" instance={FLOW_BLOCKED} />
);

export const ChoiceRun = () => (
  <WorkflowWindow name="feature-build" instance={CHOICE_RUN} />
);
export const TaskList = () => (
  <WorkflowWindow name="feature-build" instance={INCIDENT_RUN} />
);

export const Invalid = () => <WorkflowWindow name="broken-draft" />;

export const Flow = () => (
  <WorkflowWindow name="nightly-flow" instance={FLOW_RUNNING} />
);
export const FlowExited = () => (
  <WorkflowWindow name="nightly-flow" instance={FLOW_EXITED} />
);
export const FlowRestarted = () => (
  <WorkflowWindow name="nightly-flow" instance={FLOW_RESTARTED} />
);

export function FlowMissing() {
  // disabled [Start]는 focus를 못 받아서 tooltip을 받는 틀에 focus를 준다.
  useDrive(async () => {
    await click("[data-start-tip]");
    document.querySelector<HTMLElement>("[data-start-tip]")?.focus();
  });
  return <WorkflowWindow name="missing-flow" />;
}

// 새 run 칸에 입력 글을 채운다.
const fillStart = async () => {
  await type(
    "[data-start-box] textarea",
    "Compare the quest tool changes on the full ftb quests scenario set",
  );
};

export function Start() {
  useDrive(fillStart);
  return <WorkflowWindow name="eval-loop" />;
}

export function StartFlow() {
  useDrive(fillStart);
  return <WorkflowWindow name="nightly-flow" />;
}

export function StartFailed() {
  const source = useMemo(
    () => ({
      ...fakeWorkspaceSource(),
      startWorkflow: () =>
        Promise.resolve({ ok: false as const, message: "internal" }),
    }),
    [],
  );
  useDrive(async () => {
    await fillStart();
    await click("[data-start]");
  });
  return <WorkflowWindow name="eval-loop" source={source} />;
}

export function BranchStart() {
  useDrive(async () => {
    await fillStart();
    await click('[data-workflow-workspace] [role="radio"]:nth-of-type(2)');
    await type(
      "[data-workflow-new-branch] input",
      "feat/workflow-source-control",
    );
    await click('[data-stage="plan"] [data-settings-toggle]');
  });
  return <WorkflowWindow name="eval-loop" withWorktreeUi />;
}

export const RunWorktree = () => (
  <WorkflowWindow name="eval-loop" instance={ENDED} withWorktreeUi />
);
