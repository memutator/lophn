// 내장 `@` source 둘(`file`, `cli`). `plugins/builtins.ts`가 등록하므로 화면 component를 import하지 않는다.
import { t } from "@lophn/i18n";
import type { MentionCandidate } from "../../../../protocol/acp/mentions.ts";
import type { SlotRegistration } from "../../../../protocol/plugins/mod.ts";
import type { SourceResult } from "../agent-tab-source.ts";
import {
  MENTION_SOURCE_SLOT,
  type MentionChoice,
  type MentionSourceContext,
  type MentionSourceSpec,
} from "./source.ts";

function toChoice(candidate: MentionCandidate): MentionChoice {
  return {
    id: candidate.id,
    name: candidate.name,
    kind: candidate.kind,
    ...(candidate.uri === undefined ? {} : { uri: candidate.uri }),
    ...(candidate.detail === undefined ? {} : { detail: candidate.detail }),
  };
}

async function searchBuiltin(
  ctx: MentionSourceContext,
  source: "file" | "cli",
  query: string,
  limit: number,
  signal: AbortSignal,
): Promise<SourceResult<readonly MentionChoice[]>> {
  if (signal.aborted || ctx.source.mentions === undefined) {
    return { ok: true, value: [] };
  }
  const result = await ctx.source.mentions(ctx.session, {
    source,
    query,
    limit,
  });
  if (!result.ok) return result;
  return { ok: true, value: result.value.map(toChoice) };
}

const FILE_SOURCE: MentionSourceSpec = {
  id: "file",
  get title() {
    return t("conversation.label.mention-source-files");
  },
  icon: "file-text",
  hint: null,
  menu: "inline",
  way: "reference",
  available: () => true,
  search: (ctx, query, limit, signal) =>
    searchBuiltin(ctx, "file", query, limit, signal),
};

const CLI_SOURCE: MentionSourceSpec = {
  id: "cli",
  get title() {
    return t("conversation.label.mention-source-cli");
  },
  icon: "sparkles",
  hint: null,
  menu: "inline",
  way: "reference",
  available: (ctx) => ctx.meta?.capabilities.mention_items === true,
  search: (ctx, query, limit, signal) =>
    searchBuiltin(ctx, "cli", query, limit, signal),
};

export const MENTION_BUILTIN_REGISTRATIONS: readonly SlotRegistration[] = [
  {
    slot: MENTION_SOURCE_SLOT,
    owner: { kind: "builtin" },
    contribution: "builtin:file",
    priority: 200,
    render: FILE_SOURCE,
  },
  {
    slot: MENTION_SOURCE_SLOT,
    owner: { kind: "builtin" },
    contribution: "builtin:cli",
    priority: 100,
    render: CLI_SOURCE,
  },
];
