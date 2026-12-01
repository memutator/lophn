import assert from "node:assert/strict";
import { test } from "node:test";
import {
  checkDeclaration,
  contractCompatible,
  PLUGIN_CONTRACT_VERSION,
} from "./declaration.ts";

const panel = {
  kind: "sidebar_panel",
  id: "p",
  title: "P",
  workspaces: ["project"],
};
const machine = (extra: object, contributes: object[]) => ({
  id: "demo",
  name: "Demo",
  contract: PLUGIN_CONTRACT_VERSION,
  contributes,
  ...extra,
});

const harness = (gui: object) => ({
  kind: "harness",
  id: "h",
  label: "H",
  terminal: {
    commands: ["h"],
    process: {},
    version_probe: null,
    interrupt_keys: ["escape"],
    skills: null,
    hook: null,
    events: {},
    stdout: {},
    session: { id: ["session_id"], name: [], resume: null },
  },
  gui,
  runtime: false,
});

test("checkDeclaration checks the dependencies and slot shape of machine contributions", () => {
  const cases: [string, unknown, boolean][] = [
    [
      "hook without backend",
      machine({ ui: "ui.tsx" }, [
        { kind: "hook", id: "h", point: "tool.before" },
      ]),
      false,
    ],
    [
      "subscription without backend",
      machine({}, [{ kind: "subscription", id: "s", event: "TurnEnded" }]),
      false,
    ],
    [
      "attachment_source without backend",
      machine({}, [{ kind: "attachment_source", id: "a", title: "Issues" }]),
      false,
    ],
    [
      "harness adapter without backend",
      machine({}, [harness({ adapter: true })]),
      false,
    ],
    [
      "harness acp dialect without backend",
      machine({}, [harness({ acp: { command: ["x"], dialect: true } })]),
      false,
    ],
    [
      "harness plain acp without backend",
      machine({}, [harness({ acp: { command: ["x"], dialect: false } })]),
      true,
    ],
    [
      "component without ui",
      machine({}, [
        {
          kind: "component",
          id: "c",
          slot: "conversation.message",
          export: "A",
        },
      ]),
      false,
    ],
    [
      "panel body without ui",
      machine({}, [{ ...panel, body: { component: "A" } }]),
      false,
    ],
    [
      "key outside a keyed slot",
      machine({ ui: "ui.tsx" }, [
        {
          kind: "component",
          id: "c",
          slot: "conversation.message",
          export: "A",
          key: "x",
        },
      ]),
      false,
    ],
    [
      "command key that is not a chord",
      machine({ ui: "ui.tsx" }, [
        {
          kind: "command",
          id: "c",
          title: "C",
          run: { ui: "A" },
          key: { other: "ctrl+alt+h" },
        },
      ]),
      false,
    ],
    [
      "ui path outside the folder",
      machine({ ui: "../ui.tsx" }, [{ ...panel, body: { component: "A" } }]),
      false,
    ],
    [
      "a good machine plugin",
      machine({ ui: "ui.tsx", backend: "backend.ts" }, [
        { ...panel, body: { component: "A" } },
        {
          kind: "component",
          id: "c",
          slot: "conversation.tool_row",
          export: "A",
          key: "shell.run",
        },
        { kind: "hook", id: "h", point: "tool.before" },
        {
          kind: "attachment_source",
          id: "issues",
          title: "Issues",
          icon: "list",
          hint: "Search issue key",
        },
      ]),
      true,
    ],
  ];
  for (const [name, decl, ok] of cases) {
    assert.equal(checkDeclaration(decl).length === 0, ok, name);
  }
});

test("contractCompatible accepts 3.x and current MAJOR up to current version", () => {
  assert.equal(contractCompatible("3.0.0", "4.5.0"), true);
  assert.equal(contractCompatible("3.1.0", "4.5.0"), true);
  assert.equal(contractCompatible("4.0.0", "4.5.0"), true);
  assert.equal(contractCompatible("4.5.0", "4.5.0"), true);
  assert.equal(contractCompatible("4.6.0", "4.5.0"), false);
  assert.equal(contractCompatible("4.5.1", "4.5.0"), false);
  assert.equal(contractCompatible("5.0.0", "4.5.0"), false);
  assert.equal(contractCompatible("2.9.0", "4.5.0"), false);
  assert.equal(contractCompatible("0.9.0", "4.5.0"), false);
  assert.equal(contractCompatible("one", "4.5.0"), false);
});
