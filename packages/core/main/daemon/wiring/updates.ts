// 통합 작업 공간 업데이트(`update.status`, `update.decide`, `update.record`)와
// `workspace_update_needed` Inbox 알림 갱신을 조립한다.
import { readFile } from "node:fs/promises";
import {
  createIdSource,
  err,
  errorCode,
  type IdSource,
  ok,
  type Result,
} from "../../../../base/mod.ts";
import type { NoticeRecordInput } from "../../../../protocol/apps/notice.ts";
import type { AppSdkStatus } from "../../../../protocol/apps/sdk-status.ts";
import {
  PLATFORM_NOTE_AREAS,
  type PlatformNoteSummary,
  workspaceUpdateDecide,
  workspaceUpdateRecord,
  workspaceUpdateStatus,
} from "../../../../protocol/apps/updates.ts";
import {
  type FollowUpWorkspace,
  type Id,
  parseActor,
} from "../../../../protocol/base/mod.ts";
import type {
  AuthenticatedContext,
  Input,
  Sql,
} from "../../../../protocol/server/mod.ts";
import { BUNDLED_SKILLS_ROOT } from "../../../agent-workspaces/skills/root.ts";
import { UPDATE_RECORD_CONTEXT } from "../../../apps/sdk-status/decide.ts";
import {
  recordWorkspaceUpdates,
  WORKSPACE_UPDATE_NOTICE_KEY,
} from "../../../apps/sdk-status/detect.ts";
import {
  readSdkStatus,
  refuseReleasedElsewhere,
  type SdkStatusDeps,
} from "../../../apps/sdk-status/status.ts";
import {
  listFollowUps,
  loadLastPlatformReview,
} from "../../../follow-ups/mod.ts";
import {
  type BodyPrepare,
  redactBlocks,
} from "../../../lophn-agent/session/message-body.ts";
import {
  loadSession,
  workspaceOf,
} from "../../../lophn-agent/session/model.ts";
import {
  type KnownSecretMatch,
  openConnection,
  type Writer,
} from "../../../storage/ledger/mod.ts";
import {
  createProductRedactor,
  type WiringContext,
  type WiringFactory,
} from "./context.ts";
import { prepareBodies } from "./router.ts";
import { readWorkspaceSnapshot } from "./workspace-reader.ts";

type Query = Pick<Sql, "get" | "all">;
type UpdateStatusOutput = typeof workspaceUpdateStatus.output._output;
type PreparedOperation = Input<
  typeof workspaceUpdateRecord
>["operations"][number];
type PreparedItem = {
  id: string;
  title: string;
  proposal: string;
  source_ref?: string;
};

