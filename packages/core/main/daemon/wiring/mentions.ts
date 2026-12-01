// `@` 언급 후보 찾기(`mentions/search`). 모든 session(lophn agent, harness GUI 탭, 다른 컴퓨터의 창)이
// 같은 이름 찾기를 쓴다. data root 아래 폴더(skills, tools, artifacts, workflows, plugins)는 후보에서 뺀다.
import { type Clock, err, ok, type Result } from "../../../../base/mod.ts";
import {
  type MentionCandidate,
  mentionsSearch,
} from "../../../../protocol/acp/mentions.ts";
import type { Workspace } from "../../../../protocol/lophn-agent/workspaces.ts";
import {
  appExists,
  appFolderPaths,
  appSourcePath,
} from "../../../apps/lookups.ts";
import { loadLocalSession } from "../../../lophn-agent/session/model.ts";
import { ledgerSnapshot } from "../../../lophn-agent/session/rewind/files.ts";
import {
  projectExists,
  projectFolderPaths,
} from "../../../projects/lookups.ts";
import { searchNames } from "../../../projects/search/mod.ts";
import {
  isSameOrInside,
  safeRealpath,
} from "../../../projects/worktrees/mod.ts";
import type { ReadHandler } from "../../../server/mod.ts";
import { sessionFoldersOf } from "../workspace-folders-glue.ts";
import type { WiringFactory } from "./context.ts";

export type MentionsSearchDeps = {
  // harness GUI 탭(`trm_…`)의 cwd. 그 탭이 없으면 undefined다.
  codingCwd(terminal: string): string | null | undefined;
  // harness GUI 탭의 CLI 항목 후보. 없는 탭이면 not_found다.
  codingMentionItems(
    terminal: string,
    query: string,
    limit: number,
  ): Promise<Result<{ candidates: MentionCandidate[] }>>;
  // lophn session의 폴더 목록(data root 안의 폴더가 섞여 있을 수 있다). 없는 session이면 null이다.
  sessionFolders(session: string): Result<readonly string[] | null>;
  // 첫 말 전 새 lophn 대화의 workspace 폴더 목록. 없는 project·앱이면 null, Home(null)은 빈 목록이다.
  workspaceFolders(
    workspace: Workspace | null,
  ): Result<readonly string[] | null>;
  dataRoot: string;
  clock: Clock;
};

export function createMentionsSearchHandler(
  deps: MentionsSearchDeps,
): ReadHandler {
  const inflight = new Map<string, AbortController>();

  return async (ctx, input) => {
    const parsed = mentionsSearch.input.safeParse(input);
    if (!parsed.success) {
      return err({
        code: "invalid_input",
        message: "invalid mention search input",
      });
    }
    const data = parsed.data;
    let scopeKey: string;
    let rawFolders: readonly string[];

    if ("terminal" in data) {
      scopeKey = `terminal:${data.terminal}`;
      const cwd = deps.codingCwd(data.terminal);
      if (cwd === undefined) {
        return err({ code: "not_found", message: "terminal not found" });
      }
      if (data.source === "cli") {
        const found = await deps.codingMentionItems(
          data.terminal,
          data.query,
          data.limit,
        );
        if (!found.ok) {
          return found.error.code === "not_found"
            ? found
            : ok({ candidates: [] });
        }
        return found;
      }
      rawFolders = cwd === null || cwd === "" ? [] : [cwd];
    } else if ("session" in data) {
      scopeKey = `session:${data.session}`;
      const found = deps.sessionFolders(data.session);
      if (!found.ok) return found;
      if (found.value === null) {
        return err({ code: "not_found", message: "session not found" });
      }
      if (data.source === "cli") {
        return ok({ candidates: [] });
      }
      rawFolders = found.value;
    } else {
      scopeKey =
        data.workspace === null
          ? "workspace:home"
          : `workspace:${data.workspace.kind}:${data.workspace.id}`;
      const found = deps.workspaceFolders(data.workspace);
      if (!found.ok) return found;
      if (found.value === null) {
        return err({ code: "not_found", message: "workspace not found" });
      }
      rawFolders = found.value;
    }

    const realDataRoot = safeRealpath(deps.dataRoot);
    const folders = rawFolders.filter(
      (folder) => !isSameOrInside(safeRealpath(folder), realDataRoot),
    );
    if (folders.length === 0) {
      return ok({ candidates: [] });
    }

    const abortKey = `${ctx.principal}\0${scopeKey}`;
    inflight.get(abortKey)?.abort();
    const controller = new AbortController();
    inflight.set(abortKey, controller);
    try {
      return ok(
        await searchNames(
          {
            folders,
            query: data.query,
            limit: data.limit,
            signal: controller.signal,
          },
          { clock: deps.clock },
        ),
      );
    } finally {
      if (inflight.get(abortKey) === controller) {
        inflight.delete(abortKey);
      }
    }
  };
}

export const mentionsWiring: WiringFactory = () => ({
  name: "mentions",
  build(ctx) {
    const handler = createMentionsSearchHandler({
      codingCwd(terminal) {
        const row = ctx.terminalAgents.coding
          .list()
          .find((one) => one.terminal === terminal);
        return row === undefined ? undefined : row.cwd;
      },
      codingMentionItems(terminal, query, limit) {
        return ctx.terminalAgents.coding.mentionItems(terminal, query, limit);
      },
      sessionFolders(session) {
        return ledgerSnapshot(ctx.ledgerPath, (lookup) => {
          if (loadLocalSession(lookup, session) === undefined) return null;
          return sessionFoldersOf(lookup, ctx.root.path, session).folders;
        });
      },
      workspaceFolders(workspace) {
        if (workspace === null) return ok([]);
        return ledgerSnapshot(ctx.ledgerPath, (lookup) => {
          if (workspace.kind === "project") {
            if (!projectExists(lookup.sql, workspace.id)) return null;
            return projectFolderPaths(lookup.sql, workspace.id);
          }
          if (!appExists(lookup.sql, workspace.id)) return null;
          const source = appSourcePath(lookup.sql, workspace.id);
          const extra = appFolderPaths(lookup.sql, workspace.id);
          return source === null ? extra : [source, ...extra];
        });
      },
      dataRoot: ctx.root.path,
      clock: ctx.clock,
    });
    return ok({
      reads: (reads) => {
        reads.set(
          `${mentionsSearch.resource}/${mentionsSearch.method}`,
          handler,
        );
      },
    });
  },
});
