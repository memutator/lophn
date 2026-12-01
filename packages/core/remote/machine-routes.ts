// 다른 기계를 부르는 `machines/call`·`machines/watch` handler. 받는 기계는 요청한 쪽마다 다르게 대하므로(`screen`만, 허락받은 컴퓨터일 때 사람
// route와 자동 확인까지) 그 기계에 닿는 요청한 쪽을 여기서 자격으로 정한다: 살아 있는 shell capability를 실은 call은 이 기계의 화면(`screen`),
// capability가 없는 사람의 CLI token은 사람의 터미널(`terminal`)이고, 입력의 어떤 칸도 요청한 쪽을 정하지 못한다. capability는 이 컴퓨터
// core의 것이라 다른 기계로 넘기지 않는다. watch는 화면의 것이라 늘 capability가 필요하다. watch의 구독자는 (capability,
// watcher)라 그 shell이 끝나면 그 shell의 구독이 모두 빠진다(새 shell의 watcher 이름이 옛 것과 겹쳐도 옛 구독이 남지 않는다).

import type { z } from "zod";
import { err, ok, type Result } from "../../base/mod.ts";
import { appList } from "../../protocol/apps/apps.ts";
import { appTools } from "../../protocol/apps/declaration/read.ts";
import {
  objectSchema,
  TOOL_NAME,
} from "../../protocol/apps/declaration/tools.ts";
import type { EventCondition } from "../../protocol/events/mod.ts";
import type { SkillDeployment } from "../../protocol/lophn-agent/skill-settings.ts";
import type {
  AgentId,
  Workspace,
} from "../../protocol/lophn-agent/workspaces.ts";
import {
  type MachineCandidate,
  type Requester,
  requesterName,
  resolveMachine,
} from "../../protocol/machine/requester.ts";
import type { machinesAppTools } from "../../protocol/remote/routes.ts";
import type { Links } from "./links.ts";

export function createMachineRoutes(deps: {
  links: Pick<Links, "callDevice" | "watch" | "forget">;
  // 컴퓨터 이름, `mch_`, `dev_`로 명단의 컴퓨터를 고른다.
  resolve(ref: string): Result<MachineCandidate>;
  // control `connect {client: shell}`이 준 살아 있는 capability인가.
  capability(value: string): boolean;
  // capability가 끝날 때 부른다(그 shell의 Gateway가 닫혔다).
  onEnd(listener: (capability: string) => void): void;
}) {
  deps.onEnd((capability) => deps.links.forget(capability));
  const forbidden = (): Result<never> =>
    err({
      code: "forbidden",
      message: "this shell capability is not live",
    });
  return {
    call(
      _who: unknown,
      input: {
        machine: string;
        resource: string;
        method: string;
        body: unknown;
        shell_capability?: string;
      },
    ): Promise<Result<unknown>> {
      let by: Requester;
      if (input.shell_capability === undefined) by = { kind: "terminal" };
      else if (deps.capability(input.shell_capability)) by = { kind: "screen" };
      else return Promise.resolve(forbidden());
      const found = deps.resolve(input.machine);
      if (!found.ok) return Promise.resolve(found);
      if (found.value.self) {
        return Promise.resolve(
          err({
            code: "invalid_input",
            message: "that is this computer; call its routes directly",
          }),
        );
      }
      const { resource, method, body } = input;
      return deps.links.callDevice(found.value.device, {
        resource,
        method,
        body,
        by,
        ...((resource === "terminals" && method === "input") ||
        (resource === "acp" && method === "send")
          ? { lane: "interactive" as const }
          : {}),
      });
    },
    watch(
      _who: unknown,
      input: {
        machine: string;
        watcher: string;
        conditions: EventCondition[];
        shell_capability: string;
      },
    ): Result<object> {
      if (!deps.capability(input.shell_capability)) return forbidden();
      return deps.links.watch(
        { capability: input.shell_capability, watcher: input.watcher },
        input.machine,
        input.conditions,
      );
    },
  };
}

// 다른 컴퓨터가 낸 command 목록은 이 컴퓨터 밖의 글이고 그 컴퓨터가 언제든 바꾼다. 모델과 사람에게 닿기 전에 이 컴퓨터가 낸 선언이 지나는 규칙으로
// 다시 거른다: command 이름은 선언의 이름 규칙(줄바꿈·공백 없음), inputSchema는 선언의 검사, 설명과 schema와 개수와 답 전체는 상한을 둔다.
// 틀린 command는 목록에서 뺀다(목록 전체를 실패시키지 않는다).
const MAX_COMMANDS = 64;
const MAX_DESCRIPTION = 1024;
const MAX_SCHEMA_BYTES = 16 * 1024;
const MAX_VIEW_BYTES = 256 * 1024;
// 줄바꿈과 탭은 설명에 쓸 수 있다. 그 밖의 제어 문자는 뺀다.
const CONTROLS = /[^\P{Cc}\n\t]/gu;

function checkedView(
  view: z.infer<typeof appTools.output>,
): z.infer<typeof appTools.output> {
  const tools: z.infer<typeof appTools.output>["tools"] = [];
  for (const command of view.tools) {
    if (tools.length >= MAX_COMMANDS) break;
    if (!TOOL_NAME.test(command.name)) continue;
    const description = command.description
      .replace(CONTROLS, "")
      .trim()
      .slice(0, MAX_DESCRIPTION);
    if (description === "") continue;
    const inputSchema = command.inputSchema;
    if (inputSchema !== null) {
      const checked = objectSchema(inputSchema, "inputSchema");
      if (
        !checked.ok ||
        JSON.stringify(inputSchema).length > MAX_SCHEMA_BYTES
      ) {
        continue;
      }
    }
    tools.push({ ...command, description, inputSchema });
  }
  return {
    ...view,
    name: requesterName(view.name.replace(CONTROLS, "")),
    tools,
  };
}

