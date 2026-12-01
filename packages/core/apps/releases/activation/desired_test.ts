import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";

import {
  createIdSource,
  manualClock,
  seededRandom,
  sha256Hex,
} from "../../../../base/mod.ts";
import { createOwnedTables } from "../../../../protocol/objects/owned.ts";
import { createSql } from "../../../storage/ledger/sqlite.ts";
import { appsSchemaSteps } from "../../registration/schema.ts";
import { projection } from "../../runtime/model.ts";
import { bundleCopyPath } from "../bundle/seal.ts";
import { releasesSchemaSteps } from "../schema.ts";
import { createActivationDriver } from "./assembly.ts";
import { desiredFromBundle, readBundleCopy } from "./desired.ts";
import { activationSweepQuery, activationSweepRead } from "./sweep.ts";

// 구독 handler가 선언한 handler 이름에서 빠지면 앱이 등록한 handler가 "선언하지 않음"으로 거절되어 release가 뜨지 않았다.
test("bundle의 필수 handler와 등록해도 되는 구독 handler(on.<source>.<event>)를 나눠 낸다", () => {
  const desired = desiredFromBundle(
    {
      root: "/r",
      manifest: {} as never,
      entry: "/r/main.ts",
      operations: [{ name: "page", title: "Page", effect: "read" }],
      commands: [],
      subscriptions: [{ source: "masup", event: "usage.limit" }],
      phoneCapabilities: [],
      dataSchema: 0,
      runsOnComputer: true,
    },
    {
      app: "app_1",
      release: "rel_1",
      bundleHash: "b".repeat(64),
      runEnabled: true,
      archived: false,
      dataSchema: 0,
      dataPath: "/d",
    },
  );
  assert.deepStrictEqual(desired.tools, ["page"]);
  assert.deepStrictEqual(desired.subscribed, ["on.masup.usage.limit"]);
});

test("a sealed legacy declaration yields no child start intent", async () => {
  const root = await mkdtemp(join(tmpdir(), "lophn-outdated-release-"));
  try {
    const app = "app_00000000000000000000000000";
    const release = "rel_00000000000000000000000000";
    const declaration = {
      name: "Old app",
      description: "An old release.",
      screens: [
        {
          key: "main",
          label: "Main",
          path: "/screens/main/index.html",
          places: ["tab"],
        },
      ],
      operations: [],
      commands: [],
      permissions: [],
      app_connections: [],
      sdk_dependencies: [{ name: "@lophn/declaration", version: "6.3.0" }],
    };
    const declarationText = JSON.stringify(declaration);
    const declarationHash = await sha256Hex(declarationText);
    const manifest = JSON.stringify({
      entrypoint: "main.ts",
      files: [{ path: "declaration.json", hash: declarationHash }],
    });
    const bundleHash = await sha256Hex(manifest);
    const copy = bundleCopyPath(root, app, bundleHash);
    assert.ok(copy.ok);
    await mkdir(copy.value, { recursive: true });
    await writeFile(join(copy.value, "manifest.json"), manifest);
    await writeFile(join(copy.value, "declaration.json"), declarationText);

    const ledgerPath = join(root, "lophn.db");
    const ledger = new DatabaseSync(ledgerPath);
    try {
      ledger.exec(appsSchemaSteps[0].sql);
      ledger.exec(releasesSchemaSteps[0].sql);
      ledger
        .prepare(
          "INSERT INTO apps (id, slug, name, description, active_release, run_enabled, revision, status) VALUES (?, 'old-app', 'Old app', 'An old release.', ?, 1, '1', 'active')",
        )
        .run(app, release);
      ledger
        .prepare(
          `INSERT INTO releases (id, app, number, code_commit, bundle_hash, declaration_hash, data_schema,
           data_changes, created_by, created_at, status, activated_at, declaration, facts)
         VALUES (?, ?, 1, ?, ?, ?, 0, '[]', 'person', 'at', 'active', 'at', ?, '{}')`,
        )
        .run(
          release,
          app,
          "0".repeat(40),
          bundleHash,
          declarationHash,
          declarationText,
        );
    } finally {
      ledger.close();
    }

    const clock = manualClock(0);
    const unused = () =>
      assert.fail("outdated release must not request activation");
    const driver = createActivationDriver({
      owned: createOwnedTables().table,
      clock,
      ids: createIdSource({ clock, random: seededRandom(1) }),
      ledgerPath,
      dataRoot: root,
      bound: () => true,
      client: {} as never,
      facts: {} as never,
      readers: {
        async read(route, ctx) {
          assert.equal(route, activationSweepRead);
          const db = new DatabaseSync(ledgerPath, { readOnly: true });
          try {
            return activationSweepQuery.handle(
              { sql: createSql(db, () => true), as_of_seq: "0", port: unused },
              ctx,
              {},
            );
          } finally {
            db.close();
          }
        },
      },
      command: unused,
      machine: () => ({ actor: "machine" }) as never,
      prepareBlob: unused,
      reconcile: unused,
    });
    const read = await readBundleCopy(root, app, bundleHash);
    assert.ok(!read.ok);
    assert.equal(read.error.code, "unavailable");
    assert.match(
      read.error.message,
      /^bundle declaration is invalid: .*declaration-7\.0\.0\.md/,
    );
    assert.deepEqual(
      await driver.desiredFor(app, release, {
        runEnabled: true,
        archived: false,
      }),
      read,
    );
    await driver.sweep();

    const current = {
      active_release: release,
      status: "active",
      run_enabled: true,
    } as const;
    const observation = {
      app,
      release,
      mode: "live",
      process_nonce: "old",
      endpoint: null,
      ready: true,
      accepting: true,
    } as const;
    assert.equal(
      projection(current, observation, true).reason?.code,
      "release_outdated",
    );
    assert.equal(
      projection({ ...current, run_enabled: false }, null, true).state,
      "stopped",
    );
    assert.equal(
      projection({ ...current, status: "archived" }, null, true).state,
      "stopped",
    );
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});
