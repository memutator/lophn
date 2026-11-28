// agent가 다른 컴퓨터의 agent 명함을 읽는 길이다. 보내는 쪽(`machines/agents`)은 agent session 대신 그 컴퓨터의
// `a2a/agents`를 부르고, 받는 쪽은 명단의 컴퓨터에게만 답한다. 받는 쪽은 이 기계에서 private인 workspace의
// 명함을 내주지 않고 그런 workspace가 있는지도 알리지 않는다. 누구를 부를지는 고르지 않는다(지침의 일이다).

import type { z } from "zod";
import { err, type LophnError, ok, type Result } from "../../base/mod.ts";
import type { Id } from "../../protocol/base/ids.ts";
import { a2aAgents, machinesAgents } from "../../protocol/lophn-agent/a2a.ts";
import type { AgentCard } from "../../protocol/lophn-agent/agent-definitions.ts";
import {
  type CallPolicy,
  isPrivate,
} from "../../protocol/lophn-agent/call-policy.ts";
import { type RemoteWorkspace } from "../../protocol/lophn-agent/calls.ts";
import type {
  AgentAddress,
  AgentId,
  Workspace,
} from "../../protocol/lophn-agent/workspaces.ts";
import {
  type MachineCandidate,
  type Requester,
  requesterName,
} from "../../protocol/machine/requester.ts";
import type { AuthenticatedContext } from "../../protocol/server/mod.ts";

export type A2aListsDeps = {
  // 이 기계의 call 정책(private workspace).
  policy(): CallPolicy;
  // 명단의 컴퓨터(이 컴퓨터 포함)와 그 컴퓨터로 route 하나 넘기기. remote wiring이 늦게 낸다.
  computers(): MachineCandidate[];
  resolve(ref: string): Result<MachineCandidate>;
  call(
    device: string,
    call: {
      resource: string;
      method: string;
      body: unknown;
      deadlineMs: number;
    },
    by: Requester,
  ): Promise<Result<unknown>>;
  // 받는 쪽이 이 기계의 ledger에서 읽는 것.
  project(
    id: string,
  ): { identity: string; name: string; archived: boolean } | null;
  projectByIdentity(identity: string): string | null;
  app(id: string): { id?: Id<"app">; name: string; archived: boolean } | null;
  // 명함은 `withoutApps`(app id)의 앱을 싣지 않고 만든다.
  cards(
    workspace: Workspace | null,
    withoutApps: readonly string[],
  ): Promise<Result<AgentCard[]>>;
  // 보내는 쪽: 부른 session이 다른 컴퓨터에 닿아도 되는가(`remoteReach`)와 그 agent의 이름.
  sender(
    session: Id<"ses">,
  ): Result<{ workspace: Workspace | null; agent: AgentId; name: string }>;
  // 이 기계의 workspace 이름을 기계를 건너는 꼴로 바꾼다(`remoteWorkspaceOf`). 이름이 없으면 부른 쪽 workspace다.
  remoteWorkspace(
    name: AgentAddress["workspace"],
    caller: Workspace | null,
    targetMachine?: Id<"mch">,
  ): Result<RemoteWorkspace>;
  // 그 컴퓨터가 이만큼 답하지 않으면 offline/unreachable이다(link의 120초를 기다리지 않는다).
  deadlineMs?: number;
};

const forbidden = (message: string): Result<never> =>
  err({ code: "forbidden", message });

// 다른 컴퓨터가 낸 글은 이 컴퓨터 밖의 것이다. model에 닿기 전에 모든 글 칸의 제어 문자를 빼고 길이와 개수를 줄인다
// (`machines/app_tools`와 같다). id와 enum 칸은 output schema가 이미 검사했다.
const MAX_ITEMS = 200;
const MAX_DIFF = 50;
const MAX_NOTES = 20;
const MAX_TITLE = 256;
const MAX_TEXT = 1024;
// 줄바꿈과 탭은 설명에 쓸 수 있다. 그 밖의 제어 문자는 뺀다.
const CONTROLS = /[^\P{Cc}\n\t]/gu;
const LINE_BREAKS = /[\n\t]/g;
const ERROR_CODES = new Set<string>([
  "invalid_input",
  "not_found",
  "forbidden",
  "unauthorized",
  "conflict",
  "unavailable",
  "internal",
]);

function text(value: string, max: number): string {
  return value.replace(CONTROLS, "").trim().slice(0, max);
}
function line(value: string, max: number): string {
  return text(value.replace(LINE_BREAKS, " "), max);
}
function label(value: string): string {
  return requesterName(value.replace(CONTROLS, "").replace(LINE_BREAKS, " "));
}

function checkedCard(card: AgentCard): AgentCard {
  const { model, description, ...rest } = card;
  return {
    ...rest,
    handle: label(card.handle),
    name: label(card.name),
    ...(description === undefined
      ? {}
      : { description: text(description, MAX_TEXT) }),
    ...(model === undefined
      ? {}
      : {
          model: {
            provider: line(model.provider, MAX_TITLE),
            model_name: line(model.model_name, MAX_TITLE),
            price: model.price,
          },
        }),
    diff: {
      plus: card.diff.plus.slice(0, MAX_DIFF).map((one) => line(one, MAX_TEXT)),
      minus: card.diff.minus
        .slice(0, MAX_DIFF)
        .map((one) => line(one, MAX_TEXT)),
    },
    notes: card.notes.slice(0, MAX_NOTES).map((one) => text(one, MAX_TEXT)),
  };
}

