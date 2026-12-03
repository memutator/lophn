// 내보낼 수 있는 Agent·Skill·Project command·Workflow 목록을 읽고 선택된 항목이 자동으로 끌어오는 의존성을 계산한다.
import { useEffect, useMemo, useState } from "react";
import type { z } from "zod";

import type {
  agentList,
  agentRead,
} from "../../../../protocol/lophn-agent/agent-definitions.ts";
import type { skillsList } from "../../../../protocol/lophn-agent/skill-settings.ts";
import type { projectCommandsList } from "../../../../protocol/projects/project-commands.ts";
import type { workflowList } from "../../../../protocol/workflows/routes.ts";
import type { CoreSource } from "../connection/connection.ts";

export interface ExportableAgent {
  readonly id: string;
  readonly handle: string;
  readonly name: string;
  readonly skills: readonly string[];
}

export interface ExportableSkill {
  readonly id: string;
  readonly path: string;
}

export interface ExportableCommand {
  readonly id: string;
  readonly name: string;
  readonly command: string;
}

export interface ExportableWorkflow {
  readonly id: string;
  readonly participantAgents: readonly string[];
}

export interface ExportableCatalog {
  readonly agents: readonly ExportableAgent[];
  readonly skills: readonly ExportableSkill[];
  readonly commands: readonly ExportableCommand[];
  readonly workflows: readonly ExportableWorkflow[];
  readonly loading: boolean;
}

export function useExportableCatalog(
  core: CoreSource | null,
  projectId: string | null,
): ExportableCatalog {
  const [agents, setAgents] = useState<readonly ExportableAgent[]>([]);
  const [skills, setSkills] = useState<readonly ExportableSkill[]>([]);
  const [commands, setCommands] = useState<readonly ExportableCommand[]>([]);
  const [workflows, setWorkflows] = useState<readonly ExportableWorkflow[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (core === null) {
      setAgents([]);
      setSkills([]);
      setCommands([]);
      setWorkflows([]);
      return;
    }
    let live = true;
    setLoading(true);

    const loadAll = async () => {
      const [agentsRes, skillsRes, commandsRes, workflowsRes] =
        await Promise.all([
          core.call({
            kind: "read",
            resource: "agents",
            method: "list",
            body: projectId
              ? { workspace: { kind: "project", id: projectId } }
              : {},
          }),
          core.call({
            kind: "memory",
            resource: "skills",
            method: "list",
            body: projectId ? { project: projectId } : {},
          }),
          projectId
            ? core.call({
                kind: "read",
                resource: "project_commands",
                method: "list",
                body: { project: projectId },
              })
            : Promise.resolve(null),
          projectId
            ? core.call({
                kind: "memory",
                resource: "workflows",
                method: "list",
                body: { project: projectId },
              })
            : Promise.resolve(null),
        ]);

      if (!live) return;

      let loadedAgents: ExportableAgent[] = [];
      if (agentsRes.ok) {
        const value = agentsRes.value as z.output<typeof agentList.output>;
        const customRows = value.agents.filter((row) =>
          row.agent.startsWith("agt_"),
        );
        const detailReads = await Promise.all(
          customRows.map((row) =>
            core.call({
              kind: "read",
              resource: "agents",
              method: "read",
              body: { agent: row.agent },
            }),
          ),
        );
        if (!live) return;
        loadedAgents = customRows.map((row, index) => {
          const detail = detailReads[index];
          const def = detail?.ok
            ? (detail.value as z.output<typeof agentRead.output>).definition
            : null;
          const skillNames = Array.isArray(def?.skills) ? def.skills : [];
          return {
            id: row.agent,
            handle: row.handle,
            name: row.name,
            skills: skillNames,
          };
        });
      }

      const loadedSkills: ExportableSkill[] = skillsRes.ok
        ? (skillsRes.value as z.output<typeof skillsList.output>).skills.map(
            (s) => ({
              id: s.name,
              path: s.path,
            }),
          )
        : [];

      const loadedCommands: ExportableCommand[] =
        commandsRes !== null && commandsRes.ok
          ? (
              commandsRes.value as z.output<typeof projectCommandsList.output>
            ).commands.map((c) => ({
              id: c.id,
              name: c.name,
              command: c.command,
            }))
          : [];

      const loadedWorkflows: ExportableWorkflow[] =
        workflowsRes !== null && workflowsRes.ok
          ? (
              workflowsRes.value as z.output<typeof workflowList.output>
            ).workflows.map((wf) => {
              const participants = Object.values(wf.participants ?? {});
              const refs: string[] = [];
              for (const part of participants) {
                if ("agent" in part && typeof part.agent === "string") {
                  refs.push(part.agent);
                }
              }
              return {
                id: wf.name,
                participantAgents: [...new Set(refs)],
              };
            })
          : [];

      setAgents(loadedAgents);
      setSkills(loadedSkills);
      setCommands(loadedCommands);
      setWorkflows(loadedWorkflows);
      setLoading(false);
    };

    void loadAll();
    return () => {
      live = false;
    };
  }, [core, projectId]);

  return { agents, skills, commands, workflows, loading };
}

/**
 * 선택된 workflow·agent 집합에서 자동으로 따라붙는 agent id와 skill id를 계산한다.
 */
export function useAutoDependencies(
  catalog: ExportableCatalog,
  selectedWorkflowIds: ReadonlySet<string>,
  selectedAgentIds: ReadonlySet<string>,
): {
  readonly autoAgentIds: ReadonlySet<string>;
  readonly autoSkillIds: ReadonlySet<string>;
  readonly summaryNames: readonly string[];
} {
  return useMemo(() => {
    const autoAgents = new Set<string>();
    const autoSkills = new Set<string>();
    const names: string[] = [];

    for (const wf of catalog.workflows) {
      if (!selectedWorkflowIds.has(wf.id)) continue;
      for (const ref of wf.participantAgents) {
        const match = catalog.agents.find(
          (a) => a.id === ref || a.handle === ref || a.name === ref,
        );
        if (match !== undefined && !selectedAgentIds.has(match.id)) {
          if (!autoAgents.has(match.id)) {
            autoAgents.add(match.id);
            names.push(`agent:${match.name}`);
          }
        }
      }
    }

    const activeAgentIds = new Set<string>([
      ...selectedAgentIds,
      ...autoAgents,
    ]);
    const knownSkills = new Set(catalog.skills.map((s) => s.id));
    for (const agent of catalog.agents) {
      if (!activeAgentIds.has(agent.id)) continue;
      for (const skill of agent.skills) {
        if (knownSkills.has(skill) && !autoSkills.has(skill)) {
          autoSkills.add(skill);
          names.push(`skill:${skill}`);
        }
      }
    }

    return {
      autoAgentIds: autoAgents,
      autoSkillIds: autoSkills,
      summaryNames: names,
    };
  }, [catalog, selectedWorkflowIds, selectedAgentIds]);
}
