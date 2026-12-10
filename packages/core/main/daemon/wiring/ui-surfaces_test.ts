import assert from "node:assert/strict";
import { test } from "node:test";
import { manualClock, ok } from "../../../../base/mod.ts";
import { createGuiSurfaces, type GuiSurfaceAgents } from "./ui-surfaces.ts";

// CLI가 GUI 탭 대화에 surface를 올릴 수 있는 쪽은 사람과 그 탭에 묶인 팀원 session뿐이다. 다른 agent는 남의 대화를 꾸미지 못한다.

const TAB = "trm_01h455vb4pex5v6nkc6gd5f001";
const MEMBER = "ses_01h455vb4pex5v6nkc6gd5f002";
const OTHER = "ses_01h455vb4pex5v6nkc6gd5f003";
const OTHER_TAB = "trm_01h455vb4pex5v6nkc6gd5f003";

test("guiSurfaces.allowed는 사람과 그 탭의 팀원 session에만 true이고 다른 agent는 false다", () => {
  const agents: GuiSurfaceAgents = {
    coding: {
      snapshot: () => undefined,
      send: () => ok({}),
      readImage: async () => ok({}),
    },
    recordOf: (terminal) => (terminal === TAB ? MEMBER : null),
  };
  const gui = createGuiSurfaces(() => agents, manualClock(0));
  assert.equal(gui.allowed(TAB, { kind: "user" }), true);
  assert.equal(gui.allowed(TAB, { kind: "agent", id: MEMBER }), true);
  assert.equal(gui.allowed(TAB, { kind: "agent", id: OTHER }), false);
  // 팀원이 묶이지 않은 탭이나 다른 탭에는 그 팀원도 못 올린다.
  assert.equal(gui.allowed(OTHER_TAB, { kind: "agent", id: MEMBER }), false);
  assert.equal(
    createGuiSurfaces(() => undefined, manualClock(0)).allowed(TAB, {
      kind: "agent",
      id: MEMBER,
    }),
    false,
  );
});
