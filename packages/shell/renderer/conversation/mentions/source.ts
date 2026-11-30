import type { AcpSessionMeta } from "../../../../protocol/acp/mod.ts";
import type { MentionKind } from "../../../../protocol/lophn-agent/content-block.ts";
import type { PluginIcon } from "../../../../protocol/plugins/slots.ts";
import type { AgentTabSource, SourceResult } from "../agent-tab-source.ts";

// 내장 등록의 contribution은 "builtin:file", "builtin:cli"다.
export const MENTION_SOURCE_SLOT = "conversation.attachment_source";

export type MentionChoice = {
  id: string;
  name: string;
  kind?: MentionKind;
  uri?: string;
  detail?: string;
  icon?: PluginIcon;
};

export type MentionContent = {
  text: string;
  title: string;
  uri: string;
  truncated: boolean;
};

export type MentionSourceContext = {
  // 이 대화의 session. 첫 말 전이면 null이다.
  session: string | null;
  meta: AcpSessionMeta | null;
  source: Pick<AgentTabSource, "mentions">;
};

export interface MentionSourceSpec {
  // "file" | "cli" | "plugin.<plugin>.<기여 id>"
  id: string;
  title: string;
  icon: PluginIcon;
  hint: string | null;
  // inline: `@` 뒤 글로 바로 거른다(file, cli). picked: 한 줄로 서고 고른 뒤에 찾는다(plugin).
  menu: "inline" | "picked";
  // content면 고를 때 resolve한다.
  way: "reference" | "content";
  available(ctx: MentionSourceContext): boolean;
  search(
    ctx: MentionSourceContext,
    query: string,
    limit: number,
    signal: AbortSignal,
  ): Promise<SourceResult<readonly MentionChoice[]>>;
  resolve?(
    ctx: MentionSourceContext,
    choice: MentionChoice,
    signal: AbortSignal,
  ): Promise<SourceResult<MentionContent>>;
}
