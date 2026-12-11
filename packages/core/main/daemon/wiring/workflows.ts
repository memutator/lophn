import { createIdSource, err, ok, type Result } from "../../../../base/mod.ts";
import { type Id, parseActor } from "../../../../protocol/base/mod.ts";
import {
  agentCards,
  workspaceSessionRead,
} from "../../../../protocol/lophn-agent/mod.ts";
import type {
  AuthenticatedContext,
  Output,
} from "../../../../protocol/server/mod.ts";
import {
  workflowDelete,
  workflowExport,
  workflowImport,
  workflowList,
  workflowRename,
  workflowSetCoordinator,
} from "../../../../protocol/workflows/mod.ts";
import { ledgerSnapshot } from "../../../lophn-agent/session/rewind/files.ts";
import { workspaceDepsOf } from "../../../lophn-agent/workspaces/mod.ts";
import type { MemoryHandler } from "../../../server/mod.ts";
import {
  createWorkflowService,
  workflowsNoHarnessKindSteps,
} from "../../../workflows/mod.ts";
import type { WiringFactory } from "./context.ts";
import {
  createWorkflowDefinitions,
  createWorkflowFiles,
  dropEngineSettingsStep,
  removeWorkflowFromLayouts,
  workflowDefinitionIdsStep,
  workflowLayoutIdsStep,
  workflowLedgerIdsStep,
  workflowModesByIdStep,
  workflowYamlToFlowStep,
} from "./workflows-files.ts";

// 정의 목록이 agent 선택지와 agent의 workspace를 읽는 core 안 machine 자격이다. 기동 때 ledger에 기록한다.
const WORKFLOWS_PRINCIPAL = "machine:workflows";
const WORKFLOWS_CONTEXT: AuthenticatedContext = {
  principal: WORKFLOWS_PRINCIPAL,
  actor: "machine",
  scope: {
    operations: [agentCards.name, workspaceSessionRead.name],
    targets: {},
  },
  conditions: {},
  credential_ref: WORKFLOWS_PRINCIPAL,
};

const route = (r: { resource: string; method: string }) =>
  `${r.resource}/${r.method}`;

// workflow 정의(폴더)의 route를 잇는다. 규칙은 workflows module의 service가 갖고, 시작과 run은 coordinator wiring의 일이다.
export const workflowsWiring: WiringFactory = () => ({
  name: "workflows",
  schemaStepsAfterTeams: workflowsNoHarnessKindSteps,
  // 이미 낸 step은 빼지 않는다. 엔진의 data를 옮기던 것은 같은 id의 no-op이다.
  dataSteps: [
    workflowDefinitionIdsStep,
    workflowLedgerIdsStep,
    workflowLayoutIdsStep,
    workflowModesByIdStep,
    workflowYamlToFlowStep,
    dropEngineSettingsStep,
  ],
  records: () => [WORKFLOWS_CONTEXT],
  build(ctx) {
    const ids = createIdSource({ clock: ctx.clock, random: ctx.random });
    // workflow를 지운 뒤(그래프가 commit한 다음) 창 배치 file에서 그 정의 id의 desk와 탭을 걷는다.
    ctx.objects.cleanup({
      kind: "workflow",
      name: "workflows.layout",
      on: "removed",
      run: (id) => removeWorkflowFromLayouts(ctx.root.path, id),
    });
    const read = async <T>(
      r: { resource: string; method: string },
      input: unknown,
    ): Promise<Result<T>> =>
      // biome-ignore lint/style/noNonNullAssertion: 등록된 read다
      (await ctx.runtime.reads.get(route(r))!(
        WORKFLOWS_CONTEXT,
        input,
      )) as Result<T>;

    const service = createWorkflowService({
      files: createWorkflowFiles(
        ctx.root.path,
        createWorkflowDefinitions(ctx.ledgerPath, ids),
      ),
      projects: {
        resolve(ref) {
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
      },
      agents: {
        async listCallable(project) {
          const listed = await ctx.runtime.readers.read(
            agentCards,
            WORKFLOWS_CONTEXT,
            { workspace: { kind: "project", id: project } },
          );
          if (!listed.ok) return listed;
          const { cards } = listed.value as Output<typeof agentCards>;
          return ok(
            cards.map((card) => ({
              name: card.handle,
              label: card.name,
              kind: card.runtime,
              harness_launches: card.harness_launches,
              default_harness_choice: card.default_harness_choice,
            })),
          );
        },
      },
      objects: {
        async remove(id) {
          const graph = await ctx.objects.remove({ kind: "workflow", id });
          return graph.ok ? ok(undefined) : graph;
        },
      },
    });

    const workspaceOf = async (who: AuthenticatedContext) => {
      const session = who.conditions.session;
      if (session === undefined) return null;
      const found = await read<Output<typeof workspaceSessionRead>>(
        workspaceSessionRead,
        { session },
      );
      return found.ok ? found.value.session.workspace : null;
    };

    // agent는 자기 project의 workflow만 고친다. 사람은 준 project 그대로다.
    const scopedProject = async (
      who: AuthenticatedContext,
      requested: string | undefined,
    ): Promise<Result<string | null>> => {
      if (parseActor(who.actor)?.kind !== "agent") return ok(requested ?? null);
      const workspace = await workspaceOf(who);
      if (workspace?.kind === "app" || who.conditions.app !== undefined) {
        return err({
          code: "forbidden",
          message: "an app agent cannot modify project workflows",
        });
      }
      const own =
        workspace?.kind === "project" ? workspace.id : who.conditions.project;
      if (own === undefined) return ok(requested ?? null);
      if (requested !== undefined && requested !== own) {
        return err({
          code: "forbidden",
          message: "an agent can only modify workflows in its own project",
        });
      }
      return ok(own);
    };

    const handler =
      (
        call: (
          input: never,
          who: AuthenticatedContext,
        ) => Promise<Result<unknown>>,
      ): MemoryHandler =>
      (who, input) =>
        call(input as never, who);

    return ok({
      memory: [
        [
          route(workflowList),
          handler(async (input: Parameters<typeof service.list>[0], who) => {
            // project를 안 적으면 agent가 있는 project다.
            const workspace =
              input.project === undefined ? await workspaceOf(who) : null;
            return service.list(
              input,
              workspace?.kind === "project" ? workspace.id : null,
            );
          }),
        ],
        [
          route(workflowRename),
          handler(async (i: Parameters<typeof service.rename>[0], who) => {
            const scoped = await scopedProject(who, i.project);
            return scoped.ok ? service.rename(i, scoped.value) : scoped;
          }),
        ],
        [
          route(workflowSetCoordinator),
          handler((i: Parameters<typeof service.setCoordinator>[0]) =>
            service.setCoordinator(i),
          ),
        ],
        [
          route(workflowDelete),
          handler(async (i: Parameters<typeof service.remove>[0], who) => {
            const scoped = await scopedProject(who, i.project);
            return scoped.ok ? service.remove(i, scoped.value) : scoped;
          }),
        ],
        [
          route(workflowExport),
          handler((i: Parameters<typeof service.exportWorkflow>[0]) =>
            service.exportWorkflow(i),
          ),
        ],
        [
          route(workflowImport),
          handler((i: Parameters<typeof service.importWorkflow>[0]) =>
            service.importWorkflow(i),
          ),
        ],
      ],
    });
  },
});
