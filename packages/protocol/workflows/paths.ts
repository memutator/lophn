// workflow의 lophn data 자리. shell main이 import하므로 import를 두지 않는다.
// 자리는 `<data>/projects/<prj>/workflows/<name>/`이고 workflow.yaml, workflow.md, coordinator가 쓰는 file이 든다.
export const WORKFLOWS_FOLDER = "workflows";
export const WORKFLOW_DECLARATION_FILE = "workflow.yaml";
export const WORKFLOW_DOC_FILE = "workflow.md";

export function workflowsFolder(dataRoot: string, project: string): string {
  return `${dataRoot}/projects/${project}/${WORKFLOWS_FOLDER}`;
}

export function workflowFolder(
  dataRoot: string,
  project: string,
  name: string,
): string {
  return `${workflowsFolder(dataRoot, project)}/${name}`;
}
