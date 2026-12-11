// 폰이 컴퓨터에 coding session을 새로 연다(`coding_sessions/open`). 여는 일은 core가 한다: 새 터미널을 열고 사람이 치는 것과 같은
// `<harness> gui [--resume <id>]`를 친다. 창이 없어도 열린다(그 project를 보이는 창이 있으면 탭으로 보인다). 되살리기는 ledger의
// harness agent session에 한한다(그 CLI session id를 ledger가 안다). 한 CLI session에 process 둘을 띄우지 않는다.
import { err, ok, type Result } from "../../base/mod.ts";
import type { GuiHarness } from "../../protocol/acp/mod.ts";
import { HARNESS_SESSION_ID } from "../../protocol/base/harness-session-id.ts";
import type { codingSessionsOpen } from "../../protocol/coding-agent/relay.ts";
import type { HarnessRegistry } from "../harness-registry/mod.ts";
import type { PluginHooks } from "../plugins/hooks/mod.ts";
import { isTypableArg } from "../plugins/hooks/mod.ts";

// 다시 보낸 open을 알아보는 key 수(전체).
const OPEN_KEYS_MAX = 200;
type OpenInput = ReturnType<typeof codingSessionsOpen.input.parse>;

export type CodingOpenDeps = {
  // GUI가 있는 harness만 chat으로 연다.
  registry: Pick<HarnessRegistry, "entry" | "list">;
  // harness-gui handler가 준비돼 있다. 기동 중이거나 없으면 `<harness> gui`를 쳐도 GUI가 서지 않는다.
  guiOn(): boolean;
  // project에 새 터미널을 열고 command를 친다(탭도 연다). 그 터미널(shell과 GUI가
  // 띄우는 CLI)은 harness_account 계정으로 뜬다(null은 기본 로그인). 연 터미널 참조다.
  open(input: {
    project: string;
    command: string;
    harness: GuiHarness;
    harness_account: string | null;
    worktree_id?: string | null;
    desk?: string;
    // plugin hook(`session.opening`)이 더한 env. 계정 env보다 아래다.
    env?: Readonly<Record<string, string>>;
  }): Promise<Result<string>>;
  side?(
    input: OpenInput,
    side: NonNullable<OpenInput["side"]>,
  ): Promise<Result<{ terminal: string }>>;
  // plugin hook. 없거나 아직 서지 않았으면 null이다.
  hooks?(): PluginHooks | null;
  // ledger session. harness는 harness agent session이면 그 adapter id(`claude`), 아니면 null이다. 없으면 undefined.
  session(session: string):
    | {
        project: string | null;
        harness: string | null;
        cli_session: string | null;
        harness_account: string | null;
        desk?: string;
      }
    | undefined;
  // 그 harness의 지금 active 계정(null은 기본 로그인). 새 session의 탭이 쓴다.
  activeAccount(harness: GuiHarness): string | null;
  // 요청에 실은 계정 참조(`default`·id·이름·이메일)를 계정 id(null은 기본 로그인)로 푼다.
  resolveAccount?(harness: GuiHarness, ref: string): Result<string | null>;
  // 지금 터미널의 coding agent(`CodingSessions.list`).
  listed(): readonly { harness: string; harness_session: string | null }[];
  // TUI hold를 건다(`HarnessHold.open`). TUI로 열려 있거나 headless turn이 돌면 conflict다. 통과하면 여는 동안 headless turn이 시작하지 않는다.
  hold(session: string): Result<unknown>;
  // 연 터미널이 끝날 때까지 그 ledger session을 쥔다.
  held(terminal: string, session: string): void;
  // 사람이 Settings › Coding agents에 저장한 실행 명령어(flag 포함). GUI 열기 시 그 flag를 함께 적용한다.
  codingCommand?(harness: string): string | undefined;
  // custom harness agent 프로필로 GUI 탭을 열 때 그 agent의 팀원 session(`in_tab = 1`)을 미리 만든다.
  openAgentSession?(input: {
    project: string;
    harness: GuiHarness;
    agent: string;
    worktree_id: string | null;
    // 미리 정한 session id(plugin hook이 session을 만들기 앞에 묻는다).
    session?: string;
  }): Promise<Result<{ session: string; harness_account: string | null }>>;
  // 새 session id를 미리 정한다(agent 프로필의 session을 만들기 앞에 hook을 묻는다).
  newSession?(): string;
  // 연 터미널이 GUI로 설 때 그 팀원 session에 묶이도록 미리 등록한다.
  bindTerminal?(terminal: string, session: string, project: string): void;
};

