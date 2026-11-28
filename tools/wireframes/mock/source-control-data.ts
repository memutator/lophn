// Source Control 패널 gallery의 고정 data: 체크아웃 상태 몇 가지, 커밋 기록, 브랜치, worktree 한 줄.
// `fakeSourceControlCore`가 이것으로 `source_control/*` read를 답한다(쓰기는 답하지 않아 unavailable이다).
import {
  type SourceControlBranch,
  type SourceControlCommit,
  type SourceControlFile,
  sourceControlBranches,
  sourceControlLog,
  sourceControlShow,
  sourceControlStatus,
} from "../../../packages/protocol/projects/source-control.ts";
import {
  DEFAULT_WORKTREE_SETTINGS,
  type WorktreeEntry,
} from "../../../packages/protocol/projects/worktrees.ts";
import type { CoreSource } from "../../../packages/shell/renderer/desktop/connection/connection.ts";
import {
  createFakeSource,
  fakeAnswer,
} from "../../../packages/shell/renderer/desktop/connection/events/fake-source.ts";
import type { SourceControlStatusValue } from "../../../packages/shell/renderer/workspace/worktrees/source.ts";
import type { ProjectWorktrees } from "../../../packages/shell/renderer/workspace/worktrees/use-worktrees.ts";

export const SC_FOLDER = "/home/mina/Documents/grocery";
export const SC_WORKTREE = "wkt_01jz0000000000000000000001";
const WORKTREE_PATH = "/home/mina/.lophn/worktrees/grocery/receipt-import";

function file(
  path: string,
  how: "staged" | "modified" | "deleted" | "untracked" | "conflicted",
  stat?: readonly [number, number],
  code = "M",
): SourceControlFile {
  const lines =
    stat === undefined ? null : { additions: stat[0], deletions: stat[1] };
  return {
    path,
    index_status:
      how === "staged"
        ? code
        : how === "untracked"
          ? "?"
          : how === "conflicted"
            ? "U"
            : " ",
    worktree_status:
      how === "modified"
        ? "M"
        : how === "deleted"
          ? "D"
          : how === "untracked"
            ? "?"
            : how === "conflicted"
              ? "U"
              : " ",
    staged: how === "staged",
    unstaged: how === "modified" || how === "deleted",
    untracked: how === "untracked",
    conflicted: how === "conflicted",
    staged_stat: how === "staged" ? lines : null,
    unstaged_stat: how === "modified" || how === "deleted" ? lines : null,
  };
}

const CLEAN: SourceControlStatusValue = {
  cwd: SC_FOLDER,
  branch: "main",
  detached: false,
  head_sha: "4f2c9d1e7a3b5c6d8e9f0a1b2c3d4e5f6a7b8c9d",
  upstream: "origin/main",
  ahead: 0,
  behind: 0,
  in_merge: false,
  in_rebase: false,
  in_cherry_pick: false,
  in_revert: false,
  operation: null,
  unborn: false,
  has_remote: true,
  hooks: ["pre-commit"],
  truncated: false,
  files: [],
  can_write: true,
  suggest: { available: true, reason: null },
};

const DIRTY_FILES: SourceControlFile[] = [
  file("src/budget/plan.ts", "staged", [18, 4]),
  file("src/budget/categories.ts", "staged", [42, 0], "A"),
  file("README.md", "modified", [3, 1]),
  file("src/budget/receipts/parse-receipt.ts", "modified", [27, 12]),
  file("src/budget/receipts/legacy-parser.ts", "deleted", [0, 86]),
  file("src/ui/weekly-summary.tsx", "modified", [9, 9]),
  file("notes/week-41.md", "untracked"),
  file("src/budget/receipts/fixtures/costco-2026-11.json", "untracked"),
];

/** 화면이 그릴 체크아웃 상태. 이름이 page의 상황이다. */
export const SC_STATUS = {
  dirty: { ...CLEAN, ahead: 2, files: DIRTY_FILES },
  clean: CLEAN,
  conflict: {
    ...CLEAN,
    in_merge: true,
    operation: "merge",
    files: [
      file("src/budget/plan.ts", "conflicted"),
      file("src/ui/weekly-summary.tsx", "conflicted"),
      file("src/budget/categories.ts", "staged", [42, 0], "A"),
    ],
  },
  worktree: {
    ...CLEAN,
    cwd: WORKTREE_PATH,
    branch: "feat/receipt-import",
    upstream: null,
    ahead: null,
    behind: null,
    files: [
      file("src/budget/receipts/import.ts", "staged", [64, 0], "A"),
      file("src/budget/receipts/parse-receipt.ts", "modified", [11, 3]),
    ],
  },
  readOnly: {
    ...CLEAN,
    behind: 3,
    can_write: false,
    suggest: { available: false, reason: null },
    files: [
      file("README.md", "modified", [3, 1]),
      file("src/budget/plan.ts", "modified", [18, 4]),
    ],
  },
} satisfies Record<string, SourceControlStatusValue>;

