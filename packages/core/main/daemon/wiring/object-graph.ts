// object graph의 조립. tx 안 실행(`objectGraph` tx port)과 `objects.remove` command는 writer Worker가 싣고(team 등록),
// commit 뒤 정리·process 안 표·설정 참조·신호는 main thread가 `ctx.objects`로 돈다. 선언은 `object-declarations.ts`가 모은다.
import { err, ok } from "../../../../base/mod.ts";
import {
  codingBuiltinOf,
  isLophn,
} from "../../../../protocol/lophn-agent/mod.ts";
import { objectRemove } from "../../../../protocol/objects/mod.ts";
import type {
  AuthenticatedContext,
  CommandDefinition,
} from "../../../../protocol/server/mod.ts";
import { ledgerSnapshot } from "../../../lophn-agent/session/rewind/files.ts";
import { createObjectGraphMain } from "../../../object-graph/main.ts";
import type { Query } from "../../../object-graph/declare.ts";
import {
  objectGraph,
  type ObjectGraphRead,
  objectGraphRead,
} from "../../../object-graph/ports.ts";
import {
  createObjectRegistry,
  type ObjectRegistry,
} from "../../../object-graph/registry.ts";
import { createObjectGraphTx } from "../../../object-graph/remove.ts";
import { createObjectGraphRead } from "../../../object-graph/state.ts";
import {
  defineTxPort,
  openConnection,
  snapshotPort,
} from "../../../storage/ledger/mod.ts";
import type { ReaderRegistration } from "../../../storage/ledger/mod.ts";
import { OBJECT_DECLARATIONS } from "../object-declarations.ts";
import type { WiringFactory } from "./context.ts";

// 선언의 실수는 기동에서 멈춘다(첫 지우기에서야 알지 않게). writer와 reader Worker도 같은 목록으로 한 번씩 만든다.
const REGISTRY = createObjectRegistry(OBJECT_DECLARATIONS);

function registryOrThrow(): ObjectRegistry {
  if (!REGISTRY.ok) throw new Error(REGISTRY.error.message);
  return REGISTRY.value;
}

// `objects.remove`를 내는 core 안 자격이다. machine 자격은 여럿이라 handler가 이 principal을 다시 본다.
export const OBJECT_GRAPH_PRINCIPAL = "machine:object-graph";

export const OBJECT_GRAPH_CONTEXT: AuthenticatedContext = {
  principal: OBJECT_GRAPH_PRINCIPAL,
  actor: "machine",
  scope: { operations: [objectRemove.name], targets: {} },
  conditions: {},
  credential_ref: OBJECT_GRAPH_PRINCIPAL,
};

// file에 사는 kind만 받는다: memory route에는 Tx가 없어 writer를 지나려는 길이다. ledger kind는 자기 command가 자기 검사 뒤
// tx port로 지운다. 권한 검사는 부른 memory route가 한다.
export function createObjectRemoveCommand(
  registry: ObjectRegistry,
): CommandDefinition<typeof objectRemove> {
  return {
    route: objectRemove,
    // 한 object의 cascade는 1000행을 넘을 수 있다. 부르는 쪽이 core 안 자격 하나라 폭주 쓰기를 막을 일이 아니다.
    unboundedRows: true,
    handle(tx, ctx, input) {
      if (ctx.actor !== "machine" || ctx.principal !== OBJECT_GRAPH_PRINCIPAL) {
        return err({
          code: "forbidden",
          message: "only the object graph may remove objects here",
        });
      }
      if (registry.kind(input.kind)?.lives !== "file") {
        return err({
          code: "invalid_input",
          message: `${input.kind} is not removed through objects.remove`,
        });
      }
      // lophn과 내장 coding agent는 사람의 `agent.delete`도 막는다. 정의 file은 앱을 지울 때 cascade로만 같이 지워진다.
      if (
        input.kind === "agent" &&
        (isLophn(input.id) || codingBuiltinOf(input.id) !== null)
      ) {
        return err({
          code: "forbidden",
          message: "lophn and built-in coding agents cannot be removed",
        });
      }
      return tx.port(objectGraph).remove(input);
    },
  };
}