const PLATFORM_BREAKING = /^Breaking:[ \t]*(yes|no)(?:$|[\s.,:;—–(-])/m;
const PLATFORM_AREAS_LINE = /^Areas:[ \t]*(.*)$/m;
const HEADING_LINE = /^#\s+(.+)$/m;
const PLATFORM_AREA_SET = new Set<string>(PLATFORM_NOTE_AREAS);

const OWNERSHIP_SPLIT_NOTE =
  "When cleaning up outdated workaround rules: edit what you own (your memory via `agent.memory`, generated skills) directly and report what you changed; for user-owned LOPHN.md, propose edits or removals only and do not edit it directly.";

function hasTable(sql: Query, name: string): boolean {
  return (
    sql.get(
      "SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = ?",
      [name],
    ) !== undefined
  );
}

// P12 경계: update.status는 user·machine·Home agent만, update.decide는 user·Home agent만 부른다.
export function isUpdateActorAllowed(
  sql: Query,
  actorHeader: string,
  conditions: Readonly<Record<string, unknown>>,
  allowMachine: boolean,
): boolean {
  const actor = parseActor(actorHeader);
  if (actor === undefined) return false;
  if (actor.kind === "user") return true;
  if (allowMachine && actor.kind === "machine") return true;
  if (actor.kind !== "agent") return false;
  if (conditions["project"] !== undefined || conditions["app"] !== undefined) {
    return false;
  }
  const row = loadSession({ sql }, actor.id);
  if (row === undefined) return false;
  return workspaceOf(row) === null;
}

// `skills/update/platform-notes.json`과 `note-<id>.md` 메타데이터를 읽는다. 파일이 없으면 빈 목록으로 물러난다.
export async function readPlatformNotes(
  skillsRoot = BUNDLED_SKILLS_ROOT,
): Promise<PlatformNoteSummary[]> {
  const manifestPath = `${skillsRoot}/update/platform-notes.json`;
  let raw: string;
  try {
    raw = await readFile(manifestPath, "utf8");
  } catch (cause) {
    if (errorCode(cause) === "ENOENT") return [];
    throw cause;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const ids = parsed.filter(
    (entry): entry is string => typeof entry === "string" && entry.length > 0,
  );
  const notes: PlatformNoteSummary[] = [];
  for (const id of ids) {
    const relPath = `note-${id}.md`;
    let text = "";
    try {
      text = await readFile(`${skillsRoot}/update/${relPath}`, "utf8");
    } catch (cause) {
      if (errorCode(cause) !== "ENOENT") throw cause;
    }
    const breaking = PLATFORM_BREAKING.exec(text)?.[1] === "yes";
    const rawAreas = PLATFORM_AREAS_LINE.exec(text)?.[1]?.trim() ?? "";
    const parsedAreas = rawAreas
      .split(",")
      .map((part) => part.trim())
      .filter((area): area is PlatformNoteSummary["areas"][number] =>
        PLATFORM_AREA_SET.has(area),
      );
    const title = HEADING_LINE.exec(text)?.[1]?.trim() || id;
    notes.push({
      id,
      breaking,
      areas: parsedAreas.length > 0 ? parsedAreas : ["home"],
      title,
      note_path: relPath,
    });
  }
  return notes;
}

export function unreviewedPlatformNotes(
  allNotes: readonly PlatformNoteSummary[],
  through: string | null,
): PlatformNoteSummary[] {
  if (through === null) return [...allNotes];
  const at = allNotes.findIndex((note) => note.id === through);
  if (at === -1) return [...allNotes];
  return allNotes.slice(at + 1);
}

export type UpdateStatusDeps = {
  sql: Query;
  dataRoot: string;
  skillsRoot?: string;
  peers: SdkStatusDeps["peers"];
};

export async function readUpdateStatus(
  deps: UpdateStatusDeps,
): Promise<Result<UpdateStatusOutput & { all_notes: PlatformNoteSummary[] }>> {
  const skillsRoot = deps.skillsRoot ?? BUNDLED_SKILLS_ROOT;
  const [appsResult, snapshotResult, allNotes] = await Promise.all([
    readSdkStatus({
      dataRoot: deps.dataRoot,
      notesRoot: `${skillsRoot}/migrate-sdk`,
      sql: deps.sql,
      peers: deps.peers,
    }),
    readWorkspaceSnapshot({ sql: deps.sql, dataRoot: deps.dataRoot }),
    readPlatformNotes(skillsRoot),
  ]);
  if (!appsResult.ok) return appsResult;
  if (!snapshotResult.ok) return snapshotResult;

  const lastPlatform = hasTable(deps.sql, "platform_reviews")
    ? loadLastPlatformReview(deps.sql)
    : null;
  const through = lastPlatform?.through ?? null;
  const latest = allNotes.at(-1)?.id ?? null;
  const unreviewed = unreviewedPlatformNotes(allNotes, through);
  const open_follow_ups = hasTable(deps.sql, "follow_up_items")
    ? listFollowUps(deps.sql, { state: "open" })
    : [];

  return ok({
    apps: appsResult.value,
    // workflow에는 SDK 판이 없다. protocol의 칸이 남아 있는 동안 빈 목록으로 채운다.
    workflows: [],
    platform: { through, latest, unreviewed },
    open_follow_ups,
    workspace_summary: snapshotResult.value.summary,
    all_notes: allNotes,
  });
}

function formatFollowUpItems(items: readonly PreparedItem[]): string[] {
  if (items.length === 0) return [];
  const lines = [
    "",
    'When you finish each follow-up item below, report its result with `lophn follow-up report <id> --state done|changed|skipped --outcome "<one line>"`:',
  ];
  for (const item of items) {
    lines.push(
      `- ${item.id}: ${item.title}`,
      `  ${item.proposal.replaceAll("\n", "\n  ")}`,
      ...(item.source_ref !== undefined ? [`  ref: ${item.source_ref}`] : []),
    );
  }
  return lines;
}

export function appSdkUpdateBody(
  status: AppSdkStatus,
  items: readonly PreparedItem[],
): string {
  const moves = status.sdks.filter((sdk) => sdk.level !== "current");
  const lines = [
    "SDK update for this app, handed over by lophn at Home via /update. Follow the migrate-sdk skill.",
    "",
  ];
  if (moves.length === 0) {
    lines.push("No SDK version change is needed.");
  } else {
    lines.push(
      "Move these SDK packages (pinned -> target) and read their notes:",
    );
    for (const sdk of moves) {
      lines.push(
        `- ${sdk.sdk}: ${sdk.pinned} -> ${sdk.current}${sdk.level === "required" ? " (required: the app does not start or soon will not)" : ""}`,
        `  notes: ${sdk.notes.join(", ")}`,
      );
    }
  }
  lines.push("", OWNERSHIP_SPLIT_NOTE, ...formatFollowUpItems(items));
  return lines.join("\n");
}

export function platformUpdateBody(
  through: string,
  workspace: FollowUpWorkspace | null,
  items: readonly PreparedItem[],
): string {
  const scopeNote =
    workspace === null
      ? "For global runtime: custom agents, update their definitions with agent.update if needed."
      : "For workspace-scoped runtime: custom agents in this workspace, update their definitions with agent.update if needed.";
  const lines = [
    `Platform update follow-up (through ${through}), handed over via /update.`,
    "",
    OWNERSHIP_SPLIT_NOTE,
    scopeNote,
    ...formatFollowUpItems(items),
  ];
  return lines.join("\n");
}

function hasOpenWorkspaceUpdateNotice(sql: Query): boolean {
  if (!hasTable(sql, "notices")) return false;
  return (
    sql.get(
      `SELECT 1 AS ok FROM notices
       WHERE source = 'program' AND coalesce(app, '') = ''
         AND (key = ? OR kind = 'workspace_update_needed')
         AND read_at IS NULL
       LIMIT 1`,
      [WORKSPACE_UPDATE_NOTICE_KEY],
    ) !== undefined
  );
}

export async function refreshWorkspaceUpdateNotice(
  deps: UpdateStatusDeps & {
    noticeRecorder: (
      input: NoticeRecordInput,
    ) => Promise<Result<{ id: string }>>;
  },
): Promise<Result<unknown> | null> {
  const status = await readUpdateStatus(deps);
  if (!status.ok) return status;
  return await recordWorkspaceUpdates(
    {
      apps: status.value.apps,
      workflows: status.value.workflows,
      unreviewedNotes: status.value.platform.unreviewed.length,
      hasOpenNotice: () => hasOpenWorkspaceUpdateNotice(deps.sql),
    },
    deps.noticeRecorder,
  );
}

export type UpdateDecideDeps = {
  // 그 session이 지금 도는 turn이다(자격에 turn이 없다).
  sessionTurn(session: string): string | null;
  openSql(): Result<{ sql: Query; close(): void }>;
  dataRoot: string;
  peers: SdkStatusDeps["peers"];
  skillsRoot?: string;
  writer(): Writer;
  ids: IdSource;
  bodyPrepare?(): BodyPrepare | undefined;
  knownSecrets?(): KnownSecretMatch | undefined;
  noticeRecorder?():
    | ((input: NoticeRecordInput) => Promise<Result<{ id: string }>>)
    | undefined;
  onNoticeError?(message: string): void;
};

export function updateDecideHandler(deps: UpdateDecideDeps) {
  return async (
    ctx: AuthenticatedContext,
    raw: unknown,
  ): Promise<Result<unknown>> => {
    const parsed = workspaceUpdateDecide.input.safeParse(raw);
    if (!parsed.success) {
      return err({
        code: "invalid_input",
        message: "invalid update decide input",
      });
    }
    const actor = parseActor(ctx.actor);
    if (
      actor === undefined ||
      (actor.kind !== "agent" && actor.kind !== "user")
    ) {
      return err({
        code: "forbidden",
        message: "only user or Home agent decides workspace updates",
      });
    }

    const opened = deps.openSql();
    if (!opened.ok) {
      return err({ code: "unavailable", message: "ledger is unavailable" });
    }
    let statusData: UpdateStatusOutput & { all_notes: PlatformNoteSummary[] };
    try {
      if (
        !isUpdateActorAllowed(
          opened.value.sql,
          ctx.actor,
          ctx.conditions,
          false,
        )
      ) {
        return err({
          code: "forbidden",
          message: "only user or Home agent decides workspace updates",
        });
      }
      const loaded = await readUpdateStatus({
        sql: opened.value.sql,
        dataRoot: deps.dataRoot,
        skillsRoot: deps.skillsRoot,
        peers: deps.peers,
      });
      if (!loaded.ok) return loaded;
      statusData = loaded.value;
    } finally {
      opened.value.close();
    }

    const appById = new Map(statusData.apps.map((app) => [app.app, app]));
    const knownNotes = new Set(statusData.all_notes.map((n) => n.id));
    const redactor = createProductRedactor(deps.knownSecrets?.());

    const redactTextBody = (
      text: string,
    ): Result<{ type: "text"; text: string }[]> => {
      const safe = redactBlocks(redactor, [{ type: "text", text }]);
      if (safe === null) {
        return err({
          code: "unavailable",
          message: "update handoff redaction did not finish",
        });
      }
      return ok(safe as { type: "text"; text: string }[]);
    };

    const operations: PreparedOperation[] = [];
    const bodiesToPrepare: { type: "text"; text: string }[][] = [];

    for (const decision of parsed.data.decisions) {
      if (decision.kind === "app_sdk") {
        const status = appById.get(decision.app);
        if (status === undefined) {
          return err({ code: "not_found", message: "app not found" });
        }
        const items: PreparedItem[] = (decision.items ?? []).map((item) => ({
          ...item,
          id: deps.ids.newId("fup"),
        }));
        if (decision.decision === "leave") {
          if (items.length > 0) {
            return err({
              code: "invalid_input",
              message: "items belong to an update",
            });
          }
          if (status.sdks.some((sdk) => sdk.level === "required")) {
            return err({
              code: "invalid_input",
              message:
                "a required SDK update cannot be left: decide update for this app",
            });
          }
        } else {
          const elsewhere = refuseReleasedElsewhere(status);
          if (!elsewhere.ok) return elsewhere;
          if (
            items.length === 0 &&
            status.sdks.every((sdk) => sdk.level === "current")
          ) {
            return err({
              code: "invalid_input",
              message:
                "nothing to update: every SDK is current and no item is chosen",
            });
          }
        }
        const through = Object.fromEntries(
          status.sdks.map((sdk) => [sdk.sdk, sdk.current]),
        );
        if (decision.decision === "update") {
          const body = redactTextBody(appSdkUpdateBody(status, items));
          if (!body.ok) return body;
          bodiesToPrepare.push(body.value);
          operations.push({
            kind: "app_sdk",
            app: decision.app,
            decision: "update",
            through,
            items,
            body: body.value,
          });
        } else {
          operations.push({
            kind: "app_sdk",
            app: decision.app,
            decision: "leave",
            through,
            items,
          });
        }
      } else if (decision.kind === "flow_sdk") {
        return err({
          code: "invalid_input",
          message: "workflows no longer have an SDK version",
        });
      } else {
        if (knownNotes.size > 0 && !knownNotes.has(decision.through)) {
          return err({
            code: "invalid_input",
            message: `unknown platform note id: ${decision.through}`,
          });
        }
        const handoffs: Extract<
          PreparedOperation,
          { kind: "platform" }
        >["handoffs"] = [];
        for (const handoff of decision.handoffs ?? []) {
          const items: PreparedItem[] = handoff.items.map((item) => ({
            ...item,
            id: deps.ids.newId("fup"),
          }));
          const body = redactTextBody(
            platformUpdateBody(decision.through, handoff.workspace, items),
          );
          if (!body.ok) return body;
          if (handoff.workspace !== null || actor.kind === "user") {
            bodiesToPrepare.push(body.value);
          }
          handoffs.push({
            workspace: handoff.workspace,
            items,
            body: body.value,
          });
        }
        operations.push({
          kind: "platform",
          through: decision.through,
          handoffs,
        });
      }
    }

    const relay = deps.bodyPrepare?.();
    if (bodiesToPrepare.length > 0 && relay !== undefined) {
      const prepared = await prepareBodies(
        relay,
        UPDATE_RECORD_CONTEXT,
        bodiesToPrepare,
      );
      if (!prepared.ok) return prepared;
    }

    const done = await deps.writer().command(UPDATE_RECORD_CONTEXT, {
      command: workspaceUpdateRecord.name,
      input: {
        session: actor.kind === "agent" ? (actor.id as Id<"ses">) : null,
        turn:
          actor.kind === "agent"
            ? ((deps.sessionTurn(actor.id) ?? null) as Id<"trn"> | null)
            : null,
        operations,
      },
      idempotency_key: deps.ids.newId("sdr"),
      compare: {},
      prepared: [],
    });
    if (!done.ok) return done;

    // 결정 commit 직후 `workspace_update_needed` 알림을 최신 건수로 갱신(모두 0이면 자동 해소)한다.
    const noticeRecorder = deps.noticeRecorder?.();
    if (noticeRecorder !== undefined) {
      const reopened = deps.openSql();
      if (reopened.ok) {
        try {
          const refreshed = await refreshWorkspaceUpdateNotice({
            sql: reopened.value.sql,
            dataRoot: deps.dataRoot,
            skillsRoot: deps.skillsRoot,
            peers: deps.peers,
            noticeRecorder,
          });
          if (refreshed !== null && !refreshed.ok) {
            deps.onNoticeError?.(refreshed.error.message);
          }
        } catch (thrown) {
          deps.onNoticeError?.(String(thrown));
        } finally {
          reopened.value.close();
        }
      }
    }

    return ok(done.value.result);
  };
}

export function withUpdateDecide(
  writer: Writer,
  handler: ReturnType<typeof updateDecideHandler>,
): Writer {
  return {
    ...writer,
    async command(ctx, envelope) {
      if (envelope.command !== workspaceUpdateDecide.name) {
        return await writer.command(ctx, envelope);
      }
      const handled = await handler(ctx, envelope.input);
      if (!handled.ok) return handled;
      return ok({
        result: handled.value,
        replayed: false,
        first_seq: null,
        last_seq: null,
      });
    },
  };
}

// 폴더 wiring이 서기 전이나 폴더가 없으면 다른 기계를 모르는 것이다.
export function sdkPeersOf(
  ctx: Pick<WiringContext, "peek">,
): SdkStatusDeps["peers"] {
  return (app) => ctx.peek.machineRecords?.sdkPeers(app) ?? [];
}

// 이 기계의 ledger로 통합 업데이트 알림을 다시 센다. 기동과 release가 켜진 뒤에 부른다.
export async function refreshUpdateNotice(
  ctx: Pick<WiringContext, "ledgerPath" | "root" | "noticeRecorder" | "peek">,
): Promise<Result<unknown> | null> {
  const opened = openConnection(ctx.ledgerPath);
  if (!opened.ok) return opened;
  try {
    return await refreshWorkspaceUpdateNotice({
      sql: opened.value.sql,
      dataRoot: ctx.root.path,
      peers: sdkPeersOf(ctx),
      noticeRecorder: ctx.noticeRecorder,
    });
  } finally {
    opened.value.close();
  }
}

export const updatesWiring: WiringFactory = () => ({
  name: "updates",
  operations: () => [
    { name: workspaceUpdateRecord.name, actors: ["machine"], kind: "command" },
  ],
  records: () => [UPDATE_RECORD_CONTEXT],
  build(ctx) {
    const ids = createIdSource({ clock: ctx.clock, random: ctx.random });
    const statusRouteKey = `${workspaceUpdateStatus.resource}/${workspaceUpdateStatus.method}`;

    const decide = updateDecideHandler({
      sessionTurn: (session) => ctx.sessionActivity.turnOf(session),
      openSql: () => openConnection(ctx.ledgerPath),
      dataRoot: ctx.root.path,
      peers: sdkPeersOf(ctx),
      writer: () => ctx.writer,
      ids,
      bodyPrepare: () => ctx.peek.bodyPrepare,
      knownSecrets: () => ctx.peek.knownSecrets,
      noticeRecorder: () => ctx.peek.noticeRecorder,
      onNoticeError: (message) =>
        ctx.telemetry.logger.error({
          component: "updates",
          event: "workspace_update_notice_refresh_failed",
          fields: { message },
        }),
    });

    // 제품 판·SDK 판·플랫폼 메모가 바뀐 기동마다 통합 `workspace_update_needed` 알림을 갱신한다.
    ctx.productStartListeners.push(async (start) => {
      if (!start.changed && !start.sdksChanged) return;
      const refreshed = await refreshUpdateNotice(ctx);
      if (refreshed !== null && !refreshed.ok) {
        throw new Error(refreshed.error.message);
      }
    });

    return ok({
      writer: (inner) => withUpdateDecide(inner, decide),
      memory: [
        [
          statusRouteKey,
          async (auth, raw) => {
            const parsed = workspaceUpdateStatus.input.safeParse(raw ?? {});
            if (!parsed.success) {
              return err({
                code: "invalid_input",
                message: "invalid update status input",
              });
            }
            const opened = openConnection(ctx.ledgerPath);
            if (!opened.ok) {
              return err({
                code: "unavailable",
                message: "ledger is unavailable",
              });
            }
            try {
              if (
                !isUpdateActorAllowed(
                  opened.value.sql,
                  auth.actor,
                  auth.conditions,
                  true,
                )
              ) {
                return err({
                  code: "forbidden",
                  message: "only user or Home agent reads workspace updates",
                });
              }
              const loaded = await readUpdateStatus({
                sql: opened.value.sql,
                dataRoot: ctx.root.path,
                peers: sdkPeersOf(ctx),
              });
              if (!loaded.ok) return loaded;
              const { all_notes: _allNotes, ...output } = loaded.value;
              return ok(output);
            } finally {
              opened.value.close();
            }
          },
        ],
      ],
    });
  },
});
