import { createIdSource, err, ok, type Result } from "../../../../base/mod.ts";
import type { Id } from "../../../../protocol/base/ids.ts";
import {
  type CoordinatorRun,
  coordinatorRecord,
  coordinatorStart,
} from "../../../../protocol/coordinator/mod.ts";
import { textBlocks } from "../../../../protocol/lophn-agent/content-block.ts";
import {
  type AgentAtWorkspace,
  sendMessage,
  workspaceSessionOpen,
} from "../../../../protocol/lophn-agent/mod.ts";
import type {
  AuthenticatedContext,
  Input,
} from "../../../../protocol/server/mod.ts";
import { createCoordinatorService } from "../../../coordinator/service.ts";
import { launchOfAgent } from "../../../lophn-agent/agents/directory.ts";
import { ledgerSnapshot } from "../../../lophn-agent/session/rewind/files.ts";
import {
  createSessionDirectory,
  workspaceDepsOf,
} from "../../../lophn-agent/workspaces/mod.ts";
import type { MemoryHandler } from "../../../server/mod.ts";
import { parseDeclaration } from "../../../workflows/mod.ts";
import type { WiringFactory } from "./context.ts";
import {
  createWorkflowDefinitions,
  createWorkflowFiles,
} from "./workflows-files.ts";

// 사람이 시작한 run의 session을 열고 첫 메시지를 넣는 core 안 자격이다. 사람 메시지를 넣는 route는 user만 받는다(runs와 같은 꼴).
const COORDINATOR_PRINCIPAL = "machine:coordinator";
const COORDINATOR_CONTEXT: AuthenticatedContext = {
  principal: COORDINATOR_PRINCIPAL,
  actor: "user",
  scope: {
    operations: [workspaceSessionOpen.name, sendMessage.name],
    targets: {},
  },
  conditions: {},
  credential_ref: COORDINATOR_PRINCIPAL,
};

// run 행을 적는 machine 자격이다.
const COORDINATOR_RECORD_PRINCIPAL = "machine:coordinator-record";
const COORDINATOR_RECORD_CONTEXT: AuthenticatedContext = {
  principal: COORDINATOR_RECORD_PRINCIPAL,
  actor: "machine",
  scope: { operations: [coordinatorRecord.name], targets: {} },
  conditions: {},
  credential_ref: COORDINATOR_RECORD_PRINCIPAL,
};

const route = (r: { resource: string; method: string }) =>
  `${r.resource}/${r.method}`;

