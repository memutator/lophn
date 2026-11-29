// artifact 탭 kind. project나 앱의 artifact(project·app 가운데 하나와 name), 사람의 폴더에 있는 .html(project, path),
// project의 workflow artifact(project, workflow, view[, instance]) 하나를 보인다. layout에는 대상만
// 남기고 title은 page가 알려 주는 대로 탭 이름에 쓴다. view는 다른 탭으로 가도 남기고 숨긴다(BrowserTab과 같다).
import { ArtifactTab } from "../../artifact/artifact-tab.tsx";
import { fileNameOf } from "../../editor/model.ts";
import { artifactIcons } from "../../icons/mod.ts";
import type { ArtifactSource } from "../../../ipc/artifact.ts";
import { artifactWorkspaceOf } from "../../../../protocol/projects/artifact.ts";
import { openBrowserTab } from "./browser.tsx";
import { openFile } from "./document-editor.tsx";
import type { TabHost } from "./host.ts";
import type { TabKindDef } from "./kind.ts";
import type { TabItem } from "../model.ts";
import { showAfter } from "../open-policy.ts";

const artifactKey = (workspace: { kind: string; id: string }, name: string) =>
  `artifact:${workspace.kind}:${workspace.id}:${name}`;

/**
 * 이 창 workspace(project나 앱)의 artifact 탭. 사람이 연 탭의 key는 `artifact:<kind>:<id>:<name>`이고, agent가
 * `lophn tab open --artifact`로 연 탭은 `host:<tab id>`다. home이면 null이다.
 */
export function artifactTab(
  host: TabHost,
  name: string,
  key?: string,
): TabItem | null {
  const { workspace } = host;
  if (workspace.kind === "home") return null;
  return {
    key: key ?? artifactKey(workspace, name),
    kind: "artifact",
    title: name,
    fields: { [workspace.kind]: workspace.id, name },
  };
}

/** 이 창 workspace(project나 앱)의 artifact를 탭으로 연다. 이미 열려 있으면 고르기만 한다. */
export function openArtifact(host: TabHost, name: string): void {
  const open = host
    .windowTabs()
    .find(
      (tab) =>
        tab.kind === "artifact" &&
        tab.key.startsWith("host:") &&
        tab.fields?.name === name,
    );
  const tab = open ?? artifactTab(host, name);
  if (tab !== null) host.openTab(tab);
}

/** 사람의 폴더에 있는 .html을 탭으로 연다(절대 path). `from`은 연 탭의 key다(`showAfter`). */
export function openArtifactFile(
  host: TabHost,
  path: string,
  from?: string,
): void {
  const project = host.projectId;
  if (project === null) return;
  host.openTab(
    {
      key: `artifact-file:${path}`,
      kind: "artifact",
      title: fileNameOf(path),
      fields: { project, path },
    },
    showAfter(host.desk, from),
  );
}

/** project의 workflow artifact를 탭으로 연다. 대상은 정의 id이고 탭 이름은 page의 title을 따른다(없으면 `name`, 정의의 지금 이름). */
export function openWorkflowArtifact(
  host: TabHost,
  open: {
    project: string;
    workflow: string;
    name: string;
    view: "static" | "instance";
    instance?: string;
  },
): void {
  const { project, workflow, view } = open;
  const instance = view === "instance" ? open.instance : undefined;
  host.openTab({
    key: `artifact-workflow:${project}:${workflow}:${view}${
      instance === undefined ? "" : `:${instance}`
    }`,
    kind: "artifact",
    title: open.name,
    fields:
      instance === undefined
        ? { project, workflow, view }
        : { project, workflow, view, instance },
  });
}

// 꼴은 workflow 필드의 유무와 name의 유무로 가른다(project는 file 꼴에도 있다).
function sourceFrom(
  fields: Readonly<Record<string, unknown>>,
): ArtifactSource | null {
  const { app, name, project, path, workflow, view, instance } = fields;
  if (workflow !== undefined) {
    if (typeof project !== "string" || typeof workflow !== "string") {
      return null;
    }
    if (view === "static" && instance === undefined) {
      return { kind: "workflow", project, workflow, view };
    }
    if (view === "instance" && typeof instance === "string") {
      return { kind: "workflow", project, workflow, view, instance };
    }
    return null;
  }
  if (typeof name === "string") {
    if (typeof project === "string") return { kind: "artifact", project, name };
    if (typeof app === "string") return { kind: "artifact", app, name };
    return null;
  }
  if (typeof project === "string" && typeof path === "string") {
    return { kind: "file", project, path };
  }
  return null;
}

function sourceOf(tab: TabItem): ArtifactSource | null {
  return sourceFrom(tab.fields ?? {});
}

export const artifactKind: TabKindDef = {
  // project·앱의 artifact는 다른 컴퓨터의 것도 읽기 전용으로 연다. 디스크 .html과 workflow artifact는 이 컴퓨터만 연다.
  thisComputerOnly: (tab) => sourceOf(tab)?.kind !== "artifact",
  kind: "artifact",
  labelKey: "artifact.label.kind",
  icon: artifactIcons.kind,
  fromStored(stored, { key }) {
    const source = sourceFrom(stored);
    if (source === null) return null;
    const { kind: _kind, ...fields } = source;
    const title =
      source.kind === "artifact"
        ? source.name
        : source.kind === "file"
          ? fileNameOf(source.path)
          : source.workflow;
    return { key, kind: "artifact", title, fields };
  },
  toStored(tab) {
    const source = sourceOf(tab);
    if (source === null) return null;
    const { kind: _kind, ...fields } = source;
    // agent가 연 탭(`host:`)은 core의 탭 표가 core와 같이 사라지므로 사람이 연 탭의 key로 남긴다.
    const key =
      source.kind === "artifact" && tab.key.startsWith("host:")
        ? artifactKey(artifactWorkspaceOf(source), source.name)
        : tab.key;
    return { kind: "artifact", key, ...fields };
  },
  // 옮길 상태가 없다. 받는 창이 다시 연다.
  transfer: () => Promise.resolve({ value: null, views: [] }),
  keep(tab, shown, host) {
    const source = sourceOf(tab);
    if (source === null) return null;
    const agents = host.agentView;
    return (
      <ArtifactTab
        source={source}
        shown={shown}
        keeps={host.viewKeeps}
        keepKey={tab.key}
        owner={tab.owner}
        onTitle={(title) => host.patchTab(tab.key, { title }, { later: true })}
        onOpenLink={(url) => openBrowserTab(host, url)}
        onEditSource={(file) => openFile(host, file, { source: true })}
        workspaceLophnSession={() => agents?.workspaceLophnSession() ?? null}
        agentName={(session) => agents?.nameOf(session)}
        onOpenSession={(session) => agents?.openSession(session)}
      />
    );
  },
};
