// 기계가 가진 plugin의 `attachment_source` 기여 하나를 `conversation.attachment_source` slot 등록 하나로 옮긴다.
// search·resolve는 늘 이 창의 core(사람이 앉은 컴퓨터)에 묻는다: 다른 컴퓨터의 session을 보고 있어도 이 컴퓨터의 plugin이 답한다.
import {
  type PluginIcon,
  pluginsAttachmentResolve,
  pluginsAttachmentSearch,
} from "../../../protocol/plugins/mod.ts";
import {
  MENTION_SOURCE_SLOT,
  type MentionChoice,
  type MentionContent,
  type MentionSourceSpec,
} from "../conversation/mentions/source.ts";
import { readRoute } from "../desktop/connection/core-read.ts";
import type { Converter } from "./converters.ts";

const DEFAULT_ATTACHMENT_SOURCE_ICON: PluginIcon = "puzzle";

export const attachmentSourceConverter: Converter<"attachment_source"> = (
  contribution,
  ctx,
) => {
  const core = ctx.core;
  if (core === undefined) return [];

  const spec: MentionSourceSpec = {
    id: `plugin.${ctx.plugin}.${contribution.id}`,
    title: contribution.title,
    icon: contribution.icon ?? DEFAULT_ATTACHMENT_SOURCE_ICON,
    hint: contribution.hint ?? null,
    menu: "picked",
    way: "content",
    available: () => true,
    async search(_sourceCtx, query, limit, signal) {
      if (signal.aborted) return { ok: true, value: [] };
      const res = await readRoute(core, pluginsAttachmentSearch, {
        plugin: ctx.plugin,
        contribution: contribution.id,
        query,
        limit,
      });
      if (signal.aborted) return { ok: true, value: [] };
      if (!res.ok) return { ok: false, code: res.code ?? "unavailable" };
      return {
        ok: true,
        value: res.value.items.map(
          (item): MentionChoice => ({
            id: item.id,
            name: item.title,
            ...(item.description === undefined
              ? {}
              : { detail: item.description }),
            ...(item.icon === undefined ? {} : { icon: item.icon }),
          }),
        ),
      };
    },
    async resolve(_sourceCtx, choice, signal) {
      if (signal.aborted) return { ok: false, code: "cancelled" };
      const res = await readRoute(core, pluginsAttachmentResolve, {
        plugin: ctx.plugin,
        contribution: contribution.id,
        id: choice.id,
      });
      if (signal.aborted) return { ok: false, code: "cancelled" };
      if (!res.ok) return { ok: false, code: res.code ?? "unavailable" };
      const content: MentionContent = {
        text: res.value.text,
        title: res.value.title,
        uri: res.value.uri,
        truncated: res.value.truncated,
      };
      return { ok: true, value: content };
    },
  };

  return [
    {
      slot: MENTION_SOURCE_SLOT,
      owner: { kind: "plugin", plugin: ctx.plugin, sha256: ctx.sha256 },
      contribution: contribution.id,
      title: contribution.title,
      priority: 100,
      render: spec,
    },
  ];
};
