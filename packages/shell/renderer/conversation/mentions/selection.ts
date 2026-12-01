import { t } from "@lophn/i18n";
import type { SourceResult } from "../agent-tab-source.ts";
import type { DraftMention } from "../drafts.ts";
import type {
  MentionChoice,
  MentionSourceContext,
  MentionSourceSpec,
} from "./source.ts";

type PickedMention = Omit<DraftMention, "start" | "end">;

export function mentionOfChoice(
  source: MentionSourceSpec,
  choice: MentionChoice,
): PickedMention {
  return {
    source: source.id,
    id: choice.id,
    name: choice.name,
    ...(choice.kind === undefined ? {} : { kind: choice.kind }),
    ...(choice.uri === undefined ? {} : { uri: choice.uri }),
  };
}

export async function resolveMentionChoice(
  source: MentionSourceSpec,
  ctx: MentionSourceContext,
  choice: MentionChoice,
  signal: AbortSignal,
): Promise<SourceResult<PickedMention>> {
  if (source.way !== "content" || source.resolve === undefined) {
    return { ok: false, code: "unavailable" };
  }
  try {
    const resolved = await source.resolve(ctx, choice, signal);
    if (!resolved.ok) return resolved;
    return {
      ok: true,
      value: {
        ...mentionOfChoice(source, choice),
        uri: resolved.value.uri,
        ...(resolved.value.truncated ? { truncated: true as const } : {}),
        content: resolved.value,
      },
    };
  } catch {
    return { ok: false, code: "internal" };
  }
}

export function resolveMentionError(code: string, sourceTitle: string): string {
  if (code === "timeout" || code === "deadline_exceeded") {
    return t("conversation.error.mention-search-timeout");
  }
  if (code === "unavailable") {
    return t("conversation.error.mention-source-unavailable", {
      source: sourceTitle,
    });
  }
  return t("conversation.error.mention-resolve-failed");
}
