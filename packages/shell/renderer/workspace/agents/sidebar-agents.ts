import { useEffect, useMemo, useState } from "react";

import { isLophn } from "../../../../protocol/lophn-agent/workspaces.ts";
import { followRead } from "../../desktop/connection/core-read.ts";
import { useOptionalEventClient } from "../../desktop/connection/events/hooks.tsx";
import type { WorkspaceRef } from "../../shell/desk-model.ts";
import { defaultLophn, type SidebarAgent } from "../sidebar/sidebar-agent.ts";
import { lophnIdAt } from "./agent-key.ts";
import { codingFaceOf } from "./coding-face.ts";
import type { AgentListRow, AgentsSource } from "./source.ts";

export interface SidebarAgentProfile extends SidebarAgent {
  readonly workspace: AgentListRow["workspace"];
}

export function sidebarAgentsAt(
  profiles: readonly SidebarAgentProfile[] | undefined,
  workspace: WorkspaceRef,
): readonly SidebarAgent[] {
  if (profiles === undefined) return [];
  const id = lophnIdAt(workspace);
  return [
    profiles.find((agent) => agent.assignment === id) ?? defaultLophn(id),
    ...profiles.filter(
      (agent) =>
        !isLophn(agent.assignment) &&
        (agent.workspace === null ||
          (workspace.kind !== "home" &&
            agent.workspace.kind === workspace.kind &&
            agent.workspace.id === workspace.id)),
    ),
  ];
}

/** 한 기계의 목록을 workspace를 옮기는 동안에도 둔다. 새 project나 앱에도 lophn이 생긴다. */
export function useSidebarAgentProfiles(source: AgentsSource | undefined) {
  const client = useOptionalEventClient();
  const [read, setRead] = useState<{
    source: AgentsSource;
    profiles: readonly SidebarAgentProfile[];
  }>();
  useEffect(() => {
    if (source === undefined || client === null) return;
    const follow = followRead(
      client,
      () => source.listProfiles(),
      ["agents", "projects", "apps"],
      (loaded) => {
        if (loaded.state !== "ready") return;
        setRead({
          source,
          profiles: loaded.value.map((row) => {
            const avatar = row.avatar;
            const face = codingFaceOf(
              row.assignment,
              avatar.kind === "character" ? row.runtime : undefined,
            );
            return {
              assignment: row.assignment,
              workspace: row.workspace,
              name: row.name,
              avatar:
                face ??
                (avatar.kind === "character"
                  ? avatar
                  : {
                      kind: "image",
                      src: source.imageSrc(
                        row.workspace?.id ?? null,
                        row.assignment,
                        avatar.image,
                      ),
                    }),
              ...(row.runtime === undefined ? {} : { runtime: row.runtime }),
              waiting: false,
            };
          }),
        });
      },
      () => new Date(),
    );
    return () => follow.stop();
  }, [source, client]);
  return read?.source === source ? read?.profiles : undefined;
}

export function useSidebarAgents(
  source: AgentsSource | undefined,
  workspace: WorkspaceRef,
  shared?: { readonly profiles: readonly SidebarAgentProfile[] | undefined },
) {
  const own = useSidebarAgentProfiles(
    shared === undefined ? source : undefined,
  );
  const profiles = shared === undefined ? own : shared.profiles;
  const agents = useMemo(
    () => sidebarAgentsAt(profiles, workspace),
    [profiles, workspace],
  );
  return { agents, profiles: profiles ?? [] };
}
