import { z } from "zod";
import { err, ok } from "../../../base/mod.ts";
import {
  type AcpCliSession,
  type AcpRewindPreview,
  MENTION_SEARCH_LIMIT_MAX,
  mentionCandidateSchema,
} from "../../../protocol/acp/mod.ts";
import {
  HARNESS_ASK_MS,
  HARNESS_BACKEND_TO_CORE,
  harnessCatalogResultSchema,
} from "../../../protocol/plugins/harness.ts";
import type { BackendToCoreMessage } from "../../../protocol/plugins/mod.ts";
import { createAcpHarness } from "../../harness-gui/acp-client/harness.ts";
import type { HarnessGuiAdapter } from "../../harness-gui/adapter.ts";
import { builtinGuiAdapter } from "../../harness-gui/messages/builtin.ts";
import {
  type HarnessClient,
  harnessClient,
} from "../../harness-gui/messages/client.ts";
import type { HarnessEndpoint } from "../../harness-gui/messages/endpoint.ts";
import type { PluginBackends } from "../backends.ts";
import type { PluginCopyPort } from "../copies.ts";
import type { PluginHost } from "../host.ts";
import type { PluginFailures } from "../records.ts";
import { declaredAcpDialect, type HarnessContribution } from "./acp.ts";

// 켜진 plugin의 `harness` 기여 가운데 GUI를 선언한 것을 등록(`HarnessRegistry.attachGui`)에 붙이고 뗀다. 길은 선언이 정한다(roadmap 모양 7):
// - `gui.acp.dialect: false`: backend 없이 core가 표준 ACP helper로 붙인다(내장과 같은 loopback). plugin이 `on`인 동안 붙어 있다.
// - `gui.adapter`·`gui.acp.dialect: true`: backend가 `harness.register`를 보내면 `PluginBackends` 위의 endpoint로 `harnessClient`를 지어 붙인다.
//   backend가 멈추거나 죽으면 뗀다(열린 run은 `dispose`가 "plugin <id> stopped"로 끝낸 turn을 보이고 handle은 열어 둔다).
// 선언하지 않았거나 `gui`가 맞지 않는 id의 register는 붙지 않고 `contract`/`declaration_invalid`(place `harness:<id>`)다.
// plugin마다, harness마다 client를 따로 두어 run 표를 나눈다: 한 plugin의 backend가 보낸 메시지는 그 plugin의 client에만 닿는다.

export type PluginHarnesses = {
  // 켜진 plugin과 backend 상태에 맞춘다. 목록이 바뀔 때와 backend 상태가 바뀔 때 부른다.
  reconcile(): Promise<void>;
  stop(): void;
};

type Same<A, B extends A> = B;
const cliSessionsSchema = z.array(
  z.strictObject({
    id: z.string(),
    title: z.string().nullable(),
    updated_at: z.string().nullable(),
  }),
);
type _Sessions = Same<AcpCliSession[], z.output<typeof cliSessionsSchema>>;
const rewindPreviewSchema = z.strictObject({
  files: z.array(
    z.strictObject({
      path: z.string(),
      change: z.enum(["create", "update", "delete"]),
    }),
  ),
});
type _Rewind = Same<AcpRewindPreview, z.output<typeof rewindPreviewSchema>>;
const mentionItemsSchema = z.strictObject({
  items: z.array(mentionCandidateSchema).max(MENTION_SEARCH_LIMIT_MAX),
});

const BACKEND_TO_CORE_TYPES = HARNESS_BACKEND_TO_CORE.map(
  (schema) => schema.shape.type.value,
);

type Attached = {
  plugin: string;
  sha256: string;
  // backend 길이면 client다. 선언만의 길은 null이다.
  client: HarnessClient | null;
};

