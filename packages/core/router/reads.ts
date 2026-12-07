import { err, ok } from "../../base/mod.ts";
import { parseActor } from "../../protocol/base/mod.ts";
import { a2aSessionList } from "../../protocol/lophn-agent/a2a.ts";
import { agentCallRead } from "../../protocol/lophn-agent/calls.ts";
import type { ReadDefinition } from "../../protocol/server/mod.ts";
import { routerEnvironment } from "./environment.ts";
import { calId, reachRelation, sesId } from "./model.ts";
import { memberDeliveryOf, readCall } from "./store.ts";

// call을 누를 때 그때의 상태를 읽는다. 상태 구독은 없다. 사람의 화면(call card)과 core 안 machine이 읽는다.
const readCallRead: ReadDefinition<typeof agentCallRead> = {
  route: agentCallRead,
  handle(snapshot, ctx, input) {
    const read = readCall(snapshot, calId(input.call));
    if (!read.ok) return read;
    const record = read.value;
    if (record === null) {
      return err({ code: "not_found", message: "call not found" });
    }
    // agent는 자기가 보낸 call만 읽는다. 남의 call은 있는지도 알리지 않는다.
    const actor = parseActor(ctx.actor);
    if (
      actor?.kind === "agent" &&
      !(record.from.kind === "agent" && record.from.session === actor.id)
    ) {
      return err({ code: "not_found", message: "call not found" });
    }
    // 이 기계의 session이 받은 call은 그 session이 Esc로 보류되면 보류됨이다(시간으로 닫히지 않고 기다린다).
    let held = false;
    if (
      record.state === "accepted" &&
      record.delivery === null &&
      record.receiver_session !== null
    ) {
      const environment = routerEnvironment();
      if (!environment.ok) return environment;
      const { directory } = environment.value.deps(snapshot, () => "");
      held = directory.find(sesId(record.receiver_session))?.held === true;
    }
    return ok({
      call: held ? { ...record, delivery: "held" as const } : record,
      as_of_seq: snapshot.as_of_seq,
      next_cursor: null,
    });
  },
};

// 닿는 session(부모, 자식, 형제) 목록. 목록은 prompt에 넣지 않고 tool이 읽는다.
const sessionListRead: ReadDefinition<typeof a2aSessionList> = {
  route: a2aSessionList,
  handle(snapshot, ctx) {
    const actor = parseActor(ctx.actor);
    if (actor === undefined || actor.kind !== "agent") {
      return err({
        code: "forbidden",
        message: "only an agent lists sessions",
      });
    }
    const environment = routerEnvironment();
    if (!environment.ok) return environment;
    const { directory } = environment.value.deps(snapshot, () => "");
    const me = directory.find(sesId(actor.id));
    if (me === null) {
      return err({ code: "not_found", message: "session not found" });
    }
    const sessions = [];
    const around = directory.listAround(me.session);
    for (const target of around.listed) {
      const relation = reachRelation(me, target);
      if (relation === null) continue;
      const alive = target.runs_on === null ? target.accepting : target.open;
      const described =
        target.runs_on === null
          ? environment.value.describe?.(snapshot, target)
          : undefined;
      const remote =
        target.runs_on === null
          ? null
          : memberDeliveryOf(snapshot, target.session);
      const working =
        described?.state === "running" ||
        described?.state === "waiting" ||
        remote?.state === "running";
      sessions.push({
        session: target.session,
        agent: target.handle,
        name: target.name,
        title: target.title,
        workspace: target.agent.workspace,
        relation,
        state: !alive
          ? ("dead" as const)
          : working
            ? ("working" as const)
            : ("idle" as const),
        last_answer: described?.last_answer ?? null,
        ...(remote === null
          ? {}
          : { computer: remote.computer, delivery: remote.state }),
      });
    }
    return ok({
      sessions,
      omitted_siblings: around.omitted,
      as_of_seq: snapshot.as_of_seq,
      next_cursor: null,
    });
  },
};

export const ROUTER_READS = [readCallRead, sessionListRead] as const;
