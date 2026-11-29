import { err, ok, type Result } from "../../../base/mod.ts";
import { parseActor } from "../../../protocol/base/actor.ts";
import { type Id, idSchema } from "../../../protocol/base/ids.ts";
import { LISTENABLE_LOPHN_EVENTS } from "../../../protocol/events/lophn.ts";
import { textBlocks } from "../../../protocol/lophn-agent/content-block.ts";
import { wrapUntrusted } from "../../../protocol/lophn-agent/input-tags.ts";
import {
  WAIT_MAX_ACTIVE,
  WAIT_MAX_MS,
  type Wait,
  type WaitSpec,
  type WaitSpecInput,
  waitCancel,
  waitCreate,
  waitDeliver,
  waitList,
} from "../../../protocol/lophn-agent/waits.ts";
import type {
  CommandDefinition,
  ReadDefinition,
  RequestContext,
  Tx,
} from "../../../protocol/server/mod.ts";
import { messageDirectory, messageRouter } from "../../router/mod.ts";
import { loadSession, workspaceOf } from "../session/model.ts";
import { waitPolicyPort } from "./ports.ts";
import {
  activeWaits,
  countActiveWaits,
  endWait,
  insertWait,
  loadWait,
  sessionWaits,
  specLabel,
} from "./store.ts";

function agentSessionOf(ctx: RequestContext): Id<"ses"> | null {
  const actor = parseActor(ctx.actor);
  return actor?.kind === "agent" ? (actor.id as Id<"ses">) : null;
}

const fail = (
  code: "invalid_input" | "not_found" | "conflict" | "forbidden",
  message: string,
) => err({ code, message });

function resolveSpec(
  tx: Tx,
  session: Id<"ses">,
  input: WaitSpecInput,
): Result<{ spec: WaitSpec; label: string }> {
  const policy = tx.port(waitPolicyPort);
  switch (input.kind) {
    case "timer":
      return ok({ spec: input, label: specLabel(input, {}) });
    case "event": {
      if (input.source === "lophn") {
        if (input.machine !== undefined) {
          return fail(
            "invalid_input",
            "lophn events are this computer's; leave --on out",
          );
        }
        if (
          !(LISTENABLE_LOPHN_EVENTS as readonly string[]).includes(input.event)
        ) {
          return fail(
            "invalid_input",
            `lophn events you can wait for: ${LISTENABLE_LOPHN_EVENTS.join(", ")}`,
          );
        }
        const spec: WaitSpec = {
          kind: "event",
          app: null,
          event: input.event,
          machine: null,
        };
        return ok({ spec, label: specLabel(spec, {}) });
      }
      if (input.machine !== undefined) {
        // 컴퓨터는 writer 앞에서 `mch_`로 풀렸다(명단은 main thread에만 있다). 다른 컴퓨터의 앱은 이 기계에 없을 수 있어 앱 id로만
        // 받는다(job의 trigger와 같다).
        if (!idSchema("mch").safeParse(input.machine).success) {
          return fail("invalid_input", "--on must name another computer");
        }
        if (!idSchema("app").safeParse(input.source).success) {
          return fail(
            "invalid_input",
            "with --on, give the app id (app_...) of the app on that computer",
          );
        }
        const spec: WaitSpec = {
          kind: "event",
          app: input.source as Id<"app">,
          event: input.event,
          machine: input.machine as Id<"mch">,
        };
        return ok({ spec, label: specLabel(spec, {}) });
      }
      const app = policy.resolveSource(input.source);
      if (!app.ok) return app;
      const row = loadSession({ sql: tx.sql }, session);
      const from = row === undefined ? null : workspaceOf(row);
      if (!policy.reaches(from, app.value.app)) {
        return fail(
          "forbidden",
          `this workspace cannot listen to ${app.value.slug}'s events`,
        );
      }
      const spec: WaitSpec = {
        kind: "event",
        app: app.value.app,
        event: input.event,
        machine: null,
      };
      return ok({ spec, label: specLabel(spec, { app: app.value.slug }) });
    }
    case "job": {
      const job = policy.job(input.job as Id<"job">);
      if (job === null) return fail("not_found", `job ${input.job} not found`);
      return ok({ spec: input, label: specLabel(input, { job: job.title }) });
    }
    case "terminal": {
      if (input.match !== undefined) {
        try {
          new RegExp(input.match);
        } catch {
          return fail("invalid_input", "--match is not a valid regex");
        }
      }
      const spec: WaitSpec = {
        kind: "terminal",
        tab: input.tab,
        match: input.match ?? null,
      };
      return ok({ spec, label: specLabel(spec, {}) });
    }
  }
}

