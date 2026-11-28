import type { Id } from "../../../protocol/base/ids.ts";
import {
  type Wait,
  type WaitSpec,
  type WaitState,
  waitSpecSchema,
} from "../../../protocol/lophn-agent/waits.ts";
import type { Sql, SqlRow } from "../../../protocol/server/mod.ts";

type Lookup = Pick<Sql, "get" | "all">;

const COLUMNS =
  "id, session, spec, label, note, created_at, due_at, state, ended_at";

function rowToWait(row: SqlRow): Wait {
  return {
    id: String(row["id"]) as Id<"wai">,
    session: String(row["session"]) as Id<"ses">,
    spec: waitSpecSchema.parse(JSON.parse(String(row["spec"]))),
    label: String(row["label"]),
    note: row["note"] === null ? null : String(row["note"]),
    created_at: String(row["created_at"]),
    due_at: String(row["due_at"]),
    state: String(row["state"]) as WaitState,
    ended_at: row["ended_at"] === null ? null : String(row["ended_at"]),
  };
}

export function insertWait(
  sql: Pick<Sql, "run">,
  wait: Omit<Wait, "state" | "ended_at">,
): void {
  sql.run(
    `insert into session_waits (id, session, kind, spec, label, note, created_at, due_at)
     values (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      wait.id,
      wait.session,
      wait.spec.kind,
      JSON.stringify(wait.spec),
      wait.label,
      wait.note,
      wait.created_at,
      wait.due_at,
    ],
  );
}

export function loadWait(lookup: Lookup, id: string): Wait | undefined {
  const row = lookup.get(`select ${COLUMNS} from session_waits where id = ?`, [
    id,
  ]);
  return row === undefined ? undefined : rowToWait(row);
}

export function sessionWaits(
  lookup: Lookup,
  session: string,
  activeOnly: boolean,
): Wait[] {
  return lookup
    .all(
      `select ${COLUMNS} from session_waits where session = ?
       ${activeOnly ? "and state = 'active'" : ""} order by created_at, id`,
      [session],
    )
    .map(rowToWait);
}

export function activeWaits(lookup: Lookup): Wait[] {
  return lookup
    .all(
      `select ${COLUMNS} from session_waits where state = 'active' order by due_at, id`,
      [],
    )
    .map(rowToWait);
}

// 결과를 쥐고 있을지 볼 때 쓴다. 걸린 기다림이 있으면 그 session은 아직 일하는 중이다.
export function countActiveWaits(lookup: Lookup, session: string): number {
  const row = lookup.get(
    "select count(*) as n from session_waits where session = ? and state = 'active'",
    [session],
  );
  return Number(row?.["n"] ?? 0);
}

export function endWait(
  sql: Pick<Sql, "run">,
  id: string,
  state: Exclude<WaitState, "active">,
  at: string,
): void {
  sql.run(
    "update session_waits set state = ?, ended_at = ? where id = ? and state = 'active'",
    [state, at, id],
  );
}

export function specLabel(
  spec: WaitSpec,
  names: { app?: string; machine?: string; job?: string },
): string {
  switch (spec.kind) {
    case "timer":
      return "a set time";
    case "event": {
      const where =
        spec.machine === null ? "" : ` on ${names.machine ?? spec.machine}`;
      return `event ${names.app ?? "lophn"}/${spec.event}${where}`;
    }
    case "job":
      return `the next run of job "${names.job ?? spec.job}"`;
    case "terminal":
      return spec.match === null
        ? `terminal tab ${spec.tab} to exit`
        : `terminal tab ${spec.tab} to show /${spec.match}/`;
  }
}
