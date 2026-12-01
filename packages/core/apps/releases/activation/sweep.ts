import { z } from "zod";
import { ok } from "../../../../base/mod.ts";
import { defineRead, withReadCommon } from "../../../../protocol/base/mod.ts";
import type { ReadDefinition } from "../../../../protocol/server/mod.ts";

const cursor = z.object({
  phase: z.number().int(),
  at: z.string(),
  id: z.string(),
});
const entry = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("activating"),
    release: z.string(),
    app: z.string(),
  }),
  z.object({
    kind: z.literal("requested"),
    release: z.string(),
    app: z.string(),
  }),
  z.object({ kind: z.literal("allowed"), release: z.string() }),
  z.object({
    kind: z.literal("desired"),
    app: z.string(),
    release: z.string(),
    revision: z.string(),
    archived: z.boolean(),
    run_enabled: z.boolean(),
    bundle_hash: z.string(),
    data_schema: z.number().int(),
  }),
]);

export const activationSweepRead = defineRead({
  resource: "activations",
  method: "sweep",
  name: "ReadActivationSweep",
  input: z.strictObject({ after: cursor.optional() }),
  output: withReadCommon(
    z.object({ items: z.array(entry), after: cursor.nullable() }),
  ),
  actors: ["machine"],
  reads: ["apps", "releases"],
  errors: ["unauthorized", "forbidden", "unavailable", "internal"],
});

const PAGE = 50;

// 한 snapshot으로 작업을 우선순위 순서대로 읽고, ledger read 한도를 넘는 목록은 id로 이어 읽는다.
export const activationSweepQuery: ReadDefinition<typeof activationSweepRead> =
  {
    route: activationSweepRead,
    handle(snapshot, _ctx, { after }) {
      const rows = snapshot.sql.all(
        `WITH pending(phase, at, id, app, release, revision, status, run_enabled, bundle_hash, data_schema) AS (
        SELECT 0, '', id, app, id, NULL, NULL, NULL, NULL, NULL
          FROM releases WHERE status = 'activating'
        UNION ALL
        SELECT 1, q.requested_at, r.id, r.app, r.id, NULL, NULL, NULL, NULL, NULL
          FROM activation_requests q JOIN releases r ON r.id = q.release
        UNION ALL
        SELECT 2, c.allowed_at, r.id, r.app, r.id, NULL, NULL, NULL, NULL, NULL
          FROM activation_consents c JOIN releases r ON r.id = c.release
          WHERE c.allowed_at IS NOT NULL AND r.status = 'prepared'
        UNION ALL
        SELECT 3, '', a.id, a.id, r.id, a.revision, a.status, a.run_enabled, r.bundle_hash, r.data_schema
          FROM apps a JOIN releases r ON r.id = a.active_release AND r.app = a.id
      )
      SELECT * FROM pending WHERE (phase, at, id) > (?, ?, ?) ORDER BY phase, at, id LIMIT ?`,
        [after?.phase ?? -1, after?.at ?? "", after?.id ?? "", PAGE + 1],
      );
      const page = rows.slice(0, PAGE);
      const last = page[page.length - 1];
      const items = page.map((row): z.infer<typeof entry> => {
        const release = String(row.release);
        const app = String(row.app);
        switch (Number(row.phase)) {
          case 0:
            return { kind: "activating", release, app };
          case 1:
            return { kind: "requested", release, app };
          case 2:
            return { kind: "allowed", release };
          default:
            return {
              kind: "desired",
              app,
              release,
              revision: String(row.revision),
              archived: row.status === "archived",
              run_enabled: Number(row.run_enabled) === 1,
              bundle_hash: String(row.bundle_hash),
              data_schema: Number(row.data_schema),
            };
        }
      });
      return ok({
        items,
        after:
          rows.length > PAGE
            ? {
                phase: Number(last.phase),
                at: String(last.at),
                id: String(last.id),
              }
            : null,
        as_of_seq: snapshot.as_of_seq,
        next_cursor: null,
      });
    },
  };
