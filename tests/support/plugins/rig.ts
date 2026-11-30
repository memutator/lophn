import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import {
  createIdSource,
  cryptoRandom,
  manualClock,
} from "../../../packages/base/mod.ts";
import {
  type BackendChild,
  createPluginBackends,
} from "../../../packages/core/plugins/backends.ts";
import { createCopyPort } from "../../../packages/core/plugins/copies.ts";
import { hashPluginFolder } from "../../../packages/core/plugins/folder.ts";
import { nodePluginFs } from "../../../packages/core/plugins/fs.ts";
import { createPluginHost } from "../../../packages/core/plugins/host.ts";
import { createPluginLifecycle } from "../../../packages/core/plugins/lifecycle.ts";
import {
  createPluginFailures,
  createPluginLogs,
} from "../../../packages/core/plugins/records.ts";
import { createPluginValues } from "../../../packages/core/plugins/values.ts";
import {
  PLUGIN_CONTRACT_VERSION,
  type PluginTrustEntry,
} from "../../../packages/protocol/plugins/mod.ts";

// plugin 몸(host, backends, lifecycle)을 임시 data root 위에 세운다. 자식 process는 띄우지 않는다: `launch`는 가짜 자식을 주고 그 자식은
// `start`를 받으면 바로 `ready`를 낸다. 시간 제한은 걸지 않는다(timer가 없다).

export type FakeChild = {
  plugin: string;
  // 승인한 사본 폴더다.
  dir: string;
  received: Record<string, unknown>[];
  // backend가 core에 보내는 메시지다.
  emit(message: unknown): void;
  exit(code?: number): void;
};

export type PluginSpec = {
  contributes: unknown[];
  backend?: boolean;
  files?: Record<string, string>;
};

