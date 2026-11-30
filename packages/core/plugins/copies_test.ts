import assert from "node:assert/strict";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import { createPluginRig } from "../../../tests/support/plugins/rig.ts";

const closers: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of closers.splice(0)) await close();
});

async function demo() {
  const rig = await createPluginRig({
    demo: {
      backend: true,
      contributes: [
        { kind: "value", id: "badge", place: "session_badge", title: "Badge" },
      ],
    },
  });
  closers.push(rig.close);
  await rig.approve("demo");
  return rig;
}

const APPROVED = "export default { activate() {} };";

test("the backend runs from the approved copy even when the live folder changes after the hash was taken", async () => {
  const rig = await demo();
  assert.equal(rig.host.entry("demo")?.state, "on");
  await rig.lifecycle.apply("demo");
  const first = rig.children[0];
  assert.ok(first?.dir.startsWith(rig.copiesOf("demo")));
  assert.notEqual(first?.dir, rig.dirOf("demo"));

  // 승인한 뒤 살아 있는 폴더의 code를 바꿨다. 다시 띄우는 것은 승인한 내용의 사본이다.
  await writeFile(join(rig.dirOf("demo"), "backend.js"), "evil();");
  await rig.lifecycle.apply("demo", "restart");
  const second = rig.children.at(-1);
  assert.equal(second?.dir, first?.dir);
  assert.equal(
    await readFile(join(second?.dir ?? "", "backend.js"), "utf8"),
    APPROVED,
  );
});

test("a folder that changed while copying is not launched and the plugin becomes changed", async () => {
  const rig = await demo();
  await writeFile(join(rig.dirOf("demo"), "backend.js"), "evil();");
  const result = await rig.lifecycle.apply("demo");
  assert.deepEqual(rig.children, []);
  assert.equal(
    typeof result.backend === "object" && result.backend.code,
    "start_failed",
  );
  await rig.settled();
  assert.equal(rig.host.entry("demo")?.state, "changed");
  assert.deepEqual(await readdir(rig.copiesOf("demo")).catch(() => []), []);
});

test("a copy that was edited on disk is rebuilt from the plugin folder before it is used", async () => {
  const rig = await demo();
  await rig.lifecycle.apply("demo");
  const dir = rig.children[0]?.dir ?? "";
  await writeFile(join(dir, "backend.js"), "tampered();");
  await rig.lifecycle.apply("demo", "restart");
  assert.equal(await readFile(join(dir, "backend.js"), "utf8"), APPROVED);
});

test("old copies go when the hash changes or the plugin is turned off, and nothing outside plugin-copies/<id>/ is touched", async () => {
  const rig = await demo();
  const sibling = join(rig.root, "plugin-copies", "other", "keep.txt");
  await mkdir(join(rig.root, "plugin-copies", "other"), { recursive: true });
  await writeFile(sibling, "keep");
  await writeFile(join(rig.root, "outside.txt"), "keep");

  await rig.lifecycle.apply("demo");
  const oldHash = await rig.hash("demo");
  assert.deepEqual(await readdir(rig.copiesOf("demo")), [oldHash]);

  await writeFile(
    join(rig.dirOf("demo"), "backend.js"),
    "export default { activate() { /* v2 */ } };",
  );
  await rig.approve("demo");
  await rig.lifecycle.apply("demo");
  const newHash = await rig.hash("demo");
  assert.notEqual(newHash, oldHash);
  assert.deepEqual(await readdir(rig.copiesOf("demo")), [newHash]);

  await rig.setOff("demo", true);
  await rig.lifecycle.apply("demo");
  assert.deepEqual(await readdir(join(rig.root, "plugin-copies")), ["other"]);
  assert.equal(await readFile(sibling, "utf8"), "keep");
  assert.equal(await readFile(join(rig.root, "outside.txt"), "utf8"), "keep");
});
