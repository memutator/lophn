import { lstat, mkdir, open, readdir } from "node:fs/promises";
import { isAbsolute } from "node:path";
import process from "node:process";
import {
  createIdSource,
  cryptoRandom,
  err,
  ok,
  type Result,
  systemClock,
} from "../../../base/mod.ts";
import type { Tracer } from "../../../base/telemetry/mod.ts";
import {
  DEFAULT_LOCAL_TOOL_TRUST_SETTING,
  LOCAL_TOOL_TRUST_SETTING_KEY,
  localToolTrustSettingSchema,
  toolGateCheck,
} from "../../../protocol/approvals/mod.ts";
import { appTools } from "../../../protocol/apps/declaration/read.ts";
import { appGet } from "../../../protocol/apps/mod.ts";
import { type Id, idSchema } from "../../../protocol/base/ids.ts";
import { settingsList } from "../../../protocol/config/mod.ts";
import { askWait } from "../../../protocol/lophn-agent/ask-tool.ts";
import { tabsList } from "../../../protocol/lophn-agent/host-queue.ts";
import {
  type AgentId,
  type AgentWorkspace,
  instructionsGet,
  type MemoryScope,
  memoryList,
} from "../../../protocol/lophn-agent/mod.ts";
import { workspaceToolNames } from "../../../protocol/lophn-agent/tool-lists.ts";
import { toolResultFolder } from "../../../protocol/lophn-agent/tool-results.ts";
import { artifactsFolder, projectApi } from "../../../protocol/projects/mod.ts";
import { workflowsFolder } from "../../../protocol/workflows/paths.ts";
import { FILE_HOOKS } from "../../agent-workspaces/hooks.ts";
import { memoryNames } from "../../agent-workspaces/memory-names.ts";
import {
  appComponentInstructions,
  workspacePrompt,
} from "../../agent-workspaces/prompts/prompts.ts";
import { BUNDLED_SKILLS_ROOT } from "../../agent-workspaces/skills/root.ts";
import { listArtifactEntries } from "../../agent-workspaces/workspace/artifact-list.ts";
import {
  globalSkillsFolder,
  workspaceDataFolder,
  workspaceDataSkillsFolder,
  workspaceDataToolsFolder,
} from "../../agent-workspaces/workspace/data-folder.ts";
import { PROJECT_LAYER } from "../../agent-workspaces/workspace/project-layer.ts";
import {
  type WorkspaceFiles,
  workspaceData,
} from "../../agent-workspaces/workspace/workspace-data.ts";
import { deploymentsOf } from "../../lophn-agent/extensions/deployments.ts";
import {
  createMcpToolkit,
  type McpKit,
} from "../../lophn-agent/extensions/mcp-toolkit.ts";
import type { McpConnectionsDeps } from "../../lophn-agent/extensions/mod.ts";
import { spawnStdioMcp } from "../../lophn-agent/extensions/mod.ts";
import {
  productSkillSnapshotDeps,
  productSkillStores,
  registeredSkillEntries,
} from "../../lophn-agent/extensions/skill-folders.ts";
import { turnSkillReader } from "../../lophn-agent/extensions/skill-read.ts";
import { instructionFilesOverCore } from "../../lophn-agent/instructions/mod.ts";
import { memoryText } from "../../lophn-agent/memory/inject.ts";
import { createModelResolver } from "../../lophn-agent/models/resolve.ts";
import type { ProviderWatch } from "../../lophn-agent/providers/watch.ts";
import { type CoreCall, readOf } from "../../lophn-agent/run-loop/core-call.ts";
import type { TurnDriver } from "../../lophn-agent/run-loop/driver.ts";
import { abortableWait } from "../../lophn-agent/run-loop/mod.ts";
import {
  createTurnPreparer,
  type Toolkit,
  type TurnPreparer,
} from "../../lophn-agent/run-loop/prepare.ts";
import { UNWIRED_TOOL_PORTS } from "../../lophn-agent/run-loop/unwired.ts";
import {
  type Compactor,
  createCompactor,
} from "../../lophn-agent/session/compactor.ts";
import { readSessionAppCatalogs } from "../../lophn-agent/surfaces/catalogs.ts";
import { withPublicOnly } from "../../lophn-agent/tools/app-public.ts";
import {
  createAppToolkit,
  reachedAppIds,
} from "../../lophn-agent/tools/app-toolkit.ts";
import { loadLocalTools } from "../../lophn-agent/tools/local-tools.ts";
import { fileResultSpill } from "../../lophn-agent/tools/spill.ts";
import { createBuiltinToolkit } from "../../lophn-agent/tools/toolkit.ts";
import { PLUGINS_FOLDER } from "../../plugins/folder.ts";
import { agentTools } from "../agent-tools.ts";
import type { CoreCalls } from "./main.ts";

