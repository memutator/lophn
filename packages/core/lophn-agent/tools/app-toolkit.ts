import type { z } from "zod";
import { ok, type Result } from "../../../base/mod.ts";
import { appTools } from "../../../protocol/apps/declaration/read.ts";
import { appList } from "../../../protocol/apps/mod.ts";
import type { AgentAtWorkspace } from "../../../protocol/lophn-agent/workspaces.ts";
import type { SkillDeployment } from "../../../protocol/lophn-agent/mod.ts";
import type { MachineCandidate } from "../../../protocol/machine/requester.ts";
import { machinesAppTools } from "../../../protocol/remote/mod.ts";
import { appReached } from "../extensions/deployments.ts";
import { type CoreCall, readOf } from "../run-loop/core-call.ts";
import type { AppToolView } from "./app-tool/command.ts";

// agent runtime의 앱 command 연결. `lophn <slug> <command>`를 부를 때 그 session에 닿는 배포 기록(전역, workspace, agent 층)이 가리킨 앱과
// 그 앱 workspace의 자기 앱, 부른 slug의 앱을 읽고 그 앱의 활성 release 선언을 읽는다. 배포되지 않은 앱도 부른 slug(다른 컴퓨터는 `--on` 포함)로는
// 풀려야 Gate에 닿아 묻는다. 다른 기계의 앱(배포 기록에 `machine`이 있는 것과 지금 `--on`으로 부르는 앱)은 core의 `machines/app_tools`가 그 기계에 물어 읽는다.
// 판정은 만들지 않는다: Gate는 호출이 지나는 core의 호출 경로가 건다.

type AppToolLoad = {
  // 이 기계의 앱과 읽은 다른 기계의 앱(`machine`이 있다). 닿지 않거나 거절한 다른 기계의 앱은 없다.
  views: readonly AppToolView[];
  // 배포됐지만 지금 닿지 못한 다른 기계의 앱.
  unreachable: readonly { machine: string; name: string }[];
  // 명단의 컴퓨터(이 컴퓨터 포함). `--on`이 이것에서 기계를 고른다.
  machines: readonly MachineCandidate[];
};

// 한 turn 동안 다른 컴퓨터의 목록을 한 번만 읽도록 turn이 들고 있는 자리다. 닿지 않아 비어 온 답도 그 turn 동안 그대로다.
export type RemoteMemo = {
  read?: Promise<Result<MachinesAppTools>>;
  targets?: Map<string, Promise<Result<MachinesAppTools>>>;
};
type MachinesAppTools = z.output<typeof machinesAppTools.output>;

// 받는 배포가 닿게 한 이 컴퓨터 앱(id)이다. 앱마다 active release의 public skill을 읽어 `appReached`로 가린다. 읽지 못한 앱은 닿지 않은 것이다.
export async function reachedAppIds(
  machine: CoreCall,
  received: readonly SkillDeployment[],
): Promise<Set<string>> {
  const reached = new Set<string>();
  const local = received.filter((entry) => entry.machine === undefined);
  for (const app of new Set(local.map((entry) => entry.app))) {
    const read = await readOf(machine, appTools, { app });
    if (read.ok && appReached(local, app, read.value.public_skills ?? [])) {
      reached.add(app);
    }
  }
  return reached;
}

export type AppToolkit = {
  // 지금의 선언과 배포. memo가 있으면 다른 컴퓨터의 목록은 그 turn에 한 번만 읽는다. `slug`와 `on`은 지금 부르는 앱이다:
  // 배포되지 않았어도 그 앱의 command를 읽어 호출이 Gate까지 간다.
  load(
    who: AgentAtWorkspace,
    memo?: RemoteMemo,
    slug?: string,
    on?: string,
  ): Promise<Result<AppToolLoad>>;
};

// 다른 컴퓨터가 이만큼 답하지 않으면 그 컴퓨터의 앱은 "not reachable now"다.
const REMOTE_READ_MS = 8000;

