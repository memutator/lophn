// workflow 탭 kind. project의 workflow 정의 하나가 탭 하나다(key `workflow:<정의 id>`).
import { useMemo } from "react";

import { harnessOfRuntime } from "../../../../protocol/coding-agent/harness-adapter.ts";
import { useFollowedRead } from "../../desktop/connection/core-read.ts";
import { runToastAction } from "../../desktop/connection/toasts/toast-actions.ts";
import { commonIcons } from "../../icons/mod.ts";
import type { FaceOf } from "../../workflow/model.ts";
import { WorkflowPage } from "../../workflow/workflow-page.tsx";
import { codingFaceOf } from "../agents/coding-face.ts";
import type { TabItem } from "../model.ts";
import { PaddedTab } from "../padded-tab.tsx";
import { openFile } from "./document-editor.tsx";
import type { TabHost } from "./host.ts";
import type { TabKindDef } from "./kind.ts";
import { openTerminal } from "./terminal.tsx";

/** 탭 값 하나. `workflow`는 정의 id다(이름은 바뀌므로 key가 아니다). 제목은 `title`로 넘기는 지금 이름이고 창이 목록을 읽을 때 따라 바꾼다. */
export function workflowTab(workflow: string, title?: string): TabItem {
  return {
    key: `workflow:${workflow}`,
    kind: "workflow",
    title: title !== undefined && title.trim() !== "" ? title : workflow,
    fields: { workflow },
  };
}

/** workflow 탭을 연다. 이미 열려 있으면 고르기만 한다. */
export function openWorkflow(
  host: TabHost,
  workflow: string,
  title?: string,
): void {
  host.openTab(workflowTab(workflow, title));
}

export const workflowKind: TabKindDef = {
  kind: "workflow",
  labelKey: "workflow.label.kind",
  icon: commonIcons.workflow,
  // workflow 탭은 자기 workflow의 desk에 산다(desk의 key가 정의 id다).
  homeDesk(tab) {
    const workflow = tab.fields?.workflow;
    return typeof workflow === "string" ? workflow : undefined;
  },
  fromStored(stored, { key }) {
    const { workflow } = stored;
    if (typeof workflow !== "string") return null;
    return { ...workflowTab(workflow), key };
  },
  toStored(tab) {
    const workflow = tab.fields?.workflow;
    if (typeof workflow !== "string") return null;
    return { kind: "workflow", key: tab.key, workflow };
  },
  render(tab, _active, host) {
    const workflow = tab.fields?.workflow;
    if (typeof workflow !== "string") return null;
    const project = host.projectId;
    if (project === null) return null;
    return (
      <PaddedTab bare>
        <WorkflowTabBody
          key={tab.key}
          tab={tab}
          host={host}
          project={project}
          workflow={workflow}
        />
      </PaddedTab>
    );
  },
};

/** agent의 얼굴을 agent 목록에서 읽어 handle이나 agent id로 찾게 한다. 목록을 읽을 통로가 없으면 얼굴 없이 그린다. */
function useFaces(host: TabHost, project: string): FaceOf | undefined {
  const source = host.agents?.source;
  const { loaded } = useFollowedRead(
    async () =>
      source === undefined
        ? { ok: false as const }
        : await source.list(project),
    ["agents"],
    `${source === undefined ? "" : "source"}|${project}`,
  );
  return useMemo(() => {
    if (loaded.state !== "ready" || source === undefined) return undefined;
    // session을 돌리는 agent는 id(assignment)로, 선언에 적힌 agent는 handle로 찾는다.
    const faces = new Map(
      loaded.value.flatMap((row) => {
        const face = {
          name: row.name,
          avatar:
            (row.avatar.kind === "character"
              ? codingFaceOf(row.assignment, row.runtime)
              : codingFaceOf(row.assignment)) ??
            (row.avatar.kind === "character"
              ? row.avatar
              : {
                  kind: "image" as const,
                  src: source.imageSrc(
                    project,
                    row.assignment,
                    row.avatar.image,
                  ),
                }),
        };
        return [
          [row.assignment, face],
          [row.handle, face],
        ] as const;
      }),
    );
    return (handleOrId: string) => faces.get(handleOrId);
  }, [loaded, source, project]);
}

function WorkflowTabBody({
  tab,
  host,
  project,
  workflow,
}: {
  tab: TabItem;
  host: TabHost;
  project: string;
  workflow: string;
}) {
  const faceOf = useFaces(host, project);
  const agentView = host.agentView;
  return (
    <WorkflowPage
      project={project}
      workflow={workflow}
      source={host.props.source}
      faceOf={faceOf}
      onOpenFile={(path) => openFile(host, path, { from: tab.key })}
      onOpenSession={(session, codingTab) => {
        const terminal = host.props.terminal;
        if (codingTab !== undefined) {
          if (terminal === undefined) return;
          const selectTerminal = (ref: string) => {
            if (terminal.store.reveal(ref)) return;
            openTerminal(host, {
              terminal: ref,
              docked: true,
              open: { options: { desk: workflow } },
            });
          };
          if (codingTab.terminal !== undefined) {
            selectTerminal(codingTab.terminal);
            return;
          }
          void terminal.core
            ?.openCoding?.({
              project,
              harness: harnessOfRuntime(codingTab.harness),
              resume: { session },
              key: `open-${crypto.randomUUID()}`,
            })
            .then((opened) => {
              if (opened.ok) selectTerminal(opened.value.terminal);
            });
          return;
        }
        if (
          agentView?.openSession(session, {
            options: { after: tab.key, beside: true },
          })
        ) {
          return;
        }
        // 이 창이 열지 못하는 session(다른 workspace의 자식)은 toast [Open]과 같은 길로 그 workspace에서 연다.
        runToastAction({
          kind: "session",
          session,
          ...(host.machine === null ? {} : { machine: host.machine }),
        });
      }}
    />
  );
}
