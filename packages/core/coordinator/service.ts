// coordinator run을 시작하는 규칙이다. 정의를 읽고, 입력을 검사하고, coordinator agent의 session을 열어 첫 메시지를 넣고, run 한 행을 적는다.
// 그 뒤의 일(누구에게 무엇을 맡길지, 실패하면 어떻게 할지)은 그 session의 agent가 정한다. 여기에는 step도 재시도도 없다.
import { parse } from "yaml";
import { err, type IdSource, ok, type Result } from "../../base/mod.ts";
import type { Id } from "../../protocol/base/ids.ts";
import type {
  CoordinatorRun,
  coordinatorStart,
} from "../../protocol/coordinator/mod.ts";
import type { AgentAtWorkspace } from "../../protocol/lophn-agent/mod.ts";
import { workflowDeclarationSchema } from "../../protocol/workflows/declaration.ts";
import { validateWorkflowInputs } from "../../protocol/workflows/inputs.ts";
import type { z } from "zod";

export type CoordinatorDefinition = {
  name: string;
  // ledger가 이 폴더에 준 정의 id.
  id: string | null;
  // 정의 폴더의 절대 경로. coordinator가 거기 둔 스크립트와 file을 읽는다.
  folder: string | null;
  // workflow.yaml과 workflow.md의 글. 없으면 null.
  declaration: string | null;
  doc: string | null;
};

export type CoordinatorPorts = {
  project(ref: string): Promise<Result<{ id: Id<"prj">; name: string }>>;
  definition(
    project: Id<"prj">,
    name: string,
  ): Promise<Result<CoordinatorDefinition | null>>;
  // project에서 그 handle의 agent. 없으면 not_found.
  agent(project: Id<"prj">, handle: string): Promise<Result<AgentAtWorkspace>>;
  open(agent: AgentAtWorkspace, session: Id<"ses">): Promise<Result<void>>;
  // 사람이 볼 탭을 요청한다. 늦거나 잃어도 run에는 영향이 없다.
  showTab(agent: AgentAtWorkspace, session: Id<"ses">): void;
  // 사람 메시지로 넣는다(attended: 사람이 그 대화에서 coordinator와 말한다).
  send(
    session: Id<"ses">,
    message: Id<"msg">,
    text: string,
  ): Promise<Result<void>>;
  record(
    run: Omit<CoordinatorRun, "started_at">,
  ): Promise<Result<CoordinatorRun>>;
};

function fail(
  code: "invalid_input" | "not_found" | "conflict",
  message: string,
): Result<never> {
  return err({ code, message });
}

// coordinator가 받는 첫 메시지다. 지침이 본문이고, 입력 값과 정의 폴더를 뒤에 붙인다.
export function firstMessage(input: {
  key: string;
  doc: string;
  inputs: Record<string, unknown>;
  folder: string | null;
  text: string;
}): string {
  const parts = [
    `You are the coordinator of the workflow ${input.key}. The playbook below says what to do; you decide how, hand work to other agents with \`lophn spawn\`, and tell the person here what is going on. When something keeps failing, stop and say so instead of repeating it.`,
    input.doc.trim(),
    `Inputs:\n${JSON.stringify(input.inputs, null, 2)}`,
  ];
  if (input.folder !== null) {
    parts.push(
      `Workflow folder (scripts and files of this workflow): ${input.folder}`,
    );
  }
  if (input.text.trim() !== "") parts.push(input.text.trim());
  return parts.join("\n\n");
}

export type CoordinatorService = {
  start(
    input: z.output<typeof coordinatorStart.input>,
  ): Promise<Result<CoordinatorRun>>;
};

export function createCoordinatorService(
  ports: CoordinatorPorts,
  ids: Pick<IdSource, "newId">,
): CoordinatorService {
  return {
    async start(input) {
      const [projectRef, name] = input.workflow.split("/") as [string, string];
      const project = await ports.project(projectRef);
      if (!project.ok) return project;
      const definition = await ports.definition(project.value.id, name);
      if (!definition.ok) return definition;
      if (definition.value === null || definition.value.declaration === null) {
        return fail("not_found", "workflow not found");
      }
      const file = definition.value;
      let raw: unknown;
      try {
        raw = parse(file.declaration as string, { schema: "core" });
      } catch {
        return fail("conflict", "workflow.yaml is not valid YAML");
      }
      const declaration = workflowDeclarationSchema.safeParse(raw);
      if (!declaration.success) {
        return fail("conflict", "workflow.yaml is not a valid declaration");
      }
      const handle = declaration.data.coordinator;
      if (handle === undefined) {
        return fail("conflict", "this workflow has no coordinator");
      }
      if (file.doc === null || file.doc.trim() === "") {
        return fail("conflict", "workflow.md (the playbook) is missing");
      }
      if (file.id === null) {
        return fail(
          "conflict",
          "the workflow has no id yet; list workflows first",
        );
      }
      const checked = validateWorkflowInputs(
        declaration.data.inputs ?? {},
        input.inputs ?? {},
      );
      if (!checked.ok) {
        return fail(
          "invalid_input",
          Object.entries(checked.errors)
            .map(([field, message]) => `inputs.${field}: ${message}`)
            .join("; "),
        );
      }
      const agent = await ports.agent(project.value.id, handle);
      if (!agent.ok) return agent;
      const session = ids.newId("ses") as Id<"ses">;
      const opened = await ports.open(agent.value, session);
      if (!opened.ok) return opened;
      // run 행을 메시지보다 먼저 적는다: 메시지가 turn을 열면 화면이 이 session을 run으로 바로 읽는다.
      const recorded = await ports.record({
        session,
        project: project.value.id,
        workflow_id: file.id as Id<"wfl">,
        workflow: name,
        inputs: checked.value,
      });
      if (!recorded.ok) return recorded;
      const sent = await ports.send(
        session,
        ids.newId("msg") as Id<"msg">,
        firstMessage({
          key: input.workflow,
          doc: file.doc,
          inputs: checked.value,
          folder: file.folder,
          text: input.text,
        }),
      );
      if (!sent.ok) return sent;
      ports.showTab(agent.value, session);
      return ok(recorded.value);
    },
  };
}
