// 작업대가 읽는 통로. projects get·문서 목록 read 결과와
// layout 저장·복원만 담는다.
// core를 직접 부르지 않고 화면이 주입한 통로만 쓴다.
import type { CleanUpMode } from "../../../protocol/base/follow-ups.ts";
import type {
  ExportEnvironment,
  SettingsExportDependency,
  SettingsExportKind,
} from "../../../protocol/folder/settings-export.ts";
import type { WorkflowInputsDeclaration } from "../../../protocol/workflows/inputs.ts";
import type { CallableAgentOption } from "../../../protocol/workflows/routes.ts";
import type { FileFailure } from "../../ipc/files.ts";
import type { LayoutSource } from "../shell/layout-source.ts";
import type { AgentsSource } from "./agents/source.ts";
import type { FileSearchSource } from "./search/source.ts";

/** 연결 폴더. */
export interface ProjectFolderView {
  readonly path: string;
  /** 디스크에서 찾을 수 있는가. false면 sidebar가 "찾을 수 없음"을 보인다. */
  readonly found: boolean;
}

/** projects.get 결과에서 작업대가 쓰는 부분. */
export interface ProjectView {
  readonly id: string;
  /** 기계를 넘는 id(`pri_`). 앱 화면의 `place.workspace`로 간다. */
  readonly identity: string;
  /** 이 project가 전에 가졌던 `identity`(오래된 것이 앞). 앱 화면의 `place.workspace`로 간다. */
  readonly formerIdentities: readonly string[];
  readonly title: string;
  readonly folders: readonly ProjectFolderView[];
}

/** 폴더 한 단계의 항목. 이름순이다. */
export interface FolderEntry {
  readonly name: string;
  readonly kind: "file" | "folder";
}

/** 프로젝트 폴더에서 문서로 잡힌 파일. 경로는 등록 폴더 기준 상대 경로다. */
export interface FileRow {
  /** 이 파일이 속한 등록 폴더 경로. sidebar가 폴더 아래에 문서를 보일 때 쓴다. */
  readonly folder?: string;
  readonly path: string;
  readonly document: string;
  readonly title: string;
}

/** 파일 tree를 바꾸는 일의 결과. 실패는 main이 돌려준 code다. */
export type FileOpResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly code: FileFailure };

/** coordinator와 workflow `agent` 입력 칸의 선택지. */
export type CallableAgentOptionView = Readonly<CallableAgentOption>;

/** `workflows` 목록의 한 줄(정의 하나). 시작하지 못하는 정의도 `problem`과 함께 남겨 자리를 잃지 않게 한다. */
export interface WorkflowEntryView {
  /** 정의의 id(`wfl_...`). desk와 탭의 key다. 이름을 바꿔도 그대로다. workflow.yaml을 읽지 못한 폴더는 null이다. */
  readonly id: string | null;
  /** 보이는 이름 `<project 이름>/<name>`. 시작 입력으로도 쓴다. */
  readonly key: string;
  /** prj id. */
  readonly project: string;
  /** workflow의 지금 이름(slug). */
  readonly name: string;
  /** workflow 폴더의 절대 경로(편집기 탭에서 workflow.md·workflow.yaml을 열 때 쓴다). */
  readonly folder?: string;
  /** workflow.md의 내용. */
  readonly doc?: string;
  readonly startable: boolean;
  /** 조율하는 agent의 handle. 선언에 없으면 null이다. */
  readonly coordinator: string | null;
  readonly agents?: readonly string[];
  readonly problem: {
    readonly reason: string;
    readonly message: string;
  } | null;
  /** 시작 입력 폼 정의. 없으면 덧붙이는 말 칸만 보인다. */
  readonly inputs?: WorkflowInputsDeclaration;
}

export type ReadResult<T> =
  | { ok: true; value: T }
  | {
      ok: false;
      message: string;
      details?: Readonly<Record<string, unknown>>;
    };

/** `workflows(project)` 결과. 목록 외에 `agent` 입력용 callable agent 목록을 함께 싣는다. */
export type WorkflowListResult =
  | {
      readonly ok: true;
      readonly value: readonly WorkflowEntryView[];
      readonly callableAgents?: readonly CallableAgentOptionView[];
    }
  | { readonly ok: false; readonly message: string };

