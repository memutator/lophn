// workflow 탭 gallery. 실제 WorkflowPage를 Workspace 없이 세운다(card만 같은 모양으로 두른다).
// 바탕은 fake source가 정한다. 화면에 gallery 전용 prop은 없다.
import { useMemo } from "react";
import { createEventClient } from "../../../../../packages/shell/renderer/desktop/connection/events/client.ts";
import { createFakeSource } from "../../../../../packages/shell/renderer/desktop/connection/events/fake-source.ts";
import { EventsProvider } from "../../../../../packages/shell/renderer/desktop/connection/events/hooks.tsx";
import { ContentCard } from "../../../../../packages/shell/renderer/shell/content-card.tsx";
import { WorkflowPage } from "../../../../../packages/shell/renderer/workflow/workflow-page.tsx";
import {
  FAKE_WORKFLOWS,
  fakeWorkspaceSource,
} from "../../../../../packages/shell/renderer/workspace/fake-source.ts";
import { workflowTab } from "../../../../../packages/shell/renderer/workspace/kinds/workflow.tsx";
import { PaddedTab } from "../../../../../packages/shell/renderer/workspace/padded-tab.tsx";

const noop = () => {};

const PROJECT = FAKE_WORKFLOWS[0].project;

/** workflow 탭 한 개가 선 창. 본문은 실제 card처럼 여백 없이 붙고 page가 스스로 여백을 둔다. */
function WorkflowWindow({ name }: { name: string }) {
  const source = useMemo(() => fakeWorkspaceSource(), []);
  const client = useMemo(() => createEventClient(createFakeSource()), []);
  const tab = workflowTab(name);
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
              body: (
                <PaddedTab bare>
                  <WorkflowPage
                    project={PROJECT}
                    workflow={name}
                    source={source}
                    onOpenFile={noop}
                    onOpenSession={noop}
                  />
                </PaddedTab>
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
export const Inputs = () => <WorkflowWindow name="experiment-suite" />;
export const NoCoordinator = () => <WorkflowWindow name="paper-review" />;
export const Invalid = () => <WorkflowWindow name="broken-draft" />;
