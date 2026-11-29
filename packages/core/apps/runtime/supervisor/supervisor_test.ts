import assert from "node:assert/strict";
import { test } from "node:test";
import { manualClock, ok } from "../../../../base/mod.ts";
import {
  type AppChild,
  createSupervisor,
  type DesiredApp,
} from "./supervisor.ts";

const DESIRED: DesiredApp = {
  app: "app_1",
  release: "rel_1",
  bundleHash: "hash",
  runEnabled: true,
  archived: false,
  tools: [],
  dataSchema: 1,
  entry: "main.ts",
  dataPath: "/tmp/data",
};

// 지우면 crash loop로 멈춘 앱을 사람이 Run으로 켜도 창이 안 비어 다시 뜨지 않는다.
// 자식은 exit 0으로 끝난다: 스스로 0으로 끝난 앱도 예상 밖으로 세어 다시 띄워야 crash loop에 닿는다.
test("스스로 끝나는 앱은 crash loop로 멈추고, 사람이 다시 켜면 창을 비우고 다시 뜬다", async () => {
  let crashing = true;
  let spawned = 0;
  const supervisor = createSupervisor({
    clock: manualClock(1_000_000),
    core: { record: () => Promise.resolve(ok({ state: "x" })) },
    environment: {},
    socketPaths: () => ({ broker: "b", control: "c" }),
    nonce: () => `nonce_${spawned}`,
    machine: "mch_00000000000000000000000000",
    credential: () => "credential",
    wait: () => Promise.resolve(),
    probe: (_child, _control, desired) => ({
      ok: true,
      tools: [],
      dataSchema: 1,
      bundleHash: desired.bundleHash,
    }),
    spawn: (request) => {
      spawned += 1;
      let finish: (code: number | null) => void = () => {};
      const exited = crashing
        ? Promise.resolve(0)
        : new Promise<number | null>((resolve) => (finish = resolve));
      const child: AppChild = {
        identity: { ...request.identity, pid: spawned },
        exited,
        terminate: () => {
          finish(0);
          return Promise.resolve(true);
        },
      };
      return Promise.resolve(child);
    },
  });

  await supervisor.reconcile(DESIRED);
  for (let i = 0; i < 200; i++) {
    if (supervisor.observation(DESIRED.app)?.reason?.code === "crash_loop") {
      break;
    }
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.equal(supervisor.observation(DESIRED.app)?.reason?.code, "crash_loop");
  const halted = spawned;

  crashing = false;
  await supervisor.reconcile(DESIRED);
  assert.equal(spawned, halted + 1);
  assert.equal(supervisor.observation(DESIRED.app)?.reason, undefined);
  await supervisor.stop();
});

// `socketPaths`가 자리를 쥔 뒤 자격을 못 받아 자식을 띄우지 못한 시작은 그 자리를 돌려줘야 한다(안 돌려주면 앱이 시작을 되풀이할수록 번호를 쥔 채 남는다).
test("app credential을 못 받아 띄우지 못한 시작은 쥔 socket 자리를 돌려준다", async () => {
  const released: string[] = [];
  let spawned = 0;
  const records: string[] = [];
  const supervisor = createSupervisor({
    clock: manualClock(1_000_000),
    core: {
      record: (request: { method: string }) => {
        records.push(request.method);
        return Promise.resolve(ok({ state: "x" }));
      },
    } as never,
    environment: {},
    socketPaths: () => ({ broker: "b", control: "c" }),
    releaseSockets: (app) => released.push(app),
    nonce: () => "nonce",
    machine: "mch_00000000000000000000000000",
    credential: () => Promise.reject(new Error("refused")),
    wait: () => Promise.resolve(),
    probe: () => ({ ok: false, reason: "unused" }),
    spawn: () => {
      spawned += 1;
      return Promise.reject(new Error("unused"));
    },
  });
  await supervisor.reconcile(DESIRED);
  assert.equal(spawned, 0);
  assert.deepEqual(released, [DESIRED.app]);
  assert.ok(records.includes("record_unavailable"));
  await supervisor.stop();
});
