// WorkspaceSource의 메모리 구현. dev seed와 화면 시험이 쓴다. 연결 폴더 둘(하위 폴더 하나 포함)과 폴더별
// 파일 tree를 갖고, `list(path)`가 폴더 한 단계씩 돌려준다. 문서 목록은 비어 있고 layout은 저장만 받는다.
import {
  createLayoutSource,
  memoryWorkspaceLayoutBridge,
} from "../shell/layout-source.ts";
import { fakeFileSearchSource } from "./search/fake-source.ts";
import type {
  CallableAgentOptionView,
  FolderEntry,
  ProjectFolderView,
  ReadResult,
  WorkflowEntryView,
  WorkspaceSource,
} from "./source.ts";

/** 파일 tree 한 노드. `children`이 있으면 폴더다. */
type Node = { readonly name: string; readonly children?: readonly Node[] };

const file = (name: string): Node => ({ name });
const folder = (name: string, ...children: Node[]): Node => ({
  name,
  children,
});

export const FAKE_PROJECT_FOLDER = "/home/mina/work/phroner";
export const FAKE_NOTES_FOLDER = "/home/mina/notes/phroner";

const PHRONER: readonly Node[] = [
  folder("assets", file("chest-layout.png")),
  folder("docs", file("notes.md")),
  folder(
    "eval",
    folder(
      "experiments",
      file("exp-008-query-tools.md"),
      file("exp-012-ftb-quests-021-q8.md"),
    ),
    folder("rubrics", file("query-hygiene.json")),
    folder("scenarios", folder("query-leave-still", file("r1.yaml"))),
  ),
  folder("loop", folder("findings", file("F-009.md"), file("F-010.md"))),
  folder("reports", file("weekly-12.pdf")),
  file("LOPHN.md"),
];

const NOTES: readonly Node[] = [
  folder("meetings", file("2026-10-12.md"), file("2026-10-05.md")),
  file("ideas.md"),
  file("todo.md"),
];

const PROJECT = "prj_01h455vb4pex5v6nkc6gd5fd00";

export const FAKE_CALLABLE_AGENTS: readonly CallableAgentOptionView[] = [
  { name: "lophn", label: "lophn", kind: "lophn" },
  { name: "Eval analyst", label: "Eval analyst", kind: "project" },
  { name: "coding_codex", label: "Codex coder", kind: "coding" },
];

const folderOf = (name: string) =>
  `${FAKE_PROJECT_FOLDER}/.lophn/workflows/${name}`;

export const FAKE_WORKFLOWS: readonly WorkflowEntryView[] = [
  {
    id: "wfl_fakeevalloop",
    key: "phroner/eval-loop",
    project: PROJECT,
    name: "eval-loop",
    folder: folderOf("eval-loop"),
    doc: "# Eval loop\n\nPlan an experiment, hand the run to the analyst, then ask the human to review before writing the report.\n\n1. Plan the experiment from the request.\n2. Call **Eval analyst** to run it.\n3. Ask the human to accept or send it back.\n4. Write the report.",
    startable: true,
    coordinator: "lophn",
    problem: null,
  },
  {
    id: "wfl_fakeexperimentsuite",
    key: "phroner/experiment-suite",
    project: PROJECT,
    name: "experiment-suite",
    folder: folderOf("experiment-suite"),
    doc: "# Experiment suite\n\nRun the chosen suites, then have the reviewer check the output and write a summary to the output folder.",
    startable: true,
    coordinator: "lophn",
    problem: null,
    inputs: {
      mode: {
        type: "select",
        label: "Mode",
        description: "How broad the experiment run should be.",
        required: true,
        default: "quick",
        options: [
          { value: "quick", label: "Quick smoke" },
          { value: "full", label: "Full sweep" },
          { value: "custom", label: "Custom" },
        ],
      },
      suites: {
        type: "multiselect",
        label: "Suites",
        description: "Scenario groups to include in this run.",
        required: true,
        default: ["quests"],
        options: ["quests", "inventory", "routing", "hygiene"],
      },
      repeats: {
        type: "number",
        label: "Repeats",
        description: "Attempts per scenario.",
        required: true,
        default: 2,
        min: 1,
        max: 10,
        when: { field: "mode", in: ["full", "custom"] },
      },
      use_custom_agent: {
        type: "boolean",
        label: "Override reviewer",
        description: "Pick a specific callable agent for review.",
        default: false,
      },
      reviewer: {
        type: "agent",
        label: "Reviewer agent",
        description: "Agent that reviews the experiment output.",
        required: true,
        when: { field: "use_custom_agent", truthy: true },
      },
      rubric_path: {
        type: "path",
        kind: "file",
        label: "Rubric file",
        description: "Scoring rubric file for custom runs.",
        placeholder: "eval/rubrics/query-hygiene.json",
        required: true,
        when: { field: "mode", equals: "custom" },
      },
      output_dir: {
        type: "path",
        kind: "dir",
        label: "Output folder",
        description: "Directory where run outputs are written.",
        default: "eval/results",
      },
      tag: {
        type: "string",
        label: "Run tag",
        description: "Optional short label attached to this run.",
        placeholder: "exp-016",
      },
      notes: {
        type: "text",
        label: "Notes",
        description: "Additional guidance passed to the first step.",
        placeholder: "Constraints, hypotheses, or focus areas...",
      },
    },
  },
  {
    id: "wfl_fakenocoordinator",
    key: "phroner/paper-review",
    project: PROJECT,
    name: "paper-review",
    folder: folderOf("paper-review"),
    doc: "# Paper review\n\nRead the paper and list the claims that need a second look.",
    startable: false,
    coordinator: null,
    problem: {
      reason: "no_coordinator",
      message: "workflow.yaml has no coordinator.",
    },
  },
  {
    id: "wfl_fakebadinputs",
    key: "phroner/bad-inputs",
    project: PROJECT,
    name: "bad-inputs",
    folder: folderOf("bad-inputs"),
    startable: false,
    coordinator: "lophn",
    problem: {
      reason: "invalid_inputs",
      message: "inputs.mode: select requires non-empty options",
    },
  },
  {
    id: null,
    key: "phroner/broken-draft",
    project: PROJECT,
    name: "broken-draft",
    folder: folderOf("broken-draft"),
    startable: false,
    coordinator: null,
    problem: {
      reason: "invalid_yaml",
      message: "workflow.yaml could not be parsed.",
    },
  },
];