// skill 발견이 쓰는 workspace 층의 자리 규칙이다. agent runtime child는 조립이라 workspace 층을 안다.
const SKILL_WORKSPACES = {
  projectLayer: PROJECT_LAYER,
  bundledSkillsRoot: BUNDLED_SKILLS_ROOT,
  // 그 workspace의 `.lophn/skills`가 skill 층이다: project는 첫 등록 폴더, 앱은 source 폴더.
  async sourceFolder(machine: CoreCall, workspace: AgentWorkspace) {
    if (workspace.kind === "project") {
      const read = await readOf(machine, projectApi.get, {
        project: workspace.id,
      });
      return read.ok ? (read.value.project.folders[0]?.path ?? null) : null;
    }
    const read = await readOf(machine, appGet, { app: workspace.id });
    return read.ok ? read.value.app.source_path : null;
  },
};

// 제품 runtime의 tool 묶음이다. 내장 tool의 정의·handler와 외부 MCP 등록 통로를 한 곳에서 낸다.
// 시험도 같은 묶음을 쓴다.
function productToolkit(options: {
  machine: CoreCall;
  definitions: Toolkit["definitions"];
  mcp?: Toolkit["mcp"];
}): Toolkit {
  return {
    ...createBuiltinToolkit(),
    definitions: options.definitions,
    // 앱 command를 `lophn <slug> <command>`를 부를 때 푸는 재료. 이 컴퓨터와 다른 컴퓨터 배포 모두 machine 자격의 loopback으로 읽는다.
    // 다른 앱의 비공개 command는 뺀다.
    appTool: withPublicOnly(
      createAppToolkit({
        machine: options.machine,
        deployments: (who) => deploymentsOf(options.machine, who),
      }),
    ),
    ...(options.mcp === undefined ? {} : { mcp: options.mcp }),
  };
}

// workspace 폴더는 data root(LOPHN_HOME) 아래에 있다. 절대 path가 아니면 폴더를 알 수 없어 범위에서 빠진다.
function workspaceFiles(): WorkspaceFiles {
  const home = process.env.LOPHN_HOME;
  const root = home !== undefined && isAbsolute(home) ? home : null;
  return {
    skillsFolder: (workspace) =>
      root === null
        ? null
        : workspaceDataSkillsFolder(root, workspace as never),
    globalSkillsFolder: () => (root === null ? null : globalSkillsFolder(root)),
    pluginsFolder: () => (root === null ? null : `${root}/${PLUGINS_FOLDER}`),
    toolsFolder: (workspace) =>
      root === null ? null : workspaceDataToolsFolder(root, workspace as never),
    dataFolder: (workspace) =>
      root === null ? null : workspaceDataFolder(root, workspace as never),
    artifactsFolder: (workspace) =>
      root === null ? null : artifactsFolder(root, workspace),
    workflowsFolder: (project) =>
      root === null ? null : workflowsFolder(root, project),
    ensureDir: async (path) => {
      await mkdir(path, { recursive: true });
    },
    listArtifacts: (folder) =>
      listArtifactEntries(folder, {
        readdir,
        lstat,
        async readHead(path, bytes) {
          const handle = await open(path, "r");
          try {
            const buffer = new Uint8Array(bytes);
            const { bytesRead } = await handle.read(buffer, 0, bytes, 0);
            return new TextDecoder().decode(buffer.subarray(0, bytesRead));
          } finally {
            await handle.close();
          }
        },
      }),
  };
}

