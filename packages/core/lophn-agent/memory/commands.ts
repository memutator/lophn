import { err, ok, type Result } from "../../../base/mod.ts";
import { parseActor } from "../../../protocol/base/actor.ts";
import type { Id } from "../../../protocol/base/ids.ts";
import {
  type MemoryEntry,
  type MemoryScope,
  memoryAdd,
  memoryRemove,
  memoryUpdate,
} from "../../../protocol/lophn-agent/memory.ts";
import { MEMORY_MAX_BYTES } from "../../../protocol/lophn-agent/tool-lists.ts";
import type { ObjectKind } from "../../../protocol/objects/kinds.ts";
import type {
  CommandDefinition,
  RequestContext,
  Tx,
} from "../../../protocol/server/mod.ts";
import { objectGraph, objectGraphRead } from "../../object-graph/ports.ts";
import { type MemoryRef, refsOf, sizeOf } from "./refs.ts";
import {
  columnsOf,
  insertEntry,
  loadEntry,
  loadRow,
  nextSeq,
  recordChange,
  sameScope,
  type ScopeColumns,
  scopeBytes,
  scopeOfSession,
  updateEntry,
} from "./store.ts";

// memory 항목을 더하고 고치고 지운다. agent는 부른 session의 agent가 정하는 자기 범위의 항목만 만진다(입력에 자리가 없다):
// Home lophn은 global, project·앱 lophn은 그 workspace, 내장 coding agent는 session의 workspace(없으면 global), 사람이 만든 agent는 자기 agent다.
// 사람(Memory 화면)은 어느 범위든 쓴다.

type Trace = {
  session: string;
  turn: string;
  tool_call: string;
  checkpoint: string;
};

type Caller = {
  // 사람이 항목 하나를 고치거나 지울 때만 null이다(항목의 범위를 쓴다).
  columns: ScopeColumns | null;
  // agent의 쓰기만 session과 이력을 남긴다. 사람의 쓰기는 rewind가 되돌리지 않는다.
  session: string | null;
  // lophn agent의 쓰기만 갖는다. harness의 쓰기는 session만 남기고 trace가 없다.
  trace: Trace | null;
};

function fail(
  code: "invalid_input" | "forbidden" | "not_found",
  message: string,
): Result<never> {
  return err({ code, message });
}

// harness session의 쓰기다: tool call이 없어(harness의 file·shell은 자기 도구다) rewind가 되돌릴 이력도 없다. 증거는 자격이다:
// session에 묶이고 turn이 끝나면 끝나는 자격의 turn이다. 사람이 탭에서 친 turn은 ledger turn 없이 자격만 있으므로(`member.ts`)
// 행이 없는 것은 받고, 행이 있으면 이 session의 도는 turn이어야 한다.
function harnessTurnOf(
  tx: Tx,
  session: string,
  turn: string | undefined,
): Result<null> {
  if (turn === undefined) {
    return fail("forbidden", "the credential has no turn");
  }
  const row = tx.sql.get("select session, state from turns where id = ?", [
    turn,
  ]);
  if (
    row !== undefined &&
    (String(row["session"]) !== session || String(row["state"]) !== "running")
  ) {
    return fail(
      "forbidden",
      "the credential's turn is not a running turn of this session",
    );
  }
  return ok(null);
}

// 이 쓰기가 그 session의 도는 turn에서 부른 tool call의 것인지 본다(`createRecordRewindFile`과 같은 검사).
function traceOf(tx: Tx, session: string, toolCall: string): Result<Trace> {
  const call = tx.sql.get("select turn from tool_calls where id = ?", [
    toolCall,
  ]);
  const turn =
    call === undefined
      ? undefined
      : tx.sql.get(
          "select session, input_message, state from turns where id = ?",
          [String(call["turn"])],
        );
  if (
    call === undefined ||
    turn === undefined ||
    String(turn["session"]) !== session ||
    String(turn["state"]) !== "running"
  ) {
    return fail(
      "invalid_input",
      "the tool call is not of a running turn of this session",
    );
  }
  return ok({
    session,
    turn: String(call["turn"]),
    tool_call: toolCall,
    checkpoint: String(turn["input_message"]),
  });
}