// 규칙은 coordinator module의 service가 갖는다. 여기는 port를 core에 잇기만 한다.
export const coordinatorWiring: WiringFactory = () => ({
  name: "coordinator",
  records: () => [COORDINATOR_CONTEXT, COORDINATOR_RECORD_CONTEXT],
  build(ctx) {
    const ids = createIdSource({ clock: ctx.clock, random: ctx.random });
    // 접은 writer를 쓴다(본문 준비와 queue 적용을 거쳐야 turn이 열린다). ctx.writer는 build가 다 끝난 뒤 채워지므로 부를 때 읽는다.
    const command = async <T>(
      who: AuthenticatedContext,
      r: { name: string },
      input: unknown,
    ): Promise<Result<T>> => {
      const done = await ctx.writer.command(who, {
        command: r.name,
        input,
        idempotency_key: ids.newId("idk"),
        compare: {},
        prepared: [],
      });
      return done.ok ? ok(done.value.result as T) : done;
    };
    const files = createWorkflowFiles(
      ctx.root.path,
      createWorkflowDefinitions(ctx.ledgerPath, ids),
    );
    const service = createCoordinatorService(
      {
        project(ref) {
          const found = ledgerSnapshot(ctx.ledgerPath, (lookup) =>
            workspaceDepsOf(lookup.sql).projects.projectByName(ref),
          );
          if (!found.ok) return Promise.resolve(found);
          return Promise.resolve(
            found.value === null
              ? err({
                  code: "not_found" as const,
                  message: "project not found",
                })
              : ok({ id: found.value.id as Id<"prj">, name: found.value.name }),
          );
        },
        async definition(project, name) {
          const listed = await files.list(project);
          if (!listed.ok) return listed;
          const file = listed.value.find((one) => one.name === name);
          if (file === undefined) return ok(null);
          return ok({
            name: file.name,
            id: file.id ?? null,
            folder: file.folder ?? null,
            declaration: file.declaration,
            doc: file.doc,
          });
        },
        parse: parseDeclaration,
        // Router와 같은 주소 풀기다.
        agent(project, handle, runtimeChoice) {
          const found = ledgerSnapshot(ctx.ledgerPath, (lookup) => {
            const workspaces = workspaceDepsOf(lookup.sql);
            const agent = createSessionDirectory({
              ...workspaces,
              publish: () => {},
              sql: () => lookup.sql,
            }).resolveAddress({ agent: handle, workspace: { project } });
            if (!agent.ok) return agent;
            const definition = workspaces.agents.agent(agent.value.agent);
            if (runtimeChoice === undefined)
              return ok({
                ...agent.value,
                multipleRuntimes:
                  Object.keys(definition?.harnessChoices ?? {}).length > 0,
              });
            return definition !== null &&
              launchOfAgent(definition, runtimeChoice) !== undefined
              ? agent
              : err({
                  code: "invalid_input" as const,
                  message: `unknown runtime choice '${runtimeChoice}' for ${handle}`,
                });
          });
          return Promise.resolve(found.ok ? found.value : found);
        },
        async open(agent: AgentAtWorkspace, session: Id<"ses">) {
          const harness = ledgerSnapshot(ctx.ledgerPath, ({ sql }) => {
            const definition = workspaceDepsOf(sql).agents.agent(agent.agent);
            return definition === null
              ? undefined
              : launchOfAgent(definition)?.harness;
          });
          if (!harness.ok) return harness;
          if (
            harness.value !== undefined &&
            agent.workspace?.kind === "project"
          ) {
            const members = ctx.peek.harnessMembers;
            if (members?.openForAgent === undefined) {
              return err({
                code: "unavailable",
                message: "coding agent tabs are not ready",
              });
            }
            const opened = await members.openForAgent({
              harness: harness.value,
              project: agent.workspace.id,
              agent: agent.agent,
              worktree_id: null,
              session,
            });
            return opened.ok ? ok(undefined) : opened;
          }
          const opened = await command(
            COORDINATOR_CONTEXT,
            workspaceSessionOpen,
            {
              id: session,
              agent: agent.agent,
              workspace: agent.workspace,
            },
          );
          return opened.ok ? ok(undefined) : opened;
        },
        showTab(agent: AgentAtWorkspace, session: Id<"ses">, workflow: string) {
          if (ctx.peek.harnessMembers?.isMember(session)) return;
          ctx.hostQueue.openTab({
            owner: "person",
            workspace: agent.workspace ?? { kind: "home" },
            target: { session },
            relation: null,
            source: null,
            desk: workflow,
          });
        },
        async send(session, message, text) {
          const sent = await command(COORDINATOR_CONTEXT, sendMessage, {
            id: message,
            session,
            content: textBlocks(text),
            delivery: "next_turn",
            refs: [],
          });
          return sent.ok ? ok(undefined) : sent;
        },
        async record(run: Input<typeof coordinatorRecord>) {
          const done = await command<{ run: CoordinatorRun }>(
            COORDINATOR_RECORD_CONTEXT,
            coordinatorRecord,
            run,
          );
          return done.ok ? ok(done.value.run) : done;
        },
      },
      ids,
    );
    const start: MemoryHandler = async (_who, input) => {
      const done = await service.start(input as never);
      return done.ok ? ok({ run: done.value }) : done;
    };
    return ok({ memory: [[route(coordinatorStart), start]] });
  },
});
