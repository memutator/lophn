import { err, ok } from "../../base/mod.ts";
import { parseActor } from "../../protocol/base/mod.ts";
import {
  coordinatorRecord,
  coordinatorRuns,
} from "../../protocol/coordinator/mod.ts";
import type {
  CommandDefinition,
  ReadDefinition,
  ReadSnapshot,
} from "../../protocol/server/mod.ts";
import { insertRun, listRuns, loadRun, runActivity } from "./store.ts";

export const recordCommand: CommandDefinition<typeof coordinatorRecord> = {
  route: coordinatorRecord,
  handle(tx, ctx, input) {
    if (parseActor(ctx.actor)?.kind !== "machine") {
      return err({ code: "forbidden", message: "only core records a run" });
    }
    if (loadRun(tx.sql, input.session) !== null) {
      return err({ code: "conflict", message: "the session is already a run" });
    }
    const run = { ...input, started_at: tx.now() };
    insertRun(tx.sql, run);
    return ok({ run });
  },
};

export function runsRead(
  answer: (view: ReadSnapshot, session: string) => string | null,
): ReadDefinition<typeof coordinatorRuns> {
  return {
    route: coordinatorRuns,
    handle(snapshot, _ctx, input) {
      return ok({
        runs: listRuns(
          snapshot.sql,
          input.project,
          input.workflow_id,
          input.session,
        ).map((run) =>
          input.session === undefined
            ? run
            : {
                ...run,
                activity: runActivity(snapshot.sql, run.session, (id) =>
                  answer(snapshot, id),
                ),
              },
        ),
        as_of_seq: snapshot.as_of_seq,
        next_cursor: null,
      });
    },
  };
}
