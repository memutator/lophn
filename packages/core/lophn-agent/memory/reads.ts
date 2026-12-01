import { err, ok } from "../../../base/mod.ts";
import { parseActor } from "../../../protocol/base/actor.ts";
import { memoryList } from "../../../protocol/lophn-agent/memory.ts";
import { MEMORY_MAX_BYTES } from "../../../protocol/lophn-agent/tool-lists.ts";
import type { ReadDefinition } from "../../../protocol/server/mod.ts";
import { columnsOf, entriesOf, scopeBytes, scopeOfSession } from "./store.ts";

// 범위의 항목을 싣는 순서로, 글 byte 합과 한도를 같이 준다. 사람(Memory 화면)과 machine(prompt에 싣는 글)이 읽는다.
// harness agent는 쓰기에 쓸 항목 id를 보려고 읽는다: 입력의 범위가 아니라 부른 session의 범위다.
export const memoryReads: { list: ReadDefinition<typeof memoryList> } = {
  list: {
    route: memoryList,
    handle(snapshot, ctx, input) {
      const actor = parseActor(ctx.actor);
      const scope =
        actor?.kind === "agent"
          ? scopeOfSession(snapshot.sql, actor.id)
          : input.scope;
      if (scope == null) {
        return err({ code: "forbidden", message: "this agent has no memory" });
      }
      return ok({
        entries: entriesOf(snapshot.sql, scope),
        bytes: scopeBytes(snapshot.sql, columnsOf(scope)),
        limit: MEMORY_MAX_BYTES,
        as_of_seq: snapshot.as_of_seq,
        next_cursor: null,
      });
    },
  },
};
