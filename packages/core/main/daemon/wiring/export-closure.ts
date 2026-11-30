import type { SettingsExportItem } from "../../../../protocol/folder/settings-export.ts";
import {
  type AgentId,
  BUILTIN_SKILLS,
  CODING_BUILTINS,
  codingBuiltinOf,
  isLophn,
  LOPHN_AGENT_HANDLE,
} from "../../../../protocol/lophn-agent/mod.ts";
import {
  WORKFLOW_DECLARATION_FILE,
  WORKFLOW_FLOW_FILE,
} from "../../../../protocol/workflows/mod.ts";
import { loadApp } from "../../../apps/registration/mod.ts";
import type { AgentDirectory } from "../../../lophn-agent/agents/directory.ts";
import { parseAgentFile } from "../../../lophn-agent/agents/definition-file.ts";
import type { ReadSql } from "../../../lophn-agent/agents/ports.ts";
import { parseDeclaration } from "../../../workflows/declaration.ts";

// 내보낼 항목이 기대는 것을 항목 file에서 읽는다. 선언의 참조(object-graph)는 "누가 이것을 가리키나"만 답하고,
// 항목은 이미 손에 든 file이라 parser로 바로 읽는다. core/folder는 바닥이라 이 parser를 못 가져와 settings export service에 꽂는다.
export type ExportDependency = {
  kind: "agent" | "skill" | "app";
  id: string;
  label?: string;
};

const BUILTIN_SKILL_NAMES = new Set(BUILTIN_SKILLS.map((skill) => skill.name));

export function createDependencyReader(deps: {
  sql: ReadSql;
  agentDirectory: (sql: ReadSql) => AgentDirectory;
}) {
  const fileOf = (item: SettingsExportItem, rel: string) =>
    item.files.find((file) => file.rel_path === rel);

  function ofAgent(item: SettingsExportItem): ExportDependency[] {
    const file = fileOf(item, `${item.id}.md`) ?? item.files[0];
    if (file === undefined) return [];
    const parsed = parseAgentFile(file.content, { agent: item.id as AgentId });
    if (!parsed.ok) return [];
    const found: ExportDependency[] = [];
    for (const name of parsed.value.skills ?? []) {
      if (!BUILTIN_SKILL_NAMES.has(name))
        found.push({ kind: "skill", id: name });
    }
    const apps = new Set<string>();
    for (const deployed of parsed.value.deployed_skills ?? []) {
      if (apps.has(deployed.app)) continue;
      apps.add(deployed.app);
      const slug = loadApp(deps.sql, deployed.app);
      found.push({
        kind: "app",
        id: deployed.app,
        ...(slug.ok && slug.value !== null ? { label: slug.value.slug } : {}),
      });
    }
    return found;
  }

  function ofWorkflow(item: SettingsExportItem): ExportDependency[] {
    const file = fileOf(item, WORKFLOW_DECLARATION_FILE);
    if (file === undefined) return [];
    const parsed = parseDeclaration({
      name: item.id,
      declaration: file.content,
      flow: fileOf(item, WORKFLOW_FLOW_FILE) !== undefined,
      artifacts: { static: false, instance: false },
    });
    if (!parsed.ok) return [];
    const directory = deps.agentDirectory(deps.sql);
    const agents = directory.agents();
    const found = new Map<string, ExportDependency>();
    for (const raw of Object.values(parsed.declaration.participants ?? {})) {
      const written = (raw as { agent?: unknown }).agent;
      if (typeof written !== "string") continue;
      const id =
        agents.find((agent) => agent.id === written || agent.handle === written)
          ?.id ?? written;
      // lophn과 내장 coding agent는 받는 쪽에도 늘 있다.
      if (
        isLophn(id) ||
        codingBuiltinOf(id) !== null ||
        written === LOPHN_AGENT_HANDLE ||
        CODING_BUILTINS.some((builtin) => builtin.harness === written)
      ) {
        continue;
      }
      found.set(id, { kind: "agent", id });
    }
    return [...found.values()];
  }

  return {
    dependsOn(item: SettingsExportItem): readonly ExportDependency[] {
      if (item.kind === "agent") return ofAgent(item);
      if (item.kind === "workflow") return ofWorkflow(item);
      return [];
    },
  };
}
