import { ok, type Result } from "../../../base/mod.ts";
import {
  type Catalog,
  KIT_CATALOG,
  KIT_CATALOG_ID,
  surfaceImageSources,
} from "../../../protocol/a2ui/mod.ts";
import { parseActor } from "../../../protocol/base/mod.ts";
import {
  MESSAGE_CONTENT_PURPOSE,
  serializeMessageContent,
} from "../../../protocol/lophn-agent/mod.ts";
import {
  showSurface,
  updateSurface,
} from "../../../protocol/lophn-agent/ui-surfaces.ts";
import type {
  AuthenticatedContext,
  Input,
  Sql,
} from "../../../protocol/server/mod.ts";
import type {
  CommandEnvelope,
  KnownSecretMatch,
} from "../../storage/ledger/mod.ts";
import { reject } from "../session/guards.ts";
import {
  type BodyPrepare,
  bodyTextRedactor,
  prepareBytes,
  rejected,
} from "../session/message-body.ts";
import { imageReferenced } from "../session/message-images.ts";
import { ledgerActorAllowed } from "./commands.ts";
import {
  baseOf,
  nextSurface,
  parseStored,
  redactMessages,
  redactUpdate,
  type SurfaceBase,
  showSurfaceId,
  surfaceContent,
} from "./content.ts";
import type { GuiSurfaces } from "./ports.ts";
import { latestSurface } from "./store.ts";

// `ShowSurface`·`UpdateSurface`가 writer에 가기 전의 길이다. 입력을 지금의 redaction으로 바꾸고, 마지막 판에 접어 검사하고,
// 저장될 본문 bytes를 blob으로 준비한다(writer command가 같은 값에서 같은 bytes를 다시 만든다). harness GUI 탭의
// 화면(`terminal`)은 ledger에 없어 검사한 판을 port로 handle에 넘기고 끝난다.

export type SurfaceDeps = {
  // ledger를 읽기 전용으로 짧게 열어 읽는다.
  snapshot<T>(
    read: (lookup: { sql: Pick<Sql, "get" | "all"> }) => T,
  ): Result<T>;
  relay(): BodyPrepare | undefined;
  known?(): KnownSecretMatch | undefined;
  gui: GuiSurfaces;
  appCatalogs(session: string): Promise<Result<Catalog[]>>;
};

type Request = Input<typeof showSurface> | Input<typeof updateSurface>;

export type SurfacePrepared =
  // writer에 보낼 봉투(입력이 redaction을 거친 값으로 바뀌었다).
  | { via: "ledger"; envelope: CommandEnvelope }
  // handle에 넘겼다. 답은 message가 없다.
  | {
      via: "gui";
      reply: { surface_id: string; revision: number; message: null };
    };

function requestOf(envelope: CommandEnvelope): Result<Request> {
  const route =
    envelope.command === showSurface.name ? showSurface : updateSurface;
  const shaped = route.input.safeParse(envelope.input);
  return shaped.success
    ? ok(shaped.data as Request)
    : rejected("invalid_input", "surface request is not valid");
}

