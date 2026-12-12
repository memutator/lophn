import { err, ok, type Result } from "../../../base/mod.ts";
import {
  type AgentRow,
  agentCard,
  agentCards,
  agentList,
  agentRead,
  harnessLaunchesOf,
  harnessLaunchOf,
  isLophn,
  type Workspace,
} from "../../../protocol/lophn-agent/mod.ts";
import type {
  Input,
  Output,
  ReadDefinition,
  ReadSnapshot,
  RequestContext,
} from "../../../protocol/server/mod.ts";
import { loadSession, workspaceOf } from "../session/model.ts";
import { cardByHandle, cardsIn } from "./card.ts";
import {
  type AgentContext,
  avatarOf,
  effectiveModel,
  handleOf,
  type Loaded,
  listAgents,
  loadAgent,
  nameOf,
  openAgentContext,
  visibleIn,
  workspaceOfAgent,
} from "./inspect.ts";
import type { AgentDeps } from "./ports.ts";
import { receivedSkills } from "./resolve.ts";

function notFound(what: string): Result<never> {
  return err({ code: "not_found", message: `${what} not found` });
}

// agent session이 읽을 때 그 session이다. 사람과 machine은 undefined다.
function callerSession(snapshot: ReadSnapshot, ctx: RequestContext) {
  return ctx.conditions.session === undefined
    ? undefined
    : loadSession(snapshot, ctx.conditions.session);
}

// archived 앱의 workspace에 묶인 agent는 agent에게 없는 agent다. 사람의 화면은 그대로 본다.
function hiddenFrom(
  context: AgentContext,
  ctx: RequestContext,
  workspace: Workspace | null,
): boolean {
  return (
    ctx.actor.startsWith("agent:") &&
    workspace !== null &&
    context.lookups.workspaceArchived(workspace)
  );
}

function countsOf(
  context: AgentContext,
  loaded: Loaded,
  workspace: Workspace | null,
): NonNullable<AgentRow["counts"]> {
  if (loaded.issues.length > 0) return { skills: null, mcp: null };
  const definition = loaded.definition;
  const mcpOff = definition?.mcp_off ?? [];
  return {
    skills:
      definition?.runtime === "custom"
        ? (definition.skills?.length ?? 0)
        : receivedSkills(
            [
              ...context.lookups.skills(workspace),
              ...context.lookups.shared(
                context.lookups.reaching(
                  workspace,
                  definition?.deployed_skills ?? [],
                ),
              ),
            ],
            definition?.skills_off ?? [],
          ).length,
    mcp: context.lookups
      .mcp(workspace)
      .filter(
        (tool) =>
          !mcpOff.some(
            (off) =>
              off.server_name === tool.server_name &&
              (off.original_tool === undefined ||
                off.original_tool === tool.original_tool),
          ),
      ).length,
  };
}

function rowOf(
  context: AgentContext,
  loaded: Loaded,
  includeCounts: boolean,
): AgentRow {
  const workspace = workspaceOfAgent(loaded);
  const model = effectiveModel(context, loaded, workspace);
  const definition = loaded.definition;
  const launch = definition === null ? undefined : harnessLaunchOf(definition);
  return {
    agent: loaded.agent,
    handle: handleOf(loaded),
    name: nameOf(loaded),
    workspace,
    avatar: avatarOf(loaded),
    ...(definition?.avatar === undefined ? {} : { avatar_custom: true }),
    runtime: launch?.harness ?? definition?.runtime ?? "lophn",
    ...(definition?.harness_choices === undefined
      ? {}
      : {
          harness_launches: harnessLaunchesOf(definition),
          default_harness_choice: launch?.key,
        }),
    ...(definition?.description === undefined
      ? {}
      : { description: definition.description }),
    model:
      model === null
        ? null
        : {
            provider: model.value.provider,
            model_name: model.value.model_name,
            source: model.source,
          },
    browser_profile: definition?.browser_profile ?? null,
    issues: loaded.issues,
    ...(includeCounts ? { counts: countsOf(context, loaded, workspace) } : {}),
  };
}

