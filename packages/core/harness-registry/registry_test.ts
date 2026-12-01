import assert from "node:assert/strict";
import { test } from "node:test";
import type { Contribution } from "../../protocol/plugins/mod.ts";
import type { PluginEntry } from "../../protocol/plugins/routes.ts";
import type { HarnessGuiAdapter } from "../harness-gui/adapter.ts";
import type { FailureRecordInput } from "../plugins/records.ts";
import { createHarnessRegistry } from "./registry.ts";

const SHA = "a".repeat(64);

const terminal = (over: Record<string, unknown> = {}) => ({
  commands: ["mycli"],
  process: {},
  version_probe: null,
  interrupt_keys: [],
  skills: null,
  hook: {
    format: "json",
    path: ".mycli/hooks.json",
    shape: "nested",
    timeout: 10,
  },
  events: { Stop: "TurnEnded" },
  stdout: {},
  session: { id: ["session_id"], name: [], resume: ["--resume", "{id}"] },
  ...over,
});

const harness = (
  id: string,
  over: {
    terminal?: Record<string, unknown>;
    gui?: unknown;
    runtime?: boolean;
  } = {},
) =>
  ({
    kind: "harness",
    id,
    label: `Label ${id}`,
    terminal: terminal(over.terminal),
    gui: over.gui ?? null,
    runtime: over.runtime ?? false,
  }) as unknown as Contribution;

const plugin = (
  id: string,
  state: PluginEntry["state"],
  contributes: Contribution[],
) =>
  ({
    id,
    owner: { kind: "machine" },
    state,
    sha256: SHA,
    contributes,
  }) as unknown as PluginEntry;

const gui = { acp: { command: ["mycli", "acp"], dialect: false } };

test("켜진 plugin의 harness만 plugin.<plugin>.<id>로 서고, home 밖 자리를 쓰는 harness는 서지 않고 실패가 남는다", () => {
  const failures: FailureRecordInput[] = [];
  const entries = [
    plugin("mine", "on", [
      harness("good", { gui, runtime: true }),
      harness("nogui", { runtime: true }),
      harness("abs", {
        terminal: {
          hook: { format: "json", path: "/etc/hooks.json", shape: "nested" },
        },
      }),
      harness("dotdot", {
        terminal: {
          skills: { user: "../skills", project: null, account_home: null },
        },
      }),
      harness("projabs", {
        terminal: {
          skills: {
            user: ".x/skills",
            project: "/x/skills",
            account_home: null,
          },
        },
      }),
      harness("toml", {
        terminal: {
          hook: { format: "toml_block", path: ".x/c.toml", timeout: 10 },
        },
      }),
      harness("out", { terminal: { stdout: { Stop: "{}" } } }),
    ]),
    plugin("untrusted", "untrusted", [harness("a")]),
    plugin("changed", "changed", [harness("a")]),
    plugin("off", "off", [harness("a")]),
    plugin("broken", "invalid", [harness("a")]),
  ];
  const registry = createHarnessRegistry({
    builtinGui: {},
    plugins: () => ({
      list: () => entries,
      source: () => ({
        dir: "/plugins/mine",
        ui: null,
        backend: null,
        issues: [],
      }),
      subscribe: () => () => undefined,
    }),
    failures: () => ({
      record: (input: FailureRecordInput) => {
        failures.push(input);
        return Promise.resolve({} as never);
      },
    }),
    readFile: () => new Uint8Array(),
  });

  const ids = registry.list().map((one) => one.id);
  assert.ok(ids.includes("claude"));
  assert.deepEqual(
    ids.filter((id) => id.startsWith("plugin.")),
    ["plugin.mine.good", "plugin.mine.nogui", "plugin.mine.out"],
  );
  for (const refused of [
    "plugin.untrusted.a",
    "plugin.changed.a",
    "plugin.off.a",
    "plugin.broken.a",
  ]) {
    assert.equal(registry.entry(refused), null);
  }
  // 실패 한 줄씩: 두 번 읽어도 늘지 않는다.
  registry.list();
  assert.deepEqual(
    failures.map((one) => [one.contribution, one.code, one.place]).sort(),
    [
      ["abs", "declaration_invalid", "harness:abs"],
      ["dotdot", "declaration_invalid", "harness:dotdot"],
      ["out", "declaration_invalid", "harness:out"],
      ["projabs", "declaration_invalid", "harness:projabs"],
      ["toml", "declaration_invalid", "harness:toml"],
    ],
  );
  // stdout은 쓰지 않는다.
  assert.deepEqual(registry.entry("plugin.mine.out")?.terminal.stdout, {});

  // runtime은 gui가 붙은 harness만 가진다.
  assert.equal(registry.byRuntime("plugin.mine.good"), null);
  const adapter = {
    handoff: "restart",
    catalogScope: "global",
  } as unknown as HarnessGuiAdapter;
  registry.attachGui("plugin.mine.good", adapter);
  registry.attachGui("plugin.mine.nogui", adapter);
  assert.equal(registry.byRuntime("plugin.mine.good")?.gui, adapter);
  assert.equal(registry.entry("plugin.mine.nogui")?.runtime, null);
  registry.attachGui("plugin.mine.good", null);
  assert.equal(registry.byRuntime("plugin.mine.good"), null);

  // 내장 runtime 이름.
  assert.equal(registry.byRuntime("claude-code")?.id, "claude");
});
