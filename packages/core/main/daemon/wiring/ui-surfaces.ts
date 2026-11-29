// agent가 대화에 올리는 surface(`ShowSurface`·`UpdateSurface`)의 쓰기 앞 길과 판 표.
// ledger session은 값을 redaction해 blob으로 준비한 뒤 writer command가 판 하나를 쓰고, harness GUI 탭 session은
// 검사한 판을 port `guiSurfaces`로 handle에 넘긴다.
import { ok } from "../../../../base/mod.ts";
import {
  showSurface,
  updateSurface,
} from "../../../../protocol/lophn-agent/ui-surfaces.ts";
import { ledgerSnapshot } from "../../../lophn-agent/session/rewind/files.ts";
import { prepareSurface } from "../../../lophn-agent/surfaces/prepare.ts";
import {
  type GuiSurfaces,
  NO_GUI_SURFACES,
} from "../../../lophn-agent/surfaces/ports.ts";
import { UI_SURFACES_SCHEMA_STEP } from "../../../lophn-agent/surfaces/schema.ts";
import type { WiringFactory } from "./context.ts";

const SURFACE_COMMANDS: readonly string[] = [
  showSurface.name,
  updateSurface.name,
];

export const uiSurfacesWiring: WiringFactory = () => ({
  name: "ui-surfaces",
  schemaStepsAfterTeams: [UI_SURFACES_SCHEMA_STEP],
  build(ctx) {
    // a2ui-harness-blocks가 handle에 잇는 구현으로 바꾼다.
    const gui: GuiSurfaces = NO_GUI_SURFACES;
    ctx.provide("guiSurfaces", gui);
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
