import { Dot, type DotTone } from "@lophn/ui-native";
import type { SessionStatus } from "../data/mod.ts";

/**
 * Sessions share the desktop's status colors in the sidebar and every list.
 */
export const SESSION_DOT: Record<SessionStatus, DotTone | undefined> = {
  waiting: "warning",
  working: "working",
  failed: "critical",
  finished: "good",
  ended: "neutral",
  idle: undefined,
};

/** The dot at the end of a session's list row; nothing when idle. */
export function SessionDot({ status }: { status: SessionStatus }) {
  return status === "idle" ? null : <Dot tone={SESSION_DOT[status]} />;
}
