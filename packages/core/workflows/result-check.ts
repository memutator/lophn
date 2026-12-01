import { err, ok, type Result } from "../../base/mod.ts";
import type { CallResultNextOutcome } from "../../protocol/lophn-agent/call-result.ts";
import type { Sql } from "../../protocol/server/mod.ts";
import { loadInstance, loadTasks } from "./store.ts";
import { isOpenTask, planReport, reporterOf } from "./tasks.ts";

type Query = Pick<Sql, "get" | "all">;

// `lophn result --next`를 받은 자리에서 workflow 정책이 검사한다: 그 task가 끝나면 다음에 무엇이 시작되고 무엇을 기다리는지, 또는 무엇이 틀렸는지.
// 아무것도 적지 않는다. 결과가 실제로 돌아왔을 때(`report`) 같은 규칙이 같은 plan을 만든다.
export function checkResultNext(
  sql: Query,
  input: {
    instance: string;
    task: string;
    session: string;
    next: readonly string[];
  },
): Result<CallResultNextOutcome[]> {
  const invalid = (message: string) =>
    err({ code: "invalid_input" as const, message });
  if (input.next.includes("end") && input.next.length > 1) {
    return invalid("end cannot be combined with steps");
  }
  const loaded = loadInstance(sql, input.instance);
  if (!loaded.ok) return loaded;
  const instance = loaded.value;
  if (instance === null) {
    return err({ code: "not_found", message: "workflow instance not found" });
  }
  if (instance.state === "stopped") {
    return err({ code: "conflict", message: "workflow instance is stopped" });
  }
  const tasks = loadTasks(sql, input.instance);
  if (!tasks.ok) return tasks;
  // flow run은 task 표가 없다: 다음 step을 code가 고른다.
  if (tasks.value.length === 0) {
    return invalid(
      "--next is only for a YAML workflow run; a flow run chooses what runs next in its code",
    );
  }
  const reporter = reporterOf(tasks.value, input.task, input.session);
  if (!reporter.ok) return reporter;
  if (!isOpenTask(reporter.value) || reporter.value.state === "pending") {
    return err({
      code: "conflict",
      message: `task ${reporter.value.key} is already ${reporter.value.state}`,
    });
  }
  const planned = planReport({
    instance,
    tasks: tasks.value,
    reporter: reporter.value.key,
    output: { summary: "" },
    next: input.next,
  });
  if (!planned.ok) return planned;
  const plan = planned.value;
  const byKey = new Map(plan.tasks.map((t) => [t.key, t]));
  const out: CallResultNextOutcome[] = plan.targets.map((target) => ({
    task: target.task,
    step: target.step,
    outcome: target.outcome,
    waiting_for: (byKey.get(target.task)?.after ?? []).flatMap((dep) => {
      const t = byKey.get(dep);
      return t === undefined ||
        t.state === "completed" ||
        t.state === "cancelled"
        ? []
        : [{ task: dep, state: t.state }];
    }),
  }));
  for (const key of plan.cancel) {
    out.push({
      task: key,
      step: byKey.get(key)?.step ?? key,
      outcome: "cancelled",
      waiting_for: [],
    });
  }
  return ok(out);
}
