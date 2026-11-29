import assert from "node:assert/strict";
import { test } from "node:test";

import { checkProps } from "../../plugins/call.ts";
import {
  AGENT_TAB_SCENES,
  createFakeAgentTabSource,
  SESSION_MAIN,
} from "../agent-tab-fake-source.ts";
import type { ThreadEntry } from "../agent-tab-source.ts";
import { slotSessionOf } from "../slot-session.ts";
import { layoutOf } from "../thread-layout.ts";
import { messageRowProps, surfaceRowItem, toolRowProps } from "./row-props.ts";

const SCENES: readonly (typeof AGENT_TAB_SCENES)[number][] = [
  "report",
  "sender-chips",
  "harness",
  "surface",
  "rewind",
];

const sessions = [null, "claude"].map((harness) =>
  slotSessionOf({
    session: SESSION_MAIN,
    harness,
    workspace: { kind: "project", id: "prj_phroner" },
    machine: null,
  }),
);

// 숨긴 구간 안까지 늘어놓는다.
const flat = (entries: readonly ThreadEntry[]): ThreadEntry[] =>
  entries.flatMap((entry) =>
    entry.kind === "hidden" ? flat(entry.entries) : [entry],
  );

// 이 값이 한 칸이라도 화면용으로 줄인 줄이면 대화 줄 slot의 모든 plugin 줄이 말없이 `props_invalid`로 빠진다.
test("lophn이 대화 줄 slot에 넘기는 값은 그 slot의 받는 값 schema를 지난다", async () => {
  // `<Slot>`이 얹는 값: wrap은 children, 그 밖은 next다.
  const added = (slot: string) =>
    slot === "conversation.message_body"
      ? { children: null, settings: {} }
      : { next: () => null, settings: {} };
  const widget = surfaceRowItem("msg_1", {
    kind: "harness_widget",
    path: "widgets/a.html",
    title: null,
  });
  let rows = 0;
  for (const scene of SCENES) {
    const source = createFakeAgentTabSource({ scene });
    const state = await source.acp(SESSION_MAIN);
    assert.ok(state.ok);
    const entries = flat(layoutOf(state.value).entries);
    for (const session of sessions) {
      assert.notEqual(session, null);
      const check = (
        what: string,
        slot: Parameters<typeof checkProps>[0],
        props: unknown,
      ) => {
        rows += 1;
        assert.equal(
          checkProps(slot, { ...(props as object), ...added(slot) }),
          null,
          `${scene} ${what}`,
        );
      };
      for (const entry of entries) {
        if (entry.kind === "message") {
          const props = messageRowProps(entry.item, session);
          check(entry.id, "conversation.message", props);
          check(entry.id, "conversation.message_body", props);
          for (const part of entry.parts) {
            const item = surfaceRowItem(entry.id, part);
            if (item !== null) {
              check(entry.id, "conversation.surface_row", { item, session });
            }
          }
        } else if (entry.kind === "tools") {
          for (const call of entry.calls) {
            check(
              call.id,
              "conversation.tool_row",
              toolRowProps(call.item, session),
            );
          }
        } else if ("item" in entry && entry.kind !== "shell") {
          check(
            entry.id,
            "conversation.tool_row",
            toolRowProps(entry.item, session),
          );
        }
      }
      check("widget", "conversation.surface_row", { item: widget, session });
    }
  }
  assert.ok(rows > 40, `checked ${rows} rows`);
});
