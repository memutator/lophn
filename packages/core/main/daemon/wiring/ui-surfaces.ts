// agent가 대화에 올리는 surface(`ShowSurface`·`UpdateSurface`)의 쓰기 앞 길과 판 표.
// ledger session은 값을 redaction해 blob으로 준비한 뒤 writer command가 판 하나를 쓰고, harness GUI 탭 session은
// 검사한 판을 port `guiSurfaces`로 handle에 넘긴다.
import { type Clock, err, ok, type Result } from "../../../../base/mod.ts";
import {
  type AcpInput,
  type AcpState,
  surfaceStates,
} from "../../../../protocol/acp/mod.ts";
import { appTools } from "../../../../protocol/apps/declaration/read.ts";
import { appGet } from "../../../../protocol/apps/mod.ts";
import {
  showSurface,
  updateSurface,
} from "../../../../protocol/lophn-agent/ui-surfaces.ts";
import type {
  Output,
  RequestContext,
} from "../../../../protocol/server/mod.ts";
import {
  loadSession,
  workspaceOf,
} from "../../../lophn-agent/session/model.ts";
import { ledgerSnapshot } from "../../../lophn-agent/session/rewind/files.ts";
import { readSessionAppCatalogs } from "../../../lophn-agent/surfaces/catalogs.ts";
import type { GuiSurfaces } from "../../../lophn-agent/surfaces/ports.ts";
import { prepareSurface } from "../../../lophn-agent/surfaces/prepare.ts";
import { UI_SURFACES_SCHEMA_STEP } from "../../../lophn-agent/surfaces/schema.ts";
import type { WiringFactory } from "./context.ts";
import { createSkillDeployments } from "./skill-deploy.ts";

const SURFACE_COMMANDS: readonly string[] = [
  showSurface.name,
  updateSurface.name,
];

// GUI 탭 session id(`ses_<ULID>`)의 터미널(`trm_<ULID>`).
const terminalOf = (session: string) => `trm_${session.slice(4)}`;

/** `ctx.terminalAgents`에서 쓰는 쪽만이다. */
export type GuiSurfaceAgents = {
  coding: {
    snapshot(session: string): Result<AcpState> | undefined;
    send(input: AcpInput): Result<unknown>;
  };
  members: { sessionOf(terminal: string): string | null };
};

/** GUI 탭 session의 surface를 그 탭 handle에 잇는다. handle 상태는 redaction을 거친 snapshot으로 읽는다. */
export function createGuiSurfaces(
  agents: () => GuiSurfaceAgents | undefined,
  clock: Clock,
): GuiSurfaces {
  return {
    latest(session, surfaceId) {
      const snapshot = agents()?.coding.snapshot(session);
      if (snapshot === undefined || !snapshot.ok) return undefined;
      const { items, queued } = snapshot.value;
      const last = surfaceStates(items, queued).get(surfaceId)?.latest;
      const item = items.find(
        (one) => one.kind === "message" && one.id === last?.item,
      );
      return (
        (item?.kind === "message" ? item.surfaces : undefined)?.find(
          (one) =>
            one.surface_id === surfaceId && one.revision === last?.revision,
        ) ?? null
      );
    },
    // 사람은 늘, agent는 그 탭에 묶인 팀원 session일 때만이다.
    allowed(session, caller) {
      if (caller.kind === "user") return true;
      return agents()?.members.sessionOf(terminalOf(session)) === caller.id;
    },
    async post(session, surface) {
      const found = agents();
      if (found === undefined) {
        return err({
          code: "unavailable",
          message: "coding agent chat tabs are not ready yet",
        });
      }
      const sent = found.coding.send({
        type: "post_surface",
        session,
        key: `${surface.surface_id}:${surface.revision}:${clock.nowMs()}`,
        surface,
      });
      return sent.ok ? ok(undefined) : sent;
    },
  };
}

export const uiSurfacesWiring: WiringFactory = () => ({
  name: "ui-surfaces",
  // `lophn-agent.sessions.open-harness`는 목록 맨 뒤 wiring의 맨 끝에 붙는 step이다(schema-steps.lock.json).
  schemaStepsAfterTeams: [UI_SURFACES_SCHEMA_STEP],
  build(ctx) {
    const gui = createGuiSurfaces(() => ctx.peek.terminalAgents, ctx.clock);
    ctx.provide("guiSurfaces", gui);
    const deployments = createSkillDeployments(ctx);
    const catalogReader: RequestContext = {
      principal: "machine:surface-catalogs",
      credential_ref: "machine:surface-catalogs",
      conditions: {},
      actor: "machine",
      scope: { operations: [appGet.name, appTools.name], targets: {} },
    };
    const appCatalogs = async (session: string) => {
      const member = ctx.peek.terminalAgents?.members.sessionOf(
        terminalOf(session),
      );
      const found = ledgerSnapshot(
        ctx.ledgerPath,
        (lookup) =>
          loadSession(lookup, session) ??
          (member ? loadSession(lookup, member) : undefined),
      );
      if (!found.ok) return found;
      if (found.value === undefined) return ok([]);
      const workspace = workspaceOf(found.value);
      const received =
        workspace?.kind === "app"
          ? []
          : await deployments.reaching({
              agent: found.value.agent,
              workspace,
            });
      return readSessionAppCatalogs(workspace, received, async (app) => {
        const found = (await ctx.runtime.readers.read(appGet, catalogReader, {
          app,
        })) as Result<Output<typeof appGet>>;
        if (!found.ok) return found;
        if (found.value.app.status !== "active") return ok({});
        return ctx.runtime.readers.read(appTools, catalogReader, {
          app,
        }) as Promise<Result<Output<typeof appTools>>>;
      });
    };
    return ok({
      writer: (inner) => ({
        ...inner,
        async command(who, envelope) {
          if (!SURFACE_COMMANDS.includes(envelope.command)) {
            return await inner.command(who, envelope);
          }
          const prepared = await prepareSurface(
            {
              snapshot: (read) => ledgerSnapshot(ctx.ledgerPath, read),
              relay: () => ctx.bodyPrepare,
              known: () => ctx.knownSecrets,
              gui,
              appCatalogs,
            },
            who,
            envelope,
          );
          if (!prepared.ok) return prepared;
          if (prepared.value.via === "gui") {
            return ok({
              result: prepared.value.reply,
              replayed: false,
              first_seq: null,
              last_seq: null,
            });
          }
          const done = await inner.command(who, prepared.value.envelope);
          if (!done.ok || done.value.replayed) return done;
          // 화면이 turn 끝을 기다리지 않고 surface를 받는다(`recordMessage`의 `MessageRecorded`와 같다).
          const { message } = done.value.result as { message: string };
          const turn = ledgerSnapshot(ctx.ledgerPath, ({ sql }) =>
            sql.get("select turn from messages where id = ?", [message]),
          );
          if (turn.ok && turn.value?.["turn"] != null) {
            const input = prepared.value.envelope.input as { session: string };
            ctx.bus.publish({
              session: input.session as never,
              type: "MessageRecorded",
              at: ctx.clock.now(),
              payload: {
                turn: String(turn.value["turn"]) as never,
                message: message as never,
                model_call: null,
              },
            });
          }
          return done;
        },
      }),
    });
  },
});
