// terminal agents: 터미널 안 coding agent의 상태를 core가 원본으로 갖는다. per-run 폴더(`core-<pid>`)에 hook socket과 `$BROWSER`
// bridge socket·shim, 시작 층 file을 두고, 터미널을 열 때마다(`ctx.terminals.useEnv`) 그 터미널의 key를 env로 준다. tracker·GUI
// handle·coding session·저장한 session은 `ctx.terminalAgents`(module의 service)가 들고, 여기는 socket·file·CLI·host queue와
// 이어 `terminals/saved_sessions|rename_saved`, `coding_agents/*`, `coding_sessions/*`, coding session의 `acp/tool_body|image_*` route를 낸다.

import { execFile } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import {
  mkdir,
  readdir,
  readFile,
  rename,
  stat,
  writeFile,
} from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import process from "node:process";
import { promisify } from "node:util";
import { createIdSource, err, ok, type Result } from "../../../../base/mod.ts";
import {
  acpImageRead,
  acpImageUpload,
  acpToolBodyRead,
} from "../../../../protocol/acp/routes.ts";
import type { Id } from "../../../../protocol/base/ids.ts";
import { parseActor } from "../../../../protocol/base/mod.ts";
import {
  codingAgentsBuiltinSkills,
  codingAgentsHookStatus,
  codingAgentsInstallHooks,
  codingAgentsList,
  codingAgentsRefresh,
  codingAgentsSkillPlaces,
  codingAgentsUninstallHooks,
} from "../../../../protocol/coding-agent/coding-agents.ts";
import {
  harnessOfRuntime,
  runtimeOfHarness,
} from "../../../../protocol/coding-agent/harness-adapter.ts";
import type { HarnessId } from "../../../../protocol/coding-agent/harnesses.ts";
import {
  codingSessionsCliSessionAction,
  codingSessionsCliSessions,
  codingSessionsForget,
  codingSessionsList,
  codingSessionsOpen,
  codingSessionsRewindPreview,
  codingSessionsSwitch,
  codingSessionsSwitchPlan,
} from "../../../../protocol/coding-agent/relay.ts";
import {
  TERMINAL_GUI_EVENT,
  TERMINAL_HOOK_ENV,
  TERMINAL_HOOK_LINE_MAX_BYTES,
  terminalHookLineSchema,
} from "../../../../protocol/coding-agent/terminal-hook.ts";
import {
  HOME_TERMINAL_PROJECT,
  type TerminalProject,
  terminalsRenameSaved,
  terminalsSavedSessions,
} from "../../../../protocol/coding-agent/terminals.ts";
import type { BusEvent } from "../../../../protocol/events/bus.ts";
import {
  a2aMessage,
  a2aSessionList,
} from "../../../../protocol/lophn-agent/a2a.ts";
import { activityState } from "../../../../protocol/lophn-agent/session-activity.ts";
import {
  CODING_DEPLOYED_SKILLS_SETTING_KEY,
  codingDeployedSkillsSetting,
  initialHarnessDeployments,
  sameHarnessDeployment,
} from "../../../../protocol/lophn-agent/skill-settings.ts";
import {
  type AgentId,
  isCodingBuiltin,
} from "../../../../protocol/lophn-agent/workspaces.ts";
import type { Output } from "../../../../protocol/server/mod.ts";
import {
  currentHarnessId,
  importSavedSessions,
  savedSessionsFolder,
} from "../../../agent-sessions/mod.ts";
import { BUNDLED_SKILLS_ROOT } from "../../../agent-workspaces/skills/root.ts";
import { codingAgentsSetting, shellSettings } from "../../../config/mod.ts";
import { loadRun as loadCoordinatorRun } from "../../../coordinator/store.ts";
import { HARNESS_GUI_ADAPTERS } from "../../../harness-gui/index.ts";
import {
  createHarnessRegistry,
  type HarnessEntry,
} from "../../../harness-registry/mod.ts";
import { platformRootFrom } from "../../../install-and-update/mod.ts";
import {
  loadSession,
  workspaceOf,
} from "../../../lophn-agent/session/model.ts";
import { ledgerSnapshot } from "../../../lophn-agent/session/rewind/files.ts";
import { workspaceDepsOf } from "../../../lophn-agent/workspaces/mod.ts";
import { bytesFileStream } from "../../../server/mod.ts";
import {
  type KnownSecretMatch,
  openConnection,
} from "../../../storage/ledger/mod.ts";
import type { DataStep } from "../../../storage/migration/mod.ts";
import {
  codexTitlesFromIndex,
  codexTitlesFromState,
  type ReadCodexTitles,
} from "../../../terminal-agents/codex-title.ts";
import {
  type CliRun,
  type CodingOpen,
  childCliRunner,
  createBridge,
  createCodingOpen,
  createFileHookOptOut,
  createHarnessSettings,
  createHookIngress,
  createHookInstaller,
  createSavedSessions,
  createSkillSync,
  createTerminalAgents,
  isAntigravitySubagent,
  LINK_SETTING_KEYS,
  type LinkPrefs,
  listenBridge,
  listenHooks,
  moveSavedSessions,
  prepareRunDir,
  type RunDir,
  readAntigravitySubagentIds,
  readAntigravityTitle,
  type TerminalAgents,
  type TerminalBridge,
  winLauncherFiles,
  writeShim,
} from "../../../terminal-agents/mod.ts";
import {
  SHELL_INIT_ENV,
  writeShellInit,
} from "../../../terminals/host/shell-integration.ts";
import { installedLayout } from "../entry-layout.ts";
import { redactDeep } from "./acp-build.ts";
import { agentBrowserProfile } from "./browser-profile.ts";
import { codingDeployedSkillsStep } from "./coding-deployed-skills-step.ts";
import { createProductRedactor, type WiringFactory } from "./context.ts";
import { agentSessionsOf } from "./harness.ts";
import { createCodingSkillReads } from "./skill-deploy.ts";

