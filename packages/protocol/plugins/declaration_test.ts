import assert from "node:assert/strict";
import { test } from "node:test";
import {
  checkDeclaration,
  contractCompatible,
  PLUGIN_CONTRACT_VERSION,
} from "./declaration.ts";

// 앱이 가진 plugin에 shell 창에서 도는 code와 hook이 실리지 않는 선이 plugin 경계다. 앱의 선언은 사람이 안 읽고 기계에 올라간다.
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
    skill_dir: null,
    hook: null,
    events: {},
    stdout: {},
    session: { id: ["session_id"], name: [], resume: null },
  },
  gui,
  runtime: false,
});

test("checkDeclaration refuses code and hooks in an app plugin and contributions missing their backend or ui", () => {
  const cases: [string, "machine" | "app", unknown, boolean][] = [
    [
      "app component",
      "app",
      {
        contributes: [
          {
            kind: "component",
            id: "c",
            slot: "conversation.message",
            export: "A",
          },
        ],
      },
      false,
    ],
    [
      "app hook",
      "app",
      { contributes: [{ kind: "hook", id: "h", point: "tool.before" }] },
      false,
    ],
    [
      "app setting",
      "app",
      {
        contributes: [
          { kind: "setting", id: "s", title: "S", type: "text", default: "" },
        ],
      },
      false,
    ],
    [
      "app tab_kind",
      "app",
      {
        contributes: [
          { kind: "tab_kind", id: "t", title: "T", body: { component: "A" } },
        ],
      },
      false,
    ],
    [
      "app panel with a component body",
      "app",
      { contributes: [{ ...panel, body: { component: "A" } }] },
      false,
    ],
    [
      "app panel with an app screen",
      "app",
      { contributes: [{ ...panel, body: { app_screen: {} } }] },
      true,
    ],
    [
      "hook without backend",
      "machine",
      machine({ ui: "ui.tsx" }, [
        { kind: "hook", id: "h", point: "tool.before" },
      ]),
      false,
    ],
    [
      "subscription without backend",
      "machine",
      machine({}, [{ kind: "subscription", id: "s", event: "TurnEnded" }]),
      false,
    ],
    [
      "harness adapter without backend",
      "machine",
      machine({}, [harness({ adapter: true })]),
      false,
    ],
    [
      "harness acp dialect without backend",
      "machine",
      machine({}, [harness({ acp: { command: ["x"], dialect: true } })]),
      false,
    ],
    [
      "harness plain acp without backend",
      "machine",
      machine({}, [harness({ acp: { command: ["x"], dialect: false } })]),
      true,
    ],
    [
      "component without ui",
      "machine",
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
      "machine",
      machine({}, [{ ...panel, body: { component: "A" } }]),
      false,
    ],
    [
      "key outside a keyed slot",
      "machine",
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
      "machine",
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
      "machine",
      machine({ ui: "../ui.tsx" }, [{ ...panel, body: { component: "A" } }]),
      false,
    ],
    [
      "a good machine plugin",
      "machine",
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
      ]),
      true,
    ],
  ];
  for (const [name, owner, decl, ok] of cases) {
    assert.equal(checkDeclaration(decl, owner).length === 0, ok, name);
  }
});

test("contractCompatible takes the same MAJOR and not a newer version", () => {
  assert.equal(contractCompatible("1.0.0", "1.2.0"), true);
  assert.equal(contractCompatible("1.2.0", "1.2.0"), true);
  assert.equal(contractCompatible("1.3.0", "1.2.0"), false);
  assert.equal(contractCompatible("2.0.0", "1.2.0"), false);
  assert.equal(contractCompatible("0.9.0", "1.2.0"), false);
  assert.equal(contractCompatible("one", "1.2.0"), false);
});