export async function prepareSurface(
  deps: SurfaceDeps,
  ctx: AuthenticatedContext,
  envelope: CommandEnvelope,
): Promise<Result<SurfacePrepared>> {
  const parsed = requestOf(envelope);
  if (!parsed.ok) return parsed;
  const input = parsed.value;
  const surfaceId =
    "surface_id" in input ? input.surface_id : showSurfaceId(input);
  const redact = bodyTextRedactor(deps.known?.());

  // 접기의 base와 redaction을 거친 입력. 접은 결과가 두 길 모두에 쓰인다.
  const redacted = (base: SurfaceBase | null, catalogs: readonly Catalog[]) => {
    const safe =
      "messages" in input
        ? redactMessages(
            redact,
            input.messages,
            base?.state.catalogId ?? KIT_CATALOG_ID,
            catalogs,
          )
        : redactUpdate(
            redact,
            input,
            base?.state.catalogId ?? KIT_CATALOG_ID,
            catalogs,
          );
    if (safe === null) {
      return rejected("unavailable", "surface redaction did not finish");
    }
    return ok(
      "messages" in input
        ? ({ ...input, messages: safe } as Request)
        : (safe as Request),
    );
  };

  // 탭(`terminal`)으로 부르면 그 탭의 GUI 화면(handle)이고, 기록(`session`)으로 부르면 ledger다.
  if (input.terminal !== undefined) {
    const terminal = input.terminal;
    const caller = parseActor(ctx.actor);
    const latest = deps.gui.latest(terminal, surfaceId ?? "");
    if (latest === undefined) {
      return reject(
        "not_found",
        "this conversation is not open in a coding agent chat tab",
      );
    }
    if (
      (caller?.kind !== "agent" && caller?.kind !== "user") ||
      !deps.gui.allowed(
        terminal,
        caller.kind === "agent"
          ? { kind: "agent", id: caller.id }
          : { kind: "user" },
      )
    ) {
      return reject("forbidden", "this conversation takes no surface from you");
    }
    if (input.images !== undefined) {
      return reject(
        "invalid_input",
        "coding tabs use their own image attachments",
      );
    }
    const record = deps.gui.recordOf(terminal);
    const apps = record === null ? ok([]) : await deps.appCatalogs(record);
    if (!apps.ok) return apps;
    const catalogs = [KIT_CATALOG, ...apps.value];
    const base =
      latest === null ? null : baseOf(latest.revision, latest.messages);
    const safe = redacted(base, catalogs);
    if (!safe.ok) return safe;
    const terminalImages = new Set<string>();
    for (const source of surfaceImageSources(safe.value)) {
      if (!source.startsWith("file://")) continue;
      if (
        !(await deps.gui.hasImage(terminal, source.slice("file://".length)))
      ) {
        return reject(
          "invalid_input",
          "image is not attached to this coding tab",
        );
      }
      terminalImages.add(source);
    }
    const next = nextSurface(safe.value, base, catalogs, { terminalImages });
    if (!next.ok) return next;
    const posted = await deps.gui.post(terminal, next.value);
    if (!posted.ok) return posted;
    return ok({
      via: "gui",
      reply: {
        surface_id: next.value.surface_id,
        revision: next.value.revision,
        message: null,
      },
    });
  }

  const session = input.session;
  if (session === undefined) {
    return reject("invalid_input", "a surface needs a session or a terminal");
  }
  const allowed = ledgerActorAllowed(ctx.actor, session);
  if (!allowed.ok) return allowed;
  const apps = await deps.appCatalogs(session);
  if (!apps.ok) return apps;
  const catalogs = [KIT_CATALOG, ...apps.value];
  const read = deps.snapshot(({ sql }) => {
    const last =
      surfaceId === null ? null : latestSurface(sql, session, surfaceId);
    if (last?.invalid === true) {
      return reject("conflict", "the surface was hidden by a rewind");
    }
    const base =
      last === null ? null : baseOf(last.revision, parseStored(last.messages));
    const safe = redacted(base, catalogs);
    if (!safe.ok) return safe;
    const next = nextSurface(safe.value, base, catalogs, {
      images: (hash) => imageReferenced(sql, session, hash),
    });
    return next.ok ? ok({ input: safe.value, next: next.value }) : next;
  });
  if (!read.ok) return read;
  if (!read.value.ok) return read.value;
  const { input: safe, next } = read.value.value;
  const relay = deps.relay();
  if (relay === undefined) {
    return rejected("unavailable", "blob preparation is not available");
  }
  const prepared = await prepareBytes(
    relay,
    ctx,
    MESSAGE_CONTENT_PURPOSE,
    serializeMessageContent(
      surfaceContent(next.surface_id, next.revision, next.messages),
    ),
    "surface",
  );
  if (!prepared.ok) return prepared;
  return ok({ via: "ledger", envelope: { ...envelope, input: safe } });
}