// 제품 runtime의 driver 재료. core 연결을 받아 turn 시작 재료와 기본 harness 묶음(내장 tool, workspace 종류 prompt, model
// 선택 검증, 등록 skill 폴더)을 만든다. 아래는 조립이 채울 자리다: ToolContext의 바깥 연결(`toolPorts`). 지금은
// 닫힌 연결이 들어 있다. agent event는 감독 pipe로 core Bus에 간다(`calls.events`).
export function productDriver(
  options: {
    fetch?: typeof fetch;
    tracer?: Tracer;
    codexVersion?: string;
  } = {},
) {
  return (
    calls: CoreCalls,
  ): {
    preparer: TurnPreparer;
    compactor: Compactor;
    listMcpTools: McpKit["listTools"];
    resolveModel: ReturnType<typeof createModelResolver>;
  } => {
    const ids = createIdSource({ clock: systemClock, random: cryptoRandom });
    const resolveModel = createModelResolver({
      ...(options.codexVersion === undefined
        ? {}
        : { codexVersion: options.codexVersion }),
      machine: calls.machine,
      ...(calls.secrets === undefined ? {} : { attach: calls.secrets }),
      catalog: async () => {
        if (calls.catalog === undefined) {
          return err({
            code: "unavailable",
            message: "the model catalog is not available",
          });
        }
        // 기동 때 한 번만 보면 켜 둔 동안 새 model을 못 받는다. turn마다 주기가 지났는지 보고, 갱신은 기다리지 않는다.
        void calls.catalog.kickAutoUpdate();
        const loaded = await calls.catalog.load();
        return loaded.ok ? ok(loaded.value.entries) : loaded;
      },
      ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
    });
    // 외부 MCP 연결과 등록 통로다. 프로세스 수명의 상태는 entry에서
    // 만들어 넘기므로 productDriver 호출마다 하나를 만든다.
    const mcpKit = createMcpToolkit({
      machine: calls.machine,
      connections: mcpConnectionsDeps(calls.secrets),
    });
    // Compact의 요약 call이다. 사람이 요청한 Compact, 다음 turn 전 Compact, turn 안 Compact가 같은 model 선택 검증(Model
    // for summaries)과 core 연결을 쓴다.
    const compactor = createCompactor({
      clock: systemClock,
      ids,
      machine: calls.machine,
      workspaceTools: workspaceToolNames,
      blobs: calls.blobs,
      redact: calls.redact,
      resolveModel,
    });
    const preparer = createTurnPreparer({
      clock: systemClock,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      ids,
      ...(options.tracer === undefined ? {} : { tracer: options.tracer }),
      machine: calls.machine,
      agentCall: calls.agentCall,
      blobs: calls.blobs,
      resolveModel,
      toolkit: productToolkit({
        machine: calls.machine,
        definitions: agentTools({ file: FILE_HOOKS }),
        // 외부 MCP tool 등록 통로다. 등록·재조회는 mcp-toolkit이 소유한다.
        mcp: (session: string) => mcpKit.toolkit(session),
      }),
      // gate와 questions는 core가 기다림을 쥐고 runtime은 긴 한 번의 호출로 결과를 받는다.
      toolPorts: (session, turn) => ({
        ...UNWIRED_TOOL_PORTS,
        spill: fileResultSpill(process.env.LOPHN_HOME),
        gate: { check: (input) => readOf(turn.core, toolGateCheck, input) },
        questions: {
          ask: (call, questions) =>
            readOf(turn.core, askWait, { ...call, questions }),
        },
        skills: turnSkillReader(
          productSkillSnapshotDeps(calls.machine, SKILL_WORKSPACES),
          {
            id: session.id,
            workspace: session.workspace,
            deployed: turn.deployed,
          },
          turn.skills,
        ),
      }),
      events: calls.events,
      compact: (input) => compactor.compactInTurn(input),
      workspacePrompt,
      async appComponentsPrompt({ agent, workspace }) {
        const catalogs = await readSessionAppCatalogs(
          workspace,
          workspace?.kind === "app"
            ? []
            : await deploymentsOf(calls.machine, { agent, workspace }),
          async (app) => {
            const found = await readOf(calls.machine, appGet, { app });
            if (!found.ok) return found;
            return found.value.app.status === "active"
              ? readOf(calls.machine, appTools, { app })
              : ok({});
          },
        );
        return catalogs.ok
          ? ok(appComponentInstructions(catalogs.value))
          : catalogs;
      },
      workspaceData: async (call, agent, session, worktreeId) => {
        const read = await workspaceData(
          call,
          agent,
          workspaceFiles(),
          await reachedAppIds(
            calls.machine,
            await deploymentsOf(calls.machine, {
              agent: agent.agent,
              workspace: agent.workspace,
            }),
          ),
          worktreeId,
        );
        // 이 session이 든 탭(연 탭, 넘겨받은 탭, 받은 탭). 판 비교가 바뀐 것을 다음 turn에 알린다(`tabs_changed`).
        const tabs = read.ok ? await heldTabs(call, session) : [];
        return withToolResults(
          read.ok
            ? ok({
                ...read.value,
                workspace: { ...read.value.workspace, tabs },
              })
            : read,
          session,
        );
      },
      workspaceTools: workspaceToolNames,
      // 항목은 표에서 읽고, 글 안의 id마다 지금 이름을 붙인다. 읽기가 실패한 범위는 빈 글이다: memory가 없다고 turn을 막지 않는다.
      // Home session은 workspace memory가 global과 같아 빈 글로 둔다(한 번만 싣는다).
      memory: async (agent, workspace) => {
        const listed = async (scope: MemoryScope) => {
          const read = await readOf(calls.machine, memoryList, { scope });
          return read.ok ? read.value.entries : [];
        };
        const global = await listed({ kind: "global" });
        const own =
          workspace === null
            ? []
            : await listed({ kind: "workspace", workspace });
        const mine = idSchema("agt").safeParse(agent).success
          ? await listed({ kind: "agent", agent: agent as Id<"agt"> })
          : [];
        const names = await memoryNames(
          calls.machine,
          [...global, ...own, ...mine].flatMap((entry) => entry.refs),
        );
        return {
          global: memoryText(global, names),
          workspace: memoryText(own, names),
          agent: memoryText(mine, names),
        };
      },
      instructions: {
        // turn 없이는 읽지 않는다. 실제 읽기는 아래 instructionFilesFor가 turn마다 연다.
        files: {
          read: () =>
            Promise.resolve(
              err({
                code: "unavailable",
                message: "no turn for instructions",
              }),
            ),
        },
        redact: calls.redact,
      },
      // LOPHN.md와 agent 정의 본문은 core의 GetInstructions로 그 session의 이름으로 읽는다.
      // core가 session의 workspace로 어느 파일인지 정한다.
      instructionFilesFor: (session) =>
        instructionFilesOverCore(session, (input) =>
          readOf(calls.machine, instructionsGet, input),
        ),
      redact: calls.redact,
      // 그 agent 자리의 skill 폴더와 등록한 skill 폴더만 검사한다. 내장 skill은 그 workspace 종류에 선언된 것만이다. 설정이 없으면
      // 빈 목록이다.
      skills: (workspace, kind, agent) =>
        registeredSkillEntries(
          calls.machine,
          productSkillStores(workspace, SKILL_WORKSPACES),
          kind,
          agent,
        ),
      localTools: async (workspace) => {
        const home = process.env.LOPHN_HOME;
        const root =
          home !== undefined && isAbsolute(home)
            ? home.replace(/[\\/]+$/, "")
            : null;
        const source =
          workspace === null
            ? null
            : await SKILL_WORKSPACES.sourceFolder(calls.machine, workspace);
        const trustRead = await readOf(calls.machine, settingsList, {
          keys: [LOCAL_TOOL_TRUST_SETTING_KEY],
        });
        const settingEntry = trustRead.ok
          ? trustRead.value.settings[0]
          : undefined;
        const rawTrust = settingEntry?.chosen ?? settingEntry?.default;
        const parsedTrust = localToolTrustSettingSchema.safeParse(rawTrust);
        const trusted = parsedTrust.success
          ? parsedTrust.data
          : DEFAULT_LOCAL_TOOL_TRUST_SETTING;
        return await loadLocalTools(
          [
            root === null ? null : `${root}/tools`,
            source === null ? null : `${source}/.lophn/tools`,
            root === null
              ? null
              : workspaceDataToolsFolder(root, workspace as never),
          ],
          source,
          { trusted },
        );
      },
    });
    return {
      preparer,
      compactor,
      listMcpTools: mcpKit.listTools,
      resolveModel,
    };
  };
}

