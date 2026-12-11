import assert from "node:assert/strict";
import { chmod, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { after, test } from "node:test";
import { createLocalApp } from "../../../../../tests/support/app/local/fixture.ts";
import { createPhoneApp } from "../../../../../tests/support/app/phone/fixture.ts";
import {
  createIdSource,
  cryptoRandom,
  systemClock,
} from "../../../../base/mod.ts";
import { phoneBackendManifestSchema } from "../../../../protocol/apps/phone-backend.ts";
import { phoneManifestSchema } from "../../../../protocol/apps/phone-screen.ts";
import { LINKS_PATH } from "../bundle/links.ts";
import { prepareFromSource } from "./from-source.ts";

// fixture는 npm 의존이 없다. npm이 registry에 닿지 않게 한다(준비의 npm 자식은 npm_config_*를 받는다).
process.env["npm_config_offline"] = "true";
process.env["npm_config_audit"] = "false";
process.env["npm_config_fund"] = "false";
process.env["npm_config_update_notifier"] = "false";

const ids = createIdSource({ clock: systemClock, random: cryptoRandom });
const roots: string[] = [];
// bundle과 sdk 사본은 읽기 전용이다. 폴더마다 쓰기 권한을 돌려준 뒤 지운다.
async function removeTree(dir: string): Promise<void> {
  await chmod(dir, 0o755);
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) await removeTree(join(dir, entry.name));
  }
}
after(async () => {
  for (const root of roots) {
    await removeTree(root).catch(() => undefined);
    await rm(root, { recursive: true, force: true });
  }
});

async function prepare(create = createPhoneApp) {
  const dataRoot = await mkdtemp(join(tmpdir(), "phone-prepare-"));
  roots.push(dataRoot);
  const { sourceRoot, commit } = await create(dataRoot);
  return await prepareFromSource({
    dataRoot,
    app: ids.newId("app"),
    sourceRoot,
    commit,
  });
}

test("폰 화면 하나만 가진 앱은 준비가 phone.js·manifest·preview를 bundle에 담는다", async () => {
  const prepared = await prepare();
  assert.ok(prepared.ok, JSON.stringify(!prepared.ok && prepared.error));
  const paths = prepared.value.manifest.files.map((file) => file.path);
  for (const name of [
    "phone.js",
    "phone.js.map",
    "phone.json",
    "index.html",
    "preview.js",
    "preview.js.map",
  ]) {
    assert.ok(paths.includes(`screens/home/${name}`), name);
  }
  const manifest = phoneManifestSchema.parse(
    JSON.parse(
      await readFile(
        join(prepared.value.copyPath, "screens/home/phone.json"),
        "utf8",
      ),
    ),
  );
  assert.deepEqual(manifest.kit, {
    "@lophn/ui-native": "0.1.0",
    "@lophn/app-ui-native": "2.0.0",
  });
  // build에만 쓴 kit(devDependencies)은 prune되어 bundle의 node_modules에 없다. 남은 것은 workspace stand-in이다.
  const links = JSON.parse(
    await readFile(join(prepared.value.copyPath, LINKS_PATH), "utf8"),
  ) as { path: string }[];
  assert.deepEqual(links.map((link) => link.path).sort(), [
    "node_modules/react",
    "node_modules/react-dom",
    "node_modules/react-native-web",
  ]);
});

test("runs_on에 phone이 있는 앱은 준비가 폰 backend와 manifest를 bundle의 phone/에 담는다", async () => {
  const prepared = await prepare(createLocalApp);
  assert.ok(prepared.ok, JSON.stringify(!prepared.ok && prepared.error));
  const paths = prepared.value.manifest.files.map((file) => file.path);
  for (const path of [
    "phone/backend.js",
    "phone/backend.json",
    "migrations/0-1.sql",
    "screens/home/phone.js",
  ]) {
    assert.ok(paths.includes(path), path);
  }
  const backend = phoneBackendManifestSchema.parse(
    JSON.parse(
      await readFile(
        join(prepared.value.copyPath, "phone/backend.json"),
        "utf8",
      ),
    ),
  );
  assert.deepEqual(Object.keys(backend.operations).sort(), [
    "add_item",
    "list_items",
    "send_report",
  ]);
  assert.equal(backend.data_schema, 1);
});