export function createA2aLists(deps: A2aListsDeps) {
  const deadline = deps.deadlineMs ?? 5000;

  // 받는 쪽은 명단의 다른 컴퓨터의 core만 부른다(기기 자격). 명단의 컴퓨터 목록에 폰은 없으므로 폰과 명단 밖 기기, 기기가 아닌 자격은
  // 읽지 못한다.
  function origin(ctx: AuthenticatedContext): Result<Id<"mch">> {
    const device = ctx.principal.startsWith("device:")
      ? ctx.principal.slice("device:".length)
      : null;
    const found = deps
      .computers()
      .find((one) => !one.self && one.device === device);
    return found === undefined
      ? forbidden("only another computer of this person reads this")
      : ok(found.machine as Id<"mch">);
  }

  // 기계를 건너는 이름을 이 기계의 workspace로 푼다. 없거나 보관했거나 private이면 null이다(셋을 가르지 않는다).
  function local(
    name: RemoteWorkspace,
  ): { workspace: Workspace | null } | null {
    let workspace: Workspace | null;
    if ("home" in name) workspace = null;
    else if ("app" in name) {
      const app = deps.app(name.app);
      if (app === null || app.archived) return null;
      workspace = { kind: "app", id: app.id ?? (name.app as Id<"app">) };
    } else {
      const id = deps.projectByIdentity(name.project);
      const project = id === null ? null : deps.project(id);
      if (id === null || project === null || project.archived) return null;
      workspace = { kind: "project", id: id as Id<"prj"> };
    }
    return isPrivate(deps.policy(), workspace) ? null : { workspace };
  }

  async function agents(
    ctx: AuthenticatedContext,
    input: z.infer<typeof a2aAgents.input>,
  ): Promise<Result<z.infer<typeof a2aAgents.output>>> {
    const from = origin(ctx);
    if (!from.ok) return from;
    const found = local(input.workspace);
    if (found === null) return ok({ found: false, cards: [] });
    // 이 기계에서 private인 앱은 명함의 차이(할당한 앱의 command·skill)에도 이름을 남기지 않는다.
    const hidden = deps.policy().private.flatMap((one) => {
      const app = one.kind === "app" ? deps.app(one.id) : null;
      return one.kind === "app" && app !== null ? [one.id] : [];
    });
    const cards = await deps.cards(found.workspace, hidden);
    if (!cards.ok) return cards;
    return ok({
      found: true,
      cards: cards.value,
    });
  }

  // 보내는 쪽: 부른 session이 다른 컴퓨터에 닿아도 되는지 보고 그 컴퓨터를 고른다.
  function target(
    ctx: AuthenticatedContext,
    machine: string,
  ): Result<{
    computer: MachineCandidate;
    workspace: Workspace | null;
    by: Requester;
  }> {
    const session = ctx.conditions.session as Id<"ses"> | undefined;
    if (session === undefined) {
      return forbidden("only an agent session reads another computer");
    }
    const sender = deps.sender(session);
    if (!sender.ok) return sender;
    const computer = deps.resolve(machine);
    if (!computer.ok) return computer;
    if (computer.value.self) {
      return err({
        code: "invalid_input",
        message: "that is this computer; leave out --on",
      });
    }
    return ok({
      computer: computer.value,
      workspace: sender.value.workspace,
      by: {
        kind: "agent",
        agent: sender.value.agent,
        session,
        name: requesterName(sender.value.name),
      },
    });
  }

  async function ask<T>(
    computer: MachineCandidate,
    route: { resource: string; method: string; output: z.ZodType<T> },
    body: unknown,
    by: Requester,
  ): Promise<Result<T>> {
    const answer = await deps.call(
      computer.device,
      {
        resource: route.resource,
        method: route.method,
        body,
        deadlineMs: deadline,
      },
      by,
    );
    if (!answer.ok) {
      if (answer.error.code === "not_found") {
        return err({
          code: "unavailable",
          message: `${computer.name} runs an older lophn; update lophn there`,
        });
      }
      if (answer.error.code === "unavailable") {
        return err({
          code: "unavailable",
          message: `${computer.name} is offline or unreachable right now; live listing needs it online, while spawn --on queues and delivers when it comes back`,
        });
      }
      // 그 밖의 오류도 그 컴퓨터의 글이다. 정해진 꼴로 다시 쓰고 details는 싣지 않는다.
      const code = String(answer.error.code);
      return err({
        code: ERROR_CODES.has(code)
          ? (code as LophnError["code"])
          : "unavailable",
        message: `${computer.name} refused: ${line(String(answer.error.message), MAX_TITLE)}`,
      });
    }
    const parsed = route.output.safeParse(answer.value);
    return parsed.success
      ? ok(parsed.data)
      : err({
          code: "unavailable",
          message: `${computer.name} gave an answer this computer cannot read`,
        });
  }

  async function machineAgents(
    ctx: AuthenticatedContext,
    input: z.infer<typeof machinesAgents.input>,
  ): Promise<Result<z.infer<typeof machinesAgents.output>>> {
    const found = target(ctx, input.machine);
    if (!found.ok) return found;
    const { computer, by } = found.value;
    const workspace = deps.remoteWorkspace(
      input.workspace,
      found.value.workspace,
      computer.machine as Id<"mch">,
    );
    if (!workspace.ok) return workspace;
    const read = await ask(
      computer,
      a2aAgents,
      { workspace: workspace.value },
      by,
    );
    if (!read.ok) return read;
    return ok({
      machine: { machine: computer.machine, name: computer.name },
      workspace: workspace.value,
      found: read.value.found,
      cards: read.value.cards.slice(0, MAX_ITEMS).map(checkedCard),
    });
  }

  return { agents, machineAgents };
}
