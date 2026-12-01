// `attachment_source` 기여 하나를 `conversation.attachment_source` slot 등록 하나로 옮긴다.
// search·resolve는 늘 이 창의 core(사람이 앉은 컴퓨터)에 묻는다: 다른 컴퓨터의 session을 보고 있어도 이 컴퓨터의 plugin이 답한다.
import {
  type AppContribution,
  type Contribution,
  type PluginIcon,
  type SlotRegistration,
  pluginsAttachmentResolve,
  pluginsAttachmentSearch,
} from "../../../protocol/plugins/mod.ts";
import {
  MENTION_SOURCE_SLOT,
  type MentionChoice,
  type MentionContent,
  type MentionSourceSpec,
} from "../conversation/mentions/source.ts";
import type { CoreSource } from "../desktop/connection/connection.ts";
import { readRoute } from "../desktop/connection/core-read.ts";
import type { AppConverter, Converter } from "./converters.ts";

const DEFAULT_ATTACHMENT_SOURCE_ICON: PluginIcon = "puzzle";

type AttachmentContribution = Extract<
  Contribution | AppContribution,
  { kind: "attachment_source" }
>;

function sourceRegistration(
  contribution: AttachmentContribution,
  owner: Extract<SlotRegistration["owner"], { kind: "plugin" | "app" }>,
  core: CoreSource,
): SlotRegistration {
  const target =
    owner.kind === "plugin" ? { plugin: owner.plugin } : { app: owner.app };
  const sourceId =
    owner.kind === "plugin"
      ? `plugin.${owner.plugin}.${contribution.id}`
      : `app.${owner.app}.${contribution.id}`;
  const spec: MentionSourceSpec = {
    id: sourceId,
    title: contribution.title,
    icon: contribution.icon ?? DEFAULT_ATTACHMENT_SOURCE_ICON,
    hint: contribution.hint ?? null,
    menu: "picked",
    way: "content",
    available: () => true,
    async search(_sourceCtx, query, limit, signal) {
      if (signal.aborted) return { ok: true, value: [] };
      const res = await readRoute(core, pluginsAttachmentSearch, {
        ...target,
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
        ...target,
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

  return {
    slot: MENTION_SOURCE_SLOT,
    owner,
    contribution: contribution.id,
    title: contribution.title,
    priority: 100,
    render: spec,
  };
}

export const attachmentSourceConverter: Converter<"attachment_source"> = (
  contribution,
  { core, plugin, sha256 },
) =>
  core === undefined
    ? []
    : [
        sourceRegistration(
          contribution,
          { kind: "plugin", plugin, sha256 },
          core,
        ),
      ];

export const appAttachmentSourceConverter: AppConverter<"attachment_source"> = (
  contribution,
  { app, core, release },
) => [sourceRegistration(contribution, { kind: "app", app, release }, core)];
