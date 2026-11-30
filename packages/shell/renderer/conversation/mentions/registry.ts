// 창의 slot registry에서 `conversation.attachment_source` 등록을 서는 순서대로 읽어 `MentionSourceSpec` 목록을 낸다.
// plugin source가 같은 slot에 등록하면 내장 source 뒤에 그대로 선다.
import { useMemo, useSyncExternalStore } from "react";
import type { SlotRegistration } from "../../../../protocol/plugins/mod.ts";
import { useSlotRegistry } from "../../plugins/slot.tsx";
import { MENTION_SOURCE_SLOT, type MentionSourceSpec } from "./source.ts";

export function mentionSources(
  registrations: readonly SlotRegistration[],
): readonly MentionSourceSpec[] {
  return registrations.map(
    (registration) => registration.render as MentionSourceSpec,
  );
}

export function useMentionSources(): readonly MentionSourceSpec[] {
  const registry = useSlotRegistry();
  const version = useSyncExternalStore(registry.subscribe, registry.version);
  return useMemo(
    () => mentionSources(registry.resolve(MENTION_SOURCE_SLOT)),
    [registry, version],
  );
}