// 그 session에 program 입력 하나를 넣는다. 받지 않는 session(보관, 지움)이면 넣지 않는다.
function wake(tx: Tx, wait: Wait, text: string, data?: string): boolean {
  const target = messageDirectory.find(tx, wait.session);
  if (target === null || !target.accepting) return false;
  const parts = [text];
  if (data !== undefined && data !== "") {
    parts.push(wrapUntrusted("monitor", data));
  }
  if (wait.note !== null) parts.push(`Your note when you set it: ${wait.note}`);
  const routed = messageRouter.route(tx, {
    from: { kind: "program" },
    to: { session: wait.session },
    reply: "none",
    body: textBlocks(parts.join("\n\n")),
    refs: [],
    reply_to: null,
    dedup: null,
    kind: "notice",
    delivery: "next_turn",
    notice: "wait_ended",
  });
  return routed.ok && routed.value.state === "accepted";
}

const create: CommandDefinition<typeof waitCreate> = {
  route: waitCreate,
  handle(tx, ctx, input) {
    const session = agentSessionOf(ctx);
    if (session === null) {
      return fail("forbidden", "only an agent session sets a wait");
    }
    const target = messageDirectory.find(tx, session);
    if (target === null || !target.accepting) {
      return fail("conflict", "this session does not take input");
    }
    if (input.spec.kind === "timer" && input.after_ms === undefined) {
      return fail("invalid_input", "a timer needs --in");
    }
    if (countActiveWaits(tx.sql, session) >= WAIT_MAX_ACTIVE) {
      return fail(
        "conflict",
        `you already have ${WAIT_MAX_ACTIVE} waits; cancel one first (lophn monitor list)`,
      );
    }
    const resolved = resolveSpec(tx, session, input.spec);
    if (!resolved.ok) return resolved;
    const now = tx.now();
    const due = new Date(
      Date.parse(now) + (input.after_ms ?? WAIT_MAX_MS),
    ).toISOString();
    const wait: Wait = {
      id: tx.newId("wai") as Id<"wai">,
      session,
      spec: resolved.value.spec,
      label: resolved.value.label,
      note: input.note ?? null,
      created_at: now,
      due_at: due,
      state: "active",
      ended_at: null,
    };
    insertWait(tx.sql, wait);
    return ok({ wait });
  },
};

const cancel: CommandDefinition<typeof waitCancel> = {
  route: waitCancel,
  handle(tx, ctx, input) {
    const session = agentSessionOf(ctx);
    const found = loadWait(tx.sql, input.wait);
    // agent는 자기 session의 것만 본다. 남의 것은 있는지도 알리지 않는다.
    if (
      found === undefined ||
      (session !== null && found.session !== session)
    ) {
      return fail("not_found", `wait ${input.wait} not found`);
    }
    if (found.state !== "active") {
      return fail("conflict", `wait ${input.wait} already ended`);
    }
    const at = tx.now();
    endWait(tx.sql, found.id, "cancelled", at);
    const ended: Wait = { ...found, state: "cancelled", ended_at: at };
    // 사람이 거두면 그 session을 깨운다. 쥐고 있던 결과가 부모에게 나가고 agent는 기다림이 사라진 것을 안다.
    if (parseActor(ctx.actor)?.kind === "user") {
      wake(tx, ended, `The person cancelled your wait for ${found.label}.`);
    }
    return ok({ wait: ended });
  },
};

const deliver: CommandDefinition<typeof waitDeliver> = {
  route: waitDeliver,
  handle(tx, _ctx, input) {
    const found = loadWait(tx.sql, input.wait);
    if (found === undefined) {
      return fail("not_found", `wait ${input.wait} not found`);
    }
    if (found.state !== "active") return ok({ delivered: false });
    if (input.end !== null) endWait(tx.sql, found.id, input.end, tx.now());
    if (input.quiet === true) return ok({ delivered: false });
    return ok({ delivered: wake(tx, found, input.text, input.data) });
  },
};

const list: ReadDefinition<typeof waitList> = {
  route: waitList,
  handle(snapshot, ctx, input) {
    const actor = parseActor(ctx.actor);
    const activeOnly = input.active ?? true;
    let waits: Wait[];
    if (actor?.kind === "agent") {
      if (input.session !== undefined && input.session !== actor.id) {
        return fail("forbidden", "an agent lists only its own waits");
      }
      waits = sessionWaits(snapshot.sql, actor.id, activeOnly);
    } else if (input.session !== undefined) {
      waits = sessionWaits(snapshot.sql, input.session, activeOnly);
    } else {
      waits = activeWaits(snapshot.sql);
    }
    return ok({ waits, as_of_seq: snapshot.as_of_seq, next_cursor: null });
  },
};

export const waitCommands = { create, cancel, deliver };
export const waitReads = { list };