// 자기 session의 tool-results 폴더를 읽기 전용 칸(results)에 둔다. read 목록에 넣으면 cwd가 될 수 있다.
function withToolResults<T extends { scope: { results?: string } }>(
  placed: Result<T>,
  session: string,
): Result<T> {
  const home = process.env.LOPHN_HOME;
  if (!placed.ok) return placed;
  if (home === undefined || !isAbsolute(home)) return placed;
  placed.value.scope.results = toolResultFolder(home, session);
  return placed;
}

// queue의 turn을 계속 시작한다(source → preparer → StartTurn → loop → end). 시작할 turn이 없으면 쉰다.
const PUMP_IDLE_MS = 500;

// 제품 MCP 연결 눈이다. 실제 stdio process를 열고(spawnStdioMcp) 단조
// deadline timer를 쓴다. 테스트는 fake child·fake fetch를 끼운다.
function mcpConnectionsDeps(
  secrets?: McpConnectionsDeps["secrets"],
): McpConnectionsDeps {
  return {
    nowMs: () => Date.now(),
    wait: abortableWait,
    deadline: (ms, signal) =>
      new Promise((resolve) => {
        const timer = setTimeout(() => {
          signal.removeEventListener("abort", onAbort);
          resolve("elapsed");
        }, ms);
        function onAbort() {
          clearTimeout(timer);
          resolve("aborted");
        }
        signal.addEventListener("abort", onAbort, { once: true });
      }),
    // HTTP MCP는 등록 server 설정의 url로만 닿는다. model이나 tool이 준 URL을 여는 길은 없다.
    fetch: (url, init) => fetch(url, init),
    // bearer·api_key·secret 헤더·OAuth 접근 token의 값은 core가 감독 pipe로 요청마다 한 번 건넨다.
    ...(secrets === undefined ? {} : { secrets }),
    openStdio: (_server, input, signal) => {
      void signal;
      return Promise.resolve(spawnStdioMcp(input));
    },
  };
}

