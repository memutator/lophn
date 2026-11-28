import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type CallPolicy,
  DEFAULT_CALL_POLICY,
  mayReachWorkspace,
} from "./call-policy.ts";
import type { Workspace } from "./workspaces.ts";

// 권한 경계다. private workspace는 다른 workspace와 닿지 않고, workspace 쌍 규칙이 그 위의 예외다.
test("a private workspace reaches no other workspace unless a pair rule opens it", () => {
  const work = { kind: "project", id: "prj_work" } as const;
  const hobby = { kind: "project", id: "prj_hobby" } as const;
  const isolated: CallPolicy = { ...DEFAULT_CALL_POLICY, private: [work] };
  const cases: [
    string,
    CallPolicy,
    Workspace | null,
    Workspace | null,
    boolean,
  ][] = [
    ["no rule", DEFAULT_CALL_POLICY, hobby, work, true],
    ["into private", isolated, hobby, work, false],
    ["out of private", isolated, work, hobby, false],
    ["private to home", isolated, work, null, false],
    ["home to private", isolated, null, work, false],
    ["inside private", isolated, work, work, true],
    ["between public", isolated, hobby, null, true],
    [
      "pair rule opens private",
      {
        ...isolated,
        workspaces: [{ from: work, to: { kind: "home" }, allow: true }],
      },
      work,
      null,
      true,
    ],
    [
      "pair rule refuses inside one workspace",
      {
        ...DEFAULT_CALL_POLICY,
        workspaces: [{ from: work, to: work, allow: false }],
      },
      work,
      work,
      false,
    ],
  ];
  for (const [name, policy, from, to, allowed] of cases) {
    assert.deepStrictEqual(mayReachWorkspace(policy, from, to), allowed, name);
  }
});
