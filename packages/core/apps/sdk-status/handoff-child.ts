import type { Tx } from "../../../protocol/server/mod.ts";

// handoff의 받는 곳. 호출한 session이 그 workspace에 이미 handoff로 연 열린 자식이 있으면 새로 열지 않고 그 자식에게 말한다
// (같은 대화에서 `/update`를 다시 부르거나 결정을 반복해도 자식이 늘지 않는다. 결과는 같은 부모에게 돌아온다). 없을 때만 spawn하고,
// 그 spawn만 팀 상한을 세지 않는다(`unlimited`). handoff로 열렸는지는 follow-up 항목이 그 session을 가리키는지로 안다.
export type HandoffWorkspace = { kind: "app" | "project"; id: string };

export type HandoffTarget<To> =
  | { to: { session: string } }
  | { to: To; spawn: true; unlimited: true };

export function handoffTargetOf<To>(
  tx: Pick<Tx, "sql">,
  parent: string,
  workspace: HandoffWorkspace,
  to: To,
  opened?: Map<string, string>,
): HandoffTarget<To> {
  const key = `${workspace.kind}:${workspace.id}`;
  const found =
    opened?.get(key) ??
    (tx.sql.get(
      `select s.id from sessions s
       where s.spawned_by = ? and s.lifecycle = 'open' and s.runs_on is null
         and s.workspace_kind = ? and s.workspace_id = ?
         and s.id in (select session from follow_up_items where session is not null)
       order by s.created_seq desc limit 1`,
      [parent, workspace.kind, workspace.id],
    )?.["id"] as string | undefined);
  return found === undefined
    ? { to, spawn: true, unlimited: true }
    : { to: { session: found } };
}