export function createPluginHarnesses(deps: {
  registry: {
    attachGui(id: string, adapter: HarnessGuiAdapter | null): void;
  };
  backends: Pick<PluginBackends, "on" | "send" | "ask" | "status">;
  host: Pick<PluginHost, "list" | "source">;
  failures: Pick<PluginFailures, "record">;
  copy: PluginCopyPort;
  // 선언만의 ACP harness가 쓰는 사람의 home과 file 읽기다.
  home: string;
  readFile(path: string): Promise<Uint8Array>;
}): PluginHarnesses {
  const attached = new Map<string, Attached>();
  // plugin마다 `harness.register`를 듣는 구독이다.
  const listening = new Map<string, () => void>();
  const reported = new Set<string>();
  let chain: Promise<unknown> = Promise.resolve();

  const idOf = (plugin: string, contribution: string) =>
    `plugin.${plugin}.${contribution}`;

  // 같은 plugin·harness·글의 실패는 한 번만 적는다. backend가 다시 뜰 때마다 적으면 file이 같은 줄로 찬다.
  function refuse(
    plugin: string,
    harness: string,
    message: string,
    code: "declaration_invalid" | "result_invalid" | "start_failed",
    declared: boolean,
  ): void {
    const key = `${plugin}\0${harness}\0${code}\0${message}`;
    if (reported.has(key)) return;
    reported.add(key);
    void deps.failures
      .record({
        plugin,
        contribution: declared ? harness : null,
        place: `harness:${harness}`,
        code,
        message,
      })
      .catch(() => undefined);
  }

  function endpointOf(plugin: string, contribution: string): HarnessEndpoint {
    return {
      send: (message) => void deps.backends.send(plugin, message),
      async ask(message, deadlineMs, signal) {
        const answered = await deps.backends.ask(
          plugin,
          message,
          deadlineMs,
          signal,
        );
        if (!answered.ok) {
          // 기한을 넘긴 start는 늦게 뜬 CLI가 남지 않게 harness 쪽에 알린다.
          if (
            message.type === "harness.start" &&
            (answered.error.details as { reason?: string } | undefined)
              ?.reason === "timeout"
          ) {
            void deps.backends.ask(
              plugin,
              { type: "harness.stop", run: message.run },
              HARNESS_ASK_MS.stop,
            );
          }
          return answered;
        }
        // process 경계다: plugin이 돌려준 것은 schema로 검사한다.
        const schema =
          message.type === "harness.catalog"
            ? harnessCatalogResultSchema
            : message.type === "harness.sessions"
              ? cliSessionsSchema
              : message.type === "harness.rewind_preview"
                ? rewindPreviewSchema
                : message.type === "harness.mention_items"
                  ? mentionItemsSchema
                  : null;
        if (schema === null) return answered;
        const parsed = schema.safeParse(answered.value);
        if (parsed.success) return ok(parsed.data);
        refuse(
          plugin,
          contribution,
          `${message.type} returned an invalid result`,
          "result_invalid",
          true,
        );
        return err({
          code: "unavailable",
          message: `plugin ${plugin} returned an invalid result`,
        });
      },
      on(listener) {
        const offs = BACKEND_TO_CORE_TYPES.map((type) =>
          deps.backends.on(plugin, type, (message) =>
            listener(message as BackendToCoreMessage as never),
          ),
        );
        return () => {
          for (const off of offs) off();
        };
      },
    };
  }

  function detach(id: string, plugin: string): void {
    const one = attached.get(id);
    if (one === undefined) return;
    attached.delete(id);
    deps.registry.attachGui(id, null);
    one.client?.dispose({
      code: "unavailable",
      message: `plugin ${plugin} stopped`,
    });
  }

  function onRegister(
    plugin: string,
    message: Extract<BackendToCoreMessage, { type: "harness.register" }>,
  ): void {
    const entry = deps.host.list().find((one) => one.id === plugin);
    const prefix = `plugin.${plugin}.`;
    const contribution = message.harness.startsWith(prefix)
      ? message.harness.slice(prefix.length)
      : message.harness;
    const declared = entry?.contributes.find(
      (one): one is HarnessContribution =>
        one.kind === "harness" && one.id === contribution,
    );
    const gui = declared?.gui;
    const fits = gui != null && ("adapter" in gui || gui.acp.dialect);
    if (
      entry === undefined ||
      entry.sha256 === null ||
      declared === undefined ||
      !message.harness.startsWith(prefix) ||
      !fits
    ) {
      refuse(
        plugin,
        contribution,
        `${message.harness} is not declared with a gui that the backend fills`,
        "declaration_invalid",
        declared !== undefined,
      );
      return;
    }
    const id = message.harness;
    detach(id, plugin);
    const { type: _type, ...info } = message;
    const client = harnessClient(endpointOf(plugin, contribution), info);
    attached.set(id, { plugin, sha256: entry.sha256, client });
    deps.registry.attachGui(id, client);
  }

  async function attachDeclared(
    plugin: string,
    sha256: string,
    contribution: HarnessContribution,
  ): Promise<void> {
    const id = idOf(plugin, contribution.id);
    const dir = deps.host.source(plugin)?.dir;
    if (dir === undefined) return;
    const copied = await deps.copy(plugin, { dir, sha256 });
    if (!copied.ok) {
      refuse(
        plugin,
        contribution.id,
        copied.error.message,
        "start_failed",
        true,
      );
      return;
    }
    attached.set(id, { plugin, sha256, client: null });
    deps.registry.attachGui(
      id,
      builtinGuiAdapter(
        id,
        createAcpHarness({
          dialect: declaredAcpDialect(plugin, contribution, copied.value),
          io: { home: deps.home, readFile: deps.readFile },
        }),
      ),
    );
  }

  async function run(): Promise<void> {
    const on = new Map(deps.host.list().map((entry) => [entry.id, entry]));
    // 떼는 것: plugin이 on이 아니게 되었거나 hash가 바뀌었거나 backend가 돌지 않는다.
    for (const [id, one] of [...attached]) {
      const entry = on.get(one.plugin);
      const needsBackend = one.client !== null;
      if (
        entry === undefined ||
        entry.sha256 !== one.sha256 ||
        (needsBackend && deps.backends.status(one.plugin) !== "running")
      ) {
        detach(id, one.plugin);
      }
    }
    for (const [plugin, off] of [...listening]) {
      if (!on.has(plugin)) {
        off();
        listening.delete(plugin);
      }
    }
    for (const entry of on.values()) {
      if (entry.sha256 === null) continue;
      for (const contribution of entry.contributes) {
        if (contribution.kind !== "harness" || contribution.gui === null) {
          continue;
        }
        const gui = contribution.gui;
        if ("acp" in gui && !gui.acp.dialect) {
          if (!attached.has(idOf(entry.id, contribution.id))) {
            await attachDeclared(entry.id, entry.sha256, contribution);
          }
        } else if (!listening.has(entry.id)) {
          listening.set(
            entry.id,
            deps.backends.on(entry.id, "harness.register", (message) =>
              onRegister(entry.id, message),
            ),
          );
        }
      }
    }
  }

  return {
    reconcile() {
      const next = chain.then(run, run);
      chain = next.catch(() => undefined);
      return next;
    },
    stop() {
      for (const off of listening.values()) off();
      listening.clear();
      for (const id of [...attached.keys()]) {
        detach(id, attached.get(id)?.plugin ?? id);
      }
    },
  };
}