export interface WorkspaceSource {
  project(id: string): Promise<ReadResult<ProjectView>>;
  /** active project 목록. 상단 바의 project selector가 읽는다. */
  projects(): Promise<ReadResult<readonly { id: string; title: string }[]>>;
  /** 다른 기계의 workspace다. Explorer가 polling 간격을 늦추고 OS 전용 동작을 숨긴다. */
  readonly remote?: boolean;
  /** 폴더 한 단계를 디스크에서 읽는다(절대 경로). Explorer가 폴더를 펼칠 때 그 폴더만 부른다. */
  list(
    path: string,
    options?: { readonly force?: boolean },
  ): Promise<ReadResult<readonly FolderEntry[]>>;
  /** 이미 cache된 폴더 항목을 0ms로 꺼낸다(원격 Explorer SWR). 없으면 undefined. */
  listCached?(path: string): readonly FolderEntry[] | undefined;
  /** 원격 폴더의 background 갱신이 바뀐 항목을 받았을 때 알린다. */
  onDirectoryUpdated?(
    listener: (path: string, entries: readonly FolderEntry[]) => void,
  ): () => void;
  /** 다른 기계 workspace에서 project의 worktree 경로를 등록 폴더처럼 읽고 쓰게 알린다. 이 컴퓨터는 main이 core에서 읽어 없다. */
  registerRoots?(project: string, paths: readonly string[]): void;
  /** 새 파일·폴더. 없는 위쪽 폴더도 만들고, 이미 있으면 `conflict`다(덮어쓰지 않는다). */
  create(path: string, kind: "file" | "folder"): Promise<FileOpResult>;
  /** 이름 바꾸기이자 옮기기. 대상이 있으면 `conflict`, 폴더를 자기 안으로 옮기면 `invalid_input`이다. */
  rename(from: string, to: string): Promise<FileOpResult>;
  /** 붙여넣기·복제. `to`가 이미 있으면 `conflict`이고 아무것도 덮지 않는다. `to`가 `from` 안이면 `invalid_input`. */
  copy(from: string, to: string): Promise<FileOpResult>;
  /** 붙여넣은 바이트(클립보드 이미지)로 새 file만 만든다. 이미 있으면 `conflict`다. */
  writeBytes(path: string, bytes: Uint8Array): Promise<FileOpResult>;
  /** OS 휴지통으로 보낸다. 휴지통을 못 쓰면 `unavailable`이고 지우지 않는다. */
  trash(path: string): Promise<FileOpResult>;
  /** OS 파일 관리자에서 보인다. */
  reveal(path: string): Promise<FileOpResult>;
  /**
   * 연결 폴더를 더한다. OS 선택기로 폴더를 고르고 project에 잇는다. 사람이 선택기를 닫으면 `null`이고 아무것도 바꾸지 않는다.
   * 이미 있거나 겹치는 폴더는 core가 `invalid_input`으로 거절한다.
   */
  addFolder(project: string): Promise<ReadResult<ProjectView | null>>;
  /** 연결 폴더 하나를 project에서 뺀다. 디스크의 폴더는 그대로 둔다. */
  removeFolder(project: string, path: string): Promise<ReadResult<ProjectView>>;
  /**
   * Agents 탭과 sidebar의 Agents 묶음의 통로. 없으면 그 탭과 여는 길을 두지
   * 않는다. coreWorkspaceSource가 core 통로를 넣고 mock 모드는 fake를 넣는다.
   */
  readonly agentsSource?: AgentsSource;
  /** project 키워드 검색 통로. 없으면 Search 탭과 여는 길을 두지 않는다. */
  readonly searchSource?: FileSearchSource;
  /** workflow 정의 목록. 틀린 선언도 이유와 함께 담긴다. 읽기 실패를 빈 목록으로 돌려주지 않는다. */
  workflows(project: string): Promise<WorkflowListResult>;
  setWorkflowCoordinator?(input: {
    readonly project: string;
    readonly workflow: string;
    readonly coordinator: string;
  }): Promise<ReadResult<{ readonly coordinator: string }>>;
  /** workflow 폴더와 관련 job·layout 이름을 바꾼다. */
  renameWorkflow?(input: {
    readonly project: string;
    readonly from: string;
    readonly to: string;
  }): Promise<ReadResult<{ readonly from: string; readonly to: string }>>;
  /** workflow 폴더·관련 job을 지우고 clean_up에 따라 follow-up/handoff를 연다. */
  deleteWorkflow?(input: {
    readonly project: string;
    readonly name: string;
    readonly cleanUp?: CleanUpMode;
  }): Promise<ReadResult<{ readonly handoff_session: string | null }>>;
  /** workflow·agent·skill·project_command·permission_rules를 대상 컴퓨터(온라인·오프라인 모두)로 보낸다(`settings_export/send`). */
  sendSettingsExport?(input: {
    readonly to: string;
    readonly items: readonly {
      readonly kind: SettingsExportKind;
      readonly id: string;
    }[];
    readonly project?: string;
    readonly note?: string;
  }): Promise<
    ReadResult<{
      readonly batch: string;
      readonly to_machine: string;
      readonly delivery_state: "queued" | "held_at_hub" | "delivered";
      readonly item_count: number;
      readonly dependencies: readonly SettingsExportDependency[];
      readonly environment: ExportEnvironment | null;
    }>
  >;
  /** 팔레트 파일 묶음. 문서로 잡힌 파일만 탭으로 열 수 있다. */
  files(project: string): Promise<ReadResult<readonly FileRow[]>>;
  /** workspace(project)의 desk layout 읽기와 저장. */
  readonly layout: LayoutSource;
}
