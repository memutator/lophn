// core 재시작 뒤 `running`으로 남은 invocation을 닫는 길.
// 결과를 본 근거가 없으므로 시작했으니 끝났다고도, 실패했다고도 추정하지 않고 unknown과 근거로 닫으며 같은 일을 다시 부르지 않는다.
import { ok, type Result } from "../../../base/mod.ts";
import type { Id } from "../../../protocol/base/ids.ts";
import type { At } from "../../../protocol/base/values.ts";
import type { InvocationLedger } from "../ports.ts";

const REASON = "result_not_observed";

function evidenceOf(id: string, startedAt: string | null): string[] {
  return [
    `invocations:${id}:running`,
    startedAt === null
      ? `invocations:${id}:started_at:none`
      : `invocations:${id}:started_at:${startedAt}`,
  ];
}

// 끝나지 않은 invocation을 결과 모름으로 닫는다. 닫은 개수를 준다. 이전 core의 앱 process는 이미 없어
// 돌아올 결과가 없다. changeset은 받지 못했으므로 붙지 않고, rewind에서 "되돌릴 수 없음"이 된다.
export async function closeUnfinishedInvocations(
  ledger: Pick<InvocationLedger, "unfinished" | "finish">,
  now: At,
): Promise<Result<number>> {
  const open = ledger.unfinished();
  if (!open.ok) return open;
  let closed = 0;
  for (const invocation of open.value) {
    const done = await ledger.finish(invocation.id as Id<"inv">, {
      status: "unknown",
      finished_at: now,
      summary: {
        outcome: "unknown",
        reason: "core_restarted",
        observation: REASON,
        evidence: evidenceOf(invocation.id, invocation.started_at),
      },
      detail_hash: null,
      changeset: null,
    });
    if (done.ok) closed++;
  }
  return ok(closed);
}
