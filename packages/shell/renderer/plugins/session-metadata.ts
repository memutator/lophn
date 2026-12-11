import {
  createContext,
  createElement,
  type ReactNode,
  useContext,
} from "react";

import {
  type PluginSlotSessionMetadata,
  pluginSlotSessionMetadataSchema,
  type SlotRegistration,
  type SlotSession,
} from "../../../protocol/plugins/mod.ts";

type SessionScope = {
  readonly session: SlotSession;
  readonly metadata: PluginSlotSessionMetadata;
};

export const PluginSessionScope = createContext<SessionScope | null>(null);
const PluginSlotMetadata = createContext<PluginSlotSessionMetadata | null>(
  null,
);

export function pluginSessionScopeOf(
  session: SlotSession | null,
  title: string | null,
): SessionScope | null {
  if (session === null) return null;
  const metadata = pluginSlotSessionMetadataSchema.parse({
    title,
    kind: session.kind,
    harness: session.harness,
  });
  return { session, metadata: Object.freeze(metadata) };
}

export function PluginSlotMetadataBoundary({
  owner,
  session,
  children,
}: {
  owner: SlotRegistration["owner"]["kind"];
  session: unknown;
  children: ReactNode;
}) {
  const scope = useContext(PluginSessionScope);
  // The host passes the same session object to its slots. A copy supplies no scope.
  const value =
    owner === "plugin" && scope !== null && scope.session === session
      ? scope.metadata
      : null;
  return createElement(PluginSlotMetadata.Provider, { value }, children);
}

export function useSlotSessionMetadata(): PluginSlotSessionMetadata | null {
  return useContext(PluginSlotMetadata);
}