export function createAgentReads(deps: AgentDeps): {
  list: ReadDefinition<typeof agentList>;
  read: ReadDefinition<typeof agentRead>;
  card: ReadDefinition<typeof agentCard>;
  cards: ReadDefinition<typeof agentCards>;
} {
  return {
    list: {
      route: agentList,
      handle(
        snapshot: ReadSnapshot,
        ctx,
        input: Input<typeof agentList>,
      ): Result<Output<typeof agentList>> {
        const context = openAgentContext(deps, snapshot.sql);
        if (!context.ok) return context;
        const listed = listAgents(context.value);
        if (!listed.ok) return listed;
        // agent 자격은 자기 session의 workspace로 좁힌다. 사람은 workspace를 줄 때만 좁힌다.
        const caller = callerSession(snapshot, ctx);
        const scope =
          caller === undefined ? input.workspace : workspaceOf(caller);
        const narrowed = caller !== undefined || input.workspace !== undefined;
        return ok({
          agents: listed.value
            .filter((loaded) => !narrowed || visibleIn(loaded, scope ?? null))
            .filter(
              (loaded) =>
                !hiddenFrom(context.value, ctx, workspaceOfAgent(loaded)),
            )
            .map((loaded) =>
              rowOf(context.value, loaded, input.include_counts === true),
            ),
          as_of_seq: snapshot.as_of_seq,
          next_cursor: null,
        });
      },
    },
    card: {
      route: agentCard,
      handle(
        snapshot: ReadSnapshot,
        ctx,
        input: Input<typeof agentCard>,
      ): Result<Output<typeof agentCard>> {
        const context = openAgentContext(deps, snapshot.sql);
        if (!context.ok) return context;
        const session = callerSession(snapshot, ctx);
        // workspace를 주면 그 workspace의 agent(lophn은 그 workspace의 것)를, 없으면 session의 workspace를 본다.
        const at =
          input.workspace !== undefined
            ? { workspace: input.workspace }
            : session === undefined
              ? null
              : { workspace: workspaceOf(session) };
        const card = cardByHandle(context.value, input.handle, at);
        if (!card.ok) return card;
        if (hiddenFrom(context.value, ctx, card.value.workspace)) {
          return notFound("agent");
        }
        return ok({
          card: card.value,
          as_of_seq: snapshot.as_of_seq,
          next_cursor: null,
        });
      },
    },
    cards: {
      route: agentCards,
      handle(
        snapshot: ReadSnapshot,
        ctx,
        input: Input<typeof agentCards>,
      ): Result<Output<typeof agentCards>> {
        const context = openAgentContext(deps, snapshot.sql);
        if (!context.ok) return context;
        if (hiddenFrom(context.value, ctx, input.workspace)) {
          return notFound("workspace");
        }
        const cards = cardsIn(context.value, input.workspace);
        if (!cards.ok) return cards;
        return ok({
          cards: cards.value,
          as_of_seq: snapshot.as_of_seq,
          next_cursor: null,
        });
      },
    },
    read: {
      route: agentRead,
      handle(
        snapshot: ReadSnapshot,
        ctx,
        input: Input<typeof agentRead>,
      ): Result<Output<typeof agentRead>> {
        const context = openAgentContext(deps, snapshot.sql);
        if (!context.ok) return context;
        const asked = input.workspace ?? null;
        if (
          asked !== null &&
          (context.value.lookups.workspaceName(asked) === null ||
            hiddenFrom(context.value, ctx, asked))
        ) {
          return notFound("workspace");
        }
        const found = loadAgent(context.value, input.agent);
        if (!found.ok) return found;
        if (
          found.value === null ||
          hiddenFrom(context.value, ctx, workspaceOfAgent(found.value))
        ) {
          return notFound("agent");
        }
        const loaded = found.value;
        // lophn의 model은 그 workspace의 층으로 푼다.
        const model = effectiveModel(
          context.value,
          loaded,
          isLophn(loaded.agent) ? workspaceOfAgent(loaded) : asked,
        );
        const avatar = avatarOf(loaded);
        return ok({
          agent: loaded.agent,
          definition: loaded.definition,
          hash: loaded.file?.hash ?? null,
          effective: {
            name: {
              value: nameOf(loaded),
              source:
                nameOf(loaded) !== loaded.defaultName
                  ? "agent"
                  : workspaceOfAgent(loaded) === null
                    ? "global"
                    : "project",
            },
            avatar: {
              value: avatar,
              source:
                !isLophn(loaded.agent) &&
                loaded.definition?.avatar !== undefined
                  ? "agent"
                  : "global",
            },
            model,
          },
          issues: loaded.issues,
          as_of_seq: snapshot.as_of_seq,
          next_cursor: null,
        });
      },
    },
  };
}
