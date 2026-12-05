import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";
import { responseRows } from "./response-rows.ts";

const output = z.object({
  lines: z.array(
    z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("report"), data: z.json().optional() }),
      z.object({ kind: z.literal("edit"), detail: z.unknown() }),
    ]),
  ),
  tasks: z.array(z.object({ key: z.string() })).optional(),
});

const many = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ id: i, keys: [i] }));

// flow report의 data 배열이 run 목록과 run 읽기 전체를 막았다(batch 460개짜리 scan report).
test("자유 JSON 칸 안의 배열은 row로 세지 않고 선언한 배열만 센다", () => {
  for (const [value, rows] of [
    [{ lines: [{ kind: "report", data: { batches: many(600) } }] }, 1],
    [{ lines: [{ kind: "edit", detail: many(600) }] }, 1],
    [{ lines: [], tasks: many(600).map((t) => ({ key: String(t.id) })) }, 600],
  ] as const) {
    assert.equal(responseRows(output, output.parse(value)), rows);
  }
});
