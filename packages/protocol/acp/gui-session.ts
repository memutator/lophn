// CLI session 하나를 ACP로 내고 그 화면의 입력을 받는 계약이다. 터미널 탭 하나가 handle 하나다.
// shell main tsc도 읽는 file이라 schema(zod)는 두지 않고 type만 import한다.

import type { Clock } from "../../base/clock.ts";
import type { LophnError } from "../../base/errors.ts";
import type { IdSource } from "../../base/id.ts";
import type { Result } from "../../base/result.ts";
import type {
  AcpCliSession,
  AcpRewindPreview,
  CliSessionAction,
  GuiHarness,
  HarnessLaunchConfig,
} from "../coding-agent/gui-harness.ts";
import type { AcpInput } from "./input.ts";
import type { MentionCandidate } from "./mentions.ts";
import type { AcpModelGroup, SideChatKind } from "./session.ts";
import type { AcpUpdate } from "./state.ts";

export {
  type AcpCliSession,
  type AcpRewindPreview,
  type CliSessionAction,
  GUI_HANDOFF,
  GUI_HARNESSES,
  type GuiHarness,
  type HarnessLaunchConfig,
  isGuiHarness,
} from "../coding-agent/gui-harness.ts";

/** harness CLI가 알려 준 model 목록과 CLI 기본값. `defaults.model`은 CLI가 기본 model을 모르면 null이다. */
export type HarnessCatalogResult = {
  models: AcpModelGroup[];
  defaults: { model: string | null; options: Record<string, string> };
};

export type CliProcess = {
  readonly pid: number | undefined;
  /** 실행 파일 부재와 찾은 뒤의 실행 실패를 구분한다. 시작에 성공하면 없다. */
  readonly startError?: Promise<LophnError>;
  write(text: string): void;
  /** stdin을 닫는다. stdin이 끝나기를 기다리는 CLI(`codex exec`)가 있다. */
  end(): void;
  kill(): void;
  /** stdout과 stderr는 따로 온다. 섞으면 줄 단위 JSON 출력이 stderr 글과 엉킨다. */
  onStdout(listener: (text: string) => void): void;
  onStderr(listener: (text: string) => void): void;
  /** 시작하지 못한 경우도 code null로 온다. */
  onExit(listener: (code: number | null) => void): void;
};
export type CliSpawn = (
  command: string,
  args: readonly string[],
  options?: { cwd?: string; env?: Record<string, string> },
) => CliProcess;

/** 창 하나의 handle. `id`는 lophn session id가 아니라 이 창 하나의 id다. */
export type AcpSessionHandle = {
  readonly id: string;
  /** 창으로 보낸다. 창이 아직 없거나 늦게 열려도 쌓아 두었다가 처음부터 보여 준다. */
  publish(update: AcpUpdate): void;
  /**
   * 과거 대화 리플레이처럼 한꺼번에 접을 update들을 개별 live 알림 없이 상태에 접고,
   * 붙어 있는 모든 listener에 단일 `snapshot`으로 알린다.
   */
  commit?(updates: readonly AcpUpdate[]): void;
  /** 창의 입력. */
  onInput(listener: (input: AcpInput) => void): void;
  /** 창이 닫히거나 `close()`가 불리면 한 번 불린다. */
  onClose(listener: () => void): void;
  /** 창을 닫는다. 두 번 불러도 같다. */
  close(): void;
};

/**
 * terminal 탭 하나의 PTY. harness-gui가 TUI와 GUI를 오갈 때 쓴다. `id`는 terminal_ref이고 `env`는 그 탭의 hook env와 탭 표지다.
 * `state()`의 `shell`은 PTY foreground에 harness가 없다(shell prompt)는 뜻이고, 나머지는 foreground harness의
 * terminal-agent tracker 상태다.
 */
