import assert from "node:assert/strict";
import { test } from "node:test";

import { z } from "zod";

import type {
  FailureInput,
  SlotName,
  SlotRegistration,
} from "../../../protocol/plugins/mod.ts";
import { checkProps, runPluginFunction } from "./call.ts";
import type { PluginRender } from "./converters.ts";
import { createSlotRegistry } from "./registry.ts";

const SHA = "a".repeat(64);

function setup() {
  const reports: FailureInput[] = [];
  const registry = createSlotRegistry({ report: (f) => reports.push(f) });
  return { registry, reports };
}

function builtin(
  slot: SlotName,
  name: string,
  extra: Partial<SlotRegistration> = {},
): SlotRegistration {
  return {
    slot,
    owner: { kind: "builtin" },
    contribution: `builtin:${name}`,
    priority: 0,
    render: name,
    ...extra,
  };
}

function plugin(
  slot: SlotName,
  id: string,
  extra: Partial<SlotRegistration> = {},
  value: unknown = id,
): SlotRegistration {
  const render: PluginRender = {
    plugin: id,
    name: id,
    sha256: SHA,
    contribution: {} as PluginRender["contribution"],
    value,
  };
  return {
    slot,
    owner: { kind: "plugin", plugin: id, sha256: SHA },
    contribution: "c",
    priority: 100,
    render,
    ...extra,
  };
}

const names = (list: SlotRegistration[]) =>
  list.map((r) =>
    r.owner.kind === "plugin" ? r.owner.plugin : r.contribution,
  );

test("넘어진 plugin 등록은 resolve에서 빠지고 다음 등록이 서며, 다시 실으면 다시 선다", () => {
  const { registry, reports } = setup();
  registry.register(builtin("conversation.tool_row", "row", { key: "bash" }));
  const mine = plugin("conversation.tool_row", "mine", { key: "bash" });
  const chain = (props: unknown) =>
    registry.resolve("conversation.message", { props });
  registry.register(builtin("conversation.message", "text"));
  registry.replacePlugin("mine", [
    mine,
    plugin("conversation.message", "mine", { when: { role: ["agent"] } }),
  ]);

  assert.deepEqual(
    names(registry.resolve("conversation.tool_row", { key: "bash" })),
    ["mine", "builtin:row"],
  );
  assert.deepEqual(names(chain({ item: { actor: "agent" } })), [
    "mine",
    "builtin:text",
  ]);
  assert.deepEqual(names(chain({ item: { actor: "user" } })), ["builtin:text"]);
  assert.deepEqual(names(chain({ item: { actor: "received" } })), [
    "builtin:text",
  ]);

  registry.fail(mine, { code: "render_threw", message: "boom" });
  assert.deepEqual(
    names(registry.resolve("conversation.tool_row", { key: "bash" })),
    ["builtin:row"],
  );
  assert.equal(reports[0]?.kind, "plugin");
  assert.equal(reports[0]?.code, "render_threw");
  assert.equal(registry.states("mine")[0]?.state, "fallback");

  // 같은 plugin을 다시 실으면 넘어진 표시가 지워진다. 다른 plugin의 것은 그대로다.
  registry.replacePlugin("mine", [
    plugin("conversation.tool_row", "mine", { key: "bash" }),
  ]);
  assert.deepEqual(
    names(registry.resolve("conversation.tool_row", { key: "bash" })),
    ["mine", "builtin:row"],
  );
  assert.deepEqual(names(chain({ item: { actor: "agent" } })), [
    "builtin:text",
  ]);

  // 내장이 던지면 host로 올리되 등록은 빼지 않는다.
  const row = registry.resolve("conversation.tool_row", { key: "bash" })[1];
  assert.ok(row);
  registry.fail(row, { code: "render_threw", message: "boom" });
  assert.equal(reports.at(-1)?.kind, "host");
  assert.equal(
    registry.resolve("conversation.tool_row", { key: "bash" }).length,
    2,
  );
});

