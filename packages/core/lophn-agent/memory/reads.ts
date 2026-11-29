import { ok } from "../../../base/mod.ts";
import { memoryList } from "../../../protocol/lophn-agent/memory.ts";
import { MEMORY_MAX_BYTES } from "../../../protocol/lophn-agent/tool-lists.ts";
import type { ReadDefinition } from "../../../protocol/server/mod.ts";
import { columnsOf, entriesOf, scopeBytes } from "./store.ts";

// 범위의 항목을 싣는 순서로, 글 byte 합과 한도를 같이 준다. 사람(Memory 화면)과 machine(prompt에 싣는 글)이 읽는다.
export const memoryReads: { list: ReadDefinition<typeof memoryList> } = {
  list: {
    route: memoryList,
    handle(snapshot, _ctx, input) {
      return ok({
        entries: entriesOf(snapshot.sql, input.scope),
        bytes: scopeBytes(snapshot.sql, columnsOf(input.scope)),
        limit: MEMORY_MAX_BYTES,
        as_of_seq: snapshot.as_of_seq,
        next_cursor: null,
      });
    },
  },
};