// 터미널에 치는 줄. 사람이 Settings › Coding agents에 저장한 명령(flag 포함)이 있으면 그것에 `--gui`를 더하고, 이을 CLI session이
// 있으면 `--resume <id>`를 붙인다.
// `args`는 plugin hook이 더한 인자다. 치는 줄에 붙으므로 shell 따옴표가 필요 없는 글자뿐인 것만 싣는다(그 밖은 버린다).
export function guiCommand(
  binary: string,
  custom: string | undefined,
  cliSession: string | null,
  args: readonly string[] = [],
): string {
  const saved = custom?.trim() ?? "";
  const base = saved !== "" && !/[\r\n]/.test(saved) ? saved : binary;
  const hasGui = base.split(/\s+/).includes("--gui");
  const extra = args.filter(isTypableArg).map((arg) => ` ${arg}`);
  return `${base}${hasGui ? "" : " --gui"}${cliSession === null ? "" : ` --resume ${cliSession}`}${extra.join("")}`;
}

export function createCodingOpen(deps: CodingOpenDeps) {
  const guiIds = () =>
    deps.registry
      .list()
      .filter((one) => one.gui !== null)
      .map((one) => one.id)
      .join(", ");
  const opens = new Map<string, Promise<Result<{ terminal: string }>>>();

  // 되살릴 ledger session을 거르고 hold를 건다. 보낼 resume이다.
  function resumable(input: {
    project: string;
    harness: string;
    resume: { session: string };
  }): Result<{
    session: string;
    cli_session: string;
    harness_account: string | null;
    desk?: string;
  }> {
    const row = deps.session(input.resume.session);
    if (row === undefined || row.project !== input.project) {
      return err({
        code: "not_found",
        message: "No such coding agent session in this project.",
      });
    }
    if (row.harness === null) {
      return err({
        code: "invalid_input",
        message: "Only a coding agent session can continue as chat.",
      });
    }
    if (row.harness !== input.harness) {
      return err({
        code: "invalid_input",
        message: `This session belongs to ${row.harness}, not ${input.harness}.`,
      });
    }
    if (row.cli_session === null || !HARNESS_SESSION_ID.test(row.cli_session)) {
      return err({
        code: "invalid_input",
        message:
          "This session has no saved CLI session to continue (it has not run yet).",
      });
    }
    const cli = row.cli_session;
    if (
      deps
        .listed()
        .some(
          (one) => one.harness === row.harness && one.harness_session === cli,
        )
    ) {
      return err({
        code: "conflict",
        message: "This session is already open on the computer.",
      });
    }
    const held = deps.hold(input.resume.session);
    return held.ok
      ? ok({
          session: input.resume.session,
          cli_session: cli,
          harness_account: row.harness_account,
          ...(row.desk === undefined ? {} : { desk: row.desk }),
        })
      : held;
  }

  async function send(input: OpenInput): Promise<Result<{ terminal: string }>> {
    if (input.side !== undefined) {
      if (input.resume !== undefined || input.agent !== undefined) {
        return err({
          code: "invalid_input",
          message: "A side conversation starts from the active chat.",
        });
      }
      return (
        deps.side?.(input, input.side) ??
        err({
          code: "unavailable",
          message: "Side conversations are not ready on this computer.",
        })
      );
    }
    const entry = deps.registry.entry(input.harness);
    if (entry?.gui == null) {
      return err({
        code: "invalid_input",
        message: `${input.harness} cannot open as chat; use one of: ${guiIds()}.`,
      });
    }
    if (!deps.guiOn()) {
      return err({
        code: "unavailable",
        message: "Chat view is not ready on this computer yet.",
      });
    }
    if (input.agent !== undefined && input.resume !== undefined) {
      return err({
        code: "invalid_input",
        message: "Cannot specify both an agent profile and resume.",
      });
    }
    if (
      input.harness_account !== undefined &&
      (input.agent !== undefined || input.resume !== undefined)
    ) {
      return err({
        code: "invalid_input",
        message:
          "Cannot specify harness_account together with an agent profile or resume.",
      });
    }
    let explicitAccount: string | null | undefined;
    if (input.harness_account !== undefined) {
      const resolved = deps.resolveAccount?.(
        input.harness,
        input.harness_account,
      );
      if (resolved === undefined) {
        return err({
          code: "unavailable",
          message: "Harness accounts are not ready yet.",
        });
      }
      if (!resolved.ok) return resolved;
      explicitAccount = resolved.value;
    }
    let member: { session: string; harness_account: string | null } | undefined;
    // plugin hook(`session.opening`): 이어 여는 session은 hold를 걸기 앞에서, agent 프로필의 session은 만든 뒤에 묻는다. 새로 여는 chat 탭은
    // ledger session이 GUI가 선 뒤에 생겨 묻지 않는다(사람이 터미널에서 `<harness> gui`를 친 것과 같다).
    const hooks = deps.hooks?.() ?? null;
    let hooked: Awaited<ReturnType<PluginHooks["sessionOpening"]>> | null =
      null;
    const ask = (session: string) =>
      hooks === null
        ? Promise.resolve(null)
        : hooks.sessionOpening(
            {
              session,
              runtime: "coding_agent",
              harness: input.harness,
              agent: input.agent ?? null,
              workspace: input.project.startsWith("prj_")
                ? { kind: "project", id: input.project }
                : null,
              cwd: null,
              args: [],
              env_keys: [],
            },
            { typed: true },
          );
    if (input.resume !== undefined) {
      hooked = await ask(input.resume.session);
      if (hooked?.output.deny !== undefined) {
        return err({ code: "forbidden", message: hooked.output.deny });
      }
    }
    if (input.agent !== undefined) {
      if (!input.project.startsWith("prj_")) {
        return err({
          code: "invalid_input",
          message:
            "Opening an agent profile as chat requires a project workspace.",
        });
      }
      if (deps.openAgentSession === undefined) {
        return err({
          code: "unavailable",
          message: "Agent profile sessions are not ready yet.",
        });
      }
      // plugin hook은 session을 만들기 앞에 묻는다(막혔을 때 빈 session이 남지 않는다). 그래서 id를 먼저 정해 session 열기에 넘긴다.
      const planned = deps.newSession?.();
      if (planned !== undefined) {
        hooked = await ask(planned);
        if (hooked?.output.deny !== undefined) {
          return err({ code: "forbidden", message: hooked.output.deny });
        }
      }
      // session 열기가 worktree를 검사한다(ready가 아니면 conflict). 터미널보다 먼저 열어도 거절된 worktree에 session이 남지 않는다.
      const created = await deps.openAgentSession({
        project: input.project,
        harness: input.harness,
        agent: input.agent,
        worktree_id: input.worktree_id ?? null,
        ...(planned === undefined ? {} : { session: planned }),
      });
      if (!created.ok) return created;
      member = created.value;
    }
    let resume:
      | {
          session: string;
          cli_session: string;
          harness_account: string | null;
          desk?: string;
        }
      | undefined;
    if (input.resume !== undefined) {
      const found = resumable({ ...input, resume: input.resume });
      if (!found.ok) return found;
      resume = found.value;
    }
    const command = guiCommand(
      entry.terminal.commands[0]!,
      deps.codingCommand?.(input.harness),
      resume?.cli_session ?? null,
      hooked?.output.args,
    );
    // 이어 여는 session과 agent 프로필의 새 session은 그 session이 고정한 계정이다. 요청에 계정을 지정했으면 그것을 쓰고, 그 밖은 지금의 active다.
    const opened = await deps.open({
      project: input.project,
      command,
      harness: input.harness,
      harness_account:
        member !== undefined
          ? member.harness_account
          : resume !== undefined
            ? resume.harness_account
            : explicitAccount !== undefined
              ? explicitAccount
              : deps.activeAccount(input.harness),
      worktree_id: input.worktree_id ?? null,
      ...(resume?.desk === undefined ? {} : { desk: resume.desk }),
      ...(hooked?.output.env === undefined ? {} : { env: hooked.output.env }),
    });
    if (!opened.ok) return opened;
    if (member !== undefined) {
      deps.bindTerminal?.(opened.value, member.session, input.project);
    }
    if (resume !== undefined) deps.held(opened.value, resume.session);
    return ok({ terminal: opened.value });
  }

  return {
    // GUI 탭 팀원에게 입력이 왔는데 묶인 탭이 없다. 그 project에 그 CLI session을 이어(없으면 새로) GUI로 연다. 그 CLI session이 이미
    // 터미널에 열려 있으면 둘째 process를 띄우지 않는다.
    async member(input: {
      project: string;
      harness: string;
      cli_session: string | null;
      worktree_id?: string | null;
      harness_account: string | null;
      desk?: string;
      // plugin hook(`session.opening`)이 더한 env와 인자.
      env?: Readonly<Record<string, string>>;
      args?: readonly string[];
    }): Promise<Result<string>> {
      const entry = deps.registry.entry(input.harness);
      if (entry?.gui == null) {
        return err({ code: "invalid_input", message: "not a GUI harness" });
      }
      if (!deps.guiOn()) {
        return err({
          code: "unavailable",
          message: "Chat view is not ready on this computer yet.",
        });
      }
      const cli = input.cli_session;
      if (cli !== null && !HARNESS_SESSION_ID.test(cli)) {
        return err({
          code: "invalid_input",
          message: "The saved CLI session id cannot be typed in a terminal.",
        });
      }
      if (
        cli !== null &&
        deps
          .listed()
          .some(
            (one) =>
              one.harness === input.harness && one.harness_session === cli,
          )
      ) {
        return err({
          code: "conflict",
          message: "This session is already open on the computer.",
        });
      }
      return await deps.open({
        project: input.project,
        command: guiCommand(
          entry.terminal.commands[0]!,
          deps.codingCommand?.(input.harness),
          cli,
          input.args,
        ),
        harness: input.harness,
        harness_account: input.harness_account,
        worktree_id: input.worktree_id ?? null,
        ...(input.desk === undefined ? {} : { desk: input.desk }),
        ...(input.env === undefined ? {} : { env: input.env }),
      });
    },
    // 같은 key는 한 번만 연다(보내는 중이거나 성공한 것의 답을 준다. 실패한 key는 잊어 다시 열 수 있다).
    open(input: OpenInput): Promise<Result<{ terminal: string }>> {
      const seen = opens.get(input.key);
      if (seen !== undefined) return seen;
      const sent = send(input);
      opens.set(input.key, sent);
      while (opens.size > OPEN_KEYS_MAX) {
        opens.delete(opens.keys().next().value!);
      }
      void sent.then((done) => {
        if (!done.ok && opens.get(input.key) === sent) opens.delete(input.key);
      });
      return sent;
    },
  };
}

export type CodingOpen = ReturnType<typeof createCodingOpen>;
