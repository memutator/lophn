// coordinator run을 시작하는 규칙이다. 정의를 읽고, 입력을 검사하고, coordinator agent의 session을 열어 첫 메시지를 넣고, run 한 행을 적는다.
// 그 뒤의 일(누구에게 무엇을 맡길지, 실패하면 어떻게 할지)은 그 session의 agent가 정한다. 여기에는 step도 재시도도 없다.
import { err, type IdSource, ok, type Result } from "../../base/mod.ts";
import type { Id } from "../../protocol/base/ids.ts";
import {
  type CoordinatorRun,
  type coordinatorStart,
  workflowRunDeskKey,
} from "../../protocol/coordinator/mod.ts";
import type { AgentAtWorkspace } from "../../protocol/lophn-agent/mod.ts";
import type { WorkflowDeclaration } from "../../protocol/workflows/declaration.ts";
import {
  validateWorkflowInputs,
  workflowAgentHandles,
} from "../../protocol/workflows/inputs.ts";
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
  // 정의 글을 읽어 시작할 수 있는지 본다. 목록(`workflows/list`)이 보이는 판정과 같은 함수를 wiring이 꽂는다.
  parse(file: {
    name: string;
    declaration: string | null;
    doc: string | null;
  }):
    | { ok: true; declaration: WorkflowDeclaration; coordinator: string }
    | { ok: false; problem: { message: string } };
  // project에서 그 handle의 agent. 없으면 not_found.
  agent(
    project: Id<"prj">,
    handle: string,
    runtimeChoice?: string,
  ): Promise<Result<AgentAtWorkspace & { multipleRuntimes?: boolean }>>;
  open(agent: AgentAtWorkspace, session: Id<"ses">): Promise<Result<void>>;
  // 사람이 볼 탭을 요청한다. 늦거나 잃어도 run에는 영향이 없다.
  // desk는 run별 workflow desk key(`<정의 id>:<run session id>`)다.
  showTab(agent: AgentAtWorkspace, session: Id<"ses">, desk: string): void;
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
  agentRuntimes: Readonly<Record<string, string | null>>;
}): string {
  const parts = [
    `You are the coordinator of the workflow ${input.key}. The playbook below says what to do; you decide how, hand work to other agents with \`lophn spawn\`, and tell the person here what is going on. When something keeps failing, stop and say so instead of repeating it.`,
    "Start each update with the current playbook stage and the agent working on it. Ask each agent to start its final reply with the stage, what it completed or could not do, and any blocker. Its final reply returns automatically. A returned turn is not proof of success. On a blocked or incomplete result, report the stage, reason and next action to the person immediately. Never wait for another report from an idle agent.",
    input.doc.trim(),
    `Inputs:\n${JSON.stringify(input.inputs, null, 2)}`,
  ];
  const fixed = Object.fromEntries(
    Object.entries(input.agentRuntimes).filter(([, key]) => key !== null),
  );
  const delegated = Object.keys(input.agentRuntimes).filter(
    (handle) => input.agentRuntimes[handle] === null,
  );
  if (Object.keys(fixed).length > 0) {
    parts.push(
      `Participant runtimes selected by the person: ${JSON.stringify(fixed)}. These choices are applied automatically when you spawn these agents in this project.`,
    );
  }
  if (delegated.length > 0) {
    parts.push(
      `Participants whose runtime you may choose: ${JSON.stringify(delegated)}. Before spawning one in this project, read \`lophn agent card <agent>\` and compare its \`harness_launches\`. Follow any runtime choice specified by the playbook. When several runtimes are available, pick a suitable key with \`lophn spawn <agent> --harness-choice <key> --body <text>\`. Omit the flag to use the agent's configured default.`,
    );
  }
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
      if (definition.value === null) {
        return fail("not_found", "workflow not found");
      }
      const file = definition.value;
      const parsed = ports.parse({
        name,
        declaration: file.declaration,
        doc: file.doc,
      });
      if (!parsed.ok) return fail("conflict", parsed.problem.message);
      const handle = parsed.coordinator;
      const declaration = parsed.declaration;
      if (file.id === null) {
        return fail(
          "conflict",
          "the workflow has no id yet; list workflows first",
        );
      }
      const checked = validateWorkflowInputs(
        declaration.inputs ?? {},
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
      const participants = workflowAgentHandles(
        declaration.agents,
        declaration.inputs ?? {},
        checked.value,
      );
      const runtimes: [AgentAtWorkspace["agent"], string][] = [];
      const choices = input.agent_runtimes ?? {};
      for (const participant of Object.keys(choices)) {
        if (!participants.has(participant)) {
          return fail(
            "invalid_input",
            `${participant} is not a workflow participant`,
          );
        }
      }
      for (const participant of participants) {
        const choice = Object.hasOwn(choices, participant)
          ? choices[participant]
          : undefined;
        const resolved = await ports.agent(
          project.value.id,
          participant,
          choice ?? undefined,
        );
        if (!resolved.ok) return resolved;
        if (choice === undefined && resolved.value.multipleRuntimes) {
          return fail(
            "invalid_input",
            `choose a runtime or explicitly delegate for ${participant}`,
          );
        }
        if (choice != null) {
          runtimes.push([resolved.value.agent, choice]);
        }
      }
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
        start_options: {
          coordinator: handle,
          text: input.text,
          runtimes: choices,
        },
        ...(runtimes.length === 0
          ? {}
          : { agent_runtimes: Object.fromEntries(runtimes) }),
      });
      if (!recorded.ok) return recorded;
      const sent = await ports.send(
        session,
        ids.newId("msg") as Id<"msg">,
        firstMessage({
          key: input.workflow,
          doc: file.doc as string,
          inputs: checked.value,
          folder: file.folder,
          text: input.text,
          agentRuntimes: choices,
        }),
      );
      if (!sent.ok) return sent;
      ports.showTab(agent.value, session, workflowRunDeskKey(file.id, session));
      return ok(recorded.value);
    },
  };
}
