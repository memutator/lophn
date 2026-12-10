import { ok, type Result } from "../../../base/mod.ts";
import {
  appCatalog,
  appOfCatalog,
  foldSurface,
  KIT_CATALOG,
} from "../../../protocol/a2ui/mod.ts";
import { parseActor } from "../../../protocol/base/mod.ts";
import {
  showSurface,
  updateSurface,
} from "../../../protocol/lophn-agent/ui-surfaces.ts";
import type {
  CommandDefinition,
  Input,
  RequestContext,
  Tx,
} from "../../../protocol/server/mod.ts";
import { loadActiveDeclaration } from "../../apps/releases/store.ts";
import { reject, sessionNotFound } from "../session/guards.ts";
import { bodyBlob, insertAgentMessage } from "../session/message-commands.ts";
import {
  imageReferenced,
  registerPreparedImageRefs,
} from "../session/message-images.ts";
import { loadSession } from "../session/model.ts";
import {
  baseOf,
  nextSurface,
  parseStored,
  showSurfaceId,
  surfaceContent,
} from "./content.ts";
import { insertRevision, latestSurface } from "./store.ts";

// agent가 대화에 surface를 올리는 ledger 길의 writer command다. 판 번호와 검사를 이 한 곳에서 지킨다.
// 본문은 core가 redaction을 거쳐 blob으로 준비해 두었다(wiring/ui-surfaces.ts): 이 command가 같은 값에서 같은 bytes를
// 다시 만들어 영구 참조를 등록하고, 준비한 뒤 마지막 판이 바뀌었으면 bytes가 달라 등록이 거절된다(conflict).

/** ledger session에 올릴 수 있는 쪽: 그 session 자신의 agent뿐이다. 사람은 agent의 대화에 agent 답을 꾸며 넣지 못한다. */
export function ledgerActorAllowed(
  actor: string,
  session: string,
): Result<void> {
  const parsed = parseActor(actor);
  return parsed?.kind === "agent" && parsed.id === session
    ? ok(undefined)
    : reject(
        "forbidden",
        "only the session's own agent shows a surface in its conversation",
      );
}

function post(
  tx: Tx,
  ctx: RequestContext,
  input: Input<typeof showSurface> | Input<typeof updateSurface>,
): Result<{ surface_id: string; revision: number; message: string }> {
  // 탭(`terminal`)으로 부른 surface는 writer에 오기 전에 handle로 갔다. 여기 오는 것은 기록(`session`)뿐이다.
  const session = input.session;
  if (session === undefined) {
    return reject("invalid_input", "a ledger surface needs a session");
  }
  const allowed = ledgerActorAllowed(ctx.actor, session);
  if (!allowed.ok) return allowed;
  if (loadSession(tx, session) === undefined) return sessionNotFound();
  const turn = tx.sql.get(
    "select id from turns where session = ? and state = 'running'",
    [session],
  );
  if (turn === undefined) return reject("conflict", "no turn is running");

  const surfaceId =
    "surface_id" in input ? input.surface_id : showSurfaceId(input);
  const last =
    surfaceId === null ? null : latestSurface(tx.sql, session, surfaceId);
  // 읽을 수 없는 판(rewind가 숨김)은 그 id로 더 올리지 못한다. agent는 새 surface_id로 다시 보인다.
  if (last?.invalid === true) {
    return reject("conflict", "the surface was hidden by a rewind");
  }
  const base =
    last === null ? null : baseOf(last.revision, parseStored(last.messages));
  const folded = "messages" in input ? foldSurface(input.messages) : null;
  const components = folded?.ok
    ? [...folded.value.components.values()]
    : [
        ...(base?.state.components.values() ?? []),
        ...("components" in input ? (input.components ?? []) : []),
      ];
  const catalogIds = new Set([
    folded?.ok ? folded.value.catalogId : base?.state.catalogId,
    ...components.map((component) => component["@catalogId"]),
  ]);
  const catalogs = [KIT_CATALOG];
  for (const id of catalogIds) {
    const app = appOfCatalog(id);
    if (app === undefined) continue;
    const active = loadActiveDeclaration(tx.sql, app);
    if (!active.ok) return active;
    const declared = active.value?.declaration.components;
    if (declared?.length) catalogs.push(appCatalog(app, declared));
  }
  const next = nextSurface(input, base, catalogs, {
    images: (hash) => imageReferenced(tx.sql, session, hash),
  });
  if (!next.ok) return next;

  const message = tx.newId("msg");
  const body = bodyBlob(
    ctx.principal,
    surfaceContent(
      next.value.surface_id,
      next.value.revision,
      next.value.messages,
    ),
  );
  const written = insertAgentMessage(tx, {
    id: message,
    session,
    turn: String(turn["id"]),
    body,
  });
  // 준비한 뒤 마지막 판이 바뀌었다(다른 update가 먼저 들어갔다): 본문이 달라 준비 증거가 없다.
  if (!written.ok) {
    return reject(
      "conflict",
      "the surface changed while it was being prepared",
    );
  }
  const attached = registerPreparedImageRefs(
    tx,
    message,
    written.value,
    ctx.principal,
    input.images ?? [],
  );
  if (!attached.ok) return attached;
  insertRevision(tx.sql, {
    session,
    surface_id: next.value.surface_id,
    revision: next.value.revision,
    message,
    messages: JSON.stringify(next.value.messages),
  });
  return ok({
    surface_id: next.value.surface_id,
    revision: next.value.revision,
    message,
  });
}

export function createSurfaceCommands(): {
  show: CommandDefinition<typeof showSurface>;
  update: CommandDefinition<typeof updateSurface>;
} {
  return {
    show: {
      route: showSurface,
      handle(tx, ctx, input) {
        const done = post(tx, ctx, input);
        // 새 surface의 판은 늘 1이다(같은 id가 있으면 post가 conflict로 거절한다).
        return done.ok ? ok({ ...done.value, revision: 1 as const }) : done;
      },
    },
    update: {
      route: updateSurface,
      handle: (tx, ctx, input) => post(tx, ctx, input),
    },
  };
}
