import { err, ok, type Result } from "../../base/mod.ts";
import {
  ATTACHMENT_RESOLVE_MS,
  ATTACHMENT_SEARCH_MS,
  ATTACHMENT_TEXT_MAX_BYTES,
  attachmentResolveAnswerSchema,
  attachmentSearchAnswerSchema,
  type FailureCode,
  pluginsAttachmentResolve,
  pluginsAttachmentSearch,
} from "../../protocol/plugins/mod.ts";
import type { AuthenticatedContext } from "../../protocol/server/mod.ts";
import type { ReadHandler } from "../server/mod.ts";
import type { AskReason, PluginBackends } from "./backends.ts";
import type { PluginHost } from "./host.ts";
import type { PluginFailures } from "./records.ts";

// 켜진 plugin `attachment_source`의 찾기·풀기 route handler다.
// 이 컴퓨터의 사람 자격만 받고(기기·agent는 `forbidden`), 켜지고(`on`) 종류가 `attachment_source`인 기여만 backend에 묻는다.
// plugin에는 친 글·한도·고른 id만 건넨다(session·workspace·대화는 싣지 않는다).

export type PluginAttachmentDeps = {
  host: PluginHost;
  backends: PluginBackends;
  failures: PluginFailures;
  isDevice(who: AuthenticatedContext): boolean;
};

// UTF-8 byte 상한 안으로 code point 경계에서 자른다(UTF-16 surrogate 쌍을 가르지 않는다).
export function truncateUtf8(
  text: string,
  maxBytes: number,
): { text: string; truncated: boolean } {
  let bytes = 0;
  let i = 0;
  while (i < text.length) {
    const cp = text.codePointAt(i)!;
    const step = cp > 0xffff ? 2 : 1;
    const size = cp <= 0x7f ? 1 : cp <= 0x7ff ? 2 : cp <= 0xffff ? 3 : 4;
    if (bytes + size > maxBytes) {
      return { text: text.slice(0, i), truncated: true };
    }
    bytes += size;
    i += step;
  }
  return { text, truncated: false };
}

export function createPluginAttachmentHandlers(deps: PluginAttachmentDeps): {
  search: ReadHandler;
  resolve: ReadHandler;
} {
  const localHuman = (who: AuthenticatedContext): Result<void> => {
    if (who.actor !== "user") {
      return err({ code: "forbidden", message: "only the person may do this" });
    }
    return deps.isDevice(who)
      ? err({
          code: "forbidden",
          message: "only this computer's person may do this",
        })
      : ok(undefined);
  };

  const checkSource = (plugin: string, contribution: string): Result<void> => {
    const entry = deps.host.entry(plugin);
    const found = deps.host.contributionOf(plugin, contribution);
    if (entry?.state !== "on" || found?.kind !== "attachment_source") {
      return err({
        code: "not_found",
        message: `no attachment_source ${contribution} on plugin ${plugin}`,
      });
    }
    return ok(undefined);
  };

  const fail = (
    plugin: string,
    contribution: string,
    code: FailureCode,
    message: string,
  ) =>
    deps.failures.record({
      plugin,
      contribution,
      place: `attachment:${contribution}`,
      code,
      message,
    });

  const handleAskError = async (
    plugin: string,
    contribution: string,
    details: unknown,
    deadlineMs: number,
  ): Promise<Result<never>> => {
    const reason = (details as { reason?: AskReason } | undefined)?.reason;
    // 던진 handler는 `PluginBackends`의 `fail` 처리가 이미 한 줄 적었다.
    if (reason === "timeout") {
      await fail(
        plugin,
        contribution,
        "timeout",
        `attachment_source ${contribution} did not answer in ${deadlineMs} ms`,
      );
      return err({
        code: "unavailable",
        message: "plugin attachment source did not answer in time",
      });
    }
    if (reason !== "handler_threw") {
      await fail(
        plugin,
        contribution,
        "process_exited",
        `attachment_source ${contribution} could not be asked: the backend is not running`,
      );
    }
    return err({
      code: "unavailable",
      message:
        reason === "handler_threw"
          ? "plugin attachment source handler threw"
          : "plugin backend is not running",
    });
  };

  const search: ReadHandler = async (who, raw) => {
    const local = localHuman(who);
    if (!local.ok) return local;
    const { plugin, contribution, query, limit } =
      pluginsAttachmentSearch.input.parse(raw);
    const ready = checkSource(plugin, contribution);
    if (!ready.ok) return ready;

    const answered = await deps.backends.ask(
      plugin,
      {
        type: "attachment_search",
        contribution,
        query,
        limit,
        deadline_ms: ATTACHMENT_SEARCH_MS,
      },
      ATTACHMENT_SEARCH_MS,
    );
    if (!answered.ok) {
      return await handleAskError(
        plugin,
        contribution,
        answered.error.details,
        ATTACHMENT_SEARCH_MS,
      );
    }

    const parsed = attachmentSearchAnswerSchema.safeParse(answered.value);
    if (!parsed.success) {
      await fail(
        plugin,
        contribution,
        "result_invalid",
        `attachment_search ${contribution}: ${parsed.error.issues
          .map((issue) =>
            issue.path.length === 0
              ? issue.message
              : `${issue.path.join(".")}: ${issue.message}`,
          )
          .join("; ")}`,
      );
      return err({
        code: "unavailable",
        message: "plugin attachment_search returned an invalid answer",
      });
    }

    return ok({ items: parsed.data.items.slice(0, limit) });
  };

  const resolve: ReadHandler = async (who, raw) => {
    const local = localHuman(who);
    if (!local.ok) return local;
    const { plugin, contribution, id } =
      pluginsAttachmentResolve.input.parse(raw);
    const ready = checkSource(plugin, contribution);
    if (!ready.ok) return ready;

    const answered = await deps.backends.ask(
      plugin,
      {
        type: "attachment_resolve",
        contribution,
        id,
        deadline_ms: ATTACHMENT_RESOLVE_MS,
      },
      ATTACHMENT_RESOLVE_MS,
    );
    if (!answered.ok) {
      return await handleAskError(
        plugin,
        contribution,
        answered.error.details,
        ATTACHMENT_RESOLVE_MS,
      );
    }

    const parsed = attachmentResolveAnswerSchema.safeParse(answered.value);
    if (!parsed.success) {
      await fail(
        plugin,
        contribution,
        "result_invalid",
        `attachment_resolve ${contribution}: ${parsed.error.issues
          .map((issue) =>
            issue.path.length === 0
              ? issue.message
              : `${issue.path.join(".")}: ${issue.message}`,
          )
          .join("; ")}`,
      );
      return err({
        code: "unavailable",
        message: "plugin attachment_resolve returned an invalid answer",
      });
    }

    const cut = truncateUtf8(parsed.data.text, ATTACHMENT_TEXT_MAX_BYTES);
    const truncated = cut.truncated || parsed.data.truncated === true;
    const uri =
      parsed.data.url ??
      `lophn-attachment:plugin.${plugin}.${contribution}/${encodeURIComponent(id)}`;
    return ok({
      text: cut.text,
      title: parsed.data.title,
      uri,
      truncated,
    });
  };

  return { search, resolve };
}