export type AcpTerminal = {
  readonly id: string;
  readonly cwd: string;
  readonly harness: GuiHarness;
  readonly env: Readonly<Record<string, string>>;
  state(): "shell" | "idle" | "running" | "waiting" | "unknown";
  /** foreground harness 자신의 session id. 모르면 null. */
  sessionId(): string | null;
  /** PTY에 글을 친다(사람이 친 것과 같다). 줄을 보내려면 `\r`을 붙인다. */
  type(text: string): void;
  /** foreground process가 끝나면 불린다(shell prompt로 돌아왔다). 돌려받은 함수로 그만 듣는다. */
  onForegroundExit(listener: () => void): () => void;
  /**
   * 그림 bytes를 이 탭의 임시 폴더에 쓰고 절대 경로를 준다(사람이 붙인 그림과 같은 자리). 지난 대화의 그림을 다시 그릴 때
   * 메시지에 그 경로의 `file://` resource_link를 싣는다. PNG·JPEG·GIF·WebP가 아니거나 못 쓰면 null이다.
   */
  writeImage(image: { name: string; data: Uint8Array }): Promise<string | null>;
};

/** TUI launcher에 넘기는 값. env는 자식 CLI에만 얹고 cwd가 없으면 shell의 cwd를 쓴다. */
export type TuiLaunch = {
  command: string;
  args: readonly string[];
  env?: Record<string, string>;
  cwd?: string;
};
export type TuiCommand = TuiLaunch | { reason: string };

/** 실행은 core가 전환을 확정한 뒤 한다. Adapter는 TUI 실행 값만 돌려준다. */
export type AcpLaunchTerminal = AcpTerminal & {
  launch(command: TuiLaunch, sessionId: string | null): Promise<Result<void>>;
  managedTui(): { stop(): Promise<Result<void>> } | null;
};

/**
 * 사람이 GUI에서 고른 값 가운데 CLI가 그 session에 남기지 않는 것. 탭이 run을 넘어 들고 있다가 다음 `start`에 준다
 * (resume, TUI → GUI, `<harness> gui`를 다시 칠 때). 고르지 않은 칸은 없다.
 */
export type HarnessGuiCarry = {
  model?: string;
  effort?: string;
  mode?: string;
  /** `<harness> --gui ...`나 TUI argv에서 넘겨받은 CLI launch flag. */
  args?: readonly string[];
};

/** 도는 CLI 하나. restart는 `stop()`이 끝난 뒤 launcher를 부르고, shared는 `stop()` 없이 부른다. */
export type HarnessGuiRun = {
  /** process가 끝날 때까지 기다린다. */
  stop(): Promise<void>;
  /** 그 session을 TUI로 이을 명령. restart는 resume과 넘길 flag, shared는 같은 server에 붙는 client다.
   * 지금 열 수 없으면 reason을 낸다. stop 전후와 publish 중에 읽으므로 부수 효과 없이 값을 돌려준다. */
  tuiCommand(): TuiCommand;
  /** 그 CLI 자신의 session id. 모르면 null. */
  sessionId(): string | null;
  /** 다음 run이 이어 갈 값. 그 값을 CLI가 session에 남기는 harness(Codex, OpenCode, omp)는 두지 않는다. */
  carry?(): HarnessGuiCarry;
  /** restart 전 modal이 "멈출 것"을 말하게 한다. `tasks`는 ACP `tasks` 중 `state: running`인 수다. */
  running(): { turn: boolean; tasks: number };
  /** 그 CLI가 이 폴더에서 가진 지난 session, 최근 순. 없으면 `capabilities.resume`도 false다. */
  sessions?(): Promise<AcpCliSession[]>;
  sessionAction?(action: CliSessionAction): Promise<Result<null>>;
  /** 그 사람 메시지(ACP message id)로 rewind하면 되돌아갈 file. 없으면 `rewind_files`도 false다. */
  rewindPreview?(message: string): Promise<AcpRewindPreview>;
  /** 그 CLI가 가진 `@` 항목(agent, MCP resource, skill, app). 없으면 `capabilities.mention_items`도 false다. */
  mentionItems?(query: string, limit: number): Promise<MentionCandidate[]>;
};

