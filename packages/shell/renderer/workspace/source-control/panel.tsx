// 오른쪽 sidebar의 Source Control 패널(spec 5.1). 머리 줄 하나(브랜치 고르기, ↑↓, 동기화 단추, ⋯ menu), 커밋 칸, 충돌 안내,
// 바뀐 파일 묶음, Commits 섹션. 보이는 체크아웃은 project의 맨 위 폴더이고, 활성 탭이 lophn worktree에 있거나
// "Show in Source Control"이 worktree를 가리키면 그 worktree다. 쓰기는 모두 core `source_control/*`(사람 자격)이 하고, 패널은 결과를 다시 읽는다.
import { t } from "@lophn/i18n";
import { StatusMark } from "@lophn/ui/feedback";
import { Menu, MenuIcon, type MenuItem, Tooltip } from "@lophn/ui/overlay";
import { Button, Icon, IconButton } from "@lophn/ui/primitives";
import { iconPixels, systemClipboard } from "@lophn/ui/shared";
import {
  type ReactNode,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import type {
  SourceControlFile,
  SourceControlOperation,
} from "../../../../protocol/projects/source-control.ts";
import type { CoreSource } from "../../desktop/connection/connection.ts";
import type { EventClient } from "../../desktop/connection/events/client.ts";
import { useMachineGrant } from "../../desktop/machines/context.tsx";
import {
  actionIcons,
  commonIcons,
  shellIcons,
  sourceControlIcons,
  workspaceIcons,
} from "../../icons/mod.ts";
import { PanelEmpty, PanelSection } from "../../shell/panel-rows.tsx";
import {
  PanelActions,
  PanelTitle,
  RightSidebar,
} from "../../shell/right-sidebar.tsx";
import { type DiffSpec, useWorktreeUi } from "../worktrees/context.tsx";
import {
  type CheckoutRef,
  checkoutKey,
  createSourceControlSource,
  type GitFailure,
  type GitResult,
  sameCheckout,
  targetOf,
} from "../worktrees/source.ts";
import {
  branchLabelOf,
  type ProjectWorktrees,
} from "../worktrees/use-worktrees.ts";
import { BranchPicker } from "./branch-picker.tsx";
import { Changes, type FileAction } from "./changes.tsx";
import { CommitBox } from "./commit-box.tsx";
import { ErrorCard, hintOf } from "./error-card.tsx";
import { History } from "./history.tsx";
import { baseName, groupFiles, type Section } from "./model.ts";
import { ConfirmDialog, DiscardDialog, NameDialog } from "./sc-dialogs.tsx";
import styles from "./source-control.module.css";
import type { SectionKey, SourceControlStore } from "./store.ts";
import { useCheckoutStatus } from "./use-checkout-status.ts";

/** workspace-window가 SidebarCtx로 내리는 것. */
export interface SourceControlPanelDeps {
  readonly store: SourceControlStore;
  /** 활성 탭의 체크아웃. worktree면 그 worktree를 보인다. */
  readonly active: CheckoutRef | null;
  readonly worktrees: ProjectWorktrees;
  readonly core: CoreSource;
  readonly events: EventClient | null;
  /** 다른 컴퓨터의 project. 읽기를 늦추고 허락이 없으면 읽기 전용이다. */
  readonly remote: boolean;
  openDiff(spec: DiffSpec, options: { readonly preview: boolean }): void;
  openFile(path: string, options: { readonly preview: boolean }): void;
  revealInExplorer?(path: string): void;
  /** OS 파일 관리자. 이 컴퓨터의 project만. */
  revealInOs?(path: string): void;
  /** 현재 보고 있는 worktree에 연결된 실행 중 workflow run 목록. */
  linkedWorkflows?(worktreeId: string): readonly {
    readonly id: string;
    readonly workflow: string;
    readonly title: string;
    readonly running: boolean;
  }[];
  /** 연결된 workflow run 탭을 연다. */
  onOpenWorkflowRun?(item: {
    readonly id: string;
    readonly workflow: string;
    readonly title: string;
  }): void;
}

/** 버릴 것: 고른 파일들, 추적하는 파일의 고친 것 전부("tracked"), 추적하지 않는 파일까지 전부("all"). */
type DiscardTarget = readonly SourceControlFile[] | "tracked" | "all";

// `source_control/stage`가 한 번에 받는 path 수.
const STAGE_BATCH = 1000;

type Dialog =
  | {
      readonly kind: "discard";
      readonly files: DiscardTarget;
    }
  | {
      readonly kind: "branch-new";
      readonly name: string;
      readonly from: string | null;
      readonly error: string | null;
    }
  | {
      readonly kind: "branch-rename";
      readonly branch: string;
      readonly error: string | null;
    }
  | {
      readonly kind: "branch-delete";
      readonly branch: string;
      readonly error: string | null;
    };

const joinRel = (root: string, rel: string) =>
  `${root.replace(/\/+$/, "")}/${rel}`;

const opLabel = (op: SourceControlOperation) =>
  t(`source-control.label.op-${op}`);

type SyncOp = "fetch" | "pull" | "push" | "publish";

const SYNC = {
  fetch: {
    icon: sourceControlIcons.fetch,
    label: "source-control.button.fetch",
  },
  pull: { icon: sourceControlIcons.pull, label: "source-control.button.pull" },
  push: { icon: sourceControlIcons.push, label: "source-control.button.push" },
  publish: {
    icon: sourceControlIcons.publish,
    label: "source-control.button.publish",
  },
} as const;

function errorText(failure: GitFailure): string {
  return failure.message.split(/\r?\n/)[0] ?? failure.message;
}

function newRequestId(): string {
  return `scm-${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
}

/** 패널 안 안내 한 줄: 상태 표시와 글, 그 아래 오른쪽 끝의 단추. 바탕은 패널과 같다. */
function Notice({
  tone,
  text,
  role,
  children,
  ...data
}: {
  tone: "neutral" | "warning" | "critical";
  text: string;
  role: "status" | "alert";
  children?: ReactNode;
  "data-sc-conflict-banner"?: string;
}) {
  return (
    <div className={styles.notice} role={role} {...data}>
      <StatusMark tone={tone} label={text} />
      {children === undefined ? null : (
        <span className={styles.noticeActions}>{children}</span>
      )}
    </div>
  );
}

export function SourceControlPanel({
  project,
  folders,
  deps,
}: {
  project: string;
  folders: readonly string[];
  deps: SourceControlPanelDeps;
}) {
  const ui = useWorktreeUi();
  const { store, worktrees } = deps;
  const source = useMemo(
    () => createSourceControlSource(deps.core),
    [deps.core],
  );
  useSyncExternalStore(store.subscribe, store.version);
  const grant = useMachineGrant(deps.remote);

  // 보이는 체크아웃: 맨 위 폴더, 또는 활성 탭이나 "Show in Source Control"이 가리킨 worktree. 둘째 폴더부터는 보이지 않는다.
  const firstFolder: CheckoutRef | null =
    folders[0] === undefined ? null : { kind: "folder", path: folders[0] };
  const worktreeOf = (ref: CheckoutRef | null): CheckoutRef | null =>
    ref?.kind === "worktree" && worktrees.byId(ref.id) !== undefined
      ? ref
      : null;
  const held = store.held();
  const activeWorktree = worktreeOf(deps.active);
  // 가리킨 worktree가 지워졌거나 폴더를 가리켰으면 맨 위 폴더다.
  const checkout =
    (held === null ? activeWorktree : worktreeOf(held)) ?? firstFolder;
  const key = checkout === null ? "" : checkoutKey(checkout);
  const prefs = store.prefs(key);
  const entry =
    checkout?.kind === "worktree" ? worktrees.byId(checkout.id) : undefined;

  const target = checkout === null ? null : targetOf(project, checkout);
  const live = useCheckoutStatus({
    source,
    events: deps.events,
    project,
    checkout,
    remote: deps.remote,
  });
  const status = live.status;

  const [busy, setBusy] = useState<string | null>(null);
  const [opFailure, setOpFailure] = useState<GitFailure | null>(null);
  const [filter, setFilter] = useState("");
  const [filterOpen, setFilterOpen] = useState(false);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [committing, setCommitting] = useState<number | null>(null);
  const [suggesting, setSuggesting] = useState<string | null>(null);
  // 대상을 바꾸면 앞 대상의 오류·필터를 지운다.
  useEffect(() => {
    setOpFailure(null);
    setFilter("");
    setFilterOpen(false);
  }, [key]);

  const readOnly =
    (deps.remote && grant === "denied") ||
    (status !== null && !status.can_write);

  const run = async <T,>(
    name: string,
    work: () => Promise<GitResult<T>>,
  ): Promise<GitResult<T>> => {
    setBusy(name);
    setOpFailure(null);
    const res = await work();
    setBusy(null);
    if (!res.ok) setOpFailure(res.error);
    live.reload();
    return res;
  };

  const groups = useMemo(
    () => groupFiles(status?.files ?? [], filter),
    [status?.files, filter],
  );
  // 묶음 단추와 Discard All은 필터와 상관없이 그 묶음의 모든 파일이다.
  const everything = useMemo(
    () => groupFiles(status?.files ?? [], ""),
    [status?.files],
  );
  const allChanges = everything.changes;
  const allUntracked = everything.untracked;
  const unstagedCount = allChanges.length + allUntracked.length;
  const conflicts = (status?.files ?? []).filter(
    (file) => file.conflicted,
  ).length;
  const stagedCount = (status?.files ?? []).filter(
    (file) => file.staged && !file.conflicted,
  ).length;

  const setPrefs = (patch: Parameters<SourceControlStore["update"]>[1]) =>
    store.update(key, patch);
  const toggleSection = (section: SectionKey) => {
    const folded = new Set(prefs.folded);
    if (folded.has(section)) folded.delete(section);
    else folded.add(section);
    setPrefs({ folded });
  };

  // ---- 파일 조작 ----

  const root = status?.cwd ?? null;
  const fileAction = (
    action: FileAction,
    files: readonly SourceControlFile[],
    section: Section,
  ) => {
    if (target === null || checkout === null) return;
    const paths = files.map((file) => file.path);
    const first = files[0];
    switch (action) {
      case "stage":
        void run("stage", () => source.stage(target, { paths }));
        return;
      case "unstage":
        void run("unstage", () => source.unstage(target, { paths }));
        return;
      case "discard":
        setDialog({ kind: "discard", files });
        return;
      case "mark-resolved":
        void run("resolve", () => source.markResolved(target, { paths }));
        return;
      case "keep-file":
        void run("resolve", () =>
          source.markResolved(target, { paths, keep: "file" }),
        );
        return;
      case "keep-deletion":
        void run("resolve", () =>
          source.markResolved(target, { paths, keep: "deletion" }),
        );
        return;
      case "open-diff":
      case "open-diff-keep":
        if (first === undefined) return;
        deps.openDiff(
          {
            checkout,
            path: first.path,
            scope:
              section === "staged" ? { kind: "staged" } : { kind: "working" },
            status: first.untracked
              ? "U"
              : section === "staged"
                ? first.index_status
                : first.worktree_status,
          },
          { preview: action === "open-diff" },
        );
        return;
      case "open-file":
        if (first !== undefined && root !== null) {
          deps.openFile(joinRel(root, first.path), { preview: true });
        }
        return;
      case "copy-path":
        if (root !== null) {
          void systemClipboard.writeText(
            paths.map((p) => joinRel(root, p)).join("\n"),
          );
        }
        return;
      case "copy-relative-path":
        void systemClipboard.writeText(paths.join("\n"));
        return;
      case "reveal-explorer":
        if (first !== undefined && root !== null) {
          deps.revealInExplorer?.(joinRel(root, first.path));
        }
        return;
      case "reveal-os":
        if (first !== undefined && root !== null)
          deps.revealInOs?.(joinRel(root, first.path));
        return;
    }
  };

  const confirmDiscard = async (files: DiscardTarget) => {
    if (target === null) return;
    setDialog(null);
    await run("discard", () =>
      files === "all"
        ? source.discard(target, { all: true, include_untracked: true })
        : files === "tracked"
          ? source.discard(target, { all: true })
          : source.discard(target, { paths: files.map((file) => file.path) }),
    );
  };

  // 묶음 하나만 stage한다. route가 한 번에 받는 path 수(1000)만큼 끊어 차례로 보낸다.
  const stageFiles = (list: readonly SourceControlFile[]) => {
    if (target === null || list.length === 0) return;
    void run("stage", async () => {
      let last = await source.stage(target, {
        paths: list.slice(0, STAGE_BATCH).map((file) => file.path),
      });
      for (
        let at = STAGE_BATCH;
        last.ok && at < list.length;
        at += STAGE_BATCH
      ) {
        last = await source.stage(target, {
          paths: list.slice(at, at + STAGE_BATCH).map((file) => file.path),
        });
      }
      return last;
    });
  };

  // ---- 커밋 ----

  const operation = status?.operation ?? null;
  const completing =
    operation !== null && operation !== "rebase" && conflicts === 0;
  const blocked = (() => {
    if (status === null) return t("source-control.label.working");
    if (readOnly) return t("source-control.notice.read-only");
    if (busy !== null) return t("source-control.note.commit-busy");
    if (conflicts > 0) return t("source-control.note.commit-conflicts");
    if (operation === "rebase") return t("source-control.note.commit-rebase");
    if (prefs.draft.trim() === "") return t("source-control.note.commit-empty");
    if (stagedCount === 0 && !completing)
      return t("source-control.note.commit-nothing-staged");
    return null;
  })();

  const sync = async (op: "fetch" | "pull" | "push" | "publish") => {
    if (target === null) return;
    if (op === "fetch") await run("fetch", () => source.fetch(target));
    else if (op === "pull") await run("pull", () => source.pull(target));
    else if (op === "push") await run("push", () => source.push(target, {}));
    else await run("push", () => source.push(target, { set_upstream: true }));
  };

  const commit = async (push: boolean) => {
    if (target === null || blocked !== null || status === null) return;
    const message = prefs.draft;
    setCommitting(Date.now());
    const res = await run("commit", () => source.commit(target, message));
    setCommitting(null);
    if (!res.ok) return;
    // 커밋하는 동안 사람이 새로 쓴 글은 지우지 않는다.
    if (store.prefs(key).draft === message) setPrefs({ draft: "" });
    if (push) await sync(status.upstream === null ? "publish" : "push");
  };

  const suggest = async () => {
    if (target === null) return;
    const request = newRequestId();
    setSuggesting(request);
    setOpFailure(null);
    const res = await source.suggestMessage(target, request);
    setSuggesting((current) => (current === request ? null : current));
    if (res.ok) setPrefs({ draft: res.value.message });
    else if (res.error.reason !== "cancelled") setOpFailure(res.error);
  };
  const stopSuggest = () => {
    if (suggesting === null) return;
    void source.cancelSuggest(suggesting);
    setSuggesting(null);
  };

  // ---- 충돌 ----

  const askAgent = () => {
    if (ui === null || operation === null || root === null) return;
    const files = (status?.files ?? [])
      .filter((file) => file.conflicted)
      .map((file) => `- ${file.path}`);
    const where =
      entry === undefined
        ? t("source-control.label.main-folder", { path: root })
        : t("source-control.label.worktree-where", {
            name: entry.record.label,
            path: entry.record.path,
          });
    ui.openAgent(entry?.record.id ?? null, {
      prompt: t("source-control.label.agent-resolve-prompt", {
        operation: opLabel(operation).toLowerCase(),
        where,
        files: files.join("\n"),
      }),
    });
  };

  // ---- 브랜치 ----

  const branchFailure = (failure: GitFailure) =>
    hintOf(failure) ?? errorText(failure);

  const submitBranch = async (
    d: Extract<Dialog, { kind: "branch-new" }>,
    name: string,
  ) => {
    if (target === null) return;
    const res = await run("branch", () =>
      source.branchCreate(target, {
        name,
        checkout: true,
        ...(d.from === null ? {} : { start_point: d.from }),
      }),
    );
    if (res.ok) setDialog(null);
    else {
      // 실패는 창 안에서 말한다. 패널의 오류 카드에 같은 것을 또 띄우지 않는다.
      setOpFailure(null);
      setDialog({ ...d, name, error: branchFailure(res.error) });
    }
  };

  // 브랜치 팝오버가 건너갈 수 있는 다른 체크아웃: 맨 위 폴더와 lophn worktree.
  const checkouts: { path: string; ref: CheckoutRef }[] = [
    ...(firstFolder?.kind === "folder"
      ? [{ path: firstFolder.path, ref: firstFolder }]
      : []),
    ...worktrees.entries.map((one) => ({
      path: one.record.path,
      ref: { kind: "worktree" as const, id: one.record.id },
    })),
  ].filter((one) => !sameCheckout(one.ref, checkout));

  // ---- 머리 줄 ----

  const publishing =
    status !== null && status.upstream === null && !status.detached;
  const syncBlocked = (op: SyncOp): string | null => {
    if (status === null) return t("source-control.label.working");
    if (readOnly) return t("source-control.notice.read-only");
    if (!status.has_remote) return t("source-control.note.no-remote");
    if (op === "fetch") return null;
    if (status.unborn) return t("source-control.note.unborn");
    if (status.detached) return t("source-control.note.detached");
    return null;
  };
  // 머리 줄의 동기화 단추 하나는 지금 할 일을 따른다. 나머지는 ⋯ menu에 있다.
  const syncOp: SyncOp =
    status === null || syncBlocked("pull") !== null
      ? "fetch"
      : publishing
        ? "publish"
        : (status.behind ?? 0) > 0
          ? "pull"
          : (status.ahead ?? 0) > 0
            ? "push"
            : "fetch";
  const syncItem = (op: SyncOp, separatorBefore = false): MenuItem => ({
    id: op,
    label: t(SYNC[op].label),
    leading: <MenuIcon icon={SYNC[op].icon} />,
    disabled: syncBlocked(op) !== null || busy !== null,
    separatorBefore,
  });
  const fileCount = status?.files.length ?? 0;
  const moreItems: MenuItem[] = [
    syncItem("fetch"),
    syncItem("pull"),
    syncItem(publishing ? "publish" : "push"),
    {
      id: "refresh",
      label: t("source-control.button.refresh"),
      leading: <MenuIcon icon={sourceControlIcons.refresh} />,
      separatorBefore: true,
    },
    {
      id: "view",
      label:
        prefs.view === "flat"
          ? t("source-control.button.view-tree")
          : t("source-control.button.view-list"),
      leading: (
        <MenuIcon
          icon={
            prefs.view === "flat"
              ? sourceControlIcons.tree
              : sourceControlIcons.list
          }
        />
      ),
    },
    {
      id: "stage-all",
      label: t("source-control.button.stage-all"),
      leading: <MenuIcon icon={sourceControlIcons.stage} />,
      separatorBefore: true,
      disabled: readOnly || unstagedCount === 0,
    },
    {
      id: "unstage-all",
      label: t("source-control.button.unstage-all"),
      leading: <MenuIcon icon={sourceControlIcons.unstage} />,
      disabled: readOnly || stagedCount === 0,
    },
    {
      id: "discard-all",
      label: t("source-control.button.discard-all"),
      leading: <MenuIcon icon={sourceControlIcons.discard} />,
      disabled: readOnly || unstagedCount === 0,
    },
    {
      id: "collapse-all",
      label: t("source-control.button.collapse-all"),
      leading: <MenuIcon icon={workspaceIcons.collapseAll} />,
      separatorBefore: true,
    },
  ];
  const runMore = (id: string) => {
    if (target === null) return;
    if (id === "fetch" || id === "pull" || id === "push" || id === "publish")
      void sync(id);
    else if (id === "refresh") live.reload();
    else if (id === "view")
      setPrefs({ view: prefs.view === "flat" ? "tree" : "flat" });
    else if (id === "stage-all")
      void run("stage", () => source.stage(target, { all: true }));
    else if (id === "unstage-all")
      void run("unstage", () => source.unstage(target, { all: true }));
    else if (id === "discard-all") setDialog({ kind: "discard", files: "all" });
    else if (id === "collapse-all") {
      setPrefs({
        folded: new Set<SectionKey>([
          "conflicts",
          "staged",
          "changes",
          "untracked",
          "commits",
        ]),
      });
    }
  };

  const closeFilter = () => {
    setFilter("");
    setFilterOpen(false);
  };
  // worktree를 보이는 동안 머리 줄의 꼬리표. 닫으면 맨 위 폴더로 돌아간다.
  const worktreeChip =
    checkout?.kind !== "worktree" || entry === undefined ? null : (
      <span className={styles.worktreeChip} data-sc-worktree={entry.record.id}>
        <Tooltip content={entry.record.path}>
          <span className={styles.worktreeName}>
            <Icon
              icon={sourceControlIcons.worktree}
              pixels={iconPixels("small")}
            />
            <span className={styles.worktreeLabel}>
              {entry.record.label === branchLabelOf(entry)
                ? t("source-control.label.worktree")
                : entry.record.label}
            </span>
          </span>
        </Tooltip>
        <Tooltip
          content={t("source-control.button.back-to-folder", {
            name: baseName(folders[0] ?? ""),
          })}
        >
          <button
            type="button"
            className={styles.worktreeClose}
            aria-label={t("source-control.button.back-to-folder", {
              name: baseName(folders[0] ?? ""),
            })}
            data-sc-worktree-close=""
            // 활성 탭이 worktree에 있으면 폴더를 가리켜 두어야 돌아가고, 아니면 가리킨 것만 푼다.
            onClick={() =>
              store.hold(activeWorktree === null ? null : firstFolder)
            }
          >
            <Icon icon={shellIcons.close} pixels={iconPixels("small")} />
          </button>
        </Tooltip>
      </span>
    );

  const head = (
    <>
      <PanelTitle>
        <span className={styles.headRow}>
          {filterOpen ? (
            <input
              className={styles.headFilter}
              value={filter}
              // 찾기 단추를 눌러 연 칸이라 바로 글을 받는다.
              autoFocus
              placeholder={t("source-control.label.filter")}
              aria-label={t("source-control.label.filter")}
              data-sc-filter=""
              onChange={(event) => setFilter(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  event.preventDefault();
                  closeFilter();
                }
              }}
            />
          ) : (
            <>
              {status === null || target === null ? (
                <span className={styles.headTitle}>
                  {t("source-control.label.sidebar-tab")}
                </span>
              ) : (
                <BranchPicker
                  status={status}
                  source={source}
                  target={target}
                  readOnly={readOnly}
                  checkouts={checkouts}
                  onJump={(ref) => store.hold(ref)}
                  onSwitch={(branch) =>
                    void run("switch", () =>
                      source.switchBranch(target, branch),
                    )
                  }
                  onCreate={(name) =>
                    setDialog({
                      kind: "branch-new",
                      name: name ?? "",
                      from: null,
                      error: null,
                    })
                  }
                  onRename={(branch) =>
                    setDialog({ kind: "branch-rename", branch, error: null })
                  }
                  onDelete={(branch) =>
                    setDialog({ kind: "branch-delete", branch, error: null })
                  }
                />
              )}
              {worktreeChip}
            </>
          )}
        </span>
      </PanelTitle>
      <PanelActions>
        <div
          role="toolbar"
          aria-label={t("source-control.label.actions")}
          className={styles.headActions}
        >
          {filterOpen ? (
            <Tooltip content={t("source-control.button.filter-close")}>
              <IconButton
                size="sm"
                icon={shellIcons.close}
                label={t("source-control.button.filter-close")}
                data-sc-head="filter-close"
                onClick={closeFilter}
              />
            </Tooltip>
          ) : (
            <>
              {fileCount === 0 ? null : (
                <Tooltip content={t("source-control.label.filter")}>
                  <IconButton
                    size="sm"
                    icon={commonIcons.search}
                    label={t("source-control.label.filter")}
                    data-sc-head="filter"
                    onClick={() => setFilterOpen(true)}
                  />
                </Tooltip>
              )}
              {status === null ? (
                <Tooltip content={t("source-control.button.refresh")}>
                  <IconButton
                    size="sm"
                    icon={sourceControlIcons.refresh}
                    label={t("source-control.button.refresh")}
                    data-sc-head="refresh"
                    onClick={() => live.reload()}
                  />
                </Tooltip>
              ) : (
                <>
                  <Tooltip
                    content={syncBlocked(syncOp) ?? t(SYNC[syncOp].label)}
                  >
                    <IconButton
                      size="sm"
                      icon={SYNC[syncOp].icon}
                      label={t(SYNC[syncOp].label)}
                      disabled={syncBlocked(syncOp) !== null || busy !== null}
                      data-sc-sync={syncOp}
                      onClick={() => void sync(syncOp)}
                    />
                  </Tooltip>
                  <Menu
                    trigger={
                      <IconButton
                        size="sm"
                        icon={shellIcons.more}
                        label={t("source-control.label.actions")}
                        data-sc-head="more"
                      />
                    }
                    items={moreItems}
                    onSelect={runMore}
                  />
                </>
              )}
            </>
          )}
        </div>
      </PanelActions>
    </>
  );

  const frame = (body: ReactNode) => (
    <RightSidebar title={null} panel="source-control">
      {head}
      <section className={styles.panel} data-source-control="">
        {body}
      </section>
    </RightSidebar>
  );

  if (checkout === null || target === null) {
    return frame(
      <PanelEmpty>{t("source-control.empty.no-folder")}</PanelEmpty>,
    );
  }
  if (entry !== undefined && entry.status.presence !== "present") {
    return frame(
      <Notice
        tone="warning"
        role="alert"
        text={
          entry.status.presence === "unmounted"
            ? t("source-control.notice.unmounted")
            : t("source-control.notice.missing")
        }
      >
        {entry.status.presence === "missing" && ui !== null && !readOnly ? (
          <Button
            size="sm"
            icon={actionIcons.delete}
            onClick={() => ui.openRemove(entry.record.id)}
          >
            {t("source-control.button.remove-record")}
          </Button>
        ) : null}
      </Notice>,
    );
  }
  if (status === null) {
    if (live.failure?.reason === "not_git_repository") {
      return frame(
        <PanelEmpty>{t("source-control.empty.not-git")}</PanelEmpty>,
      );
    }
    return frame(
      live.failure === null ? null : (
        <>
          <ErrorCard failure={live.failure} />
          <div className={styles.retry}>
            <Button
              size="sm"
              icon={actionIcons.retry}
              onClick={() => live.reload()}
            >
              {t("source-control.button.retry")}
            </Button>
          </div>
        </>
      ),
    );
  }

  const files = status.files;
  const filtering = filter.trim() !== "";
  // 묶음 머리의 일괄 단추. 머리에 마우스를 올리거나 focus가 들어올 때만 보인다.
  const bulk = (
    name:
      | "unstage-all"
      | "stage-changes"
      | "discard-changes"
      | "stage-untracked",
    icon: (typeof sourceControlIcons)[keyof typeof sourceControlIcons],
    onClick: () => void,
  ) => (
    <Tooltip key={name} content={t(`source-control.button.${name}`)}>
      <IconButton
        size="sm"
        icon={icon}
        label={t(`source-control.button.${name}`)}
        data-sc-bulk={name}
        onClick={onClick}
      />
    </Tooltip>
  );
  const sectionActions = (section: Section) => {
    if (readOnly || filtering || section === "conflicts") return undefined;
    return (
      <span className={styles.bulk}>
        {section === "staged"
          ? bulk(
              "unstage-all",
              sourceControlIcons.unstage,
              () =>
                void run("unstage", () =>
                  source.unstage(target, { all: true }),
                ),
            )
          : section === "untracked"
            ? bulk("stage-untracked", sourceControlIcons.stage, () =>
                stageFiles(allUntracked),
              )
            : [
                bulk("discard-changes", sourceControlIcons.discard, () =>
                  setDialog({ kind: "discard", files: "tracked" }),
                ),
                bulk("stage-changes", sourceControlIcons.stage, () =>
                  stageFiles(allChanges),
                ),
              ]}
      </span>
    );
  };
  const changeSection = (
    section: Section,
    title: string,
    list: readonly SourceControlFile[],
  ) =>
    list.length === 0 &&
    !(section === "changes" && (files.length === 0 || filtering)) ? null : (
      <PanelSection
        key={section}
        title={title}
        count={list.length}
        folded={prefs.folded.has(section)}
        onToggle={() => toggleSection(section)}
        actions={sectionActions(section)}
        data-section={`sc-${section}`}
      >
        {prefs.folded.has(section) ? null : list.length === 0 ? (
          <p className={styles.sectionEmpty}>
            {filtering
              ? t("source-control.empty.no-match")
              : t("source-control.empty.clean")}
          </p>
        ) : (
          <Changes
            section={section}
            files={list}
            view={prefs.view}
            readOnly={readOnly}
            closedDirs={prefs.closedDirs}
            canRevealOs={deps.revealInOs !== undefined}
            onToggleDir={(dir) => {
              const closed = new Set(prefs.closedDirs);
              if (closed.has(dir)) closed.delete(dir);
              else closed.add(dir);
              setPrefs({ closedDirs: closed });
            }}
            onAction={fileAction}
          />
        )}
      </PanelSection>
    );

  const linkedRuns =
    entry !== undefined && deps.linkedWorkflows !== undefined
      ? deps.linkedWorkflows(entry.record.id)
      : [];

  return frame(
    <>
      {linkedRuns.length > 0 ? (
        <div className={styles.workflowLinks} data-sc-workflow-links="">
          {linkedRuns.slice(0, 2).map((run) => (
            <div
              key={run.id}
              className={styles.workflowLinkRow}
              data-sc-workflow-run={run.id}
            >
              <span className={styles.workflowLinkIcon}>
                <Icon
                  icon={commonIcons.workflow}
                  pixels={iconPixels("small")}
                />
              </span>
              <span className={styles.workflowLinkText}>
                <span className={styles.workflowLinkLabel}>
                  {t("source-control.label.linked-workflow")}
                </span>
                <span className={styles.workflowLinkTitle}>{run.title}</span>
              </span>
              {deps.onOpenWorkflowRun !== undefined ? (
                <Button
                  size="sm"
                  variant="ghost"
                  trailingIcon={actionIcons.open}
                  onClick={() => deps.onOpenWorkflowRun?.(run)}
                  data-sc-open-workflow={run.id}
                >
                  {t("source-control.button.open-workflow")}
                </Button>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
      {readOnly && deps.remote ? (
        <Notice
          tone="neutral"
          role="status"
          text={t("source-control.notice.read-only")}
        />
      ) : null}
      {operation !== null || conflicts > 0 ? (
        <Notice
          tone="critical"
          role="alert"
          data-sc-conflict-banner=""
          text={t("source-control.notice.conflict-banner", {
            operation:
              operation === null ? opLabel("merge") : opLabel(operation),
            count: conflicts,
          })}
        >
          {operation !== null && !readOnly ? (
            <Button
              size="sm"
              icon={actionIcons.stop}
              disabled={busy !== null}
              data-sc-abort=""
              onClick={() => void run("abort", () => source.abort(target))}
            >
              {t("source-control.button.abort", {
                operation: opLabel(operation),
              })}
            </Button>
          ) : null}
          {conflicts > 0 && ui !== null && operation !== null ? (
            <Button
              size="sm"
              icon={actionIcons.send}
              data-sc-ask-agent=""
              onClick={askAgent}
            >
              {t("source-control.button.ask-agent")}
            </Button>
          ) : null}
        </Notice>
      ) : null}
      {readOnly ? null : (
        <CommitBox
          draft={prefs.draft}
          onDraft={(text) => setPrefs({ draft: text })}
          blocked={blocked}
          commitLabel={
            completing
              ? t("source-control.button.complete", {
                  operation: opLabel(operation),
                })
              : t("source-control.button.commit")
          }
          canPush={status.has_remote && !status.detached}
          committing={
            committing === null
              ? null
              : { since: committing, hooks: status.hooks }
          }
          suggest={{
            available: status.suggest.available && stagedCount > 0,
            reason: !status.suggest.available
              ? (status.suggest.reason ?? t("source-control.hint.no_model"))
              : stagedCount === 0
                ? t("source-control.note.ai-no-staged")
                : null,
            running: suggesting !== null,
          }}
          onCommit={(push) => void commit(push)}
          onSuggest={() => void suggest()}
          onStopSuggest={stopSuggest}
        />
      )}
      {opFailure === null ? null : (
        <ErrorCard failure={opFailure} onDismiss={() => setOpFailure(null)} />
      )}
      {status.truncated ? (
        <Notice
          tone="warning"
          role="status"
          text={t("source-control.notice.truncated", { count: files.length })}
        >
          <Button
            size="sm"
            icon={actionIcons.retry}
            onClick={() => live.reload()}
          >
            {t("source-control.button.retry")}
          </Button>
        </Notice>
      ) : null}
      {changeSection(
        "conflicts",
        t("source-control.heading.conflicts"),
        groups.conflicts,
      )}
      {changeSection(
        "staged",
        t("source-control.heading.staged"),
        groups.staged,
      )}
      {changeSection(
        "changes",
        t("source-control.heading.changes"),
        groups.changes,
      )}
      {changeSection(
        "untracked",
        t("source-control.heading.untracked"),
        groups.untracked,
      )}
      <PanelSection
        title={t("source-control.heading.commits")}
        folded={prefs.folded.has("commits")}
        onToggle={() => toggleSection("commits")}
        data-section="sc-commits"
      >
        {prefs.folded.has("commits") ? null : status.unborn ? (
          <p className={styles.sectionEmpty}>
            {t("source-control.empty.no-commits")}
          </p>
        ) : (
          <History
            source={source}
            target={target}
            head={status.head_sha}
            ahead={status.ahead}
            hasUpstream={status.upstream !== null}
            readOnly={readOnly}
            onOpenFile={(sha, path, fileStatus, keep) =>
              deps.openDiff(
                {
                  checkout,
                  path,
                  scope: { kind: "commit", sha },
                  status: fileStatus.slice(0, 1),
                },
                { preview: !keep },
              )
            }
            onBranchFrom={(sha) =>
              setDialog({
                kind: "branch-new",
                name: "",
                from: sha,
                error: null,
              })
            }
          />
        )}
      </PanelSection>
      {dialog?.kind === "discard" ? (
        <DiscardDialog
          name={
            typeof dialog.files !== "string" && dialog.files.length === 1
              ? baseName(dialog.files[0]!.path)
              : null
          }
          tracked={
            typeof dialog.files === "string"
              ? allChanges.length
              : dialog.files.filter((file) => !file.untracked).length
          }
          untracked={
            dialog.files === "all"
              ? allUntracked.length
              : dialog.files === "tracked"
                ? 0
                : dialog.files.filter((file) => file.untracked).length
          }
          onConfirm={() => void confirmDiscard(dialog.files)}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog?.kind === "branch-new" ? (
        <NameDialog
          title={
            dialog.from === null
              ? t("source-control.title.new-branch")
              : t("source-control.title.branch-from", {
                  ref: dialog.from.slice(0, 7),
                })
          }
          note={t("source-control.notice.new-branch")}
          initial={dialog.name}
          confirm={t("source-control.button.create")}
          error={dialog.error}
          onSubmit={(name) => void submitBranch(dialog, name)}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog?.kind === "branch-rename" ? (
        <NameDialog
          title={t("source-control.title.rename-branch", {
            name: dialog.branch,
          })}
          initial={dialog.branch}
          confirm={t("source-control.button.rename")}
          error={dialog.error}
          onSubmit={(name) =>
            void run("branch", () =>
              source.branchRename(target, dialog.branch, name),
            ).then((res) =>
              res.ok
                ? setDialog(null)
                : setDialog({ ...dialog, error: branchFailure(res.error) }),
            )
          }
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog?.kind === "branch-delete" ? (
        <ConfirmDialog
          title={t("source-control.title.delete-branch", {
            name: dialog.branch,
          })}
          text={t("source-control.notice.delete-branch")}
          confirm={t("source-control.button.delete")}
          error={dialog.error}
          onConfirm={() =>
            void run("branch", () =>
              source.branchDelete(target, dialog.branch),
            ).then((res) =>
              res.ok
                ? setDialog(null)
                : setDialog({
                    ...dialog,
                    error:
                      res.error.reason === "unmerged"
                        ? t("source-control.hint.unmerged")
                        : branchFailure(res.error),
                  }),
            )
          }
          onClose={() => setDialog(null)}
        />
      ) : null}
    </>,
  );
}
