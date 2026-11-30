import assert from "node:assert/strict";
import { cp, readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { createPluginRig } from "../../../../tests/support/plugins/rig.ts";
import { manualClock } from "../../../base/clock.ts";
import { createIdSource } from "../../../base/id.ts";
import { seededRandom } from "../../../base/random.ts";
import type { AcpInput } from "../../../protocol/acp/input.ts";
import type {
  AcpSessionHandle,
  CliProcess,
} from "../../../protocol/acp/mod.ts";
import { EMPTY_ACP_STATE, reduceAcp } from "../../../protocol/acp/reduce.ts";
import type { AcpUpdate } from "../../../protocol/acp/state.ts";
import { createHarnessRegistry } from "../../harness-registry/mod.ts";
import { createPluginHarnesses } from "./bridge.ts";

// 가짜 ACP harness plugin 폴더(tests/support/plugins/fake-acp-harness)를 등록에 세우고 GUI run 하나를 처음부터 끝까지 돌린다. process는 띄우지 않는다:
// spawn이 주는 process는 `fake-acp.mjs`가 하는 것과 같게 `recording.jsonl`을 재생한다.
const FOLDER = fileURLToPath(
  new URL(
    "../../../../tests/support/plugins/fake-acp-harness/",
    import.meta.url,
  ),
);
const ID = "plugin.fake-acp-harness.fake";

const closers: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of closers.splice(0)) await close();
});

type Frame = Record<string, unknown>;
type Entry = { kind: string; data: Frame };

// 요청 하나에 같은 method의 n번째 녹화 요청 뒤의 `recv`를 id만 바꿔 돌려준다.
function replayProcess(recording: Entry[]): CliProcess {
  const counts = new Map<string, number>();
  let out: (text: string) => void = () => {};
  const emit = (frame: Frame) =>
    out(`${JSON.stringify({ jsonrpc: "2.0", ...frame })}\n`);
  return {
    pid: 1,
    write(text) {
      const body = JSON.parse(text) as Frame;
      const method = body.method as string | undefined;
      if (method === undefined || body.id === undefined) return;
      const nth = counts.get(method) ?? 0;
      counts.set(method, nth + 1);
      const sends = recording.flatMap((entry, at) =>
        entry.kind === "send" && entry.data.method === method ? [at] : [],
      );
      const at = sends[nth];
      setImmediate(() => {
        if (at === undefined) return emit({ id: body.id, result: {} });
        const recorded = recording[at]?.data.id;
        for (let next = at + 1; recording[next]?.kind === "recv"; next += 1) {
          const frame = (recording[next] as Entry).data;
          emit(frame.id === recorded ? { ...frame, id: body.id } : frame);
        }
      });
    },
    end() {},
    kill() {},
    onStdout: (listener) => void (out = listener),
    onStderr() {},
    onExit() {},
  };
}

test("the fake ACP harness folder stands in the registry with a GUI and a runtime, and a run plays the recording to an agent message and a turn end", async () => {
  const rig = await createPluginRig({});
  closers.push(rig.close);
  await cp(FOLDER, rig.dirOf("fake-acp-harness"), { recursive: true });
  await rig.host.rescan("fake-acp-harness");
  await rig.approve("fake-acp-harness");

  const registry = createHarnessRegistry({
    builtinGui: {},
    plugins: () => rig.host,
    failures: () => rig.failures,
    readFile: () => new Uint8Array(),
  });
  const harnesses = createPluginHarnesses({
    registry,
    backends: rig.backends,
    host: rig.host,
    failures: rig.failures,
    copy: rig.copy,
    home: "/home/test",
    readFile: () => Promise.reject(new Error("no files")),
  });
  await harnesses.reconcile();

  const entry = registry.entry(ID);
  assert.notEqual(entry?.gui, null);
  assert.equal(entry?.runtime, ID);
  assert.equal(registry.byRuntime(ID)?.id, ID);

  const recording = (await readFile(join(FOLDER, "recording.jsonl"), "utf8"))
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as Entry);
  const spawned: { command: string; args: readonly string[] }[] = [];
  let state = EMPTY_ACP_STATE;
  let input: (message: AcpInput) => void = () => {};
  const published: AcpUpdate[] = [];
  const session: AcpSessionHandle = {
    id: "win_1",
    publish(update) {
      published.push(update);
      state = reduceAcp(state, update);
    },
    onInput: (listener) => void (input = listener),
    onClose() {},
    close() {},
  };
  const clock = manualClock(Date.UTC(2026, 10, 30));
  const started = await entry?.gui?.start({
    terminal: null,
    cwd: "/work",
    session,
    spawn: (command, args) => {
      spawned.push({ command, args });
      return replayProcess(recording);
    },
    clock,
    ids: createIdSource({ clock, random: seededRandom(1) }),
    env: {},
  });
  assert.equal(started?.ok, true);
  // `./fake-acp.mjs`는 승인한 사본 기준이다.
  assert.equal(spawned[0]?.command, "node");
  assert.deepEqual(spawned[0]?.args, [
    join(
      rig.copiesOf("fake-acp-harness"),
      await rig.hash("fake-acp-harness"),
      "fake-acp.mjs",
    ),
  ]);

  input({
    type: "send",
    id: "msg_1",
    key: "msg_1",
    content: [{ type: "text", text: "Reply with exactly: hello there" }],
    delivery: "next_turn",
    session: "ses_x",
  } as AcpInput);
  for (let i = 0; i < 50 && state.turn?.phase !== "ended"; i += 1) {
    await new Promise<void>((resolve) => setTimeout(resolve, 10));
  }
  assert.equal(state.turn?.phase, "ended");
  const said = state.items.flatMap((item) =>
    item.kind === "message" && item.actor === "agent"
      ? item.content.map((block) => ("text" in block ? block.text : ""))
      : [],
  );
  assert.deepEqual(said, ["hello there"]);
});
