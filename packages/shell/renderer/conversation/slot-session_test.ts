import assert from "node:assert/strict";
import { test } from "node:test";

import type { SlotName } from "../../../protocol/plugins/mod.ts";
import { checkProps } from "../plugins/call.ts";
import { slotSessionOf, slotWorkspaceOfKey } from "./slot-session.ts";

const FRAME_SLOTS: readonly SlotName[] = [
  "conversation.header_button",
  "conversation.dock_card",
  "conversation.composer_pill",
  "conversation.status_item",
];

// 이 값이 한 칸이라도 틀리면 틀 slot의 모든 plugin 항목이 말없이 `props_invalid`로 빠진다.
test("대화 화면이 plugin에 주는 session 값은 틀 slot 넷의 받는 값 schema를 지난다", () => {
  const workspaces = [
    "home",
    "prj_01h455vb4pex5v6nkc6gd5f016",
    "app_01h455vb4pex5v6nkc6gd5f016",
    null,
  ];
  for (const harness of [null, "claude"]) {
    for (const key of workspaces) {
      for (const machine of [null, "mch_laptop"]) {
        const session = slotSessionOf({
          session: "ses_01h455vb4pex5v6nkc6gd5f016",
          harness,
          workspace: slotWorkspaceOfKey(key),
          machine,
        });
        assert.notEqual(session, null);
        for (const slot of FRAME_SLOTS) {
          assert.equal(
            checkProps(slot, { session, settings: {} }),
            null,
            `${slot} ${harness} ${key} ${machine}`,
          );
        }
      }
    }
  }
  assert.deepEqual(slotWorkspaceOfKey("home"), { kind: "home", id: "home" });
  assert.equal(
    slotSessionOf({
      session: null,
      harness: null,
      workspace: null,
      machine: null,
    }),
    null,
  );
});
