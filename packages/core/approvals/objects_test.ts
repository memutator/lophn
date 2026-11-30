import assert from "node:assert/strict";
import { test } from "node:test";
import type { SettingsReader } from "../../protocol/config/mod.ts";
import { createSettingsReader } from "../config/reader.ts";
import { APPROVALS_OBJECTS } from "./objects.ts";

const APP = "app_01hzzzzzzzzzzzzzzzzzzzzzza";
const OTHER_APP = "app_01hzzzzzzzzzzzzzzzzzzzzzzb";
const PROJECT = "prj_01hzzzzzzzzzzzzzzzzzzzzzza";

const rule = (id: string, category: string, pattern: string) => ({
  id,
  category,
  pattern,
  action: "allow",
});

function readerOf(chosen: Record<string, unknown>): SettingsReader {
  return createSettingsReader({ chosen: () => chosen });
}

const reference = (name: string) =>
  APPROVALS_OBJECTS.settings!.find((one) => one.name === name)!;

// 앱을 지우면 그 앱의 규칙만 가야 한다. 다른 앱 규칙이나 같은 글자로 시작하는 shell 규칙까지 지우면 사람이 쌓은 허락·거절이 사라진다.
test("앱을 지우면 그 앱 id로 시작하는 app_tool 규칙만 전역과 모든 project에서 빠지고 다른 규칙은 순서와 함께 남으며, workflow를 지우면 그 workflow의 mode만 빠진다", () => {
  const settings = readerOf({
    "approvals.permission_rules": {
      global: [
        rule("a", "app_tool", `${APP}/*`),
        rule("b", "app_tool", `${OTHER_APP}/send`),
        rule("c", "shell", `${APP}/run`),
        rule("d", "app_tool", `${APP}/read`),
      ],
      projects: {
        [PROJECT]: [
          rule("e", "app_tool", `${APP}/send`),
          rule("f", "app_tool", `${OTHER_APP}/*`),
        ],
      },
    },
    "approvals.workflow_modes": {
      wfl_one: { planner: "full" },
      wfl_two: { planner: "read_only" },
    },
  });

  const [write] = reference("approvals.permission_rules.app_tool").remove(
    settings,
    APP,
  );
  const value = write!.value as {
    global: { id: string }[];
    projects: Record<string, { id: string }[]>;
  };
  assert.deepEqual(
    value.global.map((one) => one.id),
    ["b", "c"],
  );
  assert.deepEqual(
    value.projects[PROJECT]!.map((one) => one.id),
    ["f"],
  );
  assert.deepEqual(
    reference("approvals.permission_rules.app_tool").remove(
      settings,
      "app_none",
    ),
    [],
  );

  const [modes] = reference("approvals.workflow_modes").remove(
    settings,
    "wfl_one",
  );
  assert.deepEqual(modes!.value, { wfl_two: { planner: "read_only" } });
});