// 탭(`terminal`)이 아니라 기록(`session`)으로 부른 coding 전용 ACP route는 ledger 대화에 없는 길이다.
const notInTerminal = () =>
  err({
    code: "not_found" as const,
    message: "no coding agent chat is open in that terminal",
  });

const key = (route: { resource: string; method: string }) =>
  `${route.resource}/${route.method}`;

// 설치본은 platform/ 폴더, 개발은 저장소 root다.
const PLATFORM_ROOT = platformRootFrom(import.meta.url);
// resume으로 연 터미널의 hold를 갱신하는 간격. hold 갱신(10초)보다 넉넉히 짧다.
const BEAT_MS = 3000;
// bridge가 browser 탭이 열리기를 기다리는 시간. shim의 socket 기한(3초)보다 짧아야 declined 답이 그 안에 간다.
const BRIDGE_OPEN_MS = 2000;

const SOURCE = {
  concern: "coding-sessions",
  revision: "1",
  scope: "conversation",
};

// coding session의 대화 안 모든 글을 제품 redactor로 거른다(acp wiring의 `env.redact`와 같은 규칙). 알려진 secret을 아직 다 모르면
// null이다: 빈 글로 바꾸면 갱신의 `type` 같은 칸까지 비어 상태가 깨지므로 아예 내지 않는다.
export function codingRedactor(
  known: () => Pick<KnownSecretMatch, "ready" | "match"> | undefined,
) {
  const text = createProductRedactor({
    get ready() {
      return known()?.ready ?? false;
    },
    match: (value: string) => known()?.match(value),
  });
  return <T>(value: T): T | null => {
    if (!(known()?.ready ?? false)) return null;
    return redactDeep(
      { redact: (one) => text(SOURCE, "text/plain", one) ?? "" },
      value,
    );
  };
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (cause) {
    return (cause as NodeJS.ErrnoException).code === "EPERM";
  }
}

const execFileAsync = promisify(execFile);

// Windows 10·11에는 .NET Framework 4가 OS에 들어 있어 그 C# compiler로 launcher를 만든다.
function cscPath(): string | null {
  const windir = process.env.WINDIR ?? process.env.SystemRoot ?? "C:\\Windows";
  for (const framework of ["Framework64", "Framework"]) {
    const path = join(
      windir,
      "Microsoft.NET",
      framework,
      "v4.0.30319",
      "csc.exe",
    );
    if (existsSync(path)) return path;
  }
  return null;
}

// `<run>\browser-<hash>\browser.exe`와 `<run>\browser-<hash>\bin\rundll32.exe`를 돌려준다. 없으면 build하고,
// 다른 hash의 옛 launcher는 지운다. exe는 마지막에 rename으로 놓으므로 둘 다 있으면 browser.js도 다 쓰인 것이다.
async function buildWinLauncher(
  parent: string,
): Promise<{ shim: string; shimBin: string }> {
  const files = winLauncherFiles(process.execPath, (text) =>
    createHash("sha256").update(text).digest("hex"),
  );
  for (const name of readdirSync(parent)) {
    if (/^browser-[0-9a-f]{12}$/.test(name) && name !== files.name) {
      try {
        rmSync(join(parent, name), { recursive: true, force: true });
      } catch {
        // 다른 터미널이 아직 쓰는 중이면 다음 실행이 지운다.
      }
    }
  }
  const dir = join(parent, files.name);
  const exe = join(dir, "browser.exe");
  const binDir = join(dir, "bin");
  const rundll32Exe = join(binDir, "rundll32.exe");
  // `gh`처럼 `$BROWSER`를 POSIX `shlex`로 파싱하는 CLI는 백슬래시를 escape로 먹어 깨지므로 `/`를 쓴다.
  const shim = exe.replaceAll("\\", "/");
  if (existsSync(exe) && existsSync(rundll32Exe)) {
    return { shim, shimBin: binDir };
  }
  const csc = cscPath();
  if (csc === null) throw new Error(".NET Framework csc.exe was not found");
  mkdirSync(binDir, { recursive: true });
  writeFileSync(join(dir, "browser.js"), files.script);
  const compile = async (sourceFile: string, outExe: string) => {
    const built = `${outExe}.build.exe`;
    await execFileAsync(
      csc,
      ["/nologo", "/target:exe", "/optimize+", `/out:${built}`, sourceFile],
      { windowsHide: true },
    );
    await rename(built, outExe);
  };
  if (!existsSync(exe)) {
    const sourceFile = join(dir, "browser.cs");
    writeFileSync(sourceFile, files.source);
    await compile(sourceFile, exe);
  }
  if (!existsSync(rundll32Exe)) {
    const sourceFile = join(dir, "rundll32.cs");
    writeFileSync(sourceFile, files.rundll32);
    await compile(sourceFile, rundll32Exe);
  }
  return { shim, shimBin: binDir };
}

// prepare가 만들어 build가 쓰는 것.
type Setup = {
  ingress: ReturnType<typeof createHookIngress> | null;
  harnesses: ReturnType<typeof createHarnessSettings>;
  installer: ReturnType<typeof createHookInstaller>;
  skillSync: ReturnType<typeof createSkillSync>;
  seedHarnessSkills: (harness: string) => void;
  log: (message: string) => void;
};

// 등록의 plugin GUI harness가 `<command> --gui`로 서게 하는 (명령, harness) 쌍이다.
function pluginGuiCommands(
  entries: readonly HarnessEntry[],
): { command: string; harness: string }[] {
  return entries.flatMap((entry) =>
    entry.owner.kind === "plugin" && entry.gui !== null
      ? entry.terminal.commands.map((command) => ({
          command,
          harness: entry.id,
        }))
      : [],
  );
}

// `<data root>/terminal-agents/sessions/*.json`(옛 Recent 저장소)를 session 기록으로 들여온다. 폴더가 없는 새 root는 ledger도 열지 않는다.
const importSavedSessionsStep: DataStep = {
  id: "agent-sessions.import-saved",
  async run(root, { ids }) {
    if (!existsSync(savedSessionsFolder(root))) return ok(undefined);
    const opened = openConnection(`${root}/lophn.db`);
    if (!opened.ok) return opened;
    try {
      return await importSavedSessions(
        root,
        opened.value,
        ids,
        (event, fields) =>
          process.stderr.write(
            `${JSON.stringify({ level: "warn", component: "agent-sessions", event, fields })}\n`,
          ),
      );
    } finally {
      opened.value.close();
    }
  },
};

