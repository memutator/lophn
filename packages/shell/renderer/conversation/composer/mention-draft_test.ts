import assert from "node:assert/strict";
import { test } from "node:test";
import type { EditorState, TransactionSpec } from "@codemirror/state";
import {
  type ContentBlock,
  contentBlocksSchema,
} from "../../../../protocol/lophn-agent/content-block.ts";
import type { DraftMention } from "../drafts.ts";
import { textareaDraft } from "./composer-textarea.ts";
import { blocksOfDraft, editedQueuedBlocks } from "./mention-draft.ts";
import {
  createMentionState,
  draftOfState,
  insertMentionSpec,
} from "./mention-field.ts";

const FILE_MENTION: Omit<DraftMention, "start" | "end"> = {
  source: "file",
  id: "/repo/src/auth/login.ts",
  name: "src/auth/login.ts",
  kind: "file",
  uri: "file:///repo/src/auth/login.ts",
};

const ISSUE_A: Omit<DraftMention, "start" | "end"> = {
  source: "plugin.linear.issues",
  id: "LIN-482",
  name: "LIN-482",
  uri: "https://linear.app/team/issue/LIN-482",
  truncated: true,
  content: {
    title: "LIN-482",
    uri: "https://linear.app/team/issue/LIN-482",
    text: "Fix stale cache read in recipe lookup.",
    truncated: true,
  },
};

const ISSUE_B: Omit<DraftMention, "start" | "end"> = {
  source: "plugin.linear.issues",
  id: "LIN-491",
  name: "LIN-491",
  uri: "https://linear.app/team/issue/LIN-491",
  content: {
    title: "LIN-491",
    uri: "https://linear.app/team/issue/LIN-491",
    text: "Export weekly eval summary.",
    truncated: false,
  },
};

test("a replacement prompt keeps the original attachment when the same name is typed before it", () => {
  const text = ISSUE_A.name;
  const length = text.length;
  const original = {
    text,
    selection: [0, 0] as const,
    mentions: [{ ...ISSUE_A, start: 0, end: length }],
  };
  const doubled = textareaDraft(original, text + text, [length, length]);
  assert.deepEqual(doubled.mentions, [
    { ...ISSUE_A, start: length, end: length * 2 },
  ]);
  assert.deepEqual(textareaDraft(doubled, text, [0, 0]), original);
  const withoutAttachment = textareaDraft(doubled, text, [length, length]);
  assert.deepEqual(withoutAttachment.mentions, []);
});

function applyAll(
  initial: EditorState,
  steps: readonly ((state: EditorState) => TransactionSpec)[],
): EditorState {
  let state = initial;
  for (const step of steps) {
    state = state.update(step(state)).state;
  }
  return state;
}

