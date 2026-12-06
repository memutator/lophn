// 컴퓨터마다 확인할 일(`machine-steps.json`). release를 처음 만든 앱 lophn이 source에 적고, 다른 컴퓨터가 그 release를 따라 켜면
// 그 컴퓨터에 새로 생긴 항목만 그 앱의 follow-up으로 연다. code migration은 release로 오니 다른 컴퓨터는 이 항목만 확인한다.
// source에 두는 이유: commit과 같이 쌓여서 중간 release를 건너뛰어도 앞 release의 항목이 빠지지 않는다.
import { z } from "zod";
import { err, type IdSource, ok, type Result } from "../../../base/mod.ts";
import type { FollowUpItem } from "../../../protocol/base/follow-ups.ts";
import type { Tx } from "../../../protocol/server/mod.ts";
import { git } from "../../folder/apps/git.ts";
import { insertFollowUp } from "../../follow-ups/mod.ts";
import { openConnection } from "../../storage/ledger/mod.ts";
import { loadApp } from "../registration/store.ts";
import { loadRelease } from "./store.ts";

export const MACHINE_STEPS_FILE = "machine-steps.json";

const machineStepSchema = z.strictObject({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/),
  title: z.string().trim().min(1).max(120),
  check: z.string().trim().min(1).max(2000),
});
const machineStepsSchema = z.array(machineStepSchema).max(50);
export type MachineStep = z.infer<typeof machineStepSchema>;

// commit의 `machine-steps.json`. 없으면 빈 목록이다. 꼴이 틀리면 invalid_input이다(release 준비가 그 글로 거절한다).
export async function readMachineSteps(
  source: string,
  commit: string,
): Promise<Result<MachineStep[]>> {
  const listed = await git(
    source,
    "ls-tree",
    "--name-only",
    commit,
    "--",
    MACHINE_STEPS_FILE,
  );
  if (!listed.ok) return listed;
  if (listed.value.trim() === "") return ok([]);
  const shown = await git(source, "show", `${commit}:${MACHINE_STEPS_FILE}`);
  if (!shown.ok) return shown;
  let raw: unknown;
  try {
    raw = JSON.parse(shown.value);
  } catch {
    return err({
      code: "invalid_input",
      message: `${MACHINE_STEPS_FILE} is not JSON`,
    });
  }
  const parsed = machineStepsSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return err({
      code: "invalid_input",
      message: `${MACHINE_STEPS_FILE} is not valid at ${issue?.path.join(".") || "the top"}: ${issue?.message ?? "invalid"}`,
    });
  }
  const ids = new Set<string>();
  for (const step of parsed.data) {
    if (ids.has(step.id)) {
      return err({
        code: "invalid_input",
        message: `${MACHINE_STEPS_FILE} has the id ${step.id} twice`,
      });
    }
    ids.add(step.id);
  }
  return ok(parsed.data);
}

// 이 컴퓨터에 없던 항목마다 그 앱의 follow-up을 연다. 이미 연 항목(끝낸 것 포함)은 다시 열지 않는다: 같은 id는 같은 일이다.
export function openMachineStepFollowUps(
  tx: Pick<Tx, "sql" | "newId" | "now">,
  input: { app: string; release: string; steps: readonly MachineStep[] },
): FollowUpItem[] {
  const opened: FollowUpItem[] = [];
  for (const step of input.steps) {
    const seen = tx.sql.get(
      `SELECT 1 AS ok FROM follow_up_items
        WHERE workspace_kind = 'app' AND workspace_id = ? AND origin = 'machine_step' AND source_ref = ?
        LIMIT 1`,
      [input.app, step.id],
    );
    if (seen !== undefined) continue;
    opened.push(
      insertFollowUp(tx, {
        workspace: { kind: "app", id: input.app as never },
        origin: "machine_step",
        source_ref: step.id,
        title: step.title,
        body: [
          `Release ${input.release} of this app was made on another of the person's computers and is now live on this computer. The agent that made it left this step for every computer that runs the app:`,
          "",
          step.check,
          "",
          "Check it on this computer and fix what is missing (ask the person when it needs them). The code itself already arrived with the release: do not migrate or rebuild the app for this.",
          'When it is settled, report this item with `lophn follow-up report <this item\'s id> --state done|changed|skipped --outcome "<one line>"`.',
        ].join("\n"),
      }),
    );
  }
  return opened;
}

export type FollowedStepsDeps = {
  ledgerPath: string;
  ids: Pick<IdSource, "newId">;
  now(): string;
};

// 다른 컴퓨터가 낸 release(따라가기·들이기가 준비해 `created_by`가 machine)를 이 컴퓨터가 켰다. 앞 release에 없던 항목만 연다.
// 이 컴퓨터의 agent가 만든 release는 그 agent가 이미 한 일이라 열지 않는다.
export async function openFollowedMachineSteps(
  deps: FollowedStepsDeps,
  info: { app: string; previousRelease: string | null; release: string },
): Promise<Result<FollowUpItem[]>> {
  const opened = openConnection(deps.ledgerPath);
  if (!opened.ok) return opened;
  const connection = opened.value;
  try {
    const release = loadRelease(connection.sql, info.release);
    if (!release.ok) return release;
    if (release.value === null || release.value.created_by !== "machine") {
      return ok([]);
    }
    const app = loadApp(connection.sql, info.app);
    if (!app.ok) return app;
    const source = app.value?.source_path ?? null;
    if (source === null) return ok([]);
    const next = await readMachineSteps(source, release.value.code_commit);
    if (!next.ok) return next;
    let before: MachineStep[] = [];
    if (info.previousRelease !== null) {
      const previous = loadRelease(connection.sql, info.previousRelease);
      if (!previous.ok) return previous;
      if (previous.value !== null) {
        const read = await readMachineSteps(source, previous.value.code_commit);
        // 앞 release의 file이 틀렸으면 없는 것으로 본다: 새 항목이 조금 더 열릴 뿐이고 이미 연 것은 다시 열지 않는다.
        if (read.ok) before = read.value;
      }
    }
    const known = new Set(before.map((step) => step.id));
    const added = next.value.filter((step) => !known.has(step.id));
    if (added.length === 0) return ok([]);
    connection.exec("BEGIN IMMEDIATE");
    try {
      const items = openMachineStepFollowUps(
        {
          sql: connection.sql,
          newId: (prefix) => deps.ids.newId(prefix),
          now: deps.now,
        },
        { app: info.app, release: `r${release.value.number}`, steps: added },
      );
      connection.exec("COMMIT");
      return ok(items);
    } catch (thrown) {
      if (connection.inTransaction()) connection.exec("ROLLBACK");
      throw thrown;
    }
  } finally {
    connection.close();
  }
}