export function createAppToolkit(options: {
  // machine 자격의 loopback. 앱의 활성 release 선언을 읽는다.
  machine: CoreCall;
  // 그 session이 받는 배포 기록이다(전역, workspace, agent 층에서 끈 skill을 뺀 것). 읽지 못한 층은 없는 것이다.
  deployments(who: AgentAtWorkspace): Promise<readonly SkillDeployment[]>;
  remoteReadMs?: number;
}): AppToolkit {
  const MAX_APP_PAGES = 20;

  // 활성 앱 전부의 id와 slug다. 읽지 못하면 이 컴퓨터의 앱이 없는 것이다.
  async function activeApps(): Promise<{ id: string; slug: string }[]> {
    const found: { id: string; slug: string }[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < MAX_APP_PAGES; page += 1) {
      const listed = await readOf(options.machine, appList, {
        status: "active",
        ...(cursor === undefined ? {} : { cursor }),
      });
      if (!listed.ok) return found;
      for (const app of listed.value.apps) {
        found.push({ id: app.id, slug: app.slug });
      }
      if (listed.value.next_cursor === null) break;
      cursor = listed.value.next_cursor;
    }
    return found;
  }

  async function load(
    who: AgentAtWorkspace,
    memo?: RemoteMemo,
    slug?: string,
    on?: string,
  ): Promise<Result<AppToolLoad>> {
    const views: AppToolView[] = [];
    // 닿는 앱의 규칙은 Gate와 같다(`appReached`): 받는 배포 가운데 그 앱의 지금 public skill이 있다. 앱 자기 workspace와 지금 부르는 앱(`slug`)은
    // 닿지 않아도 읽어 호출이 Gate까지 간다.
    const received = await options.deployments(who);
    const localReceived = received.filter(
      (entry) => entry.machine === undefined,
    );
    const remoteReceived = received.filter(
      (entry) => entry.machine !== undefined,
    );
    const deployed = new Set(localReceived.map((entry) => entry.app));
    const own = who.workspace?.kind === "app" ? who.workspace.id : null;
    if (on === undefined) {
      for (const app of await activeApps()) {
        if (!deployed.has(app.id) && app.id !== own && app.slug !== slug) {
          continue;
        }
        const read = await readOf(options.machine, appTools, { app: app.id });
        // active release가 없거나 읽지 못한 앱은 선언이 없는 앱과 같다.
        if (!read.ok) continue;
        if (
          app.id !== own &&
          app.slug !== slug &&
          !appReached(localReceived, app.id, read.value.public_skills ?? [])
        ) {
          continue;
        }
        views.push({
          app: read.value.app,
          slug: read.value.slug,
          name: read.value.name,
          release: read.value.release,
          tools: read.value.tools,
        });
      }
    }
    const target =
      on !== undefined && slug !== undefined
        ? { machine: on, slug }
        : undefined;
    // 다른 기계의 배포도 없고 `--on` 호출도 아니면 core에 묻지 않는다.
    if (remoteReceived.length === 0 && target === undefined) {
      return ok({ views, unreachable: [], machines: [] });
    }
    const start = () => {
      let timer: NodeJS.Timeout | undefined;
      const late = new Promise<Result<never>>((resolve) => {
        timer = setTimeout(
          () =>
            resolve({
              ok: false,
              error: { code: "unavailable", message: "no answer in time" },
            }),
          options.remoteReadMs ?? REMOTE_READ_MS,
        );
      });
      return Promise.race([
        readOf(options.machine, machinesAppTools, {
          agent: who.agent,
          workspace: who.workspace,
          ...(target === undefined ? {} : { target }),
        }),
        late,
      ]).finally(() => clearTimeout(timer));
    };
    let remote: Result<MachinesAppTools>;
    if (memo === undefined) {
      remote = await start();
    } else if (target === undefined) {
      remote = await (memo.read ??= start());
    } else {
      const key = `${target.machine}\0${target.slug}`;
      memo.targets ??= new Map();
      let promise = memo.targets.get(key);
      if (promise === undefined) {
        promise = start();
        memo.targets.set(key, promise);
      }
      remote = await promise;
    }
    // 읽지 못하면 다른 기계의 앱이 닿지 않은 것으로 두고 이 기계의 앱은 그대로 쓴다.
    if (!remote.ok) {
      const seen = new Set<string>();
      const unreachable: { machine: string; name: string }[] = [];
      for (const one of remoteReceived) {
        if (one.machine === undefined) continue;
        const key = `${one.machine}\0${one.app}`;
        if (seen.has(key)) continue;
        seen.add(key);
        unreachable.push({ machine: one.machine, name: one.app });
      }
      return ok({ views, unreachable, machines: [] });
    }
    const unreachable: { machine: string; name: string }[] = [];
    for (const row of remote.value.apps) {
      if (row.view === null) {
        unreachable.push({ machine: row.machine, name: row.name });
        continue;
      }
      views.push({
        app: row.app,
        machine: row.machine,
        slug: row.view.slug,
        name: row.name,
        release: row.view.release,
        tools: row.view.tools,
      });
    }
    return ok({ views, unreachable, machines: remote.value.machines });
  }

  return { load };
}