// 칩 앞·뒤·사이를 고치거나 칩을 지우고 draft에서 state를 되살려도 범위가 schema를 지나고
// 내용 칩의 resource block이 짝에 맞게 실리거나 빠져야 한다.
test("draft의 칩 앞·뒤·사이를 고치고 칩 하나를 지우고 draft에서 state를 되살린 뒤에도 보낼 글 block의 범위가 mentionSchema 검사를 지나고 남은 내용 칩마다 같은 uri의 resource block이 하나씩 실리며 지운 내용 칩의 글은 실리지 않는다", () => {
  const base = applyAll(createMentionState("Check ", []), [
    (s) => insertMentionSpec(s, 6, 6, FILE_MENTION),
    (s) => ({
      changes: { from: s.doc.length, to: s.doc.length, insert: "with " },
    }),
    (s) => insertMentionSpec(s, s.doc.length, s.doc.length, ISSUE_A),
    (s) => ({
      changes: { from: s.doc.length, to: s.doc.length, insert: "and " },
    }),
    (s) => insertMentionSpec(s, s.doc.length, s.doc.length, ISSUE_B),
  ]);

  const cases: readonly {
    name: string;
    run: (s: EditorState) => EditorState;
    expectedNames: readonly string[];
    expectedResourceUris: readonly string[];
  }[] = [
    {
      name: "칩 앞·사이·뒤에 글을 넣고 draft에서 state를 되살린다",
      run: (s) => {
        const edited = applyAll(s, [
          // 칩 앞 삽입
          () => ({ changes: { from: 0, to: 0, insert: "Please " } }),
          // 첫째와 둘째 칩 사이 삽입
          (cur) => {
            const firstEnd = draftOfState(cur).mentions[0]!.end;
            return {
              changes: { from: firstEnd, to: firstEnd, insert: " carefully" },
            };
          },
          // 마지막 칩 뒤 삽입
          (cur) => ({
            changes: {
              from: cur.doc.length,
              to: cur.doc.length,
              insert: "today.",
            },
          }),
        ]);
        const saved = draftOfState(edited);
        return createMentionState(saved.text, saved.mentions);
      },
      expectedNames: ["src/auth/login.ts", "LIN-482", "LIN-491"],
      expectedResourceUris: [
        "https://linear.app/team/issue/LIN-482",
        "https://linear.app/team/issue/LIN-491",
      ],
    },
    {
      name: "내용 칩 하나를 지우면 그 resource block이 빠진다",
      run: (s) => {
        const second = draftOfState(s).mentions[1]!;
        const deleted = s.update({
          changes: { from: second.start, to: second.end, insert: "" },
        }).state;
        const saved = draftOfState(deleted);
        return createMentionState(saved.text, saved.mentions);
      },
      expectedNames: ["src/auth/login.ts", "LIN-491"],
      expectedResourceUris: ["https://linear.app/team/issue/LIN-491"],
    },
    {
      name: "내용 칩 안을 덮어쓰면 그 칩과 resource가 빠진다",
      run: (s) => {
        const third = draftOfState(s).mentions[2]!;
        return s.update({
          changes: { from: third.start + 1, to: third.start + 2, insert: "X" },
        }).state;
      },
      expectedNames: ["src/auth/login.ts", "LIN-482"],
      expectedResourceUris: ["https://linear.app/team/issue/LIN-482"],
    },
    {
      name: "같은 uri의 내용 칩이 둘이어도 resource block은 한 번만 실린다",
      run: (s) =>
        s.update(insertMentionSpec(s, s.doc.length, s.doc.length, ISSUE_A))
          .state,
      expectedNames: ["src/auth/login.ts", "LIN-482", "LIN-491", "LIN-482"],
      expectedResourceUris: [
        "https://linear.app/team/issue/LIN-482",
        "https://linear.app/team/issue/LIN-491",
      ],
    },
  ];

  for (const item of cases) {
    const state = item.run(base);
    const draft = draftOfState(state);
    const blocks = blocksOfDraft(draft.text, draft.mentions);
    // schema 검사(글 안, 순서, 겹침 없음, 범위 글 = name)를 지나야 한다.
    const parsed = contentBlocksSchema.safeParse(blocks);
    assert.equal(parsed.success, true, item.name);
    const textBlock = blocks.find((b) => b.type === "text");
    assert.ok(textBlock !== undefined && textBlock.type === "text", item.name);
    assert.deepStrictEqual(
      (textBlock.mentions ?? []).map((m) => m.name),
      item.expectedNames,
      item.name,
    );
    const resources = blocks.filter(
      (b): b is Extract<ContentBlock, { type: "resource" }> =>
        b.type === "resource",
    );
    assert.deepStrictEqual(
      resources.map((r) => r.uri),
      item.expectedResourceUris,
      item.name,
    );
    for (const r of resources) {
      assert.equal(r.mimeType, "text/plain", item.name);
      assert.ok(r.text.length > 0, item.name);
    }
  }

  // 줄에 선 말 고치기에서 내용 칩 하나를 지우면 그 resource만 빠지고 이미지와 남은 resource는 유지된다.
  const queuedDraft = draftOfState(base);
  const queuedBlocks = blocksOfDraft(queuedDraft.text, queuedDraft.mentions);
  const withImage: ContentBlock[] = [
    queuedBlocks[0]!,
    { type: "image", mimeType: "image/png", blob: "a".repeat(64) },
    ...queuedBlocks.slice(1),
  ];
  const removedIssueA = base.update({
    changes: {
      from: queuedDraft.mentions[1]!.start,
      to: queuedDraft.mentions[1]!.end,
      insert: "",
    },
  }).state;
  const editedDraft = draftOfState(removedIssueA);
  const edited = editedQueuedBlocks(
    withImage,
    editedDraft.text,
    blocksOfDraft(editedDraft.text, editedDraft.mentions)[0]?.type === "text"
      ? (
          blocksOfDraft(editedDraft.text, editedDraft.mentions)[0] as Extract<
            ContentBlock,
            { type: "text" }
          >
        ).mentions
      : undefined,
  );
  assert.equal(contentBlocksSchema.safeParse(edited).success, true);
  assert.deepStrictEqual(
    edited.map((b) => (b.type === "resource" ? b.uri : b.type)),
    ["text", "image", "https://linear.app/team/issue/LIN-491"],
  );
});
