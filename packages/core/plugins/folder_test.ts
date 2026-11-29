import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import { PLUGIN_CONTRACT_VERSION } from "../../protocol/plugins/mod.ts";
import { discoverPlugin, hashPluginFolder } from "./folder.ts";
import { nodePluginFs } from "./fs.ts";

const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0)) {
    await rm(root, { recursive: true, force: true });
  }
});

async function plugin() {
  const root = await mkdtemp(join(tmpdir(), "plugin-folder-"));
  roots.push(root);
  const dir = join(root, "plugins", "demo");
  await mkdir(join(dir, "src"), { recursive: true });
  await writeFile(
    join(dir, "plugin.json"),
    JSON.stringify({
      id: "demo",
      name: "Demo",
      contract: PLUGIN_CONTRACT_VERSION,
      contributes: [
        { kind: "setting", id: "s", title: "S", type: "text", default: "" },
      ],
    }),
  );
  await writeFile(join(dir, "src", "main.js"), "export {};");
  return { root, dir };
}

test("a symlink out of the plugin folder makes the plugin invalid", async () => {
  const { root, dir } = await plugin();
  assert.equal(
    (await discoverPlugin(root, "demo", nodePluginFs))?.problem,
    null,
  );
  await writeFile(join(root, "outside.txt"), "secret");
  await symlink(join(root, "outside.txt"), join(dir, "src", "link.txt"));

  const found = await discoverPlugin(root, "demo", nodePluginFs);
  assert.equal(found?.problem, "declaration_invalid");
  assert.equal(found?.sha256, null);
  assert.equal(found?.declaration, null);
});

test("the folder hash ignores dot paths and changes with any other file", async () => {
  const { dir } = await plugin();
  const hash = async () => (await hashPluginFolder(dir, nodePluginFs)).sha256;
  const before = await hash();
  assert.match(before ?? "", /^[0-9a-f]{64}$/);

  await mkdir(join(dir, ".git"), { recursive: true });
  await writeFile(join(dir, ".git", "HEAD"), "ref");
  await writeFile(join(dir, "src", ".cache"), "a");
  assert.equal(await hash(), before);
  await writeFile(join(dir, "src", ".cache"), "b");
  assert.equal(await hash(), before);

  await writeFile(join(dir, "src", "main.js"), "export const changed = 1;");
  const after = await hash();
  assert.notEqual(after, before);
  await writeFile(join(dir, "src", "other.js"), "");
  assert.notEqual(await hash(), after);
});
