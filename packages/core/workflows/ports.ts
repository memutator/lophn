import type { Result } from "../../base/mod.ts";
import type { Id } from "../../protocol/base/mod.ts";
import type {
  CallableAgentOption,
  WorkflowExportFile,
} from "../../protocol/workflows/mod.ts";

// workflows 폴더의 하위 폴더 하나. declaration은 workflow.yaml의 글, doc은 workflow.md의 글이다(없으면 null).
export type DefinitionFile = {
  name: string;
  id?: string; // ledger가 이 폴더에 준 정의 id(`workflow_definitions`)
  folder?: string; // 폴더의 절대 경로
  declaration: string | null;
  doc: string | null;
};

// 정의 id를 푸는 동기 reader다. id는 ledger 표(`workflow_definitions`)에 있다. writer·reader Worker 안의 선언(`workflowObjects`)이 쓴다.
export type WorkflowDirectory = {
  // (project id, 이름)의 정의 id. lophn이 아직 못 본 폴더면 null.
  idOf(project: string, name: string): string | null;
  // id의 정의 자리. 없으면 null. 폴더가 아직 있는지는 보지 않는다.
  where(id: string): { project: string; name: string } | null;
  // project의 이름(사람이 보는 `<project 이름>/<name>`의 앞). 모르면 null.
  projectName(project: string): string | null;
};

// 정의 id를 쓰는 길이다(main thread). 구현은 조립이 ledger를 짧게 열어 끼운다.
export type WorkflowDefinitions = {
  // 폴더가 있는 정의에 id를 준다. 이미 준 이름은 그 id 그대로다.
  ensure(
    project: string,
    names: readonly string[],
  ): Result<Record<string, string>>;
  // 폴더 이름을 바꾼 뒤 id의 이름 칸을 맞춘다.
  rename(project: string, from: string, to: string): Result<void>;
  // id의 정의 자리. 없으면 null.
  where(id: string): { project: string; name: string } | null;
};

export type WorkflowFiles = {
  list(project: Id<"prj">): Promise<Result<DefinitionFile[]>>;
  rename(project: Id<"prj">, from: string, to: string): Promise<Result<void>>;
  setCoordinator(
    project: Id<"prj">,
    workflow: string,
    coordinator: string,
  ): Promise<Result<void>>;
  remove(project: Id<"prj">, name: string): Promise<Result<void>>;
  exportBundle(
    project: Id<"prj">,
    name: string,
  ): Promise<Result<WorkflowExportFile[]>>;
  importBundle(
    project: Id<"prj">,
    name: string,
    files: readonly WorkflowExportFile[],
    options?: { overwrite?: boolean },
  ): Promise<Result<{ files_written: number }>>;
};

export type WorkflowProjects = {
  // prj id 또는 project 이름. 없으면 not_found, 이름이 여럿이면 invalid_input.
  resolve(ref: string): Promise<Result<{ id: Id<"prj">; name: string }>>;
};

export type WorkflowAgents = {
  // coordinator와 시작 폼의 agent 입력 칸에 보일, 그 project에서 부를 수 있는 agent.
  listCallable(project: Id<"prj">): Promise<Result<CallableAgentOption[]>>;
};

// 정의를 object 그래프로 지운다(정의 id 행과 그것을 가리키는 것). 폴더는 그 뒤에 service가 지운다.
export type WorkflowObjects = {
  remove(id: string): Promise<Result<void>>;
};