// main thread의 읽기 연결(port holder가 없는 곳)이 같은 선언으로 상태를 읽는 길이다.
export function objectGraphReadOf(sql: Query): ObjectGraphRead {
  return createObjectGraphRead(sql, registryOrThrow());
}

export function createCoreRegistration() {
  const registry = registryOrThrow();
  return {
    ports: [
      defineTxPort(objectGraph, (tx) => createObjectGraphTx(tx, registry)),
      defineTxPort(objectGraphRead, (tx) =>
        createObjectGraphRead(tx.sql, registry),
      ),
    ],
    commands: [createObjectRemoveCommand(registry)],
  };
}

export function createReaderRegistration(): ReaderRegistration {
  const registry = registryOrThrow();
  return {
    reads: [],
    ports: new Map<unknown, unknown>([
      [
        objectGraphRead,
        snapshotPort((snapshot) =>
          createObjectGraphRead(snapshot.sql, registry),
        ),
      ],
    ]),
  };
}

export const objectGraphWiring: WiringFactory = () => {
  let built: ReturnType<typeof createObjectGraphMain> | undefined;
  let sweeping: Promise<unknown> = Promise.resolve();
  return {
    name: "object-graph",
    records: () => [OBJECT_GRAPH_CONTEXT],
    build(ctx) {
      if (!REGISTRY.ok) return REGISTRY;
      built = createObjectGraphMain({
        registry: REGISTRY.value,
        settings: () => ctx.settings,
        settingsUpdate: (changes) => ctx.settingsUpdate(changes),
        publish: (event) => ctx.bus.publish(event as never),
        clock: ctx.clock,
        newKey: () => crypto.randomUUID(),
        context: OBJECT_GRAPH_CONTEXT,
        writer: () => ctx.writer,
        log: (event, fields) =>
          ctx.telemetry.logger.warn({
            component: "object-graph",
            event,
            fields,
          }),
        // 정리가 다 끝난 object의 지운 일지 줄을 지운다. main thread가 ledger를 짧게 열어 한 tx로 쓴다(`createWorkflowDefinitions`와 같은 길).
        clearJournal: (refs) => {
          const opened = openConnection(ctx.ledgerPath);
          if (!opened.ok) return opened;
          try {
            opened.value.exec("BEGIN IMMEDIATE");
            for (const ref of refs) {
              opened.value.sql.run(
                "DELETE FROM object_removals WHERE kind = ? AND id = ?",
                [ref.kind, ref.id],
              );
            }
            opened.value.exec("COMMIT");
            return ok(undefined);
          } catch {
            try {
              if (opened.value.inTransaction()) opened.value.exec("ROLLBACK");
            } catch {
              // ignore rollback error
            }
            return err({
              code: "unavailable",
              message: "the removal journal could not be written",
            });
          } finally {
            opened.value.close();
          }
        },
        schedule: (delayMs, run) => {
          const timer = setTimeout(run, delayMs);
          timer.unref();
          return () => clearTimeout(timer);
        },
      });
      // 정리와 owned 표를 build에서 등록하는 wiring이 이 칸을 읽는다.
      ctx.provide("objects", built.main);
      return ok({ writer: built.writer });
    },
    // 기동을 막지 않는다(afterReady를 기다리면 control의 ready가 늦는다).
    afterReady(ctx) {
      sweeping =
        built
          ?.sweepRemovals((fn) =>
            ledgerSnapshot(ctx.ledgerPath, (lookup) => fn(lookup.sql)),
          )
          .catch((thrown) =>
            ctx.telemetry.logger.warn({
              component: "object-graph",
              event: "removals_not_swept",
              fields: { error: String(thrown) },
            }),
          ) ?? sweeping;
      return Promise.resolve();
    },
    async closeWork() {
      built?.close();
      await sweeping;
    },
  };
};