// `machines/app_tools`: agent runtime이 그 session에 배포된 다른 기계 앱(또는 지금 `--on`으로 부르는 `target` 앱)의 command 목록을 읽는다.
export function createMachineAppTools(deps: {
  links: Pick<Links, "callDevice">;
  // 명단의 컴퓨터(이 컴퓨터 포함).
  computers(): MachineCandidate[];
  // 그 session이 받는 배포 기록(전역, workspace, agent 층에서 끈 skill을 뺀 것).
  deployments(who: {
    agent: AgentId;
    workspace: Workspace | null;
  }): Promise<readonly SkillDeployment[]>;
  // 캐시에 저장한 다른 기계 앱 이름(꺼진 기계의 앱을 `lophn help`에 보이는 표시값).
  cachedName?(machine: string, app: string): Promise<string | null>;
  // 사람이 보는 agent 이름과 그 정의가 범위를 잡은 workspace(전역 agent는 null).
  agent(
    agent: AgentId,
  ): Promise<{ name: string; workspace?: Workspace | null } | null>;
  // 그 컴퓨터가 이만큼 답하지 않으면 "not reachable now"다(link의 120초를 기다리지 않는다).
  deadlineMs?: number;
}) {
  const deadline = deps.deadlineMs ?? 5000;
  async function callTimed(
    device: string,
    call: Parameters<Links["callDevice"]>[1],
  ): Promise<Result<unknown> | undefined> {
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<undefined>((resolve) => {
      timer = setTimeout(() => resolve(undefined), deadline);
    });
    try {
      return await Promise.race([deps.links.callDevice(device, call), late]);
    } finally {
      clearTimeout(timer);
    }
  }
  // 그 agent의 목록을 그 기계에 묻는 일은 session 없는 그 agent로 한다. 닿지 않거나 거절하거나 늦거나 읽을 수 없는 앱은 `view: null`이다.
  return async function appToolsOf(
    input: z.infer<typeof machinesAppTools.input>,
  ): Promise<Result<z.infer<typeof machinesAppTools.output>>> {
    const machines = deps.computers();
    const info = await deps.agent(input.agent);
    const received = (
      await deps.deployments({ agent: input.agent, workspace: input.workspace })
    ).filter((entry) => entry.machine !== undefined);
    const by = {
      kind: "agent",
      agent: input.agent,
      session: null,
      name: requesterName(info?.name ?? input.agent),
    } as const;

    type TargetApp = {
      machine: string;
      app: string;
      skills: Set<string>;
      explicit: boolean;
    };
    const grouped = new Map<string, TargetApp>();
    for (const entry of received) {
      const machine = entry.machine!;
      const k = `${machine}\0${entry.app}`;
      const existing = grouped.get(k);
      if (existing === undefined) {
        grouped.set(k, {
          machine,
          app: entry.app,
          skills: new Set([entry.skill]),
          explicit: false,
        });
      } else {
        existing.skills.add(entry.skill);
      }
    }

    // 배포되지 않은 다른 컴퓨터 앱도 `--on <컴퓨터>`와 slug로 부르면 선언을 읽어 Gate까지 가게 한다.
    if (input.target !== undefined) {
      const resolved = resolveMachine(input.target.machine, machines);
      if (resolved.ok && !resolved.value.self) {
        const listed = await callTimed(resolved.value.device, {
          resource: appList.resource,
          method: appList.method,
          body: { status: "active" },
          by,
        });
        const parsed = listed?.ok
          ? appList.output.safeParse(listed.value)
          : undefined;
        const found = parsed?.success
          ? parsed.data.apps.find((one) => one.slug === input.target!.slug)
          : undefined;
        if (found !== undefined) {
          const k = `${resolved.value.machine}\0${found.id}`;
          const existing = grouped.get(k);
          if (existing === undefined) {
            grouped.set(k, {
              machine: resolved.value.machine,
              app: found.id,
              skills: new Set(),
              explicit: true,
            });
          } else {
            existing.explicit = true;
          }
        }
      }
    }

    if (grouped.size === 0) return ok({ machines, apps: [] });

    let budget = MAX_VIEW_BYTES;
    const rows = await Promise.all(
      [...grouped.values()].map(async (item) => {
        const found = resolveMachine(item.machine, machines);
        let view: z.infer<typeof appTools.output> | null = null;
        if (found.ok && !found.value.self) {
          const read = await callTimed(found.value.device, {
            resource: appTools.resource,
            method: appTools.method,
            body: { app: item.app },
            by,
          });
          const parsed = read?.ok
            ? appTools.output.safeParse(read.value)
            : undefined;
          if (parsed?.success) {
            const publicSkills = parsed.data.public_skills ?? [];
            const reached = [...item.skills].some((skill) =>
              publicSkills.includes(skill),
            );
            // 배포 기록이 더는 active release의 public skill에 맞지 않으면 목록에 싣지 않는다(직접 부른 target은 Gate까지 보낸다).
            if (!reached && !item.explicit) {
              return null;
            }
            const checked = checkedView(parsed.data);
            const size = JSON.stringify(checked).length;
            if (size <= budget) {
              budget -= size;
              view = checked;
            }
          }
        }
        if (view === null && item.explicit && item.skills.size === 0) {
          return null;
        }
        const fallback =
          view?.name ??
          (await deps.cachedName?.(item.machine, item.app)) ??
          item.app;
        return {
          machine: item.machine,
          app: item.app,
          name: requesterName(fallback),
          view,
        };
      }),
    );
    return ok({
      machines,
      apps: rows.filter((row): row is NonNullable<typeof row> => row !== null),
    });
  };
}
