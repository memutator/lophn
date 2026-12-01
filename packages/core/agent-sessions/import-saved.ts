import { readdir, readFile, unlink } from "node:fs/promises";
import { join } from "node:path";
import {
  err,
  errorCode,
  type IdSource,
  ok,
  type Result,
} from "../../base/mod.ts";
import { idSchema } from "../../protocol/base/ids.ts";
import { runtimeOfHarness } from "../../protocol/coding-agent/harness-adapter.ts";
import type { LedgerConnection } from "../storage/ledger/mod.ts";
import {
  applyCard,
  HOME_PROJECT,
  insertRecord,
  pinCardName,
  resolveHarnessId,
} from "./store.ts";

// 옛 Recent 저장소 `<data root>/terminal-agents/sessions/<project>.json`의 줄마다 session 기록을 만든다. 같은 harness id의 기록(GUI 탭의
// 팀원 행)이 이미 있으면 그 행의 카드 칸만 채운다. 기록을 만든(채운) 파일만 지운다: 읽지 못하는 파일과 기록이 하나도 없는 파일은
// 그대로 둔다. 다시 돌아도 같다(이미 있는 기록에는 카드 규칙만 되풀이된다).

export const savedSessionsFolder = (dataRoot: string) =>
  join(dataRoot, "terminal-agents", "sessions");

type Saved = {
  harness: string;
  external_session: string;
  project: string;
  folder_ref: string;
  cwd: string;
  title: string | null;
  name: string | null;
  pinned: boolean;
  started_at: number;
  last_at: number;
  harness_account: string | null;
};

const projectSchema = idSchema("prj");

function savedOf(value: unknown): Saved | null {
  if (typeof value !== "object" || value === null) return null;
  const item = value as Record<string, unknown>;
  if (
    typeof item["harness"] !== "string" ||
    item["harness"] === "" ||
    typeof item["external_session"] !== "string" ||
    item["external_session"] === "" ||
    typeof item["project"] !== "string" ||
    (item["project"] !== HOME_PROJECT &&
      !projectSchema.safeParse(item["project"]).success) ||
    typeof item["last_at"] !== "number"
  ) {
    return null;
  }
  const text = (field: string) =>
    typeof item[field] === "string" ? (item[field] as string) : null;
  return {
    harness: item["harness"],
    external_session: item["external_session"],
    project: item["project"],
    folder_ref: text("folder_ref") ?? "",
    cwd: text("cwd") ?? "",
    title: text("title"),
    name: text("name"),
    pinned: item["pinned"] === true,
    started_at:
      typeof item["started_at"] === "number"
        ? item["started_at"]
        : item["last_at"],
    last_at: item["last_at"],
    harness_account: text("harness_account"),
  };
}

type Log = (event: string, fields: Record<string, unknown>) => void;

export async function importSavedSessions(
  root: string,
  db: Pick<LedgerConnection, "sql" | "exec">,
  ids: IdSource,
  log: Log = () => undefined,
): Promise<Result<void>> {
  const folder = savedSessionsFolder(root);
  let names: string[];
  try {
    names = await readdir(folder);
  } catch (thrown) {
    if (errorCode(thrown) === "ENOENT") return ok(undefined);
    return err({
      code: "unavailable",
      message: `saved coding agent sessions could not be listed: ${String(thrown)}`,
    });
  }
  const { sql } = db;
  for (const name of names.sort()) {
    if (!name.endsWith(".json")) continue;
    const path = join(folder, name);
    let list: unknown[];
    try {
      const parsed: unknown = JSON.parse(await readFile(path, "utf8"));
      const sessions = (parsed as { sessions?: unknown } | null)?.sessions;
      if (!Array.isArray(sessions)) continue;
      list = sessions;
    } catch (thrown) {
      log("saved_sessions_unreadable", { path, error: String(thrown) });
      continue;
    }
    const saved = list.flatMap((item) => savedOf(item) ?? []);
    if (saved.length === 0) continue;
    try {
      db.exec("begin immediate");
      try {
        for (const one of saved) {
          const harness = runtimeOfHarness(one.harness);
          const found = resolveHarnessId(sql, harness, one.external_session);
          const id = found ?? ids.newId("ses");
          if (found === null) {
            insertRecord(sql, {
              id,
              harness,
              harness_id: one.external_session,
              project: one.project,
              worktree_id: null,
              account: one.harness_account,
              origin: "adopted",
              at: one.started_at,
            });
          }
          applyCard(sql, id, {
            at: one.last_at,
            title: one.title,
            name: one.name,
            cwd: one.cwd,
            folder_ref: one.folder_ref,
          });
          if (one.pinned && one.name !== null) pinCardName(sql, id, one.name);
        }
        db.exec("commit");
      } catch (thrown) {
        db.exec("rollback");
        throw thrown;
      }
      await unlink(path);
    } catch (thrown) {
      // 한 파일이 못 들어와도 나머지는 옮긴다. 그 파일은 그대로 남는다.
      log("saved_sessions_kept", { path, error: String(thrown) });
    }
  }
  return ok(undefined);
}
