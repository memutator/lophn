import type { SessionInfo } from "./session-types.ts";

export type SlotSessionMetadata = Readonly<
  Pick<SessionInfo, "title" | "kind" | "harness">
>;

type PluginUiGlobal = typeof globalThis & {
  __lophnPluginHost?: {
    pluginUi?: { useSlotSessionMetadata(): SlotSessionMetadata | null };
  };
};

const useNoSlotSession = () => null;

/** Subscribe to the metadata of the session passed to this plugin UI slot. */
export function useSlotSessionMetadata(): SlotSessionMetadata | null {
  const useMetadata =
    (globalThis as PluginUiGlobal).__lophnPluginHost?.pluginUi
      ?.useSlotSessionMetadata ?? useNoSlotSession;
  return useMetadata();
}
