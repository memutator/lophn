// workflow 탭 kind. project의 workflow 정의 하나가 탭 하나다(key `workflow:<정의 id>`).
import { useCallback, useMemo, useRef } from "react";

import { harnessOfRuntime } from "../../../../protocol/coding-agent/harness-adapter.ts";
import { workflowRunDeskKey } from "../../../../protocol/coordinator/mod.ts";
import { useFollowedRead } from "../../desktop/connection/core-read.ts";
import { runToastAction } from "../../desktop/connection/toasts/toast-actions.ts";
import { commonIcons } from "../../icons/mod.ts";
import type {
  FaceOf,
  OpenWorkflowRunDesk,
  OpenWorkflowSession,
} from "../../workflow/model.ts";
import { WorkflowPage } from "../../workflow/workflow-page.tsx";
import { profileAvatar } from "../agents/coding-face.ts";
import type { TabItem } from "../model.ts";
import { PaddedTab } from "../padded-tab.tsx";
import { findTerminalTabByRef } from "../sidebar/panel-sessions.ts";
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
        return [
          [row.assignment, row],
          [row.handle, row],
        ] as const;
      }),
    );
    return (handleOrId: string, harness?: string | null) => {
      const row = faces.get(handleOrId);
      if (row === undefined) return undefined;
      return {
        name: row.name,
        avatar: profileAvatar(
          row,
          (image) => source.imageSrc(project, row.assignment, image),
          harness,
        ),
      };
    };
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
  const hostRef = useRef(host);
  hostRef.current = host;
  const tabKey = tab.key;
  const openWorkflowFile = useCallback(
    (path: string) => openFile(hostRef.current, path, { from: tabKey }),
    [tabKey],
  );
  const openWorkflowRunDesk = useCallback<OpenWorkflowRunDesk>((run) => {
    const deskKey = workflowRunDeskKey(run.workflowId, run.session);
    hostRef.current.openWorkflowRunDesk?.(deskKey, run.workflowId, run.label);
  }, []);
  const openWorkflowSession = useCallback<OpenWorkflowSession>(
    (session, codingTab, run) => {
      const current = hostRef.current;
      const deskKey =
        run !== undefined
          ? workflowRunDeskKey(workflow, run.session)
          : workflow;
      if (run !== undefined) {
        current.openWorkflowRunDesk?.(deskKey, workflow, run.label);
      }
      const options = { desk: deskKey, moveExisting: true };
      if (codingTab !== undefined) {
        const terminal = current.props.terminal;
        if (terminal === undefined) return;
        const selectTerminal = (ref: string) => {
          const latest = hostRef.current;
          const existing = findTerminalTabByRef(
            latest.windowTabs(),
            ref,
            (key) => terminal.store.refOf(key),
          );
          if (existing !== undefined) {
            latest.openTab(existing, options);
            return;
          }
          openTerminal(latest, {
            terminal: ref,
            docked: true,
            open: { options },
          });
        };
        const ref =
          terminal.store
            .codingSessions()
            .find((entry) => entry.session === session)?.terminal ??
          codingTab.terminal;
        if (ref !== undefined) {
          selectTerminal(ref);
          return;
        }
        if (terminal.core?.openCoding === undefined) {
          return Promise.resolve(
            "Chat view is not ready on this computer yet.",
          );
        }
        return terminal.core
          .openCoding({
            project,
            harness: harnessOfRuntime(codingTab.harness),
            resume: { session },
            key: `open-${crypto.randomUUID()}`,
          })
          .then((opened) => {
            if (opened.ok) {
              selectTerminal(opened.value.terminal);
              return undefined;
            }
            return opened.message ?? opened.code;
          });
      }
      if (
        current.agentView?.openSession(session, {
          includeOtherWorkspaces: true,
          options,
        })
      ) {
        return;
      }
      // 이 창이 아직 모르는 session은 toast [Open]과 같은 길로 찾는다.
      runToastAction({
        kind: "session",
        session,
        ...(current.machine === null ? {} : { machine: current.machine }),
      });
    },
    [project, workflow],
  );
  return (
    <WorkflowPage
      project={project}
      workflow={workflow}
      source={host.props.source}
      faceOf={faceOf}
      onOpenFile={openWorkflowFile}
      onOpenSession={openWorkflowSession}
      onStartRun={openWorkflowRunDesk}
    />
  );
}