export const terminalAgentsWiring: WiringFactory = () => {
  let setup: Setup | undefined;
  let service: TerminalAgents | undefined;
  let run: RunDir | null = null;
  let stopped = false;
  const servers: Promise<{ stop(): Promise<void> } | null>[] = [];
  const offs: (() => void)[] = [];
  let beatTimer: ReturnType<typeof setInterval> | undefined;
  // build가 opener를 만든 뒤 놓는다. GUI 탭 팀원의 탭을 core가 열 때 쓴다.
  let openMember: CodingOpen["member"] | undefined;
  return {
    name: "terminal-agents",
    dataSteps: [
      { id: "terminal-agents.sessions-move", run: moveSavedSessions },
      // Recent의 JSON을 session 기록으로 들여온다. 위치를 옮기는 step 뒤에 돈다.
      importSavedSessionsStep,
      codingDeployedSkillsStep,
    ],
    // session lifecycle, acp, 터미널 보기, extension host가 build에서 쓰므로 그보다 먼저 낸다. 다른 칸은 부를 때 읽는다.
    prepare(ctx) {
      const log = (message: string) =>
        ctx.telemetry.logger.warn({
          component: "terminal-agents",
          event: "terminal_agents_problem",
          message,
        });
      const prepared = prepareRunDir({
        platform: process.platform,
        dataRoot: ctx.root.path,
        env: process.env,
        tmpdir: tmpdir(),
        uid: process.getuid?.() ?? 0,
        pid: process.pid,
        fs: {
          mkdir: (path, mode) =>
            void mkdirSync(path, { recursive: true, mode }),
          chmod: chmodSync,
          list: (path) => {
            try {
              return readdirSync(path);
            } catch {
              return [];
            }
          },
          remove: (path) => rmSync(path, { recursive: true, force: true }),
        },
        isAlive,
      });
      if (prepared.ok) run = prepared.value;
      else
        log(
          `terminal hooks and browser bridge are off: ${prepared.error.message}`,
        );

      // hook을 들은 터미널이 GUI가 띄운 CLI에도 같은 env를 준다. 서기 전과 꺼진 뒤에는 issue하지 않는다.
      const ingress =
        run === null
          ? null
          : createHookIngress({
              socket: run.hookSocket,
              envName: TERMINAL_HOOK_ENV,
              maxBytes: TERMINAL_HOOK_LINE_MAX_BYTES,
              newKey: () => randomBytes(32).toString("hex"),
              guiEvent: TERMINAL_GUI_EVENT,
              parse(value) {
                const parsed = terminalHookLineSchema.safeParse(value);
                return parsed.success ? parsed.data : null;
              },
              onHook: (hook) => ctx.terminalAgents.hook(hook),
              onGui: (hook) => ctx.terminalAgents.guiRequest(hook),
            });
      const redact = codingRedactor(() => ctx.peek.knownSecrets);
      const antigravitySummaryDb = join(
        homedir(),
        ".gemini",
        "antigravity-cli",
        "conversation_summaries.db",
      );
      const readCodexTitles: ReadCodexTitles = async (account, ids) => {
        const accounts = ctx.peek.harnessAccounts;
        const accountHome = accounts?.envOf("codex", account)["CODEX_HOME"];
        if (account !== null && accountHome === undefined) return new Map();
        const home =
          accountHome ??
          (await ctx.personEnv.env())["CODEX_HOME"] ??
          join(homedir(), ".codex");
        const index = await readFile(
          join(home, "session_index.jsonl"),
          "utf8",
        ).catch(() => "");
        const indexed = codexTitlesFromIndex(index, ids);
        const state = codexTitlesFromState(
          join(home, "state_5.sqlite"),
          ids,
          redact,
        );
        return new Map(
          [...ids].flatMap((id) => {
            const title = state.get(id);
            const indexedName = indexed.get(id);
            const name =
              title?.name ??
              (indexedName === undefined ? null : redact(indexedName));
            const prompt = title?.prompt ?? null;
            return name === null && prompt === null
              ? []
              : [[id, { name, prompt }] as const];
          }),
        );
      };
      // 터미널이 알아보고 hook을 놓고 신호를 읽는 harness의 목록이다(내장과 켜진 plugin의 것). plugin wiring이 뒤에 서므로 처음 쓸 때 읽는다.
      const registry = createHarnessRegistry({
        builtinGui: HARNESS_GUI_ADAPTERS,
        plugins: () => ctx.peek.pluginHost ?? null,
        failures: () => ctx.peek.pluginFailures ?? null,
        readFile: (path) => readFileSync(path),
      });
      ctx.provide("harnessRegistry", registry);
      service = createTerminalAgents({
        registry,
        terminals: ctx.terminals,
        clock: ctx.clock,
        after(ms, runLater) {
          const timer = setTimeout(runLater, ms);
          return () => clearTimeout(timer);
        },
        publish: (event) => ctx.bus.publish(event),
        attention: () => ctx.attention,
        handlers: () => ctx.harnessGuiTabs(),
        redact,
        tuiLaunchId: () => randomBytes(32).toString("hex"),
        store: createSavedSessions({
          sessions: agentSessionsOf(ctx),
          resumable: (harness) =>
            registry.entry(harness)?.terminal.session.resume != null,
          readCodexTitles,
        }),
        // GUI 탭이 사람이 붙인 그림을 쓰는 임시 폴더. 터미널을 닫아도 OS가 임시 폴더를 비운다.
        images: {
          root: join(tmpdir(), "lophn-gui"),
          async write(path, data) {
            await mkdir(dirname(path), { recursive: true, mode: 0o700 });
            await writeFile(path, data, { mode: 0o600 });
          },
          read: async (path) =>
            await readFile(path).then(
              (data) => new Uint8Array(data),
              () => null,
            ),
        },
        sessions: agentSessionsOf(ctx),
        members: () => ctx.peek.harnessMembers ?? null,
        activities: ctx.sessionActivity,
        hooks: () => ctx.peek.pluginHooks ?? null,
        openMemberTab: (input) =>
          openMember?.(input) ??
          Promise.resolve(
            err({ code: "unavailable", message: "core is still starting" }),
          ),
        terminalAccount: (ref) =>
          ctx.peek.harnessAccounts?.terminalAccount(ref)?.account ?? null,
        accountEnv: (ref) => {
          const launch = ctx.peek.harnessAccounts;
          const bound = launch?.terminalAccount(ref) ?? null;
          return launch === undefined || bound === null
            ? {}
            : launch.envOf(bound.runtime, bound.account);
        },
        memberLaunch: (harness, session) => {
          const config = ledgerSnapshot(ctx.ledgerPath, (lookup) => {
            if (session != null) {
              return loadSession(lookup, session)?.harness_launch?.config;
            }
            return workspaceDepsOf(lookup.sql).agents.agent(
              `coding_${harness}` as AgentId,
            )?.harnessConfig;
          });
          return config.ok ? config.value : undefined;
        },
        memberAgent: (session) => {
          const found = ledgerSnapshot(ctx.ledgerPath, (lookup) => {
            const agentId = loadSession(lookup, session)?.agent as
              | AgentId
              | undefined;
            if (agentId === undefined || isCodingBuiltin(agentId)) return null;
            const { name } = workspaceDepsOf(lookup.sql).names.describe(
              agentId,
            );
            return { id: agentId, name };
          });
          return found.ok ? found.value : null;
        },
        onCatalog: (harness, cwd, result) =>
          void ctx.peek.harnessCatalog?.observe(harness, cwd, result),
        ids: { request: () => randomUUID() },
        hookEnv: (ref) => ingress?.envOf(ref) ?? {},
        identified: (harness, ref) => installer.ensureOnce(harness, ref),
        beat: (sessions) => ctx.harnessHold.heartbeat(sessions as Id<"ses">[]),
        readCodexTitles,
        readAntigravityTitle: (conversationId) =>
          readAntigravityTitle(antigravitySummaryDb, conversationId),
        isAntigravitySubagent: (conversationId) =>
          isAntigravitySubagent(antigravitySummaryDb, conversationId),
        readAntigravitySubagentIds: (conversationIds) =>
          readAntigravitySubagentIds(antigravitySummaryDb, conversationIds),
        log,
      });
      ctx.provide("terminalAgents", service);

      // `lophn` CLI를 사람의 env로 부른다. 띄운 CLI가 이 core에 닿게 data root를 주고, 이 core의 주소에만 붙게 한다.
      // 주소가 없으면 CLI는 ensure로 붙어, 이 core가 멈추거나 죽은 뒤에도 남아 core를 다시 띄운다.
      const cliPath = ctx.personEnv.cli;
      const cli = (timeout_ms?: number): CliRun | null =>
        cliPath === null
          ? null
          : async (args) =>
              childCliRunner({
                command: cliPath,
                env: {
                  ...(await ctx.personEnv.env()),
                  LOPHN_HOME: ctx.root.path,
                  LOPHN_DAEMON_URL: `http://127.0.0.1:${ctx.server.port}`,
                },
                ...(timeout_ms === undefined ? {} : { timeout_ms }),
              })(args);
      const harnesses = createHarnessSettings(cli(), registry);
      ctx.provide("codingDetection", harnesses);
      const skillSync = createSkillSync({ runCli: cli(), log });

      const labelOf = (harness: string) =>
        registry.entry(harness)?.label ?? harness;
      const winHookCommand = (path: string): string | undefined => {
        const normalized = path.replaceAll("\\", "/");
        return /^[A-Za-z]:\/[\w./-]+$/.test(normalized) &&
          !normalized.includes("..")
          ? normalized
          : undefined;
      };
      // hook을 처음 놓으면 그 harness의 user scope·모든 계정에 바닥 skill과 team skill을 배포한다. 사람이 끄면 끈다(다시 놓기 전까지 다시 넣지 않는다).
      const seedHarnessSkills = (harness: string): void => {
        const have = ctx.settings.get(codingDeployedSkillsSetting) ?? [];
        const add = initialHarnessDeployments(harness).filter(
          (one) => !have.some((held) => sameHarnessDeployment(held, one)),
        );
        if (add.length === 0) return;
        ctx.settingsUpdate([
          {
            key: CODING_DEPLOYED_SKILLS_SETTING_KEY,
            action: "set",
            value: [...have, ...add],
          },
        ]);
      };
      const installer = createHookInstaller({
        registry,
        runCli: cli(15_000),
        // hook command는 harness 설정 file의 shell 문자열이 된다. POSIX 설치본은 PATH의 `lophn`이고 개발 실행은 launcher 절대 경로다.
        // Windows는 설치본이 사용자 PATH에 없으므로 공백 없는 절대 경로(`C:/…/lophn.cmd`)를 써서 lophn 밖·Git Bash·cmd·PowerShell
        // 모두에서 돌게 한다. 경로에 공백 등이 있으면 `lophn`으로 내려가고 lophn 터미널 안에서는 bin/의 lophn·lophn.cmd가 받는다.
        hookCommand:
          cliPath === null
            ? undefined
            : process.platform === "win32"
              ? winHookCommand(cliPath)
              : installedLayout(PLATFORM_ROOT, existsSync)
                ? undefined
                : cliPath,
        hasHook: (harness) => registry.entry(harness)?.terminal.hook != null,
        optOut: createFileHookOptOut(
          join(ctx.root.path, "terminal-agents", "hooks-opt-out.json"),
        ),
        onResult: (result) => {
          if (result.ok) seedHarnessSkills(result.harness);
          ctx.bus.publish({
            type: "HookInstallFinished",
            subject: null,
            at: ctx.clock.now(),
            payload: {
              ...result,
              label: labelOf(result.harness),
            },
          } as BusEvent);
        },
        changed: () => skillSync.request(),
      });
      setup = {
        ingress,
        harnesses,
        installer,
        skillSync,
        seedHarnessSkills,
        log,
      };
    },
    build(ctx) {
      const agents = ctx.terminalAgents;
      const coding = agents.coding;
      const agentSessions = agentSessionsOf(ctx);
      const {
        ingress,
        harnesses,
        installer,
        skillSync,
        seedHarnessSkills,
        log,
      } = setup!;
      const queue = ctx.hostQueue;
      // `harness sync-skills`가 core에서 읽는 것(내장 skill 글, 사본을 둘 자리).
      const skillReads = createCodingSkillReads({
        ledgerPath: ctx.ledgerPath,
        dataRoot: ctx.root.path,
        builtinRoot: BUNDLED_SKILLS_ROOT,
        files: {
          list: (path) => readdir(path).catch(() => null),
          read: async (path, maxBytes) => {
            try {
              const info = await stat(path);
              return info.isFile() && info.size <= maxBytes
                ? await readFile(path, "utf8")
                : null;
            } catch {
              return null;
            }
          },
        },
      });

      // hook endpoint는 폴더가 정해지면 바로 선다(bridge의 shim·listen을 기다리지 않는다). listen 전에 연 터미널은 hook 없이 뜬다.
      let hooksLive = false;
      let shellInit: string | null = null;
      let bridge: TerminalBridge | null = null;
      let openerShimBin: string | null = null;
      if (run !== null && ingress !== null) {
        const at = run;
        servers.push(
          listenHooks({
            socket: at.hookSocket,
            platform: process.platform,
            maxBytes: TERMINAL_HOOK_LINE_MAX_BYTES,
            handleLine: ingress.handleLine,
            launch(key, id, peer) {
              const terminal = ingress.terminalForKey(key);
              return (
                terminal !== undefined && agents.launchTui(terminal, id, peer)
              );
            },
            log,
          }).then(
            (started) => {
              hooksLive = !stopped;
              // 사람 터미널의 codex·opencode가 shared server가 아니라 이 탭의 env로 hook을 보내게 하고, `<harness> gui`가 그 탭의
              // hook socket으로 닿게 하는 함수다. 쓰지 못해도 hook은 그대로 쓴다.
              const writeInit = () => {
                try {
                  shellInit = writeShellInit(
                    {
                      mkdir: (path) =>
                        void mkdirSync(path, { recursive: true }),
                      write: (path, text) =>
                        writeFileSync(path, text, { mode: 0o600 }),
                    },
                    at.dir,
                    // 터미널 env에는 LOPHN_CLI가 없다. core가 고른 launcher 경로를 함수에 넣는다.
                    ctx.personEnv.cli ?? "lophn",
                    process.platform,
                    pluginGuiCommands(ctx.harnessRegistry.list()),
                  );
                } catch (cause) {
                  log(`shell integration is off: ${String(cause)}`);
                }
              };
              writeInit();
              // 등록이 바뀌면 다시 쓴다. 이미 열린 터미널은 다음 터미널부터 받는다.
              if (!stopped) offs.push(ctx.harnessRegistry.subscribe(writeInit));
              return started;
            },
            (cause) => {
              log(`terminal hooks are off: cannot listen (${String(cause)})`);
              return null;
            },
          ),
        );
        servers.push(startBridge(at));
      }

      // bridge가 연 browser 탭은 사람이 연 것과 같다. shell이 붙어 있지 않으면 OS browser가 연다(shim이 declined를 받는다).
      async function openBrowserTab(
        ref: string,
        url: string,
      ): Promise<boolean> {
        const runtime = ctx.terminals.runtime(ref);
        const project = runtime?.project;
        if (
          !queue.attached() ||
          (project !== HOME_TERMINAL_PROJECT && !project?.startsWith("prj_"))
        ) {
          return false;
        }
        const workspace =
          project === HOME_TERMINAL_PROJECT
            ? ({ kind: "home" } as const)
            : ({ kind: "project", id: project as Id<"prj"> } as const);
        // agent가 다루는 터미널(연 것, 넘겨받은 것, 받은 것)의 page는 그 session의 browser 탭이다: agent가 이어서 다루고
        // 그 agent의 다른 work 탭과 같이 묶인다. 사람의 터미널은 사람이 보는 일반 탭으로 터미널 옆에 연다.
        const owner = queue
          .terminalTabs()
          .find((one) => one.ref === ref)?.owner;
        if (owner !== undefined && owner !== "person") {
          const profile = agentBrowserProfile(ctx, owner);
          if (!profile.ok) return false;
          const sent = queue.openAndWait({
            owner,
            workspace,
            target: { browser: { url } },
            relation: null,
            source: owner,
            ...(profile.value === null ? {} : { profile: profile.value }),
          });
          // page가 다 뜨기(첫 load)를 shim 기한 안에 기다리지 않는다: 느린 page(Google 로그인)가 OS browser로 새지 않게, 기한 안에
          // 실패하지 않았으면 탭이 선 것으로 답하고 page는 뒤에서 붙게 둔다. 뒤늦게 실패하면 탭을 거둔다(`tab open --url`과 같다).
          const settledInTime = await Promise.race([
            sent.result.then((done) => ({ done })),
            new Promise<null>((resolve) =>
              setTimeout(() => resolve(null), BRIDGE_OPEN_MS),
            ),
          ]);
          if (settledInTime !== null && !settledInTime.done.ok) {
            queue.close(sent.tab, owner);
            return false;
          }
          if (settledInTime === null) {
            void sent.result.then((done) => {
              if (!done.ok) queue.close(sent.tab, owner);
            });
          }
          // agent가 다음 terminal 호출 결과에서 이 탭을 안다(`opened_tabs`). 탭 목록 변화는 다음 turn의 notice로도 간다.
          queue.noteLinkTab(ref, sent.tab);
          return true;
        }
        const sent = queue.openAndWait({
          owner: "person",
          workspace,
          target: { browser: { url } },
          relation: null,
          source: null,
          fromTerminal: ref,
        });
        const timer = setTimeout(() => queue.abandon(sent.id), BRIDGE_OPEN_MS);
        const done = await sent.result;
        clearTimeout(timer);
        return done.ok;
      }

      function linkPrefs(): LinkPrefs {
        const read = (name: string) => {
          const declared = shellSettings.find((one) => one.key === name);
          const value: unknown =
            declared === undefined
              ? undefined
              : ctx.settings.get(declared as never);
          return value === "system_browser" ? "system_browser" : "browser_tab";
        };
        return {
          web_links: read(LINK_SETTING_KEYS.web_links),
          local_links: read(LINK_SETTING_KEYS.local_links),
        };
      }

      async function startBridge(at: RunDir) {
        let shim: string;
        let shimBin: string | null = null;
        try {
          if (process.platform === "win32") {
            const built = await buildWinLauncher(join(ctx.root.path, "run"));
            shim = built.shim;
            shimBin = built.shimBin;
          } else {
            shimBin = writeShim(
              {
                write: (path, text, mode) =>
                  writeFileSync(path, text, { mode }),
                mkdir: (path, mode) => void mkdirSync(path, { mode }),
              },
              { shim: at.shim, script: at.script },
              process.execPath,
              process.platform,
            );
            shim = at.shim;
          }
        } catch (cause) {
          log(
            `browser bridge is off: cannot write the shim (${String(cause)})`,
          );
          return null;
        }
        const made = createBridge({
          paths: { socket: at.bridgeSocket, shim },
          // 사용자가 login shell에 둔 BROWSER는 덮지 않는다.
          env: await ctx.personEnv.env(),
          ids: { key: () => randomBytes(32).toString("hex") },
          readPrefs: () => Promise.resolve(linkPrefs()),
          open: openBrowserTab,
        });
        try {
          const started = await listenBridge({
            socket: at.bridgeSocket,
            platform: process.platform,
            handleLine: made.handleLine,
            log,
          });
          if (!stopped) {
            bridge = made;
            openerShimBin = shimBin;
          }
          return started;
        } catch (cause) {
          log(`browser bridge is off: cannot listen (${String(cause)})`);
          return null;
        }
      }

      offs.push(
        ctx.terminals.useEnv((open) => {
          // agent가 연 TUI 터미널은 coding agent hook과 시작 층 없이 browser bridge만 받는다(탭 icon·알림은 사람의 터미널 것이다).
          const hooked =
            open.agent !== true && hooksLive && ingress !== null
              ? ingress.issue()
              : null;
          const bridged = bridge?.issue() ?? null;
          const init = hooked === null ? null : shellInit;
          return {
            env: {
              ...hooked?.env,
              ...bridged?.env,
              ...(init === null ? {} : { [SHELL_INIT_ENV]: init }),
            },
            ...(bridged !== null && openerShimBin !== null
              ? { prependPath: [openerShimBin] }
              : {}),
            opened(runtime) {
              if (runtime === null) return;
              if (hooked !== null)
                ingress!.bind(hooked.key, runtime.terminal_ref);
              if (bridged !== null)
                bridge?.bind(bridged.key, runtime.terminal_ref);
            },
          };
        }),
      );

      beatTimer = setInterval(() => agents.holds.beat(), BEAT_MS);
      beatTimer.unref?.();

      // harness의 앱 skill 사본은 core 기동 뒤, 앱 activation 뒤, 앱을 보관하거나 되살린 뒤, 설정이 바뀔 때 맞춘다. 사본이 같으면 아무것도 쓰지 않는다.
      offs.push(
        ctx.bus.subscribe([{ types: ["AppViewChanged", "StateChanged"] }], {
          send(event) {
            if (event.type === "AppViewChanged") {
              if (
                (event.payload as { reason?: string }).reason === "activation"
              ) {
                skillSync.request();
              }
              return;
            }
            const changes = (
              event.payload as {
                changes: { name: string; id: string | null }[];
              }
            ).changes;
            for (const change of changes) {
              if (change.name !== "sessions" || change.id === null) continue;
              const tab = agents.tabOf(change.id);
              if (tab !== null) coding.recordChanged(tab);
            }
            if (
              changes.some(
                (change) =>
                  change.name === "apps" ||
                  change.name === "remote_skills" ||
                  change.name === "projects" ||
                  change.name === "worktrees" ||
                  change.name === "harness_accounts" ||
                  (change.name === "settings" &&
                    (change.id === null ||
                      change.id === CODING_DEPLOYED_SKILLS_SETTING_KEY)),
              )
            ) {
              skillSync.request();
            }
          },
          close: () => undefined,
        }),
      );

      const sessionIds = createIdSource({
        clock: ctx.clock,
        random: ctx.random,
      });
      const opener = createCodingOpen({
        registry: ctx.harnessRegistry,
        guiOn: () => ctx.harnessGuiTabs() !== null,
        hooks: () => ctx.peek.pluginHooks ?? null,
        async open({
          project,
          command,
          harness,
          harness_account,
          worktree_id,
          desk,
          env,
        }) {
          // 계정 폴더의 link·병합 설정이 맞은 뒤에 CLI가 뜬다. 탭의 shell과 GUI가 띄우는 CLI가 같은 계정을 쓴다.
          const launch = ctx.peek.harnessAccounts;
          const runtime = runtimeOfHarness(harness);
          await launch?.prepare(runtime, harness_account);
          const opened = await ctx.terminals.open({
            project: project as TerminalProject,
            command,
            ...(worktree_id ? { worktree_id } : {}),
            // plugin hook의 env가 아래다: 계정 env가 늘 이긴다.
            ...(launch === undefined && env === undefined
              ? {}
              : {
                  env: { ...env, ...launch?.envOf(runtime, harness_account) },
                }),
          });
          if (!opened.ok) return opened;
          const terminal = opened.value.terminal_ref;
          launch?.bindTerminal(terminal, runtime, harness_account);
          queue.openTab({
            owner: "person",
            workspace:
              project === HOME_TERMINAL_PROJECT
                ? { kind: "home" }
                : { kind: "project", id: project as Id<"prj"> },
            target: { terminal: { terminal_ref: terminal } },
            relation: "aside",
            source: null,
            ...(desk === undefined ? {} : { desk }),
          });
          return ok(terminal);
        },
        async side(input, side) {
          const parent = ctx.terminals.runtime(side.terminal);
          if (parent?.project !== input.project) {
            return err({
              code: "not_found",
              message: "The original chat is no longer open in this workspace.",
            });
          }
          const source = agents.sideChatSource(side.terminal);
          if (!source.ok) return source;
          if (source.value.harness !== input.harness) {
            return err({
              code: "conflict",
              message: "The original chat changed its agent.",
            });
          }
          const accounts = ctx.peek.harnessAccounts;
          const runtime = runtimeOfHarness(source.value.harness);
          const account =
            accounts?.terminalAccount(side.terminal)?.account ?? null;
          if (accounts?.known(runtime, account) === false) {
            return err({
              code: "not_found",
              message: "The original chat's account is unavailable.",
            });
          }
          await accounts?.prepare(runtime, account);
          const result = await ctx.terminals.open({
            project: input.project,
            folder_ref: parent.folder_ref,
            cwd: source.value.cwd,
            ...(parent.worktree_id ? { worktree_id: parent.worktree_id } : {}),
            ...(accounts === undefined
              ? {}
              : { env: accounts.envOf(runtime, account) }),
          });
          if (!result.ok) return result;
          const { terminal_ref: terminal, generation } = result.value;
          accounts?.bindTerminal(terminal, runtime, account);
          const opened = await agents.openSideChat(
            terminal,
            source.value,
            side.kind,
          );
          if (!opened.ok) {
            await ctx.terminals.close(terminal, generation);
            return opened;
          }
          if (side.prompt !== undefined) {
            const id = sessionIds.newId("msg");
            const sent = coding.send({
              type: "send",
              terminal,
              key: id,
              id,
              delivery: "next_turn",
              content: [{ type: "text", text: side.prompt }],
            });
            if (!sent.ok) {
              await ctx.terminals.close(terminal, generation);
              return sent;
            }
          }
          return ok({ terminal });
        },
        session(session) {
          const found = ledgerSnapshot(ctx.ledgerPath, (lookup) => {
            const row = loadSession(lookup, session);
            return row === undefined
              ? undefined
              : {
                  row,
                  cli: currentHarnessId(lookup.sql, session),
                  desk: row.in_tab
                    ? loadCoordinatorRun(lookup.sql, session)?.workflow_id
                    : undefined,
                };
          });
          if (!found.ok || found.value === undefined) return undefined;
          const { row, cli, desk } = found.value;
          const where = workspaceOf(row);
          return {
            // workspace가 없는 session은 Home의 것이다.
            project:
              where === null
                ? HOME_TERMINAL_PROJECT
                : where.kind === "project"
                  ? where.id
                  : null,
            harness:
              row.harness === null ? null : harnessOfRuntime(row.harness),
            cli_session: cli,
            harness_account: row.harness_account,
            ...(desk === undefined ? {} : { desk }),
          };
        },
        activeAccount: (harness) =>
          ctx.peek.harnessAccounts?.active(runtimeOfHarness(harness)) ?? null,
        resolveAccount: (harness, ref) =>
          ctx.peek.harnessAccounts?.resolve(runtimeOfHarness(harness), ref) ??
          err({
            code: "unavailable",
            message: "Harness accounts are not ready yet.",
          }),
        listed: () => coding.list(),
        hold: (session) =>
          ctx.harnessHold.open(session as Id<"ses">, { allowInTab: true }),
        held: (terminal, session) =>
          agents.holds.hold(terminal, session, "gui"),
        codingCommand: (harness) =>
          ctx.settings.get(codingAgentsSetting)?.commands?.[harness],
        newSession: () => sessionIds.newId("ses"),
        openAgentSession: async ({
          project,
          harness,
          agent,
          worktree_id,
          session,
        }) => {
          const members = ctx.peek.harnessMembers;
          if (members?.openForAgent === undefined) {
            return err({
              code: "unavailable",
              message: "core is still starting",
            });
          }
          return await members.openForAgent({
            project,
            harness: runtimeOfHarness(harness),
            agent,
            worktree_id,
            ...(session === undefined ? {} : { session }),
          });
        },
        bindTerminal: (terminal, session, project) =>
          agents.members.expect(terminal, session, project),
      });
      openMember = (input) => opener.member(input);
      // harness wiring(팀원 queue)은 이 wiring보다 먼저 섰다. 탭이 없는 팀원에게 온 입력도 들어야 탭을 연다.
      agents.members.listen();

      return ok({
        memory: [
          [
            key(terminalsRenameSaved),
            (_who, input) =>
              agents.renameSaved(
                input as Parameters<typeof agents.renameSaved>[0],
              ),
          ],
          [
            key(codingAgentsRefresh),
            async () => ok({ harnesses: await harnesses.refresh() }),
          ],
          [
            key(codingAgentsInstallHooks),
            async (_who, input) => {
              const harness = (input as { harness: HarnessId }).harness;
              const hook = await installer.install(harness);
              if (hook.status === "installed") seedHarnessSkills(harness);
              return ok({ hook });
            },
          ],
          [
            key(codingAgentsUninstallHooks),
            async (_who, input) =>
              ok({
                hook: await installer.uninstall(
                  (input as { harness: HarnessId }).harness,
                ),
              }),
          ],
          [
            key(codingSessionsSwitch),
            (_who, input) =>
              coding.switch(
                input as { terminal: string; to: "gui" | "tui"; key: string },
              ),
          ],
          [
            key(codingSessionsCliSessionAction),
            (_who, input) =>
              coding.cliSessionAction(
                codingSessionsCliSessionAction.input.parse(input),
              ),
          ],
          [
            key(codingSessionsForget),
            async (who, input) => {
              const body = codingSessionsForget.input.parse(input);
              const archived = await agentSessions.forget(who, body.session);
              return archived.ok
                ? ok({ archived: archived.value ? 1 : 0 })
                : archived;
            },
          ],
          [
            key(codingSessionsOpen),
            (_who, input) => {
              const body = codingSessionsOpen.input.parse(input);
              if (body.side === undefined) installer.ensureOnce(body.harness);
              return opener.open(body);
            },
          ],
        ],
        uploads: [
          [
            key(acpImageUpload),
            async (who, input, body) => {
              const { terminal, bytes } = acpImageUpload.input.parse(input) as {
                terminal?: string;
                bytes: number;
              };
              if (terminal === undefined) return notInTerminal();
              const actor = parseActor(who.actor);
              if (
                actor?.kind !== "user" &&
                (actor?.kind !== "agent" ||
                  ctx.peek.guiSurfaces?.allowed(terminal, actor) !== true)
              ) {
                return err({
                  code: "forbidden",
                  message: "this coding tab takes no image from you",
                });
              }
              let data: Uint8Array;
              try {
                data = new Uint8Array(
                  await new Response(body.bytes).arrayBuffer(),
                );
              } catch {
                return err({
                  code: "invalid_input",
                  message: "upload body could not be read",
                });
              }
              if (data.byteLength !== bytes) {
                return err({
                  code: "invalid_input",
                  message: "upload input does not match the body",
                });
              }
              return await coding.writeImage(terminal, data);
            },
          ],
        ],
        fileStreams: [
          [
            key(acpImageRead),
            async (_who, input) => {
              const { terminal, path } = acpImageRead.input.parse(input) as {
                terminal?: string;
                path: string;
              };
              if (terminal === undefined) return notInTerminal();
              const read = await coding.readImage(terminal, path);
              return read.ok
                ? ok(bytesFileStream(read.value.bytes, read.value.mime))
                : read;
            },
          ],
        ],
        // 보낸 쪽이 TUI 탭에 묶인 session에 보낸 말을 "받았다"로 읽지 않게, 그 사실을 결과에 싣는다. 묶임은 core 메모리라
        // ledger command가 보지 못한다.
        writer: (inner) => ({
          ...inner,
          async command(auth, envelope) {
            const done = await inner.command(auth, envelope);
            if (!done.ok || envelope.command !== a2aMessage.name) return done;
            const target = (envelope.input as { session?: unknown }).session;
            const sent = done.value.result as { state?: unknown };
            if (
              typeof target !== "string" ||
              sent.state !== "accepted" ||
              !agents.heldByTui(target)
            ) {
              return done;
            }
            return ok({
              ...done.value,
              result: { ...sent, waiting: "tui" },
            });
          },
        }),
        reads: (reads) => {
          // agent가 읽는 session 목록에서 GUI 탭 팀원은 그 기록의 활동과 탭의 제목으로 낸다. ledger에는 탭의 승인 기다림과
          // subagent가 없다. 묶인 탭이 없는 팀원은 쉬는 것이다(입력이 오면 core가 탭을 연다).
          const memberLook = (session: string) => {
            if (ctx.peek.harnessMembers?.isMember(session) !== true) {
              return null;
            }
            const activity = ctx.sessionActivity.get(session);
            return {
              state: activity === null ? "idle" : activityState(activity),
              title: agents.members.title(session),
            };
          };
          const listing = reads.get(key(a2aSessionList));
          if (listing !== undefined) {
            reads.set(key(a2aSessionList), async (who, input) => {
              const listed = (await listing(who, input)) as Result<
                Output<typeof a2aSessionList>
              >;
              if (!listed.ok) return listed;
              return ok({
                ...listed.value,
                sessions: listed.value.sessions.map((one) => {
                  const look = memberLook(one.session);
                  return look === null || one.state === "dead"
                    ? one
                    : {
                        ...one,
                        state:
                          look.state === "running" || look.state === "waiting"
                            ? ("working" as const)
                            : ("idle" as const),
                        title: look.title ?? one.title,
                      };
                }),
              });
            });
          }
          reads
            .set(key(terminalsSavedSessions), async (_who, input) =>
              ok(
                await agents.savedSessions(
                  (input as { project: string }).project,
                ),
              ),
            )
            .set(key(codingAgentsList), async () =>
              ok({ harnesses: await harnesses.read() }),
            )
            .set(key(codingAgentsHookStatus), async () =>
              ok({ hooks: await installer.status() }),
            )
            .set(key(codingAgentsBuiltinSkills), (_who, input) =>
              skillReads.builtin(input),
            )
            .set(key(codingAgentsSkillPlaces), () => skillReads.places())
            .set(key(codingSessionsList), (_who, input) =>
              ok({
                sessions: coding.list((input as { project?: string }).project),
              }),
            )
            .set(key(codingSessionsSwitchPlan), (_who, input) =>
              coding.switchPlan((input as { terminal: string }).terminal),
            )
            .set(key(codingSessionsCliSessions), (_who, input) =>
              coding.cliSessions((input as { terminal: string }).terminal),
            )
            .set(key(codingSessionsRewindPreview), (_who, input) => {
              const { terminal, message } = input as {
                terminal: string;
                message: string;
              };
              return coding.rewindPreview(terminal, message);
            })
            .set(key(acpToolBodyRead), (_who, input) => {
              const body = acpToolBodyRead.input.parse(input);
              if (!("terminal" in body)) return notInTerminal();
              return coding.toolBody(body);
            });
        },
      });
    },
    async afterReady() {
      setup?.skillSync.request();
    },
    closeIntake() {
      for (const off of offs.splice(0)) off();
      clearInterval(beatTimer);
      beatTimer = undefined;
    },
    // handle을 닫고 socket과 per-run 폴더를 거둔다.
    async closeWork() {
      stopped = true;
      service?.stop();
      for (const server of servers.splice(0)) {
        await server.then((started) => started?.stop()).catch(() => {});
      }
      if (run !== null) {
        try {
          rmSync(run.dir, { recursive: true, force: true });
        } catch {
          // 지우지 못해도 다음 실행이 정리한다.
        }
      }
    },
  };
};
