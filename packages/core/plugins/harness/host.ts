import { readFileSync } from "node:fs";
import type { Clock } from "../../../base/clock.ts";
import type { IdSource } from "../../../base/id.ts";
import type { CliSpawn, HarnessGuiAdapter } from "../../../protocol/acp/mod.ts";
import type { HarnessCoreMessage } from "../../../protocol/plugins/harness.ts";
import type {
  BackendToCoreMessage,
  PluginBackendHost,
} from "../../../protocol/plugins/mod.ts";
import { pluginDeclarationSchema } from "../../../protocol/plugins/mod.ts";
import { createAcpHarness } from "../../harness-gui/acp-client/harness.ts";
import { serveHarness } from "../../harness-gui/messages/serve.ts";
import { declaredAcpDialect, type HarnessContribution } from "./acp.ts";

// backend 자식 process 안에서 `host.harness`를 짓는다. 어느 길이든 core와 주고받는 것은 같은 `serveHarness`이고 계약은 한 번만 구현한다.
// harness 하나마다 `serveHarness`가 서고, core가 보내는 메시지는 `harness`가 있는 것은 그 harness에, `run`이 있는 것은 그 run을 연 harness에,
// 탭 메시지는 모든 harness에(모르는 탭은 버린다) 건넨다. 한 plugin에 harness가 여럿이어도 run 표와 탭 표는 따로다.

type Listener = (message: HarnessCoreMessage) => void;

export type HarnessHostDeps = {
  plugin: string;
  // 승인한 사본 폴더다(`plugin.json`이 있다).
  folder: string;
  send(message: BackendToCoreMessage): void;
  spawn: CliSpawn;
  clock: Clock;
  ids: IdSource;
  home: string;
  readFile(path: string): Promise<Uint8Array>;
};

export function createHarnessHost(deps: HarnessHostDeps): {
  api: PluginBackendHost["harness"];
  deliver(message: HarnessCoreMessage): void;
} {
  const listeners = new Map<string, Set<Listener>>();
  const runs = new Map<string, string>();
  const catalogs = new Map<string, string>();
  const writes = new Map<string, string>();

  function declared(id: string): HarnessContribution {
    const text = readFileSync(`${deps.folder}/plugin.json`, "utf8");
    const found = pluginDeclarationSchema
      .parse(JSON.parse(text))
      .contributes.find(
        (one): one is HarnessContribution =>
          one.kind === "harness" && one.id === id,
      );
    if (found === undefined) {
      throw new Error(`harness ${id} is not in plugin.json`);
    }
    return found;
  }

  function serve(
    contribution: HarnessContribution,
    adapter: HarnessGuiAdapter,
  ) {
    const harness = `plugin.${deps.plugin}.${contribution.id}`;
    const mine = listeners.get(harness) ?? new Set<Listener>();
    listeners.set(harness, mine);
    serveHarness(
      harness,
      adapter,
      {
        send(message) {
          if (message.type === "harness.write_image") {
            writes.set(message.call, harness);
          }
          deps.send(message);
        },
        on(listener) {
          mine.add(listener);
          return () => void mine.delete(listener);
        },
      },
      { spawn: deps.spawn, clock: deps.clock, ids: deps.ids },
    );
  }

  const to = (harness: string | undefined, message: HarnessCoreMessage) => {
    for (const listener of [...(listeners.get(harness ?? "") ?? [])]) {
      listener(message);
    }
  };

  return {
    api: {
      register(id, adapter) {
        const contribution = declared(id);
        if (contribution.gui === null || !("adapter" in contribution.gui)) {
          throw new Error(`harness ${id} is not declared with gui.adapter`);
        }
        serve(contribution, adapter);
      },
      acp(id, options) {
        const contribution = declared(id);
        const gui = contribution.gui;
        if (gui === null || !("acp" in gui) || !gui.acp.dialect) {
          throw new Error(`harness ${id} is not declared with gui.acp.dialect`);
        }
        serve(
          contribution,
          createAcpHarness({
            dialect: {
              ...declaredAcpDialect(deps.plugin, contribution, deps.folder),
              ...options?.dialect,
            },
            io: { home: deps.home, readFile: deps.readFile },
          }),
        );
      },
    },
    deliver(message) {
      switch (message.type) {
        case "harness.catalog":
          catalogs.set(message.call, message.harness);
          return to(message.harness, message);
        case "harness.start":
          runs.set(message.run, message.harness);
          return to(message.harness, message);
        case "harness.exit_tui":
          return to(message.harness, message);
        case "harness.cancel":
          return to(catalogs.get(message.call), message);
        case "harness.image_written": {
          const harness = writes.get(message.call);
          writes.delete(message.call);
          return to(harness, message);
        }
        case "harness.input":
        case "harness.closed":
        case "harness.sessions":
        case "harness.session_action":
        case "harness.rewind_preview":
        case "harness.mention_items":
          return to(runs.get(message.run), message);
        case "harness.stop": {
          const harness = runs.get(message.run);
          runs.delete(message.run);
          return to(harness, message);
        }
        case "harness.terminal":
        case "harness.foreground_exit":
          for (const harness of listeners.keys()) to(harness, message);
          return;
      }
    },
  };
}