const commit = (
  sha: string,
  subject: string,
  authored_at: string,
  refs: string[] = [],
): SourceControlCommit => ({
  sha: `${sha}${"0".repeat(40 - sha.length)}`,
  short_sha: sha,
  parents: [],
  author_name: "Mina",
  author_email: "mina@example.com",
  authored_at,
  subject,
  refs,
});

const COMMITS: SourceControlCommit[] = [
  commit(
    "4f2c9d1",
    "Split the weekly plan by category",
    "2026-11-28T09:12:00Z",
    ["HEAD -> main"],
  ),
  commit(
    "a81e03b",
    "Parse Costco receipts with tax lines",
    "2026-11-27T18:40:00Z",
  ),
  commit("0c7d552", "Add the monthly budget summary", "2026-11-26T11:05:00Z", [
    "origin/main",
  ]),
  commit("e39b1fa", "Start the grocery budget project", "2026-11-20T08:30:00Z"),
];

const branch = (
  name: string,
  rest: Partial<SourceControlBranch> = {},
): SourceControlBranch => ({
  name,
  current: false,
  remote: false,
  upstream: null,
  head_sha: null,
  ahead: null,
  behind: null,
  worktree_path: null,
  ...rest,
});

const BRANCHES: SourceControlBranch[] = [
  branch("main", { current: true, upstream: "origin/main" }),
  branch("feat/receipt-import", { worktree_path: WORKTREE_PATH }),
  branch("fix/tax-rounding"),
  branch("origin/main", { remote: true }),
];

const WORKTREE: WorktreeEntry = {
  record: {
    id: SC_WORKTREE,
    project_id: "prj_01jz0000000000000000000001",
    repo_root: SC_FOLDER,
    git_common_dir: `${SC_FOLDER}/.git`,
    path: WORKTREE_PATH,
    git_admin_name: "receipt-import",
    label: "receipt-import",
    branch: "feat/receipt-import",
    base_ref: "main",
    base_commit: null,
    provenance: "managed",
    status: "ready",
    created_at: "2026-11-27T10:00:00Z",
    updated_at: "2026-11-27T10:00:00Z",
  },
  status: {
    worktree_id: SC_WORKTREE,
    presence: "present",
    branch: "feat/receipt-import",
    detached: false,
    head_sha: null,
    dirty: true,
    staged_count: 1,
    unstaged_count: 1,
    untracked_count: 0,
    conflicted_count: 0,
    ahead: null,
    behind: null,
    updated_at: "2026-11-27T10:00:00Z",
  },
};

/** 고정 worktree 한 줄을 가진 project의 목록. none이면 worktree가 없는 project다. */
export function fakeWorktrees(none = false): ProjectWorktrees {
  const entries = none ? [] : [WORKTREE];
  return {
    entries,
    ready: entries,
    settings: DEFAULT_WORKTREE_SETTINGS,
    canMutate: true,
    loaded: true,
    error: null,
    source: null,
    byId: (id) => entries.find((one) => one.record.id === id),
    byPath: (path) => entries.find((one) => path.startsWith(one.record.path)),
    reload: () => {},
  };
}

/** `source_control/*` read를 고정 data로 답하는 core. status가 null이면 Git 저장소가 아닌 폴더다. */
export function fakeSourceControlCore(
  status: SourceControlStatusValue | null,
): CoreSource {
  const core = createFakeSource({
    snapshots: [],
    consents: [],
    answers: [
      ...(status === null ? [] : [fakeAnswer(sourceControlStatus, status)]),
      fakeAnswer(sourceControlLog, { commits: COMMITS }),
      fakeAnswer(sourceControlShow, ({ sha }) => ({
        commit: {
          ...(COMMITS.find((one) => one.sha === sha) ?? COMMITS[0]!),
          body: "",
        },
        files: [
          {
            path: "src/budget/plan.ts",
            status: "M",
            additions: 18,
            deletions: 4,
          },
          {
            path: "src/budget/categories.ts",
            status: "A",
            additions: 42,
            deletions: 0,
          },
        ],
        diff: "",
        truncated: false,
      })),
      fakeAnswer(sourceControlBranches, {
        current: status?.branch ?? null,
        detached: false,
        branches: BRANCHES,
      }),
    ],
  });
  if (status !== null) return core;
  return {
    ...core,
    call: (input) =>
      input.resource === "source_control" && input.method === "status"
        ? Promise.resolve({
            ok: false,
            error: {
              code: "invalid_input",
              message: "not a git repository",
              details: { reason: "not_git_repository" },
            },
          })
        : core.call(input),
  };
}
