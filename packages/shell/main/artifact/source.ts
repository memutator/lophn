// artifact 탭이 열 대상(artifact 또는 사람의 .html)을 root와 입구 file로 푼다.
// file 시스템은 인자로 받는다. renderer가 사람의 폴더 어느 곳이든 열 수 있어서 file 대상은
// project 폴더 안인지 보지 않는다. artifact는 project나 앱 자리의 artifacts 폴더 안만 연다.
import type { Stats } from "node:fs";
import { lstat, open, readdir, realpath, stat } from "node:fs/promises";
import { basename, dirname, extname, isAbsolute, join, sep } from "node:path";

import { err, ok, type Result } from "../../../base/result.ts";
import { artifactNameSchema, workflowIdSchema } from "../../ipc/artifact.ts";
import {
  ARTIFACT_ENTRY,
  type ArtifactWorkspace,
  artifactWorkspaceOf,
  artifactsFolder,
} from "../../../protocol/projects/artifact.ts";
import {
  WORKFLOW_ARTIFACT_ENTRY,
  WORKFLOW_DECLARATION_FILE,
  workflowArtifactFolder,
  workflowsFolder,
} from "../../../protocol/workflows/paths.ts";

export type ArtifactSource =
  | { kind: "artifact"; project: string; name: string; machine?: string }
  | { kind: "artifact"; app: string; name: string; machine?: string }
  | { kind: "file"; project: string; path: string }
  | {
      kind: "workflow";
      project: string;
      workflow: string;
      view: "static" | "instance";
      instance?: string;
    };

export type ResolvedSource = {
  root: string;
  entry: string;
  file: string;
  name: string | null;
  /** root가 같아도 host를 가르는 값. workflow instance view의 instance id, 아니면 null. */
  scope: string | null;
  /** 다른 컴퓨터의 artifact면 그 대상. root는 이 컴퓨터의 폴더가 아니라 쓰이지 않는다. */
  remote?: RemoteArtifact;
};

export type RemoteArtifact = {
  machine: string;
  workspace: ArtifactWorkspace;
  name: string;
};

export type ArtifactFs = {
  realpath(path: string): Promise<string>;
  stat(path: string): Promise<Pick<Stats, "isFile">>;
  lstat(path: string): Promise<Pick<Stats, "isFile" | "isDirectory" | "mtime">>;
  readdir(path: string): Promise<string[]>;
  /** 앞 `bytes`만 읽어 글로 돌려준다. */
  readHead(path: string, bytes: number): Promise<string>;
};

export const nodeArtifactFs: ArtifactFs = {
  realpath,
  stat,
  lstat,
  readdir,
  async readHead(path, bytes) {
    const handle = await open(path, "r");
    try {
      const buffer = new Uint8Array(bytes);
      const { bytesRead } = await handle.read(buffer, 0, bytes, 0);
      return new TextDecoder().decode(buffer.subarray(0, bytesRead));
    } finally {
      await handle.close();
    }
  },
};

export async function resolveSource(
  dataRoot: string,
  source: ArtifactSource,
  fs: ArtifactFs,
): Promise<Result<ResolvedSource>> {
  if (source.kind === "file") return await resolveFile(source.path, fs);
  if (source.kind === "workflow") {
    return await resolveWorkflow(dataRoot, source, fs);
  }
  if (!artifactNameSchema.safeParse(source.name).success) {
    return err({ code: "invalid_input", message: "invalid artifact name" });
  }
  const folder = artifactsFolder(dataRoot, artifactWorkspaceOf(source));
  try {
    const root = await fs.realpath(join(folder, source.name));
    // artifact 폴더가 artifacts 밖을 가리키는 symlink면 닫는다.
    if (!root.startsWith((await fs.realpath(folder)) + sep)) return notFound();
    const file = join(root, ARTIFACT_ENTRY);
    if (!(await fs.lstat(file)).isFile()) return notFound();
    return ok({
      root,
      entry: ARTIFACT_ENTRY,
      file,
      name: source.name,
      scope: null,
    });
  } catch {
    return notFound();
  }
}

// 정의 id가 적힌 workflow 폴더의 지금 이름이다. 이름을 바꿔도 id는 workflow.yaml에 남아 따라간다.
async function folderOfWorkflow(
  dataRoot: string,
  project: string,
  workflow: string,
  fs: ArtifactFs,
): Promise<string | null> {
  const wanted = new RegExp(`^id:\\s*["']?${workflow}\\b`, "m");
  for (const name of await fs.readdir(workflowsFolder(dataRoot, project))) {
    try {
      const head = await fs.readHead(
        join(
          workflowsFolder(dataRoot, project),
          name,
          WORKFLOW_DECLARATION_FILE,
        ),
        4096,
      );
      if (wanted.test(head)) return name;
    } catch {
      // workflow.yaml이 없는 폴더는 건너뛴다.
    }
  }
  return null;
}

async function resolveWorkflow(
  dataRoot: string,
  source: Extract<ArtifactSource, { kind: "workflow" }>,
  fs: ArtifactFs,
): Promise<Result<ResolvedSource>> {
  const { project, workflow, view, instance } = source;
  if (
    !workflowIdSchema.safeParse(workflow).success ||
    (view === "instance") !== (instance !== undefined)
  ) {
    return err({ code: "invalid_input", message: "invalid workflow source" });
  }
  try {
    const name = await folderOfWorkflow(dataRoot, project, workflow, fs);
    if (name === null) return notFound();
    const root = await fs.realpath(
      workflowArtifactFolder(dataRoot, project, name, view),
    );
    // AI가 쓴 root가 그 project의 workflows 밖(사람의 다른 폴더)을 가리키면 닫는다.
    const folder = await fs.realpath(workflowsFolder(dataRoot, project));
    if (!root.startsWith(folder + sep)) return notFound();
    const file = join(root, WORKFLOW_ARTIFACT_ENTRY);
    if (!(await fs.lstat(file)).isFile()) return notFound();
    return ok({
      root,
      entry: WORKFLOW_ARTIFACT_ENTRY,
      file,
      name,
      scope: instance ?? null,
    });
  } catch {
    return notFound();
  }
}

async function resolveFile(
  path: string,
  fs: ArtifactFs,
): Promise<Result<ResolvedSource>> {
  const ext = extname(path).toLowerCase();
  if (!isAbsolute(path) || (ext !== ".html" && ext !== ".htm")) {
    return err({
      code: "invalid_input",
      message: "not an absolute .html path",
    });
  }
  try {
    const file = await fs.realpath(path);
    if (!(await fs.stat(file)).isFile()) return notFound();
    return ok({
      root: dirname(file),
      entry: basename(file),
      file,
      name: null,
      scope: null,
    });
  } catch {
    return notFound();
  }
}

function notFound(): Result<never> {
  return err({ code: "not_found", message: "artifact not found" });
}
