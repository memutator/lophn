import type { Tx } from "../../protocol/server/mod.ts";
import { projectHoldingIdentity } from "./registry/store.ts";

// 그 id를 지금이나 옛 identity로 가진 이 기계의 project. 정의는 registry의 것 하나다.
export { projectHoldingIdentity };

// 다른 concern(lophn-agent의 agent 정의 저장소 등)이 project 표를 읽을 때 쓰는 읽기 함수다. 표는 이 module이
// 갖는다. 조립(core/main)이 port로 꽂으므로 다른 module은 SQL을 직접 쓰지 않는다.
type ReadSql = Pick<Tx["sql"], "get" | "all">;

export function projectExists(sql: ReadSql, id: string): boolean {
  return (
    sql.get("select 1 as found from projects where id = ?", [id]) !== undefined
  );
}

export function projectIds(sql: ReadSql): string[] {
  return sql
    .all("select id from projects order by id", [])
    .map((row) => String(row["id"]));
}

// project의 등록 폴더 경로(position 순).
export function projectFolderPaths(sql: ReadSql, project: string): string[] {
  return sql
    .all(
      "select path from project_folders where project = ? order by position",
      [project],
    )
    .map((row) => String(row["path"]));
}

// path가 들어 있는 active project. 여럿이면 가장 안쪽 폴더를 가진 project다.
export function innermostProjectOfPath(
  sql: ReadSql,
  path: string,
): string | null {
  let best: { project: string; length: number } | null = null;
  for (const row of sql.all(
    `select f.project as project, f.path as path from project_folders f
       join projects p on p.id = f.project where p.status = 'active'`,
    [],
  )) {
    const folder = String(row["path"]).replace(/\/+$/, "");
    const inside = path === folder || path.startsWith(`${folder}/`);
    if (inside && (best === null || folder.length > best.length)) {
      best = { project: String(row["project"]), length: folder.length };
    }
  }
  return best === null ? null : best.project;
}

// active project 전체의 등록 폴더 경로.
export function activeProjectFolderPaths(sql: ReadSql): string[] {
  return sql
    .all(
      `select f.path as path from project_folders f
       join projects p on p.id = f.project
      where p.status = 'active' order by f.project, f.position`,
      [],
    )
    .map((row) => String(row["path"]));
}

// project의 이름. 없으면 null이다.
export function projectNameOf(sql: ReadSql, id: string): string | null {
  const row = sql.get("select name from projects where id = ?", [id]);
  return row === undefined ? null : String(row["name"]);
}

// project의 보관 여부. 없으면 null이다.
export function projectStatusOf(
  sql: ReadSql,
  id: string,
): "active" | "archived" | null {
  const row = sql.get("select status from projects where id = ?", [id]);
  return row === undefined
    ? null
    : row["status"] === "archived"
      ? "archived"
      : "active";
}

// 기계를 넘는 id(`pri_…`)를 가진 이 기계의 project. 한 기계에 많아야 하나다(unique index).
export function projectByIdentity(
  sql: ReadSql,
  identity: string,
): string | null {
  const row = sql.get("select id from projects where identity = ?", [identity]);
  return row === undefined ? null : String(row["id"]);
}

// 기계 사이 id(`pri_…`)를 지금이나 옛 id로 가진 이 기계 project의 이름. 없거나 private이면 null이다(private은 이름을 밝히지 않는다).
export function projectNameByIdentity(
  sql: ReadSql,
  identity: string,
  isPrivate: (project: string) => boolean,
): string | null {
  const project = projectHoldingIdentity(sql, identity);
  if (project === null || isPrivate(project)) return null;
  const row = sql.get("select name from projects where id = ?", [project]);
  return row === undefined ? null : String(row["name"]);
}