export async function createPluginRig(plugins: Record<string, PluginSpec>) {
  const root = await mkdtemp(join(tmpdir(), "plugin-rig-"));
  const fs = nodePluginFs;
  const clock = manualClock(Date.UTC(2026, 0, 1));
  const dirOf = (id: string) => join(root, "plugins", id);
  for (const [id, spec] of Object.entries(plugins)) {
    await mkdir(dirOf(id), { recursive: true });
    const files = {
      "plugin.json": JSON.stringify({
        id,
        name: id,
        contract: PLUGIN_CONTRACT_VERSION,
        ...(spec.backend === true ? { backend: "backend.js" } : {}),
        contributes: spec.contributes,
      }),
      ...(spec.backend === true
        ? { "backend.js": "export default { activate() {} };" }
        : {}),
      ...spec.files,
    };
    for (const [name, text] of Object.entries(files)) {
      await mkdir(dirname(join(dirOf(id), name)), { recursive: true });
      await writeFile(join(dirOf(id), name), text);
    }
  }

  let trusted: PluginTrustEntry[] = [];
  let off: string[] = [];
  const children: FakeChild[] = [];
  // 자식이 core 메시지를 받을 때 부른다. test가 `harness.*` 물음에 답하는 자리다.
  const rig = {
    root,
    onReceive: (_child: FakeChild, _message: Record<string, unknown>) => {},
    onChanged: () => {},
  };

  const launch = ({ dir }: { dir: string }): BackendChild => {
    let deliver: (message: unknown) => void = () => undefined;
    const exits: (() => void)[] = [];
    const child: FakeChild = {
      plugin: basename(dirname(dir)),
      dir,
      received: [],
      emit: (message) => deliver(message),
      exit: (code = 0) => {
        for (const handler of exits) handler();
        void code;
      },
    };
    children.push(child);
    return {
      send(message) {
        const body = message as Record<string, unknown>;
        child.received.push(body);
        if (body.type === "start") {
          queueMicrotask(() => deliver({ type: "ready" }));
        } else if (body.type === "stop") {
          child.exit();
        } else {
          rig.onReceive(child, body);
        }
      },
      onMessage: (handler) => {
        deliver = handler;
      },
      onLine: () => undefined,
      onExit: (handler) => {
        exits.push(() => handler({ code: 0, signal: null }));
      },
      kill: () => undefined,
    };
  };

  let nextTimer = 1;
  const pendingTimers = new Map<number, { run: () => void; ms: number }>();
  const timers = {
    set(run: () => void, ms: number) {
      const id = nextTimer;
      nextTimer += 1;
      pendingTimers.set(id, { run, ms });
      return id;
    },
    clear(handle: unknown) {
      if (typeof handle === "number") pendingTimers.delete(handle);
    },
  };
  // core가 복사 중 바뀐 plugin을 다시 읽는 일이다. test는 `settled`로 끝나기를 기다린다.
  const rescans: Promise<void>[] = [];
  let host!: ReturnType<typeof createPluginHost>;
  const failures = createPluginFailures({
    dataRoot: root,
    fs,
    clock,
    redact: (text) => text,
    lophnVersion: "0.0.0",
    info: (plugin) => {
      const entry = host?.entry(plugin);
      return (
        entry && {
          sha256: entry.sha256,
          contract: entry.contract,
          off: entry.state === "off",
        }
      );
    },
    contributionOf: (plugin, id) => host?.contributionOf(plugin, id),
  });
  host = createPluginHost({
    clock,
    apps: async () => [],
    dataRoot: root,
    fs,
    trust: () => trusted,
    off: () => off,
    storedSettings: async () => ({}),
    failures,
    publish: () => undefined,
  });
  const copy = createCopyPort({
    dataRoot: root,
    fs,
    rescan: (plugin) => {
      const next = host.rescan(plugin);
      rescans.push(next);
      return next;
    },
  });
  const backends = createPluginBackends({
    launch,
    copy,
    timers,
    nowMs: () => clock.nowMs(),
    ids: createIdSource({ clock, random: cryptoRandom }),
    failures,
    logs: createPluginLogs({ dataRoot: root, fs, clock, redact: (t) => t }),
    values: createPluginValues({ clock, publish: () => undefined }),
    lophnVersion: "0.0.0",
    contributionOf: (plugin, id) => host.contributionOf(plugin, id),
    settingsOf: () => ({}),
    changed: () => rig.onChanged(),
  });
  const lifecycle = createPluginLifecycle({
    host,
    bundles: { get: async () => "none" } as never,
    backends,
    dataRoot: root,
    fs,
  });
  const hash = async (id: string) =>
    (await hashPluginFolder(dirOf(id), fs)).sha256 as string;
  await host.rescan();

  // `onReceive`·`onChanged`는 test가 바꾸므로 같은 객체를 돌려준다.
  return Object.assign(rig, {
    fs,
    host,
    copy,
    settled: async () => {
      await Promise.all(rescans.splice(0));
    },
    failures,
    backends,
    lifecycle,
    children,
    dirOf,
    copiesOf: (id: string) => join(root, "plugin-copies", id),
    hash,
    // 사람이 지금 hash를 믿는다.
    async approve(id: string) {
      const sha256 = await hash(id);
      trusted = [
        ...trusted.filter((one) => one.plugin !== id),
        { plugin: id, sha256, trusted_at: clock.now() },
      ];
      await host.rescan(id);
    },
    async setOff(id: string, value: boolean) {
      off = value ? [...off, id] : off.filter((one) => one !== id);
      await host.rescan(id);
    },
    // 걸린 timer를 손으로 울린다(ms를 주면 그 기한 이하만, 없으면 전부).
    expire(ms?: number): number {
      let fired = 0;
      for (const [id, entry] of [...pendingTimers]) {
        if (ms !== undefined && entry.ms > ms) continue;
        pendingTimers.delete(id);
        fired += 1;
        entry.run();
      }
      return fired;
    },
    // 끝난 test 뒤에도 log file 쓰기가 남아 있을 수 있어 ENOTEMPTY를 다시 시도한다.
    close: () => rm(root, { recursive: true, force: true, maxRetries: 5 }),
  });
}

export const flushAll = async () => {
  for (let i = 0; i < 8; i += 1) {
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
};
