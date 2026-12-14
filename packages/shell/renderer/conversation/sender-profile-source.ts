import { harnessOfRuntime } from "../../../protocol/coding-agent/harness-adapter.ts";
import { codingSessionsList } from "../../../protocol/coding-agent/relay.ts";
import {
  HOME_TERMINAL_PROJECT,
  terminalsSavedSessions,
} from "../../../protocol/coding-agent/terminals.ts";
import { agentRead } from "../../../protocol/lophn-agent/agent-definitions.ts";
import { workspaceSessionRead } from "../../../protocol/lophn-agent/agent-sessions.ts";
import { codingBuiltinOf } from "../../../protocol/lophn-agent/workspaces.ts";
import type { SlotSession } from "../../../protocol/plugins/mod.ts";
import type { CoreSource } from "../desktop/connection/connection.ts";
import { readRoute } from "../desktop/connection/core-read.ts";
import type { SidebarAgent } from "../workspace/sidebar/sidebar-agent.ts";
import { codingFaceOf } from "../workspace/agents/coding-vendor.ts";
import { sessionAvatar } from "../workspace/agents/coding-face.ts";
import { createGate } from "./agent-tab-core-source-env.ts";
import type { AgentFace } from "./agent-tab-source.ts";

export interface SenderProfile {
  readonly agent: Pick<AgentFace, "agent" | "name" | "avatar">;
  readonly session: Omit<SlotSession, "machine">;
  readonly title: string | null;
}

export type SenderProfileReader = (
  session: string,
) => Promise<SenderProfile | null>;

async function readSenderProfile(
  core: CoreSource,
  session: string,
  profiles?: readonly SidebarAgent[],
): Promise<SenderProfile | null> {
  const record = await readRoute(core, workspaceSessionRead, { session });
  if (!record.ok) return null;
  const { agent, workspace, harness, title } = record.value.session;
  const definition = await readRoute(core, agentRead, {
    agent,
    ...(workspace === null ? {} : { workspace }),
  });
  const project =
    workspace === null
      ? HOME_TERMINAL_PROJECT
      : workspace.kind === "project"
        ? workspace.id
        : null;
  const coding =
    harness === null
      ? null
      : await readRoute(
          core,
          codingSessionsList,
          project === null ? {} : { project },
        );
  const tab = coding?.ok
    ? coding.value.sessions.find((entry) => entry.session === session)
    : undefined;
  const saved =
    harness !== null && !tab?.title && project !== null
      ? await readRoute(core, terminalsSavedSessions, { project })
      : null;
  const savedSession = saved?.ok
    ? saved.value.sessions.find((entry) => entry.session === session)
    : undefined;
  const effective = definition.ok ? definition.value.effective : null;
  const name =
    effective?.name.value ??
    tab?.agent_name ??
    tab?.label ??
    codingBuiltinOf(agent)?.label ??
    agent;
  const avatar = effective?.avatar.value;
  return {
    agent: {
      agent,
      name,
      avatar:
        sessionAvatar(
          profiles?.find((row) => row.assignment === agent),
          harness,
        ) ??
        codingFaceOf(agent, harness ?? undefined) ??
        (avatar?.kind === "character"
          ? avatar
          : { kind: "initial", text: name.slice(0, 1) }),
    },
    session: {
      id: session,
      kind: harness === null ? "lophn" : "coding",
      harness:
        tab?.harness ?? (harness === null ? null : harnessOfRuntime(harness)),
      workspace: workspace ?? { kind: "home", id: "home" },
    },
    title: tab?.title || savedSession?.name || title || null,
  };
}

export function createSenderProfileReader(
  core: CoreSource,
  profiles?: readonly SidebarAgent[],
): SenderProfileReader {
  // 같은 보낸 session의 메시지가 함께 화면에 들어오면 한 번만 읽는다.
  const gate = createGate();
  const pending = new Map<string, Promise<SenderProfile | null>>();
  return (session) => {
    const found = pending.get(session);
    if (found !== undefined) return found;
    const next = gate.enter().then(async () => {
      try {
        return await readSenderProfile(core, session, profiles);
      } catch {
        return null;
      } finally {
        gate.leave();
        pending.delete(session);
      }
    });
    pending.set(session, next);
    return next;
  };
}