// scope: 사람이 준 범위. 더할 때는 사람이 꼭 주고, agent는 주지 않는다.
function callerOf(
  tx: Tx,
  ctx: RequestContext,
  input: { scope?: MemoryScope; tool_call?: string },
  adding: boolean,
  writable: (sql: Tx["sql"], agent: string) => boolean,
): Result<Caller> {
  const actor = parseActor(ctx.actor);
  if (actor?.kind === "user") {
    if (!adding) return ok({ columns: null, session: null, trace: null });
    if (input.scope === undefined) {
      return fail("invalid_input", "a person's write needs a scope");
    }
    // 사람이 고른 범위의 주인이 있는 object여야 한다.
    const owner = ownerOf(input.scope);
    if (owner !== null && tx.port(objectGraphRead).state(owner) === "missing") {
      return fail("not_found", `${owner.id} does not exist`);
    }
    return ok({ columns: columnsOf(input.scope), session: null, trace: null });
  }
  if (actor?.kind !== "agent") {
    return fail("forbidden", "only a person or an agent writes memory");
  }
  if (input.scope !== undefined) {
    return fail("invalid_input", "an agent does not choose the scope");
  }
  const scope = scopeOfSession(tx.sql, actor.id);
  if (scope === undefined) {
    return fail("forbidden", "the session is not known");
  }
  if (scope === null) {
    return fail("forbidden", "this agent has no memory");
  }
  const agent = String(
    tx.sql.get("select agent from sessions where id = ?", [actor.id])?.[
      "agent"
    ],
  );
  if (!writable(tx.sql, agent)) {
    return fail("forbidden", "this agent may not write memory");
  }
  const trace =
    input.tool_call === undefined
      ? harnessTurnOf(tx, actor.id, ctx.conditions.turn)
      : traceOf(tx, actor.id, input.tool_call);
  if (!trace.ok) return trace;
  return ok({
    columns: columnsOf(scope),
    session: actor.id,
    trace: trace.value,
  });
}

function ownerOf(scope: MemoryScope): { kind: ObjectKind; id: string } | null {
  if (scope.kind === "global") return null;
  if (scope.kind === "agent") return { kind: "agent", id: scope.agent };
  return scope.workspace;
}

// 글이 가리키는 id마다 그 object가 지금 있어야 한다.
function refsExist(tx: Tx, refs: readonly MemoryRef[]): Result<void> {
  const graph = tx.port(objectGraphRead);
  for (const ref of refs) {
    if (graph.state(ref) === "missing") {
      return fail("invalid_input", `${ref.id} does not exist`);
    }
  }
  return ok(undefined);
}

function overLimit(after: number, now: number): Result<never> {
  return fail(
    "invalid_input",
    `memory would be ${after} bytes, over the ${MEMORY_MAX_BYTES} byte limit; it is ${now} bytes now. Shorten or drop old notes first`,
  );
}

function checkText(text: string): Result<void> {
  return text.trim() === ""
    ? fail("invalid_input", "the note is empty")
    : ok(undefined);
}

// 있는 항목이고 부른 쪽의 범위여야 한다. 사람은 어느 범위든 만진다.
function ownedEntry(
  tx: Tx,
  caller: Caller,
  id: string,
): Result<NonNullable<ReturnType<typeof loadRow>>> {
  const row = loadRow(tx.sql, id);
  if (row === undefined) return fail("not_found", "memory entry not found");
  if (caller.columns !== null && !sameScope(row, caller.columns)) {
    return fail("forbidden", "that entry is in another memory");
  }
  return ok(row);
}

function written(tx: Tx, id: string, columns: ScopeColumns) {
  return {
    entry: loadEntry(tx.sql, id) as MemoryEntry,
    bytes: scopeBytes(tx.sql, columns),
    limit: MEMORY_MAX_BYTES,
  };
}

