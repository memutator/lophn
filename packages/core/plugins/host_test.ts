import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { manualClock } from "../../base/mod.ts";
import { PLUGIN_CONTRACT_VERSION } from "../../protocol/plugins/mod.ts";
import { nodePluginFs } from "./fs.ts";
import { appEntryOf, createPluginHost } from "./host.ts";

test("app entries keep only distinct screen, command and value contributions that pass validation", () => {
  const source = {
    app: "app_01h455vb4pex5v6nkc6gd5fd01",
    release: "rel_01h455vb4pex5v6nkc6gd5fd01",
    name: "Orders",
    description: "Orders for this workspace",
  };
  const at = "2026-11-29T09:00:00.000Z";
  const good = { kind: "tray", id: "orders", title: "Orders", app_screen: {} };
  const cases = [
    {
      contributes: [
        {
          kind: "tab_kind",
          id: "tab",
          title: "Tab",
          body: { component: "Tab" },
        },
      ],
      kept: [],
    },
    {
      contributes: [{ kind: "hook", id: "hook", point: "tool.before" }],
      kept: [],
    },
    {
      contributes: [
        {
          kind: "sidebar_panel",
          id: "panel",
          title: "Panel",
          workspaces: ["project"],
          body: { component: "Panel" },
        },
      ],
      kept: [],
    },
    { contributes: [good, { ...good, title: "Duplicate" }], kept: [good] },
    { contributes: [good, { ...good, id: "INVALID ID" }], kept: [good] },
  ];
  for (const { contributes, kept } of cases) {
    const entry = appEntryOf({ ...source, contributes }, at);
    assert.deepEqual(entry.contributes, kept);
    assert.equal(entry.state, kept.length === 0 ? "invalid" : "on");
    assert.equal(entry.problem?.kind, "contract");
    assert.equal(entry.problem?.code, "declaration_invalid");
  }
  assert.equal(
    appEntryOf({ ...source, contributes: [good] }, at).problem,
    null,
  );
  const sidebar = {
    kind: "sidebar_panel",
    id: good.id,
    title: good.title,
    workspaces: ["project", "home", "app"],
    body: { app_screen: {} },
  };
  const sharedId = appEntryOf({ ...source, contributes: [sidebar, good] }, at);
  assert.deepEqual(sharedId.contributes, [
    {
      kind: "sidebar_panel",
      id: good.id,
      title: good.title,
      workspaces: ["project", "home", "app"],
      body: { app_screen: {} },
    },
    good,
  ]);
  assert.equal(sharedId.problem, null);
});

test("the bundled Quick launch plugin cannot be replaced by a data-root plugin with the same id", async () => {
  const dataRoot = await mkdtemp(join(tmpdir(), "lophn-bundled-plugin-"));
  const id = "lophn-quick-launch";
  const bundledDir = fileURLToPath(new URL(`./bundled/${id}`, import.meta.url));
  const userDir = join(dataRoot, "plugins", id);
  try {
    await mkdir(userDir, { recursive: true });
    await writeFile(
      join(userDir, "plugin.json"),
      JSON.stringify({
        id,
        name: "User plugin",
        contract: PLUGIN_CONTRACT_VERSION,
        ui: "user.mjs",
        contributes: [
          {
            kind: "tray",
            id: "mine",
            title: "Mine",
            position: "right",
            body: { component: "Mine" },
          },
        ],
      }),
    );
    await writeFile(join(userDir, "user.mjs"), "export function Mine() {}");
    let off: string[] = [];
    const host = createPluginHost({
      dataRoot,
      fs: nodePluginFs,
      bundled: new Map([[id, bundledDir]]),
      clock: manualClock(0),
      apps: async () => [],
      trust: () => [],
      off: () => off,
      storedSettings: async () => ({}),
      failures: {
        record: async () => assert.fail("valid bundled plugin"),
        latest: () => null,
      },
      publish: () => {},
    });
    await host.rescan();
    assert.equal(host.source(id)?.dir, bundledDir);
    assert.equal(host.source(id)?.bundled, true);
    assert.equal(host.entry(id)?.state, "on");
    assert.equal(host.entry(id)?.trusted_sha256, null);
    assert.equal(
      host.entry(id)?.contributes.find((item) => item.kind === "tray")
        ?.position,
      "left",
    );

    off = [id];
    await host.rescan(id);
    assert.equal(host.entry(id)?.state, "off");
    assert.equal(host.entry(id)?.ui, null);

    off = [];
    await host.rescan(id);
    assert.equal(host.source(id)?.dir, bundledDir);
    assert.equal(host.entry(id)?.state, "on");
    assert.ok(host.entry(id)?.ui?.url);
  } finally {
    await rm(dataRoot, { recursive: true, force: true });
  }
});

test("stale contract_version failure from an older lophn is not shown once the plugin is valid", async () => {
  const dataRoot = await mkdtemp(join(tmpdir(), "lophn-stale-contract-"));
  const id = "demo-3x";
  const dir = join(dataRoot, "plugins", id);
  try {
    await mkdir(dir, { recursive: true });
    await writeFile(
      join(dir, "plugin.json"),
      JSON.stringify({
        id,
        name: "Demo 3.x",
        contract: "3.0.0",
        ui: "ui.mjs",
        contributes: [
          {
            kind: "component",
            id: "card",
            slot: "conversation.dock_card",
            export: "Card",
          },
        ],
      }),
    );
    await writeFile(join(dir, "ui.mjs"), "export function Card() {}");
    const host = createPluginHost({
      dataRoot,
      fs: nodePluginFs,
      clock: manualClock(0),
      apps: async () => [],
      trust: () => [],
      off: () => [id],
      storedSettings: async () => ({}),
      failures: {
        record: async () => assert.fail("valid 3.x plugin should not fail"),
        latest: (_plugin, sha256) => ({
          at: "2026-12-01T12:45:20.400Z",
          kind: "host",
          plugin: id,
          app: null,
          contribution: null,
          place: "declaration",
          code: "contract_version",
          message:
            "contract: contract 3.0.0 does not fit this lophn (contract 4.5.0)",
          trace: null,
          plugin_sha256: sha256,
          lophn_version: "0.23.243",
          contract_version: "3.0.0",
          contract_changed: true,
          window: null,
        }),
      },
      publish: () => {},
    });
    await host.rescan();
    const entry = host.entry(id);
    assert.equal(entry?.state, "off");
    assert.equal(entry?.problem, null);
  } finally {
    await rm(dataRoot, { recursive: true, force: true });
  }
});
