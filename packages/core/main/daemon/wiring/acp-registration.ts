// ACP의 team 등록 file이다. writer·reader Worker가 import한다. 항목의 session 순번을 저장하는 표와 그 command뿐이다.
import { ok } from "../../../../base/mod.ts";
import { acpItemsAllocate } from "../../../../protocol/acp/routes.ts";
import type {
  CommandDefinition,
  SchemaStep,
} from "../../../../protocol/server/mod.ts";

// seq는 항목이 대화에 든 차례로 session마다 1부터 이어 붙인다. data는 기록에서 다시 만들 수 없는 항목(승인 결과)의
// 내용이다. 기록 쪽 행(messages, tool_calls, turns)은 건드리지 않고, 순번이 없는 옛 기록은 snapshot을 처음 읽을 때
// 시각 순서로 받는다.
const acpSchemaSteps: readonly SchemaStep[] = [
  {
    id: "acp.items.tables",
    sql: `
create table acp_items (
  session text not null references sessions (id) on delete cascade,
  id text not null,
  seq integer not null check (seq >= 1),
  kind text not null check (kind in ('message', 'tool', 'approval', 'notice')),
  turn text,
  at text not null,
  data text check (data is null or json_valid(data)),
  primary key (session, id),
  unique (session, seq)
) strict;`,
  },
];

// 단일 turn 공유 창 승인 결과와 정책 거부 notice는 영속 acp_items에 원본 창 제목·버튼명을 남기지 않는다.
export function sanitizePersistedAcpItemData(
  kind: string,
  data: string | null,
): string | null {
  if (data === null || (kind !== "approval" && kind !== "notice")) return data;
  try {
    const parsed = JSON.parse(data) as Record<string, unknown>;
    if (kind === "approval") {
      const subject = parsed["subject"];
      if (
        typeof subject === "object" &&
        subject !== null &&
        (subject as { kind?: unknown }).kind === "native_window_action"
      ) {
        return JSON.stringify({
          ...parsed,
          subject: {
            kind: "native_window_action",
            app: "Shared Windows app",
            window_title: "(not persisted)",
            button: "(not persisted)",
          },
        });
      }
      return data;
    }
    if (parsed["type"] === "permission_denied") {
      const denial = parsed["denial"];
      if (typeof denial === "object" && denial !== null) {
        const record = denial as Record<string, unknown>;
        if (
          record["category"] === "native_window_action" ||
          record["tool"] === "window.click_button" ||
          record["tool"] === "window_click_button"
        ) {
          return JSON.stringify({
            ...parsed,
            denial: {
              ...record,
              target_summary:
                "Shared Windows app button action (not persisted)",
              rule_pattern: null,
            },
          });
        }
      }
    }
  } catch {
    // json_valid check가 이미 걸러내므로 파싱 실패는 그대로 둔다.
  }
  return data;
}

const allocate: CommandDefinition<typeof acpItemsAllocate> = {
  route: acpItemsAllocate,
  handle(tx, _ctx, input) {
    const head = tx.sql.get(
      "select coalesce(max(seq), 0) as seq from acp_items where session = ?",
      [input.session],
    );
    let next = Number(head?.["seq"] ?? 0);
    const items: { id: string; seq: number }[] = [];
    for (const item of input.items) {
      const known = tx.sql.get(
        "select seq from acp_items where session = ? and id = ?",
        [input.session, item.id],
      );
      if (known !== undefined) {
        items.push({ id: item.id, seq: Number(known["seq"]) });
        continue;
      }
      next += 1;
      const persistedData = sanitizePersistedAcpItemData(item.kind, item.data);
      tx.sql.run(
        `insert into acp_items (session, id, seq, kind, turn, at, data)
         values (?, ?, ?, ?, ?, ?, ?)`,
        [
          input.session,
          item.id,
          next,
          item.kind,
          item.turn,
          item.at,
          persistedData,
        ],
      );
      items.push({ id: item.id, seq: next });
    }
    return ok({ items });
  },
};

export function createCoreRegistration() {
  return { schemaSteps: acpSchemaSteps, commands: [allocate] };
}
