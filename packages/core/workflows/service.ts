// workflow 정의(폴더)의 목록과 이름 바꾸기, 지우기, 내보내기, 들여오기다. 시작과 run은 coordinator module의 일이다.
import type { z } from "zod";
import { err, ok, type Result } from "../../base/mod.ts";
import type {
  workflowDelete,
  workflowExport,
  workflowImport,
  workflowList,
  workflowRename,
  workflowSetCoordinator,
} from "../../protocol/workflows/mod.ts";
import { entryOf } from "./declaration.ts";
import type {
  WorkflowAgents,
  WorkflowFiles,
  WorkflowObjects,
  WorkflowProjects,
} from "./ports.ts";

function fail(
  code: "invalid_input" | "not_found" | "conflict",
  message: string,
): Result<never> {
  return err({ code, message });
}

export type WorkflowService = ReturnType<typeof createWorkflowService>;

export function createWorkflowService(ports: {
  files: WorkflowFiles;
  projects: WorkflowProjects;
  agents: WorkflowAgents;
  objects: WorkflowObjects;
}) {
  const { files, projects, agents, objects } = ports;

  async function projectOf(ref: string | undefined, fallback: string | null) {
    const use = ref ?? fallback;
    if (use === null) return fail("invalid_input", "give a project");
    return projects.resolve(use);
  }

  return {
    async list(
      input: z.output<typeof workflowList.input>,
      defaultProject: string | null,
    ): Promise<Result<z.output<typeof workflowList.output>>> {
      const project = await projectOf(input.project, defaultProject);
      if (!project.ok) return project;
      const listed = await files.list(project.value.id);
      if (!listed.ok) return listed;
      const callable = await agents.listCallable(project.value.id);
      if (!callable.ok) return callable;
      return ok({
        workflows: listed.value.map((file) =>
          entryOf(project.value.id, `${project.value.name}/${file.name}`, file),
        ),
        callable_agents: callable.value,
      });
    },

    async rename(
      input: z.output<typeof workflowRename.input>,
      defaultProject: string | null,
    ): Promise<Result<z.output<typeof workflowRename.output>>> {
      const project = await projectOf(input.project, defaultProject);
      if (!project.ok) return project;
      if (input.from === input.to) {
        return fail(
          "conflict",
          "target workflow name must differ from current name",
        );
      }
      const listed = await files.list(project.value.id);
      if (!listed.ok) return listed;
      if (!listed.value.some((f) => f.name === input.from)) {
        return fail("not_found", "workflow not found");
      }
      if (listed.value.some((f) => f.name === input.to)) {
        return fail("conflict", `workflow '${input.to}' already exists`);
      }
      // 가리키는 쪽(run, 창 배치)은 바뀌지 않는 정의 id를 쓰므로 고칠 것이 없다.
      const renamed = await files.rename(
        project.value.id,
        input.from,
        input.to,
      );
      if (!renamed.ok) return renamed;
      return ok({ project: project.value.id, from: input.from, to: input.to });
    },

    async setCoordinator(
      input: z.output<typeof workflowSetCoordinator.input>,
    ): Promise<Result<z.output<typeof workflowSetCoordinator.output>>> {
      const project = await projects.resolve(input.project);
      if (!project.ok) return project;
      const callable = await agents.listCallable(project.value.id);
      if (!callable.ok) return callable;
      if (!callable.value.some((agent) => agent.name === input.coordinator)) {
        return fail("not_found", "coordinator agent not found in the project");
      }
      const saved = await files.setCoordinator(
        project.value.id,
        input.workflow,
        input.coordinator,
      );
      return saved.ok ? ok({ coordinator: input.coordinator }) : saved;
    },

    async remove(
      input: z.output<typeof workflowDelete.input>,
      defaultProject: string | null,
    ): Promise<Result<z.output<typeof workflowDelete.output>>> {
      const project = await projectOf(input.project, defaultProject);
      if (!project.ok) return project;
      const listed = await files.list(project.value.id);
      if (!listed.ok) return listed;
      const definition = listed.value.find((f) => f.name === input.name);
      if (definition === undefined) {
        return fail("not_found", "workflow not found");
      }
      // 정의 id가 없는 폴더(workflow.yaml을 읽지 못했다)는 가리키는 쪽이 없다. 폴더만 지운다.
      // 그래프가 먼저다: 폴더를 먼저 지우면 그래프가 실패했을 때 폴더만 사라진다. run의 session은 남는다(지난 대화다).
      if (definition.id !== undefined) {
        const graph = await objects.remove(definition.id);
        if (!graph.ok) return graph;
      }
      const removed = await files.remove(project.value.id, input.name);
      if (!removed.ok) return removed;
      return ok({
        project: project.value.id,
        name: input.name,
        follow_ups: [],
        handoff_session: null,
      });
    },

    async exportWorkflow(
      input: z.output<typeof workflowExport.input>,
    ): Promise<Result<z.output<typeof workflowExport.output>>> {
      const project = await projects.resolve(input.project);
      if (!project.ok) return project;
      const exported = await files.exportBundle(project.value.id, input.name);
      if (!exported.ok) return exported;
      return ok({
        project: project.value.id,
        name: input.name,
        files: exported.value,
      });
    },

    async importWorkflow(
      input: z.output<typeof workflowImport.input>,
    ): Promise<Result<z.output<typeof workflowImport.output>>> {
      const project = await projects.resolve(input.project);
      if (!project.ok) return project;
      const imported = await files.importBundle(
        project.value.id,
        input.name,
        input.files,
        { overwrite: input.overwrite === true },
      );
      if (!imported.ok) return imported;
      return ok({
        project: project.value.id,
        name: input.name,
        files_written: imported.value.files_written,
      });
    },
  };
}