const FOLDERS: readonly ProjectFolderView[] = [
  { path: FAKE_PROJECT_FOLDER, found: true },
  { path: FAKE_NOTES_FOLDER, found: true },
];

// source 하나가 자기 tree를 갖는다. 만들기·이름 바꾸기·지우기가 이 메모리 tree를 바꾼다.
type Tree = { name: string; children?: Tree[] };
type Mount = { readonly path: string; readonly nodes: Tree[] };

const clone = (nodes: readonly Node[]): Tree[] =>
  nodes.map((node) => ({
    name: node.name,
    ...(node.children === undefined ? {} : { children: clone(node.children) }),
  }));

const parts = (path: string) => path.split("/").filter((part) => part !== "");

function mountOf(mounts: readonly Mount[], path: string): Mount | undefined {
  return mounts.find(
    (item) => path === item.path || path.startsWith(`${item.path}/`),
  );
}

/** 폴더의 항목들. 폴더가 아니거나 없으면 undefined. */
function find(mounts: readonly Mount[], path: string): Tree[] | undefined {
  const mount = mountOf(mounts, path);
  if (mount === undefined) return undefined;
  let nodes = mount.nodes;
  for (const name of parts(path.slice(mount.path.length))) {
    const next = nodes.find((node) => node.name === name)?.children;
    if (next === undefined) return undefined;
    nodes = next;
  }
  return nodes;
}

interface FakeWorkspaceOptions {
  /** 디스크에서 사라진 것으로 보일 연결 폴더 경로. */
  readonly missing?: readonly string[];
  /** 읽기에 실패하는 폴더 경로. */
  readonly failing?: readonly string[];
  /** workflow 정의 목록. project와 상관없이 그대로 돌려준다. 기본은 FAKE_WORKFLOWS다. */
  readonly workflows?: readonly WorkflowEntryView[];
  /** `agent` 입력 칸 선택지. 기본은 FAKE_CALLABLE_AGENTS다. */
  readonly callableAgents?: readonly CallableAgentOptionView[];
}

function fakeLayoutSource() {
  const bridge = memoryWorkspaceLayoutBridge();
  return createLayoutSource(() => bridge);
}

