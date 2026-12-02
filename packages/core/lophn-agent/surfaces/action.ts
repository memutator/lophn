import type { Result } from "../../../base/mod.ts";
import { ok } from "../../../base/mod.ts";
import type { Sql } from "../../../protocol/server/mod.ts";
import { reject } from "../session/guards.ts";
import { latestSurface } from "./store.ts";

// 사람이 surface의 단추를 눌러 보낸 메시지(`SendMessage.ui_action`)를 받을지 정한다. 없는 surface는 not_found,
// 낡은 판·이미 답한 판·rewind가 숨긴 surface는 conflict이고 부른 쪽은 아무것도 쓰지 않는다.
// 답한 메시지가 이 메시지(`message`) 자신이면 같은 메시지의 재전송이다.
export function checkUiAction(
  sql: Pick<Sql, "get" | "all">,
  session: string,
  action: { surface: string; revision: number },
  message: string,
): Result<void> {
  const latest = latestSurface(sql, session, action.surface);
  if (latest === null) return reject("not_found", "surface not found");
  if (latest.invalid) {
    return reject("conflict", "the surface was hidden by a rewind");
  }
  if (action.revision !== latest.revision) {
    return reject("conflict", "the surface has a newer revision");
  }
  if (latest.answer !== null && latest.answer !== message) {
    // 앞 답 메시지의 turn이 실패했으면 retry가 같은 surface 판을 다시 답할 수 있다.
    const failed =
      sql.get(
        `select 1 as found from turns
         where input_message = ? and state = 'finished' and outcome_kind = 'failed'`,
        [latest.answer],
      ) !== undefined;
    if (!failed) {
      return reject("conflict", "this revision was already answered");
    }
  }
  return ok(undefined);
}
