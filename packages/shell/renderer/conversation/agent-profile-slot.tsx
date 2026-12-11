import type { ReactElement, ReactNode } from "react";
import type { SlotSession } from "../../../protocol/plugins/mod.ts";
import { itemKey, SlotItem, useSlot } from "../plugins/slot.tsx";
import type { AgentFace } from "./agent-tab-source.ts";
import { pickAgentOrHarnessRegistration } from "./slot-session.ts";

export function AgentProfileSlot({
  agent,
  session,
  className,
  fallback,
}: {
  agent: Pick<AgentFace, "agent" | "name">;
  session: SlotSession | null;
  className: string;
  fallback: ReactNode;
}): ReactElement {
  const profiles = useSlot("conversation.agent_profile");
  const profile =
    session === null
      ? undefined
      : pickAgentOrHarnessRegistration(profiles, {
          agent: agent.agent,
          harness: session.harness,
        });
  if (profile === undefined) return <>{fallback}</>;
  return (
    <div className={className}>
      <SlotItem
        key={itemKey(profile)}
        registration={profile}
        props={{ session, agent: { id: agent.agent, name: agent.name } }}
      />
    </div>
  );
}