export function fakeWorkspaceSource(
  options: FakeWorkspaceOptions = {},
): WorkspaceSource {
  const missing = options.missing ?? [];
  const failing = options.failing ?? [];
  const mounts: Mount[] = [
    { path: FAKE_PROJECT_FOLDER, nodes: clone(PHRONER) },
    { path: FAKE_NOTES_FOLDER, nodes: clone(NOTES) },
  ];
  const dirOf = (path: string) => path.slice(0, path.lastIndexOf("/"));
  const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);
  const fail = (code: "conflict" | "not_found" | "invalid_input") =>
    Promise.resolve({ ok: false, code } as const);
  const done = Promise.resolve({ ok: true } as const);
  return {
    searchSource: fakeFileSearchSource(),
    project: (id) =>
      Promise.resolve({
        ok: true,
        value: {
          id,
          identity: "pri_01h455vb4pex5v6nkc6gd5fe01",
          formerIdentities: [],
          title: "phroner",
          folders: FOLDERS.map((item) => ({
            ...item,
            found: !missing.includes(item.path),
          })),
        },
      }),
    addFolder: () => Promise.resolve({ ok: true, value: null }),
    removeFolder: (id, path) =>
      Promise.resolve({
        ok: true,
        value: {
          id,
          identity: "pri_01h455vb4pex5v6nkc6gd5fe01",
          formerIdentities: [],
          title: "phroner",
          folders: FOLDERS.filter((item) => item.path !== path),
        },
      }),
    projects: () =>
      Promise.resolve({
        ok: true,
        value: [
          { id: PROJECT, title: "phroner" },
          { id: "prj_01h455vb4pex5v6nkc6gd5fd01", title: "grocery-budget" },
          { id: "prj_01h455vb4pex5v6nkc6gd5fd02", title: "eval-lab" },
        ],
      }),
    list(path): Promise<ReadResult<readonly FolderEntry[]>> {
      const nodes = find(mounts, path);
      if (nodes === undefined || failing.includes(path)) {
        return Promise.resolve({ ok: false, message: "not_found" });
      }
      return Promise.resolve({
        ok: true,
        value: nodes
          .map((node) => ({
            name: node.name,
            kind:
              node.children === undefined
                ? ("file" as const)
                : ("folder" as const),
          }))
          .sort((a, b) =>
            a.kind !== b.kind
              ? a.kind === "folder"
                ? -1
                : 1
              : a.name.localeCompare(b.name),
          ),
      });
    },
    create(path, kind) {
      const mount = mountOf(mounts, path);
      if (mount === undefined) return fail("not_found");
      let nodes = mount.nodes;
      const names = parts(path.slice(mount.path.length));
      for (const [at, name] of names.entries()) {
        const last = at === names.length - 1;
        const hit = nodes.find((node) => node.name === name);
        if (last) {
          if (hit !== undefined) return fail("conflict");
          nodes.push(kind === "folder" ? { name, children: [] } : { name });
        } else if (hit === undefined) {
          const made: Tree = { name, children: [] };
          nodes.push(made);
          nodes = made.children!;
        } else if (hit.children === undefined) return fail("conflict");
        else nodes = hit.children;
      }
      return done;
    },
    rename(from, to) {
      if (to === from || to.startsWith(`${from}/`)) {
        return to === from ? done : fail("invalid_input");
      }
      const source = find(mounts, dirOf(from));
      const target = find(mounts, dirOf(to));
      const node = source?.find((item) => item.name === nameOf(from));
      if (source === undefined || target === undefined || node === undefined) {
        return fail("not_found");
      }
      if (target.some((item) => item.name === nameOf(to))) {
        return fail("conflict");
      }
      source.splice(source.indexOf(node), 1);
      target.push({ ...node, name: nameOf(to) });
      return done;
    },
    copy(from, to) {
      if (to.startsWith(`${from}/`)) return fail("invalid_input");
      const source = find(mounts, dirOf(from));
      const target = find(mounts, dirOf(to));
      const node = source?.find((item) => item.name === nameOf(from));
      if (source === undefined || target === undefined || node === undefined) {
        return fail("not_found");
      }
      if (target.some((item) => item.name === nameOf(to))) {
        return fail("conflict");
      }
      target.push(...clone([node]));
      return done;
    },
    writeBytes(path) {
      const parent = find(mounts, dirOf(path));
      if (parent === undefined) return fail("not_found");
      const name = nameOf(path);
      if (parent.some((item) => item.name === name)) return fail("conflict");
      parent.push({ name });
      return done;
    },
    trash(path) {
      const siblings = find(mounts, dirOf(path));
      const at = siblings?.findIndex((item) => item.name === nameOf(path));
      if (siblings === undefined || at === undefined || at < 0) {
        return fail("not_found");
      }
      siblings.splice(at, 1);
      return done;
    },
    reveal: () => done,
    workflows: () =>
      Promise.resolve({
        ok: true,
        value: options.workflows ?? FAKE_WORKFLOWS,
        callableAgents: options.callableAgents ?? FAKE_CALLABLE_AGENTS,
      }),
    renameWorkflow: ({ from, to }) =>
      Promise.resolve({ ok: true, value: { from, to } }),
    deleteWorkflow: () =>
      Promise.resolve({ ok: true, value: { handoff_session: null } }),
    sendSettingsExport: ({ to, items }) =>
      Promise.resolve({
        ok: true,
        value: {
          batch: "stg_01jd0000000000000000000001",
          to_machine: to,
          delivery_state: "held_at_hub",
          item_count: items.length,
          dependencies: [],
          environment: null,
        },
      }),
    files: () => Promise.resolve({ ok: true, value: [] }),
    layout: fakeLayoutSource(),
  };
}
