import assert from "node:assert/strict";
import { test } from "node:test";
import { contentBlockSchema, type Mention } from "./content-block.ts";

const base = (over: Partial<Mention>): Mention => ({
  start: 0,
  end: 1,
  source: "file",
  id: "/repo/a.ts",
  name: "a",
  kind: "file",
  ...over,
});

// 잘못된 범위가 저장되거나 ACP로 나가면 화면이 엉뚱한 글자를 칩으로 자르거나 index 밖을 읽는다.
test("글 밖으로 나가거나 거꾸로이거나 겹치거나 범위 글이 name과 다른 언급은 schema가 거절하고, 글 끝까지 닿는 범위와 UTF-16 surrogate 쌍 뒤의 범위는 받는다", () => {
  const cases: [string, unknown, boolean][] = [
    [
      "글 끝까지 닿는 범위",
      {
        type: "text",
        text: "see src/a.ts",
        mentions: [base({ start: 4, end: 12, name: "src/a.ts" })],
      },
      true,
    ],
    [
      "UTF-16 surrogate 쌍 뒤의 범위",
      {
        type: "text",
        text: "😀 src/a.ts",
        mentions: [base({ start: 3, end: 11, name: "src/a.ts" })],
      },
      true,
    ],
    [
      "맞닿은 두 언급(앞 end === 뒤 start)",
      {
        type: "text",
        text: "a.tsb.ts",
        mentions: [
          base({ start: 0, end: 4, name: "a.ts" }),
          base({ start: 4, end: 8, id: "/repo/b.ts", name: "b.ts" }),
        ],
      },
      true,
    ],
    [
      "글 밖으로 나가는 범위",
      {
        type: "text",
        text: "a.ts",
        mentions: [base({ start: 0, end: 5, name: "a.ts" })],
      },
      false,
    ],
    [
      "거꾸로인 범위(start > end)",
      {
        type: "text",
        text: "a.ts",
        mentions: [base({ start: 3, end: 1, name: "a.ts" })],
      },
      false,
    ],
    [
      "빈 범위(start === end)",
      {
        type: "text",
        text: "a.ts",
        mentions: [base({ start: 2, end: 2, name: "a" })],
      },
      false,
    ],
    [
      "겹치는 두 언급",
      {
        type: "text",
        text: "src/a.ts",
        mentions: [
          base({ start: 0, end: 5, name: "src/a" }),
          base({ start: 4, end: 8, id: "/repo/b.ts", name: "a.ts" }),
        ],
      },
      false,
    ],
    [
      "순서가 뒤바뀐 두 언급",
      {
        type: "text",
        text: "a.ts b.ts",
        mentions: [
          base({ start: 5, end: 9, id: "/repo/b.ts", name: "b.ts" }),
          base({ start: 0, end: 4, name: "a.ts" }),
        ],
      },
      false,
    ],
    [
      "범위 글이 name과 다름",
      {
        type: "text",
        text: "see src/a.ts",
        mentions: [base({ start: 4, end: 12, name: "src/b.ts" })],
      },
      false,
    ],
    [
      "빈 mentions 배열",
      {
        type: "text",
        text: "see src/a.ts",
        mentions: [],
      },
      false,
    ],
  ];

  for (const [label, block, accepted] of cases) {
    assert.equal(contentBlockSchema.safeParse(block).success, accepted, label);
  }
});