// 정의 `memory_write`가 false인 agent의 session은 쓰지 못한다. 정의는 file이라 이 module이 읽지 못하고 wiring이 `writable`로 준다.
export function createMemoryCommands(
  writable: (sql: Tx["sql"], agent: string) => boolean,
) {
  const add: CommandDefinition<typeof memoryAdd> = {
    route: memoryAdd,
    handle(tx, ctx, input) {
      const checked = checkText(input.text);
      if (!checked.ok) return checked;
      const caller = callerOf(tx, ctx, input, true, writable);
      if (!caller.ok) return caller;
      const { trace } = caller.value;
      const columns = caller.value.columns!;
      const exist = refsExist(tx, refsOf(input.text));
      if (!exist.ok) return exist;
      const now = scopeBytes(tx.sql, columns);
      if (now + sizeOf(input.text) > MEMORY_MAX_BYTES) {
        return overLimit(now + sizeOf(input.text), now);
      }
      const id = tx.newId("mem");
      const seq = nextSeq(tx.sql);
      insertEntry(tx.sql, {
        id,
        ...columns,
        text: input.text,
        written_at: tx.now(),
        session: caller.value.session,
        version: 1,
        seq,
      });
      if (trace !== null) {
        recordChange(tx.sql, {
          entry: id,
          version: 1,
          ...trace,
          ...columns,
          seq,
          before_text: null,
          after_text: input.text,
        });
      }
      return ok(written(tx, id, columns));
    },
  };

  const update: CommandDefinition<typeof memoryUpdate> = {
    route: memoryUpdate,
    handle(tx, ctx, input) {
      const checked = checkText(input.text);
      if (!checked.ok) return checked;
      const caller = callerOf(tx, ctx, input, false, writable);
      if (!caller.ok) return caller;
      const found = ownedEntry(tx, caller.value, input.entry);
      if (!found.ok) return found;
      const row = found.value;
      const exist = refsExist(tx, refsOf(input.text));
      if (!exist.ok) return exist;
      const now = scopeBytes(tx.sql, row);
      const after = now - sizeOf(row.text) + sizeOf(input.text);
      if (after > MEMORY_MAX_BYTES) return overLimit(after, now);
      const version = row.version + 1;
      updateEntry(tx.sql, row.id, {
        text: input.text,
        written_at: tx.now(),
        session: caller.value.session,
        version,
      });
      if (caller.value.trace !== null) {
        recordChange(tx.sql, {
          entry: row.id,
          version,
          ...caller.value.trace,
          scope: row.scope,
          owner: row.owner,
          seq: row.seq,
          before_text: row.text,
          after_text: input.text,
        });
      }
      return ok(written(tx, row.id, row));
    },
  };

  const remove: CommandDefinition<typeof memoryRemove> = {
    route: memoryRemove,
    handle(tx, ctx, input) {
      const caller = callerOf(tx, ctx, input, false, writable);
      if (!caller.ok) return caller;
      const found = ownedEntry(tx, caller.value, input.entry);
      if (!found.ok) return found;
      const row = found.value;
      if (caller.value.trace !== null) {
        recordChange(tx.sql, {
          entry: row.id,
          version: row.version,
          ...caller.value.trace,
          scope: row.scope,
          owner: row.owner,
          seq: row.seq,
          before_text: row.text,
          after_text: null,
        });
      }
      const removed = tx.port(objectGraph).remove({
        kind: "memory_entry",
        id: row.id,
      });
      if (!removed.ok) return removed;
      return ok({
        entry: row.id as Id<"mem">,
        bytes: scopeBytes(tx.sql, row),
        limit: MEMORY_MAX_BYTES,
      });
    },
  };

  return { add, update, remove };
}

// 정의를 읽지 않는 시험용이다: 모든 agent가 쓴다.
export const memoryCommands = createMemoryCommands(() => true);