// 탭 하나의 GUI·TUI 전환 흐름(탭의 `AcpTerminal` 위에서)과 터미널 없는 background 실행을 함께 맡는 단일 adapter 계약이다.
// 밖(plugin)이 채우는 계약이라 process를 건너는 메시지(`plugins/harness.ts`)로도 같은 모양이다. `handoff`가 탭 전환 길을 정한다.
// - restart (claude, omp, antigravity): CLI가 session을 한 번에 한 쪽만 쥔다.
//   GUI → TUI: `run.running()`이 turn이나 task를 말하면 modal → `await run.stop()`(process가 끝날 때까지)
//     → 최신 `run.tuiCommand()`로 launcher를 부른다.
//   TUI → GUI: launcher가 띄운 TUI는 launcher에 종료를 요청한다. 직접 띄운 TUI는 adapter.exitTui(terminal) 뒤 foreground 종료를 기다린다.
//     → `start({terminal, resume: terminal.sessionId()})`.
// - shared (codex, opencode): `start`가 탭 전용 server와 GUI를 띄우고 TUI는 그 server에 붙는 client다.
//   GUI → TUI: `terminal.state()`가 `shell`(PTY에 TUI client가 없다)일 때만 launcher를 부르고,
//     그 밖에는 화면만 바꾼다. `stop()`은 부르지 않는다.
//   TUI로 시작한 대화를 처음 GUI로 넘길 때는 restart와 같이 `exitTui` 뒤 `start({resume})`다.
export type HarnessGuiAdapter = {
  handoff: "restart" | "shared";
  /** catalog가 전역 설정을 따르는지(`global`), 작업 폴더마다 다른지(`workspace`). */
  catalogScope: "global" | "workspace";
  /** run이 `sessions`·`rewindPreview`·`mentionItems`를 줄 수 있는지. 없으면 셋 다 없다. run이 서기 전에 core가 알아야 해서 adapter가 말한다. */
  capabilities?: {
    sessions?: true;
    sessionActions?: true;
    rewindPreview?: true;
    mentionItems?: true;
  };
  /** 새 session을 만들지 않고 CLI가 알려 주는 model 목록과 기본값을 읽는다. */
  fetchCatalog(options: {
    cwd?: string;
    spawn: CliSpawn;
    signal: AbortSignal;
  }): Promise<Result<HarnessCatalogResult>>;
  /** CLI를 띄워 `session`에 ACP update를 내고 `session`의 입력을 CLI에 준다. 시작하지 못하면 오류다. */
  start(options: {
    /** 묶인 탭. null이면 터미널 없는 background 실행이다. */
    terminal: AcpTerminal | null;
    cwd: string;
    /** 그 CLI 자신의 session id. */
    resume?: string;
    /** 원본 harness session에서 갈라 시작할 때 그 원본 CLI session id. `resume`이 없을 때만 쓴다. */
    forkFrom?: string;
    /** 현재 대화에서 갈라 낸 임시 대화 또는 질문이다. */
    sideChat?: SideChatKind;
    /** `<harness> --gui ...`나 TUI argv에서 전달된 CLI launch flag(resume 제외). */
    args?: readonly string[];
    /** 앞 run이 `carry()`로 넘긴 값. */
    carry?: HarnessGuiCarry;
    /** agent 정의의 `harness_config`(args > carry > launch). */
    launch?: HarnessLaunchConfig;
    /** 이 실행이 lophn 팀원·agent다(`AcpTabRequest.member`). Claude는 `Bash(lophn *)`를 허락하고, Codex는 network를 연다. */
    member?: true;
    /**
     * core가 이 실행에 얹는 env(탭의 hook env 위에 요청 env를 덮은 것). `spawn`은 이것을 얹지 않는다: harness 쪽(`serveHarness`)이
     * CLI를 띄울 때 자기 env 위에 얹으므로 adapter가 읽지 않아도 된다.
     */
    env?: Readonly<Record<string, string>>;
    session: AcpSessionHandle;
    spawn: CliSpawn;
    clock: Clock;
    ids: IdSource;
  }): Promise<Result<HarnessGuiRun>>;
  /** 그 탭 PTY의 TUI를 깔끔하게 끝내고 foreground가 끝날 때 resolve한다. */
  exitTui(terminal: AcpTerminal): Promise<Result<void>>;
};

/**
 * `onTab`의 `gui`가 받는 것. 터미널 탭 GUI(`terminal` 있음) 또는 터미널 없는 background 실행(`terminal: null`)을 연다.
 * `terminal`이 null이면 `key`와 `cwd`를 넘긴다. `resume`은 그 CLI 자신의 session id, `forkFrom`은 새 session이 갈라 나올 원본 CLI session id,
 * `args`는 함께 넘긴 CLI flag다.
 */