export function startTurnPump(options: {
  driver: TurnDriver;
  // 사람이 요청한 Compact와 "Summarize from here"의 요약을 한 번에 하나씩 끝낸다. turn을 시작하는 길과 기다림 없이 따로 돈다.
  compactor?: Compactor;
  // Disconnect한 provider로 진행 중인 turn을 멈추게 하는 알림을 매 주기 훑는다.
  providerWatch?: Pick<ProviderWatch, "poll">;
  // turn 준비·시작이 던진 예외를 남긴다. 같은 오류가 이어지면 처음 한 번만 부른다.
  report?(text: string): void;
  signal: AbortSignal;
  idleMs?: number;
  // turn이 돌고 있는 동안 providerWatch.poll()이 도는 간격(ms). 유휴 간격보다 짧게 둔다.
  activeIdleMs?: number;
  wait?: (ms: number, signal: AbortSignal) => Promise<void>;
}): Promise<void> {
  const idleMs = options.idleMs ?? PUMP_IDLE_MS;
  const activeIdleMs = options.activeIdleMs ?? Math.min(idleMs, 1_000);
  const wait = options.wait ?? abortableWait;
  let lastFailure: string | undefined;
  let summarizing: Promise<void> | undefined;
  return (async () => {
    while (!options.signal.aborted) {
      let started = false;
      try {
        // 알림은 도는 turn에만 쓴다. turn이 없을 때도 훑으면 500ms마다 reader read 하나가 들어, 느린 VPS에서 화면 read와
        // 두 칸뿐인 reader를 다퉜다.
        if (options.driver.active > 0) await options.providerWatch?.poll();
      } catch {
        // 알림을 읽지 못해도 pump는 계속 돈다. 위치를 옮기지 않았으므로 다음 주기에 같은 알림을 다시 본다.
      }
      try {
        const next = await options.driver.startNext();
        // 입력이 queue에서 빠진 경우와 session을 Compact로 잡은 경우가 진전이다. 빠지지 않은 입력은 다시 골라지므로
        // 쉬었다 본다.
        started =
          next.kind === "started" ||
          next.kind === "compacting" ||
          (next.kind === "not_started" && next.consumed);
        if (next.kind === "started") {
          void next.done.catch((error) => {
            options.report?.(
              `turn ended with an error: ${
                error instanceof Error ? error.message : String(error)
              }`,
            );
          });
        }
        lastFailure = undefined;
      } catch (error) {
        // 한 번의 실패가 pump를 끝내지 않는다. 다음 주기에 다시 본다. 이유를 안 남기면 받은 메시지가 turn이 되지 않는 까닭을 아무도 모른다.
        const text = `turn start failed: ${
          error instanceof Error
            ? `${error.name}: ${error.message}`
            : String(error)
        }`;
        if (text !== lastFailure) options.report?.(text);
        lastFailure = text;
      }
      // 요약은 model call이라 오래 걸린다. 기다리면 다른 session의 turn 시작이 늦어지므로 pump 밖에서 한 번에 하나만 돌린다.
      if (options.compactor !== undefined && summarizing === undefined) {
        const compactor = options.compactor;
        summarizing = (async () => {
          // 요청은 core에 열려 있어 실패한 요청은 다음 주기에 다시 본다. 요약 한 번의 실패도 pump를 끝내지 않는다.
          await compactor.next().catch(() => {});
          await compactor.nextRange().catch(() => {});
        })().finally(() => {
          summarizing = undefined;
        });
      }
      if (!started) {
        await wait(
          options.driver.active > 0 ? activeIdleMs : idleMs,
          options.signal,
        );
      }
    }
  })();
}