test("더하는 자리에서 plugin은 priority를 높여도 내장 뒤에 서고 내장의 key는 받지 않는다", () => {
  const { registry, reports } = setup();
  registry.register(builtin("shell.sidebar_panel", "git"));
  registry.replacePlugin("mine", [
    plugin("shell.sidebar_panel", "mine", { priority: 1000 }),
  ]);
  assert.deepEqual(names(registry.resolve("shell.sidebar_panel")), [
    "builtin:git",
    "mine",
  ]);

  registry.register(builtin("shell.tab_kind", "terminal", { key: "terminal" }));
  registry.replacePlugin("mine", [
    plugin("shell.tab_kind", "mine", { key: "terminal" }),
  ]);
  assert.deepEqual(
    names(registry.resolve("shell.tab_kind", { key: "terminal" })),
    ["builtin:terminal"],
  );
  assert.equal(reports.at(-1)?.kind, "contract");
  assert.equal(reports.at(-1)?.code, "declaration_invalid");

  // 사람이 고르는 slot은 같은 key에 여럿이 선다.
  registry.register(builtin("shell.file_viewer", "text", { key: "md" }));
  registry.replacePlugin("mine", [
    plugin("shell.file_viewer", "mine", { key: "md" }),
  ]);
  assert.equal(registry.resolve("shell.file_viewer", { key: "md" }).length, 2);
});

test("lophn이 준 값이 틀리면 plugin을 부르지 않고, 결과가 틀리거나 던지면 갈래대로 남는다", () => {
  const { registry, reports } = setup();
  let called = 0;
  const mine = plugin(
    "shell.sidebar_view",
    "mine",
    {},
    (input: { workspaces: unknown[] }) => {
      called += 1;
      if (input.workspaces.length === 1) throw new Error("boom");
      return input.workspaces.length === 2 ? { nope: 1 } : { sections: [] };
    },
  );
  registry.replacePlugin("mine", [mine]);
  const run = (workspaces: unknown[]) =>
    runPluginFunction({
      registry,
      registration: mine,
      input: { workspaces },
      inputSchema: z.object({ workspaces: z.array(z.unknown()) }),
      resultSchema: z.strictObject({ sections: z.array(z.unknown()) }),
    });

  assert.equal(run([1]).ok, false);
  assert.equal(reports.at(-1)?.code, "handler_threw");
  assert.equal(reports.at(-1)?.kind, "plugin");

  registry.replacePlugin("mine", [mine]);
  assert.equal(run([1, 2]).ok, false);
  assert.equal(reports.at(-1)?.code, "result_invalid");
  assert.equal(reports.at(-1)?.kind, "contract");

  registry.replacePlugin("mine", [mine]);
  const before = called;
  const bad = runPluginFunction({
    registry,
    registration: mine,
    input: { workspaces: "x" },
    inputSchema: z.object({ workspaces: z.array(z.unknown()) }),
  });
  assert.equal(bad.ok, false);
  assert.equal(called, before);
  assert.equal(reports.at(-1)?.code, "props_invalid");
  assert.equal(reports.at(-1)?.kind, "host");

  // slot의 받는 값 schema로도 같은 갈래다.
  assert.equal(
    checkProps("shell.sidebar_view", { workspaces: 1 })?.code,
    "props_invalid",
  );
  assert.equal(checkProps("shell.sidebar_view", { workspaces: [] }), null);
});

test("shell.tray allows launchers.app without a run callback", () => {
  const noop = () => {};
  const valid = checkProps("shell.tray", {
    workspace: { kind: "project", id: "prj_1", machine: "local" },
    settings: { terminal: true, app: true, "pinned-apps": "" },
    launchers: {
      terminal: { label: "Terminal", run: noop, items: [] },
      app: {
        label: "App panel",
        items: [
          { id: "app_1", label: "Orders", leading: null, onSelect: noop },
        ],
      },
      search: { label: "Search", run: noop },
    },
    Button: noop,
  });
  assert.equal(valid, null);
});