export type AcpTabRequest = {
  terminal: AcpLaunchTerminal | null;
  /** run과 carry를 구분하는 열쇠. 탭이면 `terminal.id`를 쓰고, background면 호출한 쪽이 준다(`bg:<session>`). */
  key?: string;
  /** CLI를 띄울 작업 폴더. 탭이면 `terminal.cwd`를 쓰고, background면 호출한 쪽이 준다. */
  cwd?: string;
  /** CLI process에 얹을 추가 env(`terminal.env` 위에 덮는다). background 실행은 turn 자격 file 경로와 session id를 넣는다. */
  env?: Readonly<Record<string, string>>;
  harness: GuiHarness;
  resume?: string;
  /** 원본 harness session에서 갈라 시작할 때 그 원본 CLI session id. `resume`이 없을 때만 쓴다. */
  forkFrom?: string;
  sideChat?: SideChatKind;
  carry?: HarnessGuiCarry;
  /** agent 정의의 `harness_config`. adapter가 model과 option 축을 CLI 시작에 싣는다. 없으면 CLI 기본이다. */
  launch?: HarnessLaunchConfig;
  /** `<harness> --gui ...`나 TUI argv에서 전달된 CLI flag(resume 제외). */
  args?: readonly string[];
  /** 이 실행이 lophn 팀원·agent다. adapter는 CLI가 `lophn`을 부를 길을 연다. */
  member?: true;
};

/** handle을 여는 값. `terminal`이 있으면 그 탭에 GUI가 붙고, null이면 터미널 없는 background 실행이다. */
export type AcpOpenTab = {
  terminal: AcpTerminal | null;
  /** background handle을 구분하는 열쇠(`terminal`이 null일 때). */
  key?: string;
  harness: GuiHarness;
  title: string;
  sideChat?: SideChatKind;
  /** adapter의 `handoff`. 탭의 modal과 toggle이 어느 길인지 안다. */
  handoff: "restart" | "shared";
};

/** 탭의 GUI·TUI 전환을 받는 쪽. 켜진 harness-gui가 `onTab`으로 건다. */
export type AcpTabHandlers = {
  gui(request: AcpTabRequest): void | Promise<void>;
  tui(terminalId: string): void | Promise<void>;
  sideChatCarry?(terminalId: string): HarnessGuiCarry | undefined;
  /** 그 탭의 run이 도는 일(restart 전 modal이 "멈출 것"으로 보인다). run이 없으면 null. */
  running(terminalId: string): { turn: boolean; tasks: number } | null;
  /** 그 CLI가 이 폴더에서 가진 지난 session, 최근 순. run이 없거나 못 주면 빈 배열. */
  sessions(terminalId: string): Promise<AcpCliSession[]>;
  sessionAction?(
    terminalId: string,
    action: CliSessionAction,
  ): Promise<Result<null>>;
  /** 그 사람 메시지로 rewind하면 되돌아갈 file. run이 없거나 못 주면 null. */
  rewindPreview(
    terminalId: string,
    message: string,
  ): Promise<AcpRewindPreview | null>;
  /** 그 탭의 run이 가진 CLI `@` 항목. run이 없거나 못 주면 빈 배열. */
  mentionItems?(
    terminalId: string,
    query: string,
    limit: number,
  ): Promise<MentionCandidate[]>;
};

export type ExtensionAcp = {
  open(options: AcpOpenTab): AcpSessionHandle & {
    /** adapter 시작 결과와 첫 대화가 준비됐다. 붙어 있는 화면이 snapshot을 다시 읽는다. */
    finishOpening(): void;
  };
  /**
   * terminal 탭의 GUI·TUI 전환을 받을 함수. `gui`는 탭을 GUI로 바꾸라는 요청이고 `tui`는 GUI에서 TUI로 돌아가라는
   * 요청(terminal id)이다. 켜진 extension 하나가 `activate`에서 걸고 돌려받은 함수로 `deactivate`에서 푼다.
   */
  onTab(handlers: AcpTabHandlers): () => void;
};