// 사람이 요청한 Compact를 따로 돈다. core의 `runtime_wake(compact)`가 즉시 깨우고 유휴 때는 안전망 간격으로만 reader를 읽는다.
export function startCompactPump(options: {
  compactor: Pick<Compactor, "next">;
  signal: AbortSignal;
  idleMs?: number;
  wait?: (ms: number, signal: AbortSignal) => Promise<void>;
}): Promise<void> {
  const idleMs = options.idleMs ?? PUMP_IDLE_MS;
  const wait = options.wait ?? abortableWait;
  return (async () => {
    while (!options.signal.aborted) {
      let worked = false;
      try {
        const done = await options.compactor.next();
        worked = done.kind !== "idle";
      } catch {
        // 요약 한 번의 실패가 pump를 끝내지 않는다.
      }
      if (!worked) await wait(idleMs, options.signal);
    }
  })();
}

// "Summarize from here" 요청을 따로 돈다. core의 `runtime_wake(rewind_summary)`가 즉시 깨운다.
export function startRewindSummaryPump(options: {
  compactor: Pick<Compactor, "nextRange">;
  signal: AbortSignal;
  idleMs?: number;
  wait?: (ms: number, signal: AbortSignal) => Promise<void>;
}): Promise<void> {
  const idleMs = options.idleMs ?? PUMP_IDLE_MS;
  const wait = options.wait ?? abortableWait;
  return (async () => {
    while (!options.signal.aborted) {
      let worked = false;
      try {
        const done = await options.compactor.nextRange();
        worked = done.kind !== "idle";
      } catch {
        // 요약 한 번의 실패가 pump를 끝내지 않는다.
      }
      if (!worked) await wait(idleMs, options.signal);
    }
  })();
}

// session이 든 탭의 `tab_id kind [handed]` 줄. 제목·주소는 page가 정한 글이라 싣지 않는다. 읽지 못하면 없는 것과 같다.
async function heldTabs(call: CoreCall, session: string): Promise<string[]> {
  const listed = await readOf(call, tabsList, {});
  if (!listed.ok) return [];
  return listed.value.tabs
    .filter((tab) => tab.owner === session)
    .map((tab) => `${tab.tab} ${tab.kind}${tab.handed ? " handed" : ""}`);
}
