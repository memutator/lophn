// Claude Code adapter. Agent SDK `query()`(streaming input)로 사람의 `claude`를 띄우고, SDK 메시지를 ACP 갱신으로,
// 창의 ACP 입력을 SDK 호출로 옮긴다. 권한은 사람의 설정(`settingSources`)을 따르고 처음 띄울 때 mode는 넘기지 않는다.
// 사람 메시지마다 uuid를 붙여 CLI의 `command_lifecycle`(queued·started·completed·cancelled)과 짝짓는다: 줄(queue)은
// CLI가 쥐고 adapter는 어느 메시지가 줄에 있는지만 안다. rewind·fork로 query를 다시 열 때는 `carry`(model, effort, mode,
// 이 session 동안의 허락, fast·thinking)를 옵션으로 다시 넣는다. subagent의 대화는 `parent_tool_use_id`로 줄기(Lane)를 나눠
// `child_update`로 내고, `/clear`는 CLI에 보내지 않고 같은 탭에서 resume 없는 새 query를 연다. `!` 명령은 model에 보내지 않고 adapter가 돌린 뒤
// 결과를 `shouldQuery: false` 사람 메시지로 transcript에만 붙인다(model은 다음 turn에 본다).

import { EventEmitter } from "node:events";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, win32 } from "node:path";
import { PassThrough, Writable } from "node:stream";
import {
  type AgentInfo,
  type CanUseTool,
  forkSession,
  getSessionInfo,
  getSessionMessages,
  getSubagentMessages,
  importSessionToStore,
  listSessions,
  type ModelInfo,
  type Options,
  type PermissionResult,
  type PermissionUpdate,
  type Query,
  query,
  renameSession,
  type SDKControlGetUsageResponse,
  type SDKUserMessage,
  type SessionStoreEntry,
  type SlashCommand,
  type SpawnedProcess,
  type SpawnOptions,
  // biome-ignore lint/correctness/noUndeclaredDependencies: Agent SDK는 extension bundle에만 들어간다. core package.json에 두지 않는다(설치본 platform/이 OS별 claude 사본을 받게 된다).
} from "@anthropic-ai/claude-agent-sdk";
import type { IdSource } from "../../base/id.ts";
import { err, ok, type Result } from "../../base/result.ts";
import { redactCredentials } from "../../base/telemetry/log.ts";
import type { AcpInput } from "../../protocol/acp/input.ts";
import {
  ACP_TOOL_BODY_LIMIT,
  type AcpApprovalItem,
  type AcpEntry,
  type AcpNoticeItem,
  type AcpToolBody,
  type AcpToolItem,
} from "../../protocol/acp/items.ts";
import type {
  AcpCliSession,
  AcpRewindPreview,
  CliProcess,
  HarnessCatalogResult,
  HarnessLaunchConfig,
  MentionCandidate,
} from "../../protocol/acp/mod.ts";
import { EMPTY_ACP_STATE, reduceAcp } from "../../protocol/acp/reduce.ts";
import type {
  AcpCapabilities,
  AcpCommand,
  AcpModelGroup,
  AcpSessionMeta,
  AcpUsage,
  AcpUsageLimit,
} from "../../protocol/acp/session.ts";
import type {
  AcpChildUpdate,
  AcpState,
  AcpTask,
  AcpUpdate,
} from "../../protocol/acp/state.ts";
import { promptTitleLine } from "../../protocol/coding-agent/prompt-title.ts";
import { TERMINAL_HOOK_ENV } from "../../protocol/coding-agent/terminal-hook.ts";
import {
  type ContentBlock,
  IMAGE_NOTE,
  type Mention,
} from "../../protocol/lophn-agent/content-block.ts";
import { PERSON_SHELL_ENV } from "../../protocol/lophn-agent/person-shell.ts";
import { SESSION_AUTO_TITLE_MAX } from "../../protocol/lophn-agent/sessions.ts";
import { type TurnEndError, harnessTurnError } from "./turn-error.ts";
import {
  createSurfaceBook,
  readAction,
  takeAction,
  takeBlocks,
  takePosted,
  textBlocks,
  type UiActionRef,
} from "./a2ui-blocks.ts";
import type { HarnessGuiAdapter } from "./adapter.ts";
import { exitTuiWithCtrlC } from "./direct-tui.ts";
import { replayImages } from "./images.ts";
import {
  cliText,
  type FoundMention,
  filterMentionCandidates,
  isMentionBoundary,
  type MentionForm,
  recoverMentions,
} from "./mentions.ts";
import { swapQueued } from "./queue.ts";
import {
  classifyReceived,
  isTaskNotification,
  type ReceivedText,
  type TranscriptOrigin,
} from "./received.ts";

export type { HarnessCatalogResult, HarnessLaunchConfig };

/** adapter가 밖에 기대는 것. test가 가짜로 바꾼다. */
export type ClaudeSdk = {
  query: typeof query;
  getSessionMessages: typeof getSessionMessages;
  getSubagentMessages: typeof getSubagentMessages;
  getSessionInfo: typeof getSessionInfo;
  importSessionToStore: typeof importSessionToStore;
  forkSession: typeof forkSession;
  listSessions: typeof listSessions;
  renameSession: typeof renameSession;
  readFile: (path: string) => Promise<Uint8Array>;
  /** 사람의 Claude 설정 폴더(`~/.claude`). 처음 mode를 설정 file에서 읽는다(읽기만). */
  userDir: string;
  /** `!` shell 선택용 OS·env·파일 확인. 생략하면 현재 process 것을 쓴다. */
  platform?: NodeJS.Platform;
  env?: Readonly<Record<string, string | undefined>>;
  exists?: (path: string) => boolean;
};

export type ClaudeAdapter = HarnessGuiAdapter & {
  catalogScope: "global";
};

// SDK 메시지에서 읽는 칸만 적은 모양이다. SDK의 type은 Beta API type을 끌고 와 좁히기가 무겁다.
type Block = {
  type: string;
  text?: string;
  thinking?: string;
  id?: string;
  name?: string;
  input?: Record<string, unknown>;
  tool_use_id?: string;
  is_error?: boolean;
  content?: string | Block[];
};
type SdkUsage = {
  input_tokens?: number;
  output_tokens?: number;
  cache_read_input_tokens?: number;
  cache_creation_input_tokens?: number;
};
// transcript의 cost-state 줄이 model마다 두는 합계.
type ModelTokens = {
  inputTokens?: number;
  outputTokens?: number;
  cacheReadInputTokens?: number;
  cacheCreationInputTokens?: number;
};
type SdkMessage = {
  type: string;
  subtype?: string;
  uuid?: string;
  session_id?: string;
  parent_tool_use_id?: string | null;
  event?: {
    type: string;
    delta?: { type: string; text?: string; thinking?: string };
  };
  message?: { content?: string | Block[] };
  // user: tool의 구조화된 결과(tool별 Output). Agent는 `status: "async_launched"`로 바로 돌려준다.
  tool_use_result?: unknown;
  isReplay?: boolean;
  origin?: TranscriptOrigin;
  local_command_run?: { command: string };
  // active_goal
  value?: {
    condition: string;
    iterations: number;
    last_reason?: string;
  } | null;
  // result
  is_error?: boolean;
  terminal_reason?: string;
  result?: string;
  errors?: string[];
  user_message_uuid?: string;
  total_cost_usd?: number;
  usage?: SdkUsage;
  // command_lifecycle
  command_uuid?: string;
  state?: string;
  // system
  title?: string;
  model?: string;
  permissionMode?: string;
  terminal_slash_commands?: string[];
  skills?: string[];
  plugins?: { name: string }[];
  fast_mode_state?: string;
  status?: string | null;
  compact_result?: string;
  compact_error?: string;
  compact_metadata?: { pre_tokens: number; post_tokens?: number };
  content?: string;
  commands?: SlashCommand[];
  tasks?: { task_id: string; task_type?: string; description?: string }[];
  task_id?: string;
  prompt?: string;
  task_type?: string;
  effort?: string | null;
  parent_task_id?: string;
  tool_use_id?: string;
  last_tool_name?: string;
  patch?: { status?: string };
  level?: string;
  text?: string;
  outcome?: string;
  hook_name?: string;
  stderr?: string;
  output?: string;
  original_model?: string;
  fallback_model?: string;
  description?: string;
  summary?: string;
  attempt?: number;
  max_retries?: number;
  tool_name?: string;
  rate_limit_info?: {
    status: string;
    rateLimitType?: string;
    utilization?: number;
    resetsAt?: number;
    // 타입에는 없지만 CLI가 창마다 실어 보낸다(녹화).
    unifiedWindows?: Record<
      string,
      { utilization?: number; resetsAt?: number; status?: string }
    >;
  };
};
type Question = {
  question: string;
  header: string;
  options: { label: string; description: string }[];
  multiSelect: boolean;
};
type Cancelable = Query & {
  cancelAsyncMessage(uuid: string): Promise<boolean>;
  usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET?: (opts?: {
    skipBehaviors?: boolean;
  }) => Promise<SDKControlGetUsageResponse>;
};

// CLI가 control 요청에 답하지 않으면 입력 줄이 멈춘다. 기한을 넘기면 실패로 알린다.
const REQUEST_WAIT_MS = 30_000;
const INTERRUPTED = /^\s*\[Request interrupted by user[^\]]*\]\s*$/;
// stop()의 interrupt는 정중하게 3초만 기다리고 바로 close한다(nodeSpawn의 SIGKILL 유예 3초, tui() 기한 8초 안).
const STOP_POLITE_MS = 3_000;
function bounded<T>(
  work: Promise<T>,
  what: string,
  ms = REQUEST_WAIT_MS,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () =>
        reject(
          new Error(`claude did not answer ${what} in ${ms / 1000} seconds.`),
        ),
      ms,
    );
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (cause) => {
        clearTimeout(timer);
        reject(cause);
      },
    );
  });
}

const DENIED = "The user denied this tool use.";
const EDIT_TOOLS = ["Write", "Edit", "MultiEdit", "NotebookEdit"];
const TODO_TOOL = "TodoWrite";
// CLI의 todo tool(TUI와 같다). 목록은 이 tool들의 결과를 이어 붙여 만든다.
const TASK_TOOLS = ["TaskCreate", "TaskUpdate"];
const AGENT_TOOLS = ["Agent", "Task"];
const STEER_DETACH_AGE_MS = 3000;
const STEER_DETACH_RETRY_MS = 1000;
const STEER_DETACH_WINDOW_MS = 15000;
// 화면 동작이 대신하는 CLI 줄과, 화면에 내지 않는 CLI 줄(TUI 전용·원격·폐기).
const SCREEN_COMMANDS = new Set([
  "model",
  "effort",
  "fast",
  "rename",
  "context",
  "usage",
  "cost",
  "stats",
  "clear",
  "resume",
]);
const HIDDEN_COMMANDS = new Set([
  "__remote-workflow",
  "workflow-launch-exec",
  "heapdump",
  "design-consent",
  "design-revoke",
  "agents",
  "ultrareview",
  "login",
  // SDK로 뜬 CLI에서는 열 panel이 없어 거절 글만 온다. 폰에서 이어 보기는 lophn 자신의 길이 있다.
  "remote-control",
  "rc",
]);
const LIMIT_LABELS: Record<string, string> = {
  five_hour: "5h",
  seven_day: "7d",
  seven_day_opus: "7d Opus",
  seven_day_sonnet: "7d Sonnet",
  seven_day_oauth_apps: "7d OAuth",
  seven_day_overage_included: "7d",
  overage: "Extra usage",
};
function clampPercent(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(0, Math.min(100, Math.round(value * 10) / 10))
    : null;
}
function isoAt(value: string | null | undefined): string | null {
  if (typeof value !== "string" || value === "") return null;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
}
function formatMinorCurrency(
  minor: number,
  currency: string | null | undefined,
): string {
  const code =
    currency && currency.length === 3 ? currency.toUpperCase() : "USD";
  const value = minor / 100;
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: code,
    }).format(value);
  } catch {
    return `${value.toFixed(2)} ${code}`;
  }
}
// 이 사용률(0-1)부터 allowed_warning을 알린다(CLI TUI와 같다).
const WARN_FROM = 0.7;
// biome-ignore lint/suspicious/noControlCharactersInRegex: 터미널 색 escape를 지운다.
const ANSI = /\u001b\[[0-9;]*m/g;
// warning 글에 넣는 창 이름.
const LIMIT_NAMES: Record<string, string> = {
  five_hour: "5-hour",
  seven_day: "weekly",
  seven_day_opus: "weekly Opus",
  seven_day_sonnet: "weekly Sonnet",
  seven_day_overage_included: "weekly",
  overage: "extra usage",
};
const CATEGORIES: Record<string, AcpToolItem["category"]> = {
  Read: "read",
  Glob: "list",
  LS: "list",
  Grep: "search",
  Bash: "command",
  WebFetch: "web",
  WebSearch: "web",
};
const MODES = [
  ["default", "Ask before edits"],
  ["acceptEdits", "Accept edits"],
  ["plan", "Plan"],
  ["auto", "Auto"],
] as const;
// plan 승인 뒤에 이어 갈 mode. plan 자신은 뺀다.
const PLAN_MODES = MODES.filter(([id]) => id !== "plan");
// bypassPermissions는 어떤 길로도 쓰지 않는다. 그 밖의 mode(dontAsk 등)는 다시 열 때 넘기지 않는다.
const PASSABLE_MODES: ReadonlySet<string> = new Set(MODES.map(([id]) => id));
// 사람이 TUI에서 쓰는 것과 같은 capability다. `sessions`는 lophn session 목록이라 harness는 꺼 둔다.
// fast·thinking은 toggle이 아니라 model 축이라 `toggles`도 끈다.
const CAPABILITIES: AcpCapabilities = {
  model: true,
  effort: true,
  mode: true,
  commands: true,
  rewind: true,
  rewind_files: true,
  fork: true,
  compact: true,
  rename: true,
  usage: true,
  steer: true,
  background: true,
  queue_edit: true,
  images: true,
  retry: true,
  sessions: false,
  stop_child: true,
  steer_child: false,
  tasks: true,
  toggles: false,
  goal: true,
  roles: false,
  shell: true,
  resume: true,
  mention_items: true,
};

const oneLine = (text: string, max: number) => {
  const line = text.replace(/\s*\n\s*/g, " ").trim();
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
};
const lines = (text: unknown) =>
  typeof text === "string" && text !== "" ? text.split("\n").length : 0;
const str = (value: unknown) => (typeof value === "string" ? value : "");
// 한 쪽 본문은 상한까지만 싣는다.
function toolBody(input: string | null, output: string | null): AcpToolBody {
  const cut = (text: string | null) =>
    text === null ? null : text.slice(0, ACP_TOOL_BODY_LIMIT);
  return {
    input: cut(input),
    output: cut(output),
    truncated:
      (input?.length ?? 0) > ACP_TOOL_BODY_LIMIT ||
      (output?.length ?? 0) > ACP_TOOL_BODY_LIMIT,
  };
}

// ids의 ULID(128bit 남짓)를 UUID v4 꼴로 바꾼다. CLI가 session id와 메시지 uuid를 UUID로만 받는다.
function uuidOf(ids: IdSource): string {
  const ulid = ids.newId("uid").slice(4);
  const alphabet = "0123456789abcdefghjkmnpqrstvwxyz";
  let value = 0n;
  for (const char of ulid)
    value = (value << 5n) + BigInt(alphabet.indexOf(char));
  const hex = (value & ((1n << 128n) - 1n)).toString(16).padStart(32, "0");
  const variant = "89ab"[Number.parseInt(hex[16] ?? "0", 16) & 3];
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function sniffImage(bytes: Uint8Array): string | null {
  const at = (...head: number[]) => head.every((b, i) => bytes[i] === b);
  if (at(0x89, 0x50, 0x4e, 0x47)) return "image/png";
  if (at(0xff, 0xd8, 0xff)) return "image/jpeg";
  if (at(0x47, 0x49, 0x46, 0x38)) return "image/gif";
  if (at(0x52, 0x49, 0x46, 0x46) && bytes[8] === 0x57) return "image/webp";
  return null;
}

const CLAUDE_MENTION_FORM: MentionForm = {
  spaceBefore: true,
  wrap(mention) {
    const isFolder = mention.kind === "folder" || mention.name.endsWith("/");
    // 녹화가 확인한 공백 없는 폴더 꼴(`@src/`)은 따옴표 없이, 그 밖은 `@"…"`로 보낸다.
    if (isFolder && !/[\s"]/.test(mention.name)) {
      return { open: "@", close: "" };
    }
    return { open: '@"', close: '"' };
  },
  wrapCli(mention) {
    if (mention.kind === "agent") return { open: "@agent-", close: "" };
    return null;
  },
};

const CLAUDE_MENTION_REGEX = /@(?:"([^"\n]+)"|([^\s@"'<>]+))/g;
const CLAUDE_TRAILING_PUNCT = /[)\]}>.,;:!?"'`]+$/;

// 다시 연 대화의 사람 글에서 Claude가 펼친 `@"…"`, `@<폴더>/`, 그리고 알려진 `@agent-<이름>`을 범위로 되찾는다.
export function recoverClaudeMentions(
  text: string,
  cwd: string,
  knownAgents?: ReadonlySet<string>,
): { text: string; mentions?: Mention[] } {
  const found: FoundMention[] = [];
  for (const match of text.matchAll(CLAUDE_MENTION_REGEX)) {
    const start = match.index ?? 0;
    if (!isMentionBoundary(text, start)) continue;
    const quoted = match[1];
    if (quoted !== undefined) {
      if (quoted === "") continue;
      found.push({ start, end: start + match[0].length, name: quoted });
      continue;
    }
    const bare = match[2];
    if (bare === undefined) continue;
    const trimmed = bare.replace(CLAUDE_TRAILING_PUNCT, "");
    if (trimmed.length > 1 && trimmed.endsWith("/")) {
      found.push({ start, end: start + 1 + trimmed.length, name: trimmed });
      continue;
    }
    if (knownAgents !== undefined && trimmed.startsWith("agent-")) {
      const agentName = trimmed.slice("agent-".length);
      if (agentName !== "" && knownAgents.has(agentName)) {
        found.push({
          start,
          end: start + 1 + trimmed.length,
          name: agentName,
          source: "cli",
          id: `agent:${agentName}`,
          kind: "agent",
        });
      }
    }
  }
  return recoverMentions(text, found, cwd);
}

// 사람 메시지를 SDK content로. 이미지는 탭의 임시 file 링크라 bytes를 읽어 base64로 넣는다(MIME은 bytes로 본다).
export async function contentOf(
  sdk: Pick<ClaudeSdk, "readFile">,
  blocks: readonly ContentBlock[],
): Promise<string | unknown[]> {
  const images: unknown[] = [];
  const imageLinks = new Set<ContentBlock>();
  for (const block of blocks) {
    if (block.type !== "resource_link") continue;
    const bytes = block.uri.startsWith("file://")
      ? await sdk.readFile(block.uri.slice("file://".length)).catch(() => null)
      : null;
    const type = bytes === null ? null : sniffImage(bytes);
    if (bytes !== null && type !== null) {
      imageLinks.add(block);
      images.push({
        type: "image",
        source: {
          type: "base64",
          media_type: type,
          data: Buffer.from(bytes).toString("base64"),
        },
      });
    }
  }
  const { text } = cliText(blocks, CLAUDE_MENTION_FORM, {
    linkText: (block) => (imageLinks.has(block) ? null : block.uri),
  });
  return images.length === 0 ? text : [...images, { type: "text", text }];
}

// SDK는 `options.env`가 비어 있으면 host `process.env` 전체를 복사하고 `process.env.CLAUDE_AGENT_SDK_VERSION`도
// 직접 덮어쓴다. `options.env: {}`로 넘겨 SDK가 채운 값만 받되, 혹시 host env가 섞여 와도 SDK 표지
// (`CLAUDE_AGENT_SDK_*`, `CLAUDE_CODE_SDK_*`, `CLAUDE_CODE_ENABLE_SDK_*`)는 `process.env`와 같더라도 잃지 않는다.
// `CLAUDE_AGENT_SDK_VERSION`이 빠지면 Claude CLI 2.1.328+가 `sdk-cli`의 AI 자동 제목 생성을 꺼 버린다.
const SDK_ENV_PREFIX =
  /^(?:CLAUDE_AGENT_SDK_|CLAUDE_CODE_SDK_|CLAUDE_CODE_ENABLE_SDK_)/;
function childEnv(spawnOptions: SpawnOptions): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(spawnOptions.env)) {
    if (
      value !== undefined &&
      (process.env[key] !== value || SDK_ENV_PREFIX.test(key))
    ) {
      env[key] = value;
    }
  }
  // CLI는 SDK mode에서 todo tool(TaskCreate 등)을 이 flag가 있어야 내놓는다. TUI와 같은 tool을 쓴다.
  env.CLAUDE_CODE_ENABLE_TODO_TOOLS = "1";
  return env;
}

// `text` 끝부분 중 `mark`의 접두사와 겹치는 가장 긴 길이. 잘려 들어온 표식을 흘려보내지 않게 잡아 둔다.
function holdBack(text: string, mark: string): number {
  const max = Math.min(text.length, mark.length - 1);
  for (let len = max; len > 0; len--) {
    if (text.endsWith(mark.slice(0, len))) return len;
  }
  return 0;
}

function envIgnoreCase(
  env: Readonly<Record<string, string | undefined>>,
  key: string,
): string | undefined {
  const exact = env[key];
  if (exact !== undefined && exact !== "") return exact;
  const lower = key.toLowerCase();
  for (const [k, v] of Object.entries(env)) {
    if (k.toLowerCase() === lower && v !== undefined && v !== "") return v;
  }
  return undefined;
}

// `!` 명령을 돌릴 shell. POSIX는 `/bin/sh`, Windows는 Git Bash(없으면 PowerShell)를 쓴다.
function resolveShell(
  platform: NodeJS.Platform,
  env: Readonly<Record<string, string | undefined>>,
  exists: (path: string) => boolean,
  command: string,
  cwdMark: string,
): { command: string; args: string[] } {
  if (platform !== "win32") {
    return {
      command: "/bin/sh",
      args: [
        "-c",
        `${command}\n__lophn_rc=$?; printf '${cwdMark}%s\\n' "$PWD"; exit $__lophn_rc`,
      ],
    };
  }
  const named =
    envIgnoreCase(env, "CLAUDE_CODE_GIT_BASH_PATH") ??
    envIgnoreCase(env, "LOPHN_GIT_BASH");
  const roots = [
    envIgnoreCase(env, "ProgramFiles"),
    envIgnoreCase(env, "ProgramFiles(x86)"),
    envIgnoreCase(env, "LOCALAPPDATA"),
  ];
  const suffix = ["Git", "bin", "bash.exe"];
  const bash =
    named ??
    [
      roots[0] && win32.join(roots[0], ...suffix),
      roots[1] && win32.join(roots[1], ...suffix),
      roots[2] && win32.join(roots[2], "Programs", ...suffix),
    ].find((path) => Boolean(path) && exists(path as string));
  if (bash) {
    return {
      command: bash,
      args: [
        "-c",
        `${command}\n__lophn_rc=$?; printf '${cwdMark}%s\\n' "$(pwd -W 2>/dev/null || pwd)"; exit $__lophn_rc`,
      ],
    };
  }
  const psMark = cwdMark.replaceAll("\n", "`n");
  return {
    command: "powershell.exe",
    args: [
      "-NoLogo",
      "-NoProfile",
      "-Command",
      `$LASTEXITCODE = $null; ${command}; $__lophn_ok = $?; $__lophn_rc = if ($null -ne $LASTEXITCODE) { $LASTEXITCODE } elseif ($__lophn_ok) { 0 } else { 1 }; [Console]::Out.Write("${psMark}" + (Get-Location).Path + "\`n"); exit $__lophn_rc`,
    ],
  };
}

// `CliProcess`를 SDK의 `SpawnedProcess`로 맞춘다.
function spawned(proc: CliProcess): SpawnedProcess {
  const events = new EventEmitter();
  const stdout = new PassThrough();
  const stdin = new Writable({
    write(chunk: Buffer, _encoding, done) {
      proc.write(chunk.toString());
      done();
    },
    final(done) {
      proc.end();
      done();
    },
  });
  let killed = false;
  let exitCode: number | null = null;
  proc.onStdout((text) => stdout.write(text));
  proc.onExit((code) => {
    exitCode = code;
    stdout.end();
    events.emit("exit", code, null);
  });
  return {
    stdin,
    stdout,
    get killed() {
      return killed;
    },
    get exitCode() {
      return exitCode;
    },
    kill() {
      killed = true;
      proc.kill();
      return true;
    },
    on: events.on.bind(events) as unknown as SpawnedProcess["on"],
    once: events.once.bind(events) as unknown as SpawnedProcess["once"],
    off: events.off.bind(events) as unknown as SpawnedProcess["off"],
  };
}

const relative = (cwd: string, path: string) =>
  path.startsWith(`${cwd}/`) ? path.slice(cwd.length + 1) : path;

// AI 제목이 아직 없는 동안에도 긴 raw prompt가 그대로 탭을 채우지 않게 봉투를 벗긴 첫 줄을 60자로 자른다
// (SDK의 `firstPrompt`는 최대 200자로 잘려 닫는 tag가 없을 수 있다).
const GRAPHEMES = new Intl.Segmenter(undefined, { granularity: "grapheme" });
function capAutoTitle(text: string): string {
  let out = "";
  let count = 0;
  for (const { segment } of GRAPHEMES.segment(text)) {
    if (count === SESSION_AUTO_TITLE_MAX) return `${out.trimEnd()}…`;
    out += segment;
    count += 1;
  }
  return out;
}
function cleanCustomTitle(text: string | undefined): string | null {
  if (text === undefined) return null;
  const trimmed = text.trim();
  return trimmed === "" ? null : trimmed;
}
function titleLine(text: string | undefined): string | null {
  const line = text === undefined ? null : promptTitleLine(text);
  return line === null ? null : capAutoTitle(line);
}
function sessionTitleOf(info: {
  customTitle?: string;
  firstPrompt?: string;
  summary: string;
}): string | null {
  return (
    cleanCustomTitle(info.customTitle) ??
    titleLine(info.firstPrompt) ??
    titleLine(info.summary)
  );
}

function summaryOf(cwd: string, input: Record<string, unknown>): string {
  for (const key of [
    "file_path",
    "command",
    "pattern",
    "url",
    "query",
    "description",
  ]) {
    const value = str(input[key]);
    if (value !== "")
      return oneLine(key === "file_path" ? relative(cwd, value) : value, 120);
  }
  return "";
}

// 문서를 바꾸는 tool의 경로와 줄 수. 승인 카드와 tool 줄이 같은 셈을 쓴다.
function editOf(
  name: string,
  input: Record<string, unknown>,
): { path: string; added: number; removed: number } | null {
  const path = str(input.file_path) || str(input.notebook_path);
  if (!EDIT_TOOLS.includes(name) || path === "") return null;
  if (name === "Edit")
    return {
      path,
      added: lines(input.new_string),
      removed: lines(input.old_string),
    };
  if (name === "MultiEdit") {
    const edits = Array.isArray(input.edits)
      ? (input.edits as Record<string, unknown>[])
      : [];
    return {
      path,
      added: edits.reduce((sum, one) => sum + lines(one.new_string), 0),
      removed: edits.reduce((sum, one) => sum + lines(one.old_string), 0),
    };
  }
  return {
    path,
    added: lines(name === "NotebookEdit" ? input.new_source : input.content),
    removed: 0,
  };
}

type SubagentDetail = Extract<
  NonNullable<AcpToolItem["detail"]>,
  { kind: "subagent" }
>;

function detailOf(
  cwd: string,
  name: string,
  input: Record<string, unknown>,
  child: string | null,
): AcpToolItem["detail"] {
  if (name === "AskUserQuestion") {
    return { kind: "question", group: null, outcome: null, lines: [] };
  }
  if (AGENT_TOOLS.includes(name)) {
    return {
      kind: "subagent",
      agent: str(input.subagent_type) || "general-purpose",
      description: str(input.description),
      child,
      state: "running",
      model: str(input.model) || null,
      last: null,
    };
  }
  const edit = editOf(name, input);
  if (edit === null) return { kind: "generic" };
  return {
    kind: "edit",
    document: edit.path,
    path: relative(cwd, edit.path),
    added: edit.added,
    removed: edit.removed,
  };
}

// "이 session 동안" 허락은 사람의 설정 file에 남기지 않는다(Bash 제안은 `localSettings`로 온다).
const sessionOnly = (suggestions: PermissionUpdate[]) =>
  suggestions.map(
    (one): PermissionUpdate => ({
      ...one,
      destination: "session",
    }),
  );

const ruleText = (rule: { toolName: string; ruleContent?: string }) =>
  rule.ruleContent === undefined
    ? rule.toolName
    : `${rule.toolName}(${rule.ruleContent})`;

// 카드가 허락에서 무엇을 여는지 보이는 글이다.
function patternsOf(suggestions: PermissionUpdate[]): string[] {
  return suggestions
    .flatMap((one) =>
      one.type === "addRules"
        ? one.rules.map(ruleText)
        : one.type === "setMode"
          ? [`mode ${one.mode}`]
          : one.type === "addDirectories"
            ? one.directories.map((dir) => `dir ${dir}`)
            : [],
    )
    .map((pattern) => oneLine(pattern, 500))
    .filter((pattern) => pattern !== "");
}

function subjectOf(
  cwd: string,
  name: string,
  input: Record<string, unknown>,
  description: string | undefined,
): AcpApprovalItem["subject"] {
  const command = str(input.command);
  if (name === "Bash" && command !== "") return { kind: "shell", command };
  if (name === "ExitPlanMode") {
    return {
      kind: "plan",
      plan: str(input.plan),
      modes: PLAN_MODES.map(([id, label]) => ({ id, label })),
    };
  }
  const edit = editOf(name, input);
  if (edit !== null) {
    return {
      kind: "file_change",
      changes: [
        {
          path: relative(cwd, edit.path) || edit.path,
          change: name === "Write" ? "create" : "update",
          added: edit.added,
          removed: edit.removed,
        },
      ],
    };
  }
  const category = CATEGORIES[name];
  return {
    kind: "mcp_tool",
    server: "claude",
    tool:
      description === undefined
        ? name
        : `${name}: ${oneLine(description, 200)}`,
    effect:
      category === "read" || category === "list" || category === "search"
        ? "read"
        : "external",
  };
}

// SDK type에는 없지만 CLI가 model마다 싣는다(녹화 fast). Opus·Sonnet·Haiku 5.5는 thinking을 끌 수 없다.
const canThinkOff = (one: ModelInfo) =>
  (one as ModelInfo & { supportsThinkingOff?: boolean }).supportsThinkingOff ===
  true;

function modelGroups(models: ModelInfo[]): AcpModelGroup[] {
  const onOff = (id: string, label: string, off: string, on: string) => ({
    id,
    label,
    kind: "switch" as const,
    values: [
      { value: "off", label: off },
      { value: "on", label: on },
    ],
  });
  return [
    {
      id: "claude",
      label: "Claude",
      models: models.map((one) => ({
        id: one.value,
        label: one.displayName,
        axes: [
          ...(one.supportsEffort && one.supportedEffortLevels !== undefined
            ? [
                {
                  id: "effort",
                  label: "Effort",
                  kind: "choice" as const,
                  values: one.supportedEffortLevels.map((value) => ({
                    value,
                    label: value,
                  })),
                },
              ]
            : []),
          ...(one.supportsFastMode === true
            ? [onOff("fast", "Speed", "Standard", "Fast")]
            : []),
          ...(canThinkOff(one)
            ? [onOff("thinking", "Thinking", "Off", "On")]
            : []),
        ],
      })),
    },
  ];
}

// 설정 file 셋을 CLI와 같은 순서로 읽는다(뒤가 이긴다). 없거나 깨진 file은 건너뛴다. lophn이 추가 계정으로 띄운 CLI는
// 그 계정 폴더(`CLAUDE_CONFIG_DIR`)의 settings.json을 읽는다.
async function settingsFiles(
  sdk: ClaudeSdk,
  cwd: string,
  userDir: string = sdk.userDir,
): Promise<Record<string, unknown>[]> {
  const found: Record<string, unknown>[] = [];
  for (const path of [
    join(userDir, "settings.json"),
    join(cwd, ".claude", "settings.json"),
    join(cwd, ".claude", "settings.local.json"),
  ]) {
    try {
      const text = new TextDecoder().decode(await sdk.readFile(path));
      const value: unknown = JSON.parse(text);
      if (typeof value === "object" && value !== null)
        found.push(value as Record<string, unknown>);
    } catch {
      // 없거나 깨진 file은 건너뛴다.
    }
  }
  return found;
}

type SettingsDefaults = {
  mode: string | null;
  effort: string | null;
  modelEffort: Map<string, string>;
};

// CLI가 첫 turn 전에 쓸 mode와 effort. SDK init 응답에는 mode가 없다.
function settingsDefaults(files: Record<string, unknown>[]): SettingsDefaults {
  const found: SettingsDefaults = {
    mode: null,
    effort: null,
    modelEffort: new Map(),
  };
  for (const file of files) {
    const value = (file.permissions as { defaultMode?: unknown } | undefined)
      ?.defaultMode;
    if (typeof value === "string") found.mode = value;
    if (typeof file.effortLevel === "string") found.effort = file.effortLevel;
    const byModel = file.modelSettings;
    if (typeof byModel === "object" && byModel !== null)
      for (const [model, one] of Object.entries(byModel)) {
        const level = (one as { effortLevel?: unknown } | null)?.effortLevel;
        if (typeof level === "string") found.modelEffort.set(model, level);
      }
  }
  return found;
}

/** 대화 한 줄기. root 대화와 subagent마다 하나씩이고, 자식의 갱신은 `child_update`로 싸서 낸다. */
type Lane = {
  /** `AcpState.children`의 key. root는 null. */
  child: string | null;
  seq: number;
  /** 도는 turn의 id. SDK는 turn 경계를 `result`로만 알린다. */
  turn: string | null;
  modelCall: string | null;
  streamed: { text: number; reasoning: number };
  reasoning: string;
  calls: Map<string, Call>;
  /** 이미 그린 SDK uuid. 끝난 뒤 transcript로 채울 때 건너뛴다. */
  seen: Set<string>;
  /** query가 바뀌어 버린 줄기. */
  dead: boolean;
  /** TaskCreate·TaskUpdate로 쌓은 todo 목록(task id 순서는 만든 순서). */
  todos: Map<
    string,
    {
      subject: string;
      activeForm: string;
      status: "pending" | "in_progress" | "completed";
    }
  >;
  /** subagent에게 맡긴 일(prompt). task_started가 알려 줄에 그리고, 뒤에 오는 같은 글(재개 시 감싼 글 포함)은 건너뛴다. */
  prompts: string[];
  emit(update: AcpChildUpdate): void;
};
type Call = {
  id: string;
  done: boolean;
  denied: boolean;
  /** tool_use를 본 시각(ms). steer가 3초 넘게 돈 tool만 background로 보낸다. */
  startedMs: number;
  /** `backgroundTasks`를 이미 부른 호출. */
  detached?: boolean;
  /** 본문(`body.input`)에 쓸 입력. */
  input: Record<string, unknown>;
  tool: string;
  /** TodoWrite·TaskCreate처럼 tool 줄을 내지 않는 호출. */
  hidden?: boolean;
  /** subagent(Agent tool) 호출이면 그 상태. */
  agent?: {
    /** 원래 Agent tool_use id. SendMessage 재개 뒤에도 자식 메시지의 `parent_tool_use_id`가 이 id다. */
    useId: string;
    detail: SubagentDetail;
    taskId: string | null;
    /** 자식 대화 줄기. */
    lane: Lane;
    /** 이 tool 줄이 선 줄기. */
    owner: Lane;
    background: boolean;
  };
  /** AskUserQuestion이면 묶음 id와 질문, 받은 답. */
  question?: {
    group: string;
    asked: Question[];
    answers: Record<string, string>;
  };
};
type ApprovalWait = {
  input: Record<string, unknown>;
  /** SDK 제안 그대로(영구 저장 위치를 포함한다). */
  suggestions: PermissionUpdate[];
  plan: boolean;
  call: Call;
  card: NonNullable<AcpState["pending"]["approval"]>;
  resolve(result: PermissionResult): void;
};
type QuestionWait = {
  input: Record<string, unknown>;
  call: Call;
  card: { group: string; tool_call: string; questions: Question[] };
  resolve(result: PermissionResult): void;
};
/** `priority`는 CLI에 보낼 때 단 값이다. 가져갈 때 steer인지 가르고, 줄을 다시 세울 때 그대로 쓴다. */
type Queued = {
  id: string;
  at: string;
  content: ContentBlock[];
  priority: "now" | "next" | "later";
  /** 단추를 눌러 보낸 메시지: CLI에는 `content` 대신 `cli`(한 줄 뒤에 action tag)를 보낸다. */
  cli?: ContentBlock[];
  ui_action?: UiActionRef;
};
// ACP 줄 항목은 strict라 adapter만 쓰는 priority와 cli를 떼고 낸다.
const shown = ({ id, at, content, ui_action }: Queued) => ({
  id,
  at,
  content,
  ...(ui_action === undefined ? {} : { ui_action }),
});
/** query 하나. rewind·fork가 query를 바꾸면 옛 것의 메시지는 버린다. */
type Live = {
  q: Cancelable;
  input: ReturnType<typeof inputQueue>;
  /** claude process가 끝나면 resolve. */
  exited: Promise<void>;
  /** rewind·fork가 이 query를 내보냈다. 남은 메시지는 버린다. */
  retired: boolean;
};

function inputQueue() {
  const items: SDKUserMessage[] = [];
  let wake: (() => void) | null = null;
  let ended = false;
  return {
    push(message: SDKUserMessage) {
      items.push(message);
      wake?.();
    },
    end() {
      ended = true;
      wake?.();
    },
    async *[Symbol.asyncIterator]() {
      for (;;) {
        const next = items.shift();
        if (next !== undefined) {
          yield next;
        } else if (ended) {
          return;
        } else {
          await new Promise<void>((resolve) => {
            wake = resolve;
          });
        }
      }
    },
  };
}

function parseClaudeArgs(raw: readonly string[]) {
  let skipPermissions = false;
  let model: string | undefined;
  let effort: string | undefined;
  let mode: string | undefined;
  const dirs: string[] = [];
  const rules: string[] = [];
  const extraArgs: Record<string, string | null> = {};
  const rawExtra: string[] = [];

  for (let i = 0; i < raw.length; i += 1) {
    const token = raw[i]!;
    if (token === "--") break;
    if (token === "--dangerously-skip-permissions") {
      skipPermissions = true;
      continue;
    }
    const eq = token.indexOf("=");
    const flag = eq > 0 ? token.slice(0, eq) : token;
    const inline = eq > 0 ? token.slice(eq + 1) : undefined;
    const takeValue = (): string | undefined => {
      if (inline !== undefined) return inline;
      const next = raw[i + 1];
      if (next !== undefined && !next.startsWith("-")) {
        i += 1;
        return next;
      }
      return undefined;
    };
    if (flag === "--model") {
      model = takeValue() ?? model;
      continue;
    }
    if (flag === "--effort") {
      effort = takeValue() ?? effort;
      continue;
    }
    if (flag === "--permission-mode") {
      mode = takeValue() ?? mode;
      continue;
    }
    if (flag === "--add-dir") {
      const val = takeValue();
      if (val !== undefined) dirs.push(val);
      continue;
    }
    if (flag === "--allowedTools" || flag === "--allowed-tools") {
      const val = takeValue();
      if (val !== undefined) rules.push(val);
      continue;
    }
    if (flag.startsWith("--") && flag.length > 2) {
      const key = flag.slice(2);
      if (inline !== undefined) {
        extraArgs[key] = inline;
        rawExtra.push(token);
      } else {
        const next = raw[i + 1];
        if (next !== undefined && !next.startsWith("-")) {
          extraArgs[key] = next;
          rawExtra.push(flag, next);
          i += 1;
        } else {
          extraArgs[key] = null;
          rawExtra.push(flag);
        }
      }
      continue;
    }
    rawExtra.push(token);
  }
  return {
    skipPermissions,
    model,
    effort,
    mode,
    dirs,
    rules,
    extraArgs,
    rawExtra,
  };
}

// lophn 팀원·agent의 CLI가 `lophn`을 부르는 길이다.
const LOPHN_BASH = "Bash(lophn *)";

const CLAUDE_CONFIG_DIR_ENV = "CLAUDE_CONFIG_DIR";

const start: (sdk: ClaudeSdk) => HarnessGuiAdapter["start"] =
  (sdk) =>
  async ({
    terminal,
    cwd,
    resume,
    forkFrom,
    sideChat,
    args: givenArgs,
    carry: given,
    launch,
    member,
    session,
    spawn,
    clock,
    ids,
  }) => {
    const launchArgs = givenArgs ?? given?.args ?? [];
    const parsedArgs = parseClaudeArgs(launchArgs);
    // 사람이 없는 실행은 물을 곳이 없다. 묻다가 거절당해 일을 버리지 않게 처음부터 묻지 않고 띄운다.
    if (terminal === null) parsedArgs.skipPermissions = true;
    const questionOnly = sideChat === "btw";
    if (
      sideChat !== undefined &&
      (forkFrom === undefined || resume !== undefined)
    ) {
      return {
        ok: false,
        error: {
          code: "invalid_input",
          message: "A side conversation requires a source session.",
        },
      };
    }
    // 한 session을 두 process가 같이 쓰지 않는다. TUI가 foreground에 있으면 먼저 `exitTui`로 끝내야 한다.
    if (terminal !== null && terminal.state() !== "shell") {
      return {
        ok: false,
        error: {
          code: "conflict",
          message: "The terminal is still running Claude Code.",
        },
      } satisfies Result<never>;
    }
    let closed = false;
    let stopped = false;
    let dead: { code: string; message: string } | null = null;
    let stderrTail = "";
    let spawnFailed = false;
    let spawnError: CliProcess["startError"];
    const now = () => clock.now();
    // 숨긴 구간(rewind·fork)을 만들 항목은 reducer가 접은 사본에서 읽는다.
    let mirror: AcpState = EMPTY_ACP_STATE;
    let replayUpdates: AcpUpdate[] | null = null;
    const publish = (update: AcpUpdate) => {
      if (closed) return;
      mirror = reduceAcp(mirror, update);
      if (replayUpdates === null) session.publish(update);
      else replayUpdates.push(update);
    };

    const newLane = (child: string | null): Lane => ({
      child,
      seq: 0,
      turn: null,
      modelCall: null,
      streamed: { text: 0, reasoning: 0 },
      reasoning: "",
      calls: new Map(),
      seen: new Set(),
      dead: false,
      prompts: [],
      todos: new Map(),
      emit: (update) =>
        publish(
          child === null ? update : { type: "child_update", child, update },
        ),
    });
    const root = newLane(null);
    // Agent tool_use id → 그 subagent의 줄기. 자식 메시지는 `parent_tool_use_id`로 찾는다.
    const lanes = new Map<string, Lane>();
    let stopping = false;
    // Agent tool 줄 → 그 호출. background subagent는 turn이 끝난 뒤에 알림이 오므로 turn이 끝나도 남긴다.
    const agentCalls = new Map<string, Call>();
    // subagent 안에서 띄운 task의 id. task_notification에는 부모 단서가 없어 started 때 적어 둔다.
    const childTasks = new Set<string>();
    const approvals = new Map<string, ApprovalWait>();
    // ACP pending.approval은 한 번에 하나다. 병렬 canUseTool 요청은 차례로 열어 앞 요청이 덮어쓰여 막히지 않게 한다.
    let shownApproval: string | null = null;
    const questions = new Map<string, QuestionWait>();
    let shownQuestion: string | null = null;
    // CLI 줄에 있는 사람 메시지(uuid → 메시지). Map의 순서가 줄 순서다.
    const queued = new Map<string, Queued>();
    // `/goal`처럼 사람에게 보이지 않는 명령의 uuid. 그 result는 turn을 닫지 않는다.
    const silent = new Set<string>();
    // ACP 메시지 id → SDK uuid(사람 메시지와 assistant 메시지). rewind·fork·retry가 쓴다.
    // surface의 마지막 판과 답한 판. handle 상태를 읽지 못해 adapter가 낸 것과 받은 action으로만 고친다.
    let book = createSurfaceBook();
    const uuidOfMessage = new Map<string, string>();
    const contentOfMessage = new Map<string, ContentBlock[]>();
    const actionOfMessage = new Map<
      string,
      { cli: ContentBlock[]; ref: UiActionRef }
    >();
    const userOfTurn = new Map<string, string>();
    // `!` 명령. 도는 process와, turn이 끝나기를 기다리는 결과(끝난 뒤 transcript에 붙인다).
    const shells = new Map<string, { proc: CliProcess; killed: boolean }>();
    const shellOutbox: { command: string; out: string; err: string }[] = [];
    // transcript에만 붙인 shell 메시지의 uuid. 그 result(num_turns 0)는 turn이 아니다(녹화 shell_append).
    const shellUuids = new Set<string>();

    // launch의 effort "off"/"disabled"는 effort 값이 아니라 thinking 끄기다. 사람이 effort를 이미 골랐으면 그쪽이 이긴다.
    const launchEffort = launch?.options?.effort;
    const launchOff =
      (launchEffort === "off" || launchEffort === "disabled") &&
      parsedArgs.effort === undefined &&
      given?.effort === undefined;
    // query를 다시 열 때 넘기는 것과 TUI로 넘길 때의 flag. 사람이 고른 model·effort·mode는 앞 run에서도 이어 온다:
    // CLI의 `/effort`는 그 process에만 걸리고 transcript에 남지 않는다.
    const carry: {
      model: string | null;
      effort: string | null;
      mode: string | null;
      /** null = 사람이 아직 안 건드렸다. */
      fast: boolean | null;
      thinking: boolean | null;
      rules: Set<string>;
      dirs: Set<string>;
    } = {
      model:
        (sideChat === undefined ? undefined : given?.model) ??
        parsedArgs.model ??
        given?.model ??
        launch?.model ??
        null,
      effort:
        (sideChat === undefined ? undefined : given?.effort) ??
        parsedArgs.effort ??
        given?.effort ??
        (launchOff ? null : (launchEffort ?? null)),
      mode:
        (sideChat === undefined ? undefined : given?.mode) ??
        parsedArgs.mode ??
        (parsedArgs.skipPermissions ? "bypassPermissions" : null) ??
        given?.mode ??
        null,
      // 화면에서 고르는 축이라 앞 run의 값(args·carry)은 없고 launch만 있다.
      fast:
        launch?.options?.fast === "on"
          ? true
          : launch?.options?.fast === "off"
            ? false
            : null,
      thinking: launchOff || launch?.options?.thinking === "off" ? false : null,
      rules: new Set(parsedArgs.rules),
      dirs: new Set(parsedArgs.dirs),
    };
    // 첫 메시지 전의 session은 CLI가 저장하지 않아 resume이 못 연다. 그 id로 새 session을 연다.
    const saved = async (id: string) =>
      (await sdk.getSessionInfo(id, { dir: cwd })) !== undefined;
    const resumable = resume !== undefined && (await saved(resume));
    const forkable =
      !resumable &&
      forkFrom !== undefined &&
      (sideChat !== undefined || (await saved(forkFrom)));
    let cliSession = resume ?? uuidOf(ids);
    let models: ModelInfo[] = [];
    let modelId: string | null = null; // 지금 model의 resolved id
    let shownModel: string | null = carry.model; // 사람이 고른 model row의 value
    let fastState = "off"; // init의 fast_mode_state
    // 사람이 effort를 고르지 않았을 때 CLI가 쓸 값. init의 effort가 설정 file보다 앞선다(null은 effort 없음).
    let initEffort: string | null | undefined;
    let defaults: SettingsDefaults = {
      mode: null,
      effort: null,
      modelEffort: new Map(),
    };
    let rawCommands: SlashCommand[] = [];
    let rawAgents: AgentInfo[] = [];
    let knownAgents = new Set<string>();
    let agentsReady: Promise<void> = Promise.resolve();
    let terminalCommands = new Set<string>();
    let skills: string[] = [];
    let plugins: string[] = [];
    // background task. 끝난 것은 알림으로 남기고, 목록에서 빠져도 끝난 채로 둔다.
    const taskList = new Map<string, AcpTask>();
    // 도는 background subagent의 task id. tool 줄(subagent detail)이 보이고 task 목록에는 올리지 않는다.
    const liveAgents = new Set<string>();
    const limits = new Map<string, AcpUsageLimit>();
    // 창마다 마지막으로 알린 단계. event는 사용률이 움직일 때마다 오므로 단계가 바뀔 때만 알린다.
    const limitStatus = new Map<string, string>();
    // 마지막으로 CLI에 보낸 명령의 이름. 이름 없이 오는 명령 출력이 쓴다.
    let lastCommand = "";
    // 이 CLI session에 메시지가 하나라도 갔나. 비었으면 TUI가 --resume으로 못 연다(`--session-id`로 연다).
    let empty = !resumable;
    const totals = { input: 0, output: 0, read: 0, write: 0, turns: 0 };
    let contextUsage: NonNullable<AcpUsage["context"]> | null = null;
    let cost = { base: 0, last: 0 };

    // --- ACP session meta ---------------------------------------------------------------------
    const changed = (meta: Partial<AcpSessionMeta>) =>
      publish({ type: "session_changed", session: meta });

    function currentRow(): ModelInfo | undefined {
      const rows = models.filter(
        (one) => one.value === shownModel || one.resolvedModel === modelId,
      );
      return (
        rows.find((one) => one.value === shownModel) ??
        (modelId === null ? undefined : rows[0])
      );
    }
    // 고르지 않은 effort는 CLI가 쓸 값을 보인다. 그 model이 지원하는 level일 때만.
    function shownEffort(row: ModelInfo): string | null {
      if (!row.supportsEffort) return null;
      const level =
        initEffort !== undefined
          ? initEffort
          : (defaults.modelEffort.get(modelId ?? "") ??
            defaults.modelEffort.get(row.value) ??
            defaults.effort);
      return level !== null &&
        (row.supportedEffortLevels as string[] | undefined)?.includes(level)
        ? level
        : null;
    }
    function currentModel(): AcpSessionMeta["model"] {
      const row = currentRow();
      if (row === undefined) return null;
      // 축이 있는 model에만 값을 싣는다. 값을 안 고른 switch는 CLI가 말해 주는 현재 값이다.
      const options: Record<string, string> = {};
      const effort = carry.effort ?? shownEffort(row);
      if (effort !== null) options.effort = effort;
      if (row.supportsFastMode === true)
        options.fast = (carry.fast ?? fastState === "on") ? "on" : "off";
      if (canThinkOff(row))
        options.thinking = carry.thinking === false ? "off" : "on";
      return { model: row.value, label: labelOf(row), options, layer: null };
    }
    // "Default" 줄은 실제로 쓰는 model 이름으로 보인다. 고르는 값(`model`)은 그대로 default다.
    function labelOf(row: ModelInfo): string {
      if (row.value !== "default" || modelId === null) return row.displayName;
      const alias = models.find(
        (one) => one.value !== "default" && one.resolvedModel === modelId,
      );
      return alias?.displayName ?? modelId;
    }
    const publishModels = () =>
      changed({ models: modelGroups(models), model: currentModel() });
    // SDK는 명령의 출처를 주지 않아 init의 skills·plugins와 이름 꼴로 가른다. user·project 명령은 가를 단서가 없다.
    function sourceOf(one: SlashCommand): AcpCommand["source"] {
      if (one.builtin === true) return "harness";
      if (one.name.startsWith("mcp__")) return "mcp";
      if (skills.includes(one.name)) return "skill";
      const qualified = skills.some((name) => name.endsWith(`:${one.name}`));
      if (
        qualified ||
        one.name.includes(":") ||
        plugins.some((name) => one.name.startsWith(`${name}:`))
      )
        return "plugin";
      return "custom_user";
    }
    const own = (
      name: string,
      description: string,
      opens: AcpCommand["opens"],
      extra: Partial<AcpCommand> = {},
    ): AcpCommand => ({
      name,
      aliases: [],
      description,
      argument_hint: null,
      source: "harness",
      opens,
      ...extra,
    });
    // 화면 동작으로 내는 줄. SDK 목록에 없는 TUI 명령(permissions, plan, rewind, status)도 여기서 낸다.
    const ownCommands: AcpCommand[] = [
      own("model", "Set the AI model for Claude Code", "model"),
      own("effort", "Set effort level for model usage", "effort"),
      own("permissions", "Choose how Claude asks before acting", "mode"),
      own("plan", "Toggle plan mode", null),
      own("rename", "Rename the current conversation", "rename", {
        argument_hint: "[name]",
      }),
      own("rewind", "Rewind the conversation to an earlier message", "rewind"),
      own("fork", "Fork the conversation from here", "fork"),
      own("status", "Show the session status", "status"),
      own("usage", "Show session cost and plan usage", "usage", {
        aliases: ["cost", "stats"],
      }),
      own("context", "Show current context usage", "context"),
      own("resume", "Resume an earlier session", "resume"),
      own("clear", "Start a new session with empty context", null, {
        aliases: ["reset", "new"],
      }),
    ];
    function publishCommands() {
      if (sideChat !== undefined) return;
      changed({
        commands: [
          ...ownCommands,
          ...rawCommands
            .filter(
              (one) =>
                !terminalCommands.has(one.name) &&
                !HIDDEN_COMMANDS.has(one.name) &&
                !SCREEN_COMMANDS.has(one.name),
            )
            .map(
              (one): AcpCommand => ({
                name: one.name,
                aliases: one.aliases ?? [],
                description: one.description,
                argument_hint:
                  one.argumentHint === "" ? null : one.argumentHint,
                source: sourceOf(one),
                opens: one.name === "goal" ? "goal" : null,
              }),
            ),
        ],
      });
    }
    const runningTasks = () =>
      [...taskList.values()].filter((one) => one.state === "running").length +
      liveAgents.size;
    const publishTasks = () =>
      publish({ type: "tasks_changed", tasks: [...taskList.values()] });
    function usageNow(): AcpUsage {
      return {
        context: contextUsage,
        limits: [...limits.values()],
        input_tokens: totals.input,
        output_tokens: totals.output,
        cache_read_tokens: totals.read,
        cache_write_tokens: totals.write,
        turns: totals.turns,
        costs: [
          {
            kind: "estimated",
            currency: "USD",
            amount: (cost.base + cost.last).toFixed(4),
          },
        ],
        provider: null,
      };
    }
    function applyUsageLimits(report: SDKControlGetUsageResponse) {
      if (!report.rate_limits_available || report.rate_limits === null) return;
      const raw = report.rate_limits;
      const next = new Map<string, AcpUsageLimit>();
      const fixed = [
        "five_hour",
        "seven_day",
        "seven_day_opus",
        "seven_day_sonnet",
        "seven_day_oauth_apps",
      ] as const;
      for (const key of fixed) {
        const entry = raw[key];
        if (entry == null) continue;
        const used_percent = clampPercent(entry.utilization);
        const resets_at = isoAt(entry.resets_at);
        if (used_percent === null && resets_at === null) continue;
        next.set(key, {
          id: key,
          label: LIMIT_LABELS[key] ?? key,
          used_percent,
          left: null,
          resets_at,
        });
      }
      for (const scoped of raw.model_scoped ?? []) {
        const used_percent = clampPercent(scoped.utilization);
        const resets_at = isoAt(scoped.resets_at);
        if (used_percent === null && resets_at === null) continue;
        const id = `model_scoped:${scoped.display_name}`;
        next.set(id, {
          id,
          label: `7d ${scoped.display_name}`,
          used_percent,
          left: null,
          resets_at,
        });
      }
      const extra = raw.extra_usage;
      if (extra?.is_enabled === true) {
        const used_percent = clampPercent(extra.utilization);
        const left =
          typeof extra.used_credits === "number" &&
          typeof extra.monthly_limit === "number"
            ? `${formatMinorCurrency(extra.used_credits, extra.currency)} / ${formatMinorCurrency(extra.monthly_limit, extra.currency)}`
            : null;
        if (used_percent !== null || left !== null) {
          next.set("overage", {
            id: "overage",
            label: LIMIT_LABELS.overage ?? "Extra usage",
            used_percent,
            left,
            resets_at: null,
          });
        }
      }
      limits.clear();
      for (const [id, one] of next) limits.set(id, one);
      changed({ usage: usageNow() });
    }
    let usageRefresh: Promise<void> | null = null;
    function refreshUsage(): Promise<void> {
      if (usageRefresh !== null) return usageRefresh;
      const read =
        live.q.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET;
      if (typeof read !== "function") return Promise.resolve();
      const pending = bounded(
        read.call(live.q, { skipBehaviors: true }),
        "plan usage",
      )
        .then(
          (report) => {
            if (!closed) applyUsageLimits(report);
          },
          () => {
            // 사용 한도를 못 읽어도 대화는 이어진다.
          },
        )
        .finally(() => {
          if (usageRefresh === pending) usageRefresh = null;
        });
      usageRefresh = pending;
      return pending;
    }
    async function refreshContext() {
      try {
        const usage = await bounded(
          live.q.getContextUsage({ detail: "full" }),
          "context usage",
        );
        contextUsage = {
          tokens: usage.totalTokens,
          limit: usage.maxTokens,
          // 창에 든 행만이다. free·buffer·deferred는 창 밖(또는 남은 자리)이다. 행 이름이 아니라 kind로 가른다.
          parts: usage.categories
            .filter((one) => one.kind === "used")
            .map((one) => ({ label: one.name, tokens: one.tokens })),
        };
        modelId = usage.model;
      } catch {
        // 사용량을 못 읽어도 대화는 이어진다.
      }
      changed({ usage: usageNow(), model: currentModel() });
    }
    function setMode(mode: string) {
      if (carry.mode === mode) return;
      carry.mode = mode;
      changed({ mode });
    }

    // --- turn, 항목 -----------------------------------------------------------------------------
    function startTurn(lane: Lane): string {
      const turn = ids.newId("trn");
      lane.turn = turn;
      lane.emit({ type: "turn_started", turn, at: now() });
      // CLI는 AI 제목을 첫 prompt 뒤 몇 초 안에 transcript에만 쓰고 stream으로 알리지 않는다. turn 끝만 기다리면 workflow step처럼
      // 첫 turn이 긴 session은 끝날 때까지 제목이 없다.
      if (lane === root && replayUpdates === null) void refreshTitle(0);
      return turn;
    }
    const ensureTurn = (lane: Lane) => lane.turn ?? startTurn(lane);

    // 사람 메시지의 origin은 SDK uuid다: 처음 보낼 때 단 uuid가 transcript에도 그대로 남아 resume해도 같다.
    function addUser(
      lane: Lane,
      id: string,
      content: ContentBlock[],
      at: string,
      uuid: string,
      ui_action?: UiActionRef,
    ) {
      const turnId = ensureTurn(lane);
      if (uuid !== "") lane.seen.add(uuid);
      if (lane === root) {
        uuidOfMessage.set(id, uuid);
        contentOfMessage.set(id, content);
        userOfTurn.set(turnId, id);
      }
      lane.emit({
        type: "message_added",
        item: {
          kind: "message",
          id,
          seq: ++lane.seq,
          at,
          actor: "user",
          sender: null,
          call: null,
          reply_to: null,
          delivery: "next_turn",
          turn: turnId,
          origin: lane === root ? uuid : null,
          content,
          reasoning: null,
          ...(ui_action === undefined ? {} : { ui_action }),
          complete: true,
        },
      });
    }

    // 사람이 치지 않은 글(call, task 알림, 다른 session)이다. 사람 메시지가 아니라 rewind 시점도 bookmark(origin)도 없다.
    function addReceived(
      lane: Lane,
      received: ReceivedText,
      at: string,
      uuid: string,
    ) {
      const turnId = ensureTurn(lane);
      if (uuid !== "") lane.seen.add(uuid);
      lane.emit({
        type: "message_added",
        item: {
          kind: "message",
          id: ids.newId("msg"),
          seq: ++lane.seq,
          at,
          actor: "received",
          sender: received.sender,
          call: received.call,
          reply_to: received.reply_to,
          delivery: "next_turn",
          turn: turnId,
          origin: null,
          content: [{ type: "text", text: received.text }],
          reasoning: null,
          complete: true,
        },
      });
    }

    function notify(lane: Lane, body: AcpNoticeItem["notice"]) {
      lane.emit({
        type: "notice_added",
        item: {
          kind: "notice",
          id: ids.newId("not"),
          seq: ++lane.seq,
          at: now(),
          turn: lane.turn,
          notice: body,
        },
      });
    }
    // turn이 없어도 버리지 않는다(`turn: null`).
    function info(text: string, level: "info" | "warning" = "info") {
      const clean = redactCredentials(text.trim()).slice(0, 8000);
      if (clean !== "") notify(root, { type: "info", text: clean, level });
    }
    function commandOutput(command: string, text: string) {
      // CLI는 출력에 색 code를 싣는다. `/compact` 출력(뒤에 hook 글이 붙는다)은 compact_boundary가 이미 알린다.
      const clean = text.replace(ANSI, "").trim().slice(0, 64_000);
      if (clean === "" || clean.startsWith("Compacted")) return;
      if (command === "") info(clean);
      else
        notify(root, {
          type: "command_output",
          command,
          text: clean,
          format: "markdown",
        });
    }

    // TodoWrite의 목록을 plan으로 낸다.
    function todoPlan(lane: Lane, toolInput: Record<string, unknown>) {
      const todos = Array.isArray(toolInput.todos)
        ? (toolInput.todos as Record<string, unknown>[])
        : [];
      lane.emit({
        type: "plan_changed",
        entries: todos.map((one) => {
          const status = str(one.status);
          return {
            text:
              status === "in_progress"
                ? str(one.activeForm) || str(one.content)
                : str(one.content),
            status:
              status === "in_progress" || status === "completed"
                ? status
                : "pending",
          };
        }),
      });
    }

    // TaskCreate는 결과 글의 `Task #<id>`로 id를 얻고, TaskUpdate는 입력 그대로 고친다. deleted는 CLI도 목록에서 지운다.
    function taskResult(lane: Lane, call: Call, output: string) {
      const input = call.input;
      if (call.tool === "TaskCreate") {
        const id = /Task #(\S+) created/.exec(output)?.[1];
        if (id === undefined) return;
        lane.todos.set(id, {
          subject: str(input.subject),
          activeForm: str(input.activeForm),
          status: "pending",
        });
      } else {
        const entry = lane.todos.get(str(input.taskId));
        if (entry === undefined) return;
        const status = str(input.status);
        if (status === "deleted") {
          lane.todos.delete(str(input.taskId));
        } else {
          if (str(input.subject) !== "") entry.subject = str(input.subject);
          if (str(input.activeForm) !== "")
            entry.activeForm = str(input.activeForm);
          if (
            status === "pending" ||
            status === "in_progress" ||
            status === "completed"
          )
            entry.status = status;
        }
      }
      lane.emit({
        type: "plan_changed",
        entries: [...lane.todos.values()].map((one) => ({
          text:
            one.status === "in_progress" && one.activeForm !== ""
              ? one.activeForm
              : one.subject,
          status: one.status,
        })),
      });
    }

    // 그 subagent tool 줄의 detail을 고친다(task 알림이 오거나 tool 줄이 끝날 때).
    function setAgent(call: Call, patch: Partial<SubagentDetail>) {
      const agent = call.agent;
      if (agent === undefined) return;
      agent.detail = { ...agent.detail, ...patch };
      agent.owner.emit({
        type: "tool_detail_changed",
        tool_call: call.id,
        detail: agent.detail,
      });
    }

    function toolStart(
      lane: Lane,
      useId: string,
      name: string,
      toolInput: Record<string, unknown>,
    ): Call {
      const known = lane.calls.get(useId);
      if (known !== undefined) return known;
      const call: Call = {
        id: ids.newId("tcl"),
        done: false,
        denied: false,
        startedMs: clock.nowMs(),
        input: toolInput,
        tool: name,
      };
      lane.calls.set(useId, call);
      if (TASK_TOOLS.includes(name)) {
        // 결과(task id)가 와야 목록에 든다.
        call.hidden = true;
        return call;
      }
      if (name === TODO_TOOL) {
        // todo는 dock이 그리고 tool 줄은 내지 않는다.
        call.hidden = true;
        call.done = true;
        todoPlan(lane, toolInput);
        return call;
      }
      const detail = detailOf(
        cwd,
        name,
        toolInput,
        AGENT_TOOLS.includes(name) && replayUpdates === null ? useId : null,
      );
      if (detail.kind === "subagent") {
        const child = newLane(useId);
        // replay는 자식 대화를 다시 그리지 않아 child가 null이다.
        if (replayUpdates === null) lanes.set(useId, child);
        call.agent = {
          useId,
          detail,
          taskId: null,
          lane: child,
          owner: lane,
          background: toolInput.run_in_background === true,
        };
        agentCalls.set(useId, call);
      }
      const summary = summaryOf(cwd, toolInput);
      lane.emit({
        type: "tool_started",
        item: {
          kind: "tool",
          id: call.id,
          seq: ++lane.seq,
          at: now(),
          by: "agent",
          turn: ensureTurn(lane),
          tool: name,
          category: CATEGORIES[name] ?? "other",
          title: summary === "" ? name : `${name} ${summary}`,
          state: "running",
          duration_ms: null,
          detail,
          body: toolBody(JSON.stringify(toolInput, null, 2), null),
        },
      });
      return call;
    }

    function toolEnd(
      lane: Lane,
      call: Call,
      state: "ok" | "error" | "denied" | "cancelled",
      output: string | null = null,
    ) {
      call.done = true;
      const asked = call.question;
      lane.emit({
        type: "tool_ended",
        tool_call: call.id,
        state,
        at: now(),
        detail:
          asked === undefined
            ? null
            : {
                kind: "question",
                group: asked.group,
                outcome: state === "ok" ? "submitted" : "cancelled",
                lines: asked.asked.map((one) => ({
                  header: one.header,
                  answer: asked.answers[one.question] ?? null,
                })),
              },
        body: toolBody(JSON.stringify(call.input, null, 2), output),
      });
      // 앞에서 도는 subagent는 tool 줄이 끝나면 끝난 것이다. background는 task 알림이 끝낸다(replay에는 알림이 없다).
      const agent = call.agent;
      if (
        agent?.detail.state === "running" &&
        (replayUpdates !== null || !agent.background)
      )
        setAgent(call, {
          state:
            state === "ok"
              ? "done"
              : state === "error"
                ? "failed"
                : "cancelled",
        });
    }

    // --- 승인, 질문 ----------------------------------------------------------------------------
    // 허락 규칙은 query를 다시 열 때 `allowedTools`로 되살린다(session destination은 process와 함께 사라진다).
    function remember(updates: PermissionUpdate[]) {
      for (const one of updates) {
        if (one.type === "addRules" && one.behavior === "allow") {
          for (const rule of one.rules) carry.rules.add(ruleText(rule));
        } else if (one.type === "addDirectories") {
          for (const dir of one.directories) carry.dirs.add(dir);
        } else if (one.type === "setMode") {
          setMode(one.mode);
        }
      }
    }

    function pumpApproval() {
      if (shownApproval !== null) return;
      const next = approvals.entries().next().value;
      if (next === undefined) return;
      const [id, wait] = next;
      shownApproval = id;
      publish({ type: "approval_opened", approval: wait.card });
    }

    function pumpQuestion() {
      if (shownQuestion !== null) return;
      const next = questions.entries().next().value;
      if (next === undefined) return;
      const [toolCall, wait] = next;
      shownQuestion = toolCall;
      publish({
        type: "question_asked",
        group: wait.card.group,
        tool_call: wait.card.tool_call,
        questions: wait.card.questions,
      });
    }

    function closeApproval(
      id: string,
      decision: "once" | "session" | "always" | "mode" | "reject" | "cancelled",
      reason?: string,
      mode?: string,
    ) {
      const wait = approvals.get(id);
      if (wait === undefined) return;
      approvals.delete(id);
      const allowed = decision !== "reject" && decision !== "cancelled";
      if (allowed) {
        // ExitPlanMode는 고른 mode로 이어 간다. 어느 mode여도 허락 규칙은 이 session에만 건다(사람의 설정 file에 쓰지 않는다).
        const updates: PermissionUpdate[] = wait.plan
          ? [
              {
                type: "setMode",
                mode:
                  PLAN_MODES.find(([one]) => one === mode)?.[0] ?? "default",
                destination: "session",
              },
            ]
          : decision === "session"
            ? sessionOnly(wait.suggestions)
            : decision === "always"
              ? wait.suggestions
              : [];
        if (decision !== "always" || wait.plan) remember(updates);
        wait.resolve({
          behavior: "allow",
          updatedInput: wait.input,
          ...(updates.length > 0 ? { updatedPermissions: updates } : {}),
        });
      } else {
        wait.call.denied = decision === "reject";
        wait.resolve({ behavior: "deny", message: reason ?? DENIED });
      }
      if (shownApproval !== id) return;
      shownApproval = null;
      publish({
        type: "approval_closed",
        request: id,
        outcome: allowed
          ? "allowed"
          : decision === "reject"
            ? "denied"
            : "cancelled",
        choice: allowed && decision !== "mode" ? decision : null,
        reason: reason ?? null,
        mode: decision === "mode" ? (mode ?? null) : null,
        seq: ++root.seq,
        at: now(),
      });
      pumpApproval();
    }

    function closeQuestion(
      toolCall: string,
      answers: Record<string, string> | null,
    ) {
      const wait = questions.get(toolCall);
      const asked = wait?.call.question;
      if (wait === undefined || asked === undefined) return;
      questions.delete(toolCall);
      if (answers === null) {
        wait.resolve({
          behavior: "deny",
          message: "The user dismissed the question.",
        });
      } else {
        asked.answers = answers;
        wait.resolve({
          behavior: "allow",
          updatedInput: { ...wait.input, answers },
        });
      }
      if (shownQuestion !== toolCall) return;
      shownQuestion = null;
      publish({
        type: "question_resolved",
        group: asked.group,
        outcome: answers === null ? "cancelled" : "submitted",
      });
      pumpQuestion();
    }

    const canUseTool: CanUseTool = (name, toolInput, options) =>
      new Promise<PermissionResult>((resolve) => {
        // subagent가 묻는 승인·질문도 root에 카드로 낸다(사람이 답한다). tool 줄은 그 subagent 줄기에 이미 있다.
        const lane =
          [root, ...lanes.values()].find((one) =>
            one.calls.has(options.toolUseID),
          ) ?? root;
        const call = toolStart(lane, options.toolUseID, name, toolInput);
        if (name === "AskUserQuestion") {
          const asked = (
            (toolInput.questions as Question[] | undefined) ?? []
          ).map((one) => ({
            question: one.question,
            header: one.header,
            options: one.options.map((option) => ({
              label: option.label,
              description: option.description,
            })),
            multiSelect: one.multiSelect,
          }));
          const group = ids.newId("qgr");
          call.question = { group, asked, answers: {} };
          questions.set(call.id, {
            input: toolInput,
            call,
            card: { group, tool_call: call.id, questions: asked },
            resolve,
          });
          options.signal.addEventListener(
            "abort",
            () => closeQuestion(call.id, null),
            { once: true },
          );
          pumpQuestion();
          return;
        }
        const request = ids.newId("apr");
        const plan = name === "ExitPlanMode";
        const suggestions = plan ? [] : (options.suggestions ?? []);
        const patterns = patternsOf(suggestions);
        // 영구로 남는 선택(always)은 SDK 제안이 session 밖(localSettings 등)을 가리킬 때만 따로 있다.
        const permanent = suggestions.some(
          (one) => one.destination !== "session",
        );
        const card: NonNullable<AcpState["pending"]["approval"]> = {
          id: request,
          subject: subjectOf(cwd, name, toolInput, options.description),
          choices: plan
            ? ["reject"]
            : patterns.length === 0
              ? ["once", "reject"]
              : permanent
                ? ["once", "session", "always", "reject"]
                : ["once", "session", "reject"],
          always_patterns: patterns,
        };
        approvals.set(request, {
          input: toolInput,
          suggestions,
          plan,
          call,
          card,
          resolve,
        });
        options.signal.addEventListener(
          "abort",
          () => closeApproval(request, "cancelled"),
          { once: true },
        );
        pumpApproval();
      });

    // --- turn 끝, SDK 메시지 ------------------------------------------------------------------
    function closeLane(
      lane: Lane,
      outcome: "completed" | "stopped" | "failed",
      error?: TurnEndError,
    ) {
      const id = lane.turn ?? ids.newId("trn");
      for (const call of lane.calls.values())
        if (!call.done && call.hidden !== true)
          toolEnd(lane, call, "cancelled");
      lane.calls.clear();
      lane.reasoning = "";
      lane.emit({
        type: "turn_ended",
        turn: id,
        at: now(),
        outcome,
        active_ms: null,
        error: error ?? null,
        messages: [],
        seq: ++lane.seq,
      });
      lane.turn = null;
    }

    function endTurn(
      outcome: "completed" | "stopped" | "failed",
      error?: TurnEndError,
    ) {
      for (const request of [...approvals.keys()]) {
        if (request !== shownApproval) closeApproval(request, "cancelled");
      }
      if (shownApproval !== null) closeApproval(shownApproval, "cancelled");
      for (const toolCall of [...questions.keys()]) {
        if (toolCall !== shownQuestion) closeQuestion(toolCall, null);
      }
      if (shownQuestion !== null) closeQuestion(shownQuestion, null);
      // 앞에서 도는 subagent의 대화는 부모 turn과 함께 닫힌다. background는 task 알림이 닫는다.
      for (const call of agentCalls.values()) {
        const agent = call.agent;
        if (agent?.lane.turn != null && !agent.background)
          closeLane(
            agent.lane,
            outcome === "completed" ? "completed" : "stopped",
          );
      }
      closeLane(root, outcome, error);
      stopping = false;
      flushShell();
    }

    const textOf = (blocks: Block[]) =>
      blocks
        .flatMap((block) =>
          block.type === "text" && block.text ? [block.text] : [],
        )
        .join("\n");

    function onAssistant(lane: Lane, message: SdkMessage, content: Block[]) {
      if (message.uuid !== undefined) {
        if (lane.seen.has(message.uuid)) return;
        lane.seen.add(message.uuid);
      }
      if (message.local_command_run !== undefined) {
        // `/context` 같은 명령의 출력이다.
        lastCommand = message.local_command_run.command;
        commandOutput(lastCommand, textOf(content));
        return;
      }
      for (const block of content) {
        if (block.type === "thinking") {
          lane.reasoning += block.thinking ?? "";
        } else if (block.type === "text" && block.text) {
          const id = ids.newId("msg");
          if (lane === root && message.uuid !== undefined)
            uuidOfMessage.set(id, message.uuid);
          // subagent의 글은 사람에게 보이는 답이 아니다.
          const taken =
            lane === root
              ? takeBlocks(block.text, book)
              : { text: block.text, surfaces: [] };
          lane.emit({
            type: "message_recorded",
            turn: ensureTurn(lane),
            message: id,
            model_call: lane.modelCall,
            seq: ++lane.seq,
            at: now(),
            body: {
              content: textBlocks(taken.text),
              reasoning:
                lane.reasoning === ""
                  ? null
                  : { text: lane.reasoning, duration_ms: null },
              ...(taken.surfaces.length === 0
                ? {}
                : { surfaces: taken.surfaces }),
            },
          });
          lane.reasoning = "";
        } else if (block.type === "tool_use" && block.id && block.name) {
          toolStart(lane, block.id, block.name, block.input ?? {});
        }
      }
    }

    // 현재 CLI는 Agent를 기본으로 비동기로 띄워 결과가 바로 오고(run_in_background를 주지 않아도), 끝은 task 알림이 알린다.
    // 구조화된 결과는 메시지 하나에 tool 하나의 것이라 tool_result가 하나일 때만 믿는다.
    const singleStructured = (structured: unknown, content: Block[]) =>
      content.filter((one) => one.type === "tool_result").length === 1
        ? (structured as { status?: unknown; agentId?: unknown } | null)
        : null;

    function onToolResults(lane: Lane, content: Block[], structured?: unknown) {
      const info_ = singleStructured(structured, content);
      const launched = info_?.status === "async_launched";
      const agentId =
        typeof info_?.agentId === "string" && info_.agentId !== ""
          ? info_.agentId
          : undefined;
      for (const block of content) {
        const call =
          block.type === "tool_result"
            ? lane.calls.get(block.tool_use_id ?? "")
            : undefined;
        if (call === undefined || call.done) continue;
        const output =
          typeof block.content === "string"
            ? block.content
            : textOf(block.content ?? []);
        if (call.hidden === true) {
          call.done = true;
          if (block.is_error !== true) taskResult(lane, call, output);
          continue;
        }
        if (call.agent !== undefined) {
          if (launched) call.agent.background = true;
          if (agentId !== undefined) call.agent.taskId ??= agentId;
        }
        toolEnd(
          lane,
          call,
          block.is_error !== true ? "ok" : call.denied ? "denied" : "error",
          output,
        );
      }
    }

    // 자식 줄기의 user 메시지: 글이면 맡긴 일(prompt)이고 tool_result면 tool의 결과다.
    function onUser(lane: Lane, message: SdkMessage, content: Block[]) {
      if (message.uuid !== undefined) {
        if (lane.seen.has(message.uuid)) return;
        lane.seen.add(message.uuid);
      }
      const text = textOf(content);
      if (
        lane !== root &&
        text !== "" &&
        lane.prompts.some(
          (one) => one !== "" && (text === one || text.includes(one)),
        )
      )
        return;
      if (lane === root && isTaskNotification(text, message.origin)) return;
      // root에서 tool_result 말고 글이 오면 남이 넣은 것이다(사람 메시지는 이미 보낼 때 그렸다).
      const received =
        lane === root && text !== ""
          ? classifyReceived(text, message.origin)
          : null;
      if (received !== null)
        addReceived(root, received, now(), message.uuid ?? "");
      else if (lane !== root && text !== "") {
        const recovered = recoverClaudeMentions(text, cwd, knownAgents);
        addUser(
          lane,
          ids.newId("msg"),
          [
            {
              type: "text",
              text: recovered.text,
              ...(recovered.mentions === undefined
                ? {}
                : { mentions: recovered.mentions }),
            },
          ],
          now(),
          message.uuid ?? "",
        );
      } else onToolResults(lane, content, message.tool_use_result);
    }

    function onStream(lane: Lane, event: NonNullable<SdkMessage["event"]>) {
      if (event.type === "message_start") {
        lane.modelCall = ids.newId("mcl");
        lane.streamed.text = 0;
        lane.streamed.reasoning = 0;
        return;
      }
      const delta = event.delta;
      if (event.type !== "content_block_delta" || delta === undefined) return;
      const kind =
        delta.type === "text_delta"
          ? "text"
          : delta.type === "thinking_delta"
            ? "reasoning"
            : null;
      const text = kind === "text" ? delta.text : delta.thinking;
      if (kind === null || !text) return;
      lane.modelCall ??= ids.newId("mcl");
      lane.emit({
        type: "writing_streamed",
        turn: ensureTurn(lane),
        model_call: lane.modelCall,
        kind,
        offset: lane.streamed[kind],
        text,
        at: now(),
      });
      lane.streamed[kind] += text.length;
    }

    // 줄에 있던 메시지를 CLI가 가져갔다. steer(next)는 도는 turn에 끼어들 때만 steer이고, 쉬던 CLI가 읽으면 제 turn이다.
    // later·now는 늘 next_turn이다. CLI는 가까이 보낸 later 여럿을 한 turn으로 묶어(result는 마지막 member의 uuid) started를
    // 잇따라 내므로, 첫 메시지가 연 turn에 나머지가 붙는다. turn 상태만 보면 나머지가 모두 steer로 보인다.
    function onStarted(uuid: string) {
      const message = queued.get(uuid);
      if (message === undefined) return;
      queued.delete(uuid);
      uuidOfMessage.set(message.id, uuid);
      contentOfMessage.set(message.id, message.content);
      const steer = message.priority === "next" && root.turn !== null;
      const id = root.turn ?? startTurn(root);
      userOfTurn.set(id, message.id);
      publish({
        type: "message_taken",
        message: message.id,
        seq: ++root.seq,
        delivery: steer ? "steer" : "next_turn",
        turn: steer ? null : id,
      });
      publish({ type: "origin_set", message: message.id, origin: uuid });
    }

    // Claude CLI의 AI 제목(`ai-title`)은 첫 turn과 병렬로 생성돼 `result` 직후에는 아직 transcript에 안 쓰였을 수 있다.
    // `customTitle`(SDK가 `aiTitle` 포함)이 아직 없으면 짧은 간격으로 몇 번만 다시 읽어 두 번째 turn을 기다리지 않고 반영한다.
    const TITLE_POLL_DELAYS_MS = [1500, 3000, 5000] as const;
    let titled: string | null = null;
    let titleEpoch = 0;
    let titleTimer: ReturnType<typeof setTimeout> | null = null;
    function cancelTitlePoll() {
      titleEpoch += 1;
      if (titleTimer !== null) {
        clearTimeout(titleTimer);
        titleTimer = null;
      }
    }
    async function refreshTitle(pollStep?: number) {
      const target = cliSession;
      if (pollStep === undefined || pollStep === 0) cancelTitlePoll();
      const epoch = titleEpoch;
      try {
        const found = await sdk.getSessionInfo(target, { dir: cwd });
        if (closed || cliSession !== target || epoch !== titleEpoch) return;
        // SDK의 `summary`는 `customTitle`/`aiTitle`이 없으면 `lastPrompt`를 먼저 넣어 매 turn마다 제목이 마지막 프롬프트로 바뀐다.
        // `customTitle`(SDK가 `aiTitle` 포함) → `firstPrompt` → `summary` 순으로 읽는다.
        const customTitle = cleanCustomTitle(found?.customTitle);
        const title = found === undefined ? null : sessionTitleOf(found);
        if (title !== null && title !== titled) {
          titled = title;
          changed({ title });
        }
        if (customTitle === null && pollStep !== undefined) {
          const delay = TITLE_POLL_DELAYS_MS[pollStep];
          if (delay !== undefined) {
            titleTimer = setTimeout(() => {
              titleTimer = null;
              if (!closed && cliSession === target && epoch === titleEpoch) {
                void refreshTitle(pollStep + 1);
              }
            }, delay);
            titleTimer.unref?.();
          }
        }
      } catch {
        // 제목을 못 읽어도 대화는 이어진다.
      }
    }

    function onResult(message: SdkMessage) {
      const user = message.user_message_uuid;
      if (user !== undefined && shellUuids.delete(user)) return;
      // 보이지 않는 명령(`/goal`)의 result는 turn을 닫지 않는다. 그 명령이 일을 시작해 turn이 열렸으면 닫는다.
      if (user !== undefined && silent.delete(user) && root.turn === null)
        return;
      const usage = message.usage;
      totals.input += usage?.input_tokens ?? 0;
      totals.output += usage?.output_tokens ?? 0;
      totals.read += usage?.cache_read_input_tokens ?? 0;
      totals.write += usage?.cache_creation_input_tokens ?? 0;
      totals.turns += 1;
      cost.last = message.total_cost_usd ?? cost.last;
      if (root.turn !== null) {
        const ok =
          (message.subtype === "success" && message.is_error !== true) ||
          message.terminal_reason === "background_requested" ||
          message.terminal_reason === "max_turns";
        const stoppedByUser =
          stopping ||
          message.terminal_reason === "aborted_streaming" ||
          message.terminal_reason === "aborted_tools";
        endTurn(
          ok && !stopping ? "completed" : stoppedByUser ? "stopped" : "failed",
          ok || stoppedByUser
            ? undefined
            : harnessTurnError(
                message.result ??
                  message.errors?.join("; ") ??
                  message.subtype ??
                  "claude failed",
              ),
        );
      }
      void refreshContext();
      void refreshUsage();
      void refreshTitle(0);
    }

    // --- subagent, background task ------------------------------------------------------------
    const AGENT_STATE = {
      completed: "done",
      failed: "failed",
      stopped: "cancelled",
      killed: "cancelled",
    } as const;
    const TASK_STATE = {
      completed: "done",
      failed: "failed",
      stopped: "stopped",
      killed: "stopped",
    } as const;

    // subagent가 끝난 뒤 흘러오지 않은 글(마지막 답 등)을 transcript로 채운다. 이미 그린 uuid는 건너뛴다.
    async function fillChild(call: Call, taskId: string) {
      const lane = call.agent?.lane;
      if (lane === undefined || lane.dead) return;
      try {
        for (const one of await sdk.getSubagentMessages(cliSession, taskId, {
          dir: cwd,
        })) {
          if (lane.dead) return;
          const raw =
            (one.message as { content?: string | Block[] }).content ?? [];
          const blocks: Block[] =
            typeof raw === "string" ? [{ type: "text", text: raw }] : raw;
          const made: SdkMessage = { type: one.type, uuid: one.uuid };
          if (one.type === "assistant") onAssistant(lane, made, blocks);
          else onUser(lane, made, blocks);
        }
      } catch {
        // transcript를 못 읽어도 흘러온 만큼은 남는다.
      }
    }

    function agentByTask(taskId: string | undefined) {
      return [...agentCalls.values()].find(
        (one) => one.agent?.taskId === taskId,
      );
    }

    // task가 끝났다(task_updated의 status나 task_notification).
    function taskEnded(
      taskId: string,
      toolUseId: string | undefined,
      status: string,
      summary: string | undefined,
    ) {
      const call = agentCalls.get(toolUseId ?? "") ?? agentByTask(taskId);
      if (call?.agent !== undefined) {
        const state = AGENT_STATE[status as keyof typeof AGENT_STATE];
        if (state === undefined) return;
        const agent = call.agent;
        agent.taskId = taskId;
        liveAgents.delete(taskId);
        // task_updated와 task_notification이 둘 다 온다. 두 번째는 요약만 더한다.
        if (agent.detail.state !== "running") {
          if (summary !== undefined) setAgent(call, { last: summary });
          return;
        }
        setAgent(call, {
          state,
          last: summary ?? agent.detail.last,
        });
        void fillChild(call, taskId).then(() => {
          if (agent.lane.turn !== null && !agent.lane.dead)
            closeLane(
              agent.lane,
              state === "done"
                ? "completed"
                : state === "failed"
                  ? "failed"
                  : "stopped",
              state === "failed"
                ? harnessTurnError(summary ?? "The subagent failed.")
                : undefined,
            );
        });
        return;
      }
      const task = taskList.get(taskId);
      const state = TASK_STATE[status as keyof typeof TASK_STATE];
      if (task !== undefined && state !== undefined) {
        taskList.set(taskId, { ...task, state });
        publishTasks();
      }
    }

    // subagent 안에서 띄운 task인가. 그 tool 줄이 자식 줄기에 있거나 SDK가 부모 task를 알려 준다.
    function inChild(message: SdkMessage): boolean {
      if (childTasks.has(message.task_id ?? "")) return true;
      const useId = message.tool_use_id ?? "";
      return (
        message.parent_task_id !== undefined ||
        [...lanes.values()].some((one) => one.calls.has(useId))
      );
    }

    function onTask(message: SdkMessage) {
      const taskId = message.task_id ?? "";
      // SendMessage로 끝난 subagent를 깨우면 task_started·task_progress의 tool_use_id는 SendMessage id고 task_id가 원래 subagent id다.
      const call =
        agentCalls.get(message.tool_use_id ?? "") ?? agentByTask(taskId);
      switch (message.subtype) {
        case "task_started":
          if (call?.agent !== undefined) {
            const agent = call.agent;
            const startedAt = now();
            const resumed = agent.detail.state !== "running";
            if (agent.detail.child === null) lanes.set(agent.useId, agent.lane);
            if (resumed) {
              agent.background = true;
              setAgent(call, {
                state: "running",
                started_at: startedAt,
                last: null,
                ...(agent.detail.child === null ? { child: agent.useId } : {}),
              });
              ensureTurn(agent.lane);
            } else {
              setAgent(call, {
                started_at: startedAt,
                ...(agent.detail.child === null ? { child: agent.useId } : {}),
              });
            }
            agent.taskId = taskId;
            liveAgents.add(taskId);
            if (message.prompt) {
              agent.lane.prompts.push(message.prompt);
              addUser(
                agent.lane,
                ids.newId("msg"),
                [{ type: "text", text: message.prompt }],
                startedAt,
                "",
              );
            }
          } else if (inChild(message)) {
            // subagent의 background task는 root 대화에 알리지 않는다(TUI도 main view에 내지 않는다).
            childTasks.add(taskId);
          } else {
            info(`Started: ${message.description ?? ""}`);
          }
          return;
        case "task_progress":
          if (call?.agent !== undefined)
            setAgent(call, {
              last:
                message.summary ??
                message.description ??
                message.last_tool_name ??
                call.agent.detail.last,
            });
          return;
        case "task_updated":
          if (message.patch?.status !== undefined)
            taskEnded(taskId, undefined, message.patch.status, undefined);
          return;
        case "task_notification":
          taskEnded(
            taskId,
            message.tool_use_id,
            message.status ?? "",
            message.summary,
          );
          // subagent는 tool 줄이 보인다. 그 밖의 task만 알린다.
          if (
            call?.agent === undefined &&
            agentByTask(taskId) === undefined &&
            !inChild(message)
          )
            info(
              `${message.summary ?? "A background task"} (${message.status ?? "done"})`,
            );
          return;
        default:
          return;
      }
    }

    function onTasksChanged(message: SdkMessage) {
      const present = new Set<string>();
      for (const one of message.tasks ?? []) {
        const type = one.task_type ?? "";
        // subagent는 tool 줄 하나로만 보인다(task로 또 올리지 않는다).
        if (type.endsWith("agent")) continue;
        present.add(one.task_id);
        if (!taskList.has(one.task_id))
          taskList.set(one.task_id, {
            id: one.task_id,
            kind:
              type.includes("bash") || type.includes("shell")
                ? "shell"
                : "other",
            description: one.description ?? "",
            state: "running",
            started_at: now(),
            output: null,
          });
      }
      // 알림 없이 목록에서 빠진 task는 끝난 것으로 둔다.
      for (const [id, one] of taskList)
        if (one.state === "running" && !present.has(id))
          taskList.set(id, { ...one, state: "done" });
      publishTasks();
    }

    function onRateLimit(message: SdkMessage) {
      const info_ = message.rate_limit_info;
      if (info_ === undefined) return;
      let missingPercent = false;
      const set = (
        type: string,
        utilization: number | undefined,
        resetsAt: number | undefined,
      ) => {
        const previous = limits.get(type);
        const used_percent =
          utilization === undefined
            ? (previous?.used_percent ?? null)
            : Math.max(0, Math.min(100, Math.round(utilization * 1000) / 10));
        if (used_percent === null) missingPercent = true;
        limits.set(type, {
          id: type,
          label: LIMIT_LABELS[type] ?? type,
          // utilization은 0-1, resetsAt은 초다(녹화).
          used_percent,
          left: previous?.left ?? null,
          resets_at:
            resetsAt === undefined
              ? (previous?.resets_at ?? null)
              : new Date(resetsAt * 1000).toISOString(),
        });
      };
      const warn = (
        type: string,
        status: string | undefined,
        utilization: number | undefined,
        resetsAt: number | undefined,
      ) => {
        if (status === undefined) return;
        // 서버는 낮은 문턱부터 allowed_warning을 보낸다. CLI TUI처럼 70% 밑에서는 알리지 않는다.
        const level =
          status === "rejected"
            ? "rejected"
            : status === "allowed_warning" &&
                (utilization === undefined || utilization >= WARN_FROM)
              ? "warning"
              : "none";
        if (limitStatus.get(type) === level) return;
        limitStatus.set(type, level);
        if (level === "none") return;
        const name = LIMIT_NAMES[type] ?? type.replaceAll("_", " ");
        const resets =
          resetsAt === undefined
            ? ""
            : ` It resets ${whenOf(resetsAt * 1000)}.`;
        info(
          level === "rejected"
            ? `You've hit your ${name} limit.${resets}`
            : utilization === undefined
              ? `You're close to your ${name} limit.${resets}`
              : `You've used ${Math.round(utilization * 100)}% of your ${name} limit.${resets}`,
          "warning",
        );
      };
      const windows = Object.entries(info_.unifiedWindows ?? {});
      for (const [type, one] of windows)
        set(type, one.utilization, one.resetsAt);
      const type = info_.rateLimitType ?? "default";
      if (windows.length === 0) set(type, info_.utilization, info_.resetsAt);
      changed({ usage: usageNow() });
      if (missingPercent) void refreshUsage();
      // 창마다 실린 status를 쓰고, 맨 위 status는 rateLimitType 창의 것이다.
      const statuses = new Map(
        windows.map(([one, window]) => [one, window.status]),
      );
      if (info_.status !== "allowed" || !statuses.has(type))
        statuses.set(type, info_.status);
      for (const [one, status] of statuses) {
        const window = info_.unifiedWindows?.[one];
        warn(
          one,
          status,
          window?.utilization ?? (one === type ? info_.utilization : undefined),
          window?.resetsAt ?? (one === type ? info_.resetsAt : undefined),
        );
      }
    }

    // 초기화 시각. 하루 안이면 시각만, 넘으면 요일을 붙인다.
    function whenOf(ms: number): string {
      const at = new Date(ms);
      const time = at.toLocaleTimeString(undefined, {
        hour: "2-digit",
        minute: "2-digit",
      });
      return ms - clock.nowMs() < 86_400_000
        ? `at ${time}`
        : `${at.toLocaleDateString(undefined, { weekday: "short" })} at ${time}`;
    }

    function onSystem(message: SdkMessage) {
      switch (message.subtype) {
        case "init": {
          if (message.session_id && message.session_id !== cliSession) {
            cliSession = message.session_id;
            changed({ cli_session: cliSession });
          }
          if (message.skills !== undefined) skills = message.skills;
          if (message.plugins !== undefined)
            plugins = message.plugins.map((one) => one.name);
          if (message.fast_mode_state !== undefined)
            fastState = message.fast_mode_state;
          if (message.terminal_slash_commands !== undefined)
            terminalCommands = new Set(message.terminal_slash_commands);
          publishCommands();
          if (message.permissionMode) setMode(message.permissionMode);
          const effortBefore = initEffort;
          if (message.effort !== undefined) initEffort = message.effort;
          if (
            (message.model && message.model !== modelId) ||
            initEffort !== effortBefore
          ) {
            if (message.model) modelId = message.model;
            changed({ model: currentModel() });
          }
          return;
        }
        case "status":
          if (message.permissionMode) setMode(message.permissionMode);
          if (message.status === "compacting")
            info("Compacting the conversation…");
          else if (message.compact_result === "failed")
            info(
              `Compaction failed${message.compact_error ? `: ${message.compact_error}` : ""}`,
              "warning",
            );
          return;
        case "compact_boundary": {
          const meta = message.compact_metadata;
          if (meta !== undefined)
            info(
              `Compacted the conversation: ${meta.pre_tokens} → ${meta.post_tokens ?? "?"} tokens`,
            );
          return;
        }
        case "local_command_output":
          commandOutput(lastCommand, message.content ?? "");
          return;
        case "informational":
          info(
            message.content ?? "",
            message.level === "warning" ? "warning" : "info",
          );
          return;
        case "notification":
          info(message.text ?? "");
          return;
        case "model_refusal_fallback":
          info(
            `The model refused; falling back from ${message.original_model ?? "?"} to ${message.fallback_model ?? "?"}.`,
            "warning",
          );
          return;
        case "hook_response":
          // 실패한 hook만 알린다.
          if (message.outcome === "error")
            info(
              `Hook ${message.hook_name ?? ""} failed: ${message.stderr || message.output || ""}`,
              "warning",
            );
          return;
        case "commands_changed":
          rawCommands = message.commands ?? rawCommands;
          publishCommands();
          return;
        case "api_retry":
          info(
            `Retrying the request (${message.attempt ?? "?"}/${message.max_retries ?? "?"})`,
            "warning",
          );
          return;
        case "permission_denied":
          info(
            `Permission denied for ${message.tool_name ?? "a tool"}: ${(message as { message?: unknown }).message ?? ""}`,
            "warning",
          );
          return;
        case "background_tasks_changed":
          onTasksChanged(message);
          return;
        case "session_title_changed": {
          const title = cleanCustomTitle(message.title);
          if (title !== null && title !== titled) {
            titled = title;
            cancelTitlePoll();
            changed({ title });
          }
          return;
        }
        case "task_started":
        case "task_progress":
        case "task_updated":
        case "task_notification":
          onTask(message);
          return;
        default:
          return;
      }
    }

    function onMessage(message: SdkMessage) {
      // subagent의 메시지는 그 Agent tool 줄의 자식 대화로 간다. 버린 줄기의 늦은 메시지는 버린다.
      const parent = message.parent_tool_use_id;
      const lane = parent ? lanes.get(parent) : root;
      if (lane === undefined || lane.dead) return;
      const content = message.message?.content;
      switch (message.type) {
        case "stream_event":
          if (message.event !== undefined) onStream(lane, message.event);
          return;
        case "assistant":
          if (Array.isArray(content)) onAssistant(lane, message, content);
          return;
        case "user":
          if (Array.isArray(content)) {
            onUser(lane, message, content);
          } else if (message.isReplay && typeof content === "string") {
            // 명령이 되돌려 주는 `<local-command-stdout>`(오류는 stderr) 글이다. `/compact`는 compact_boundary가 따로 알린다.
            const out =
              /<local-command-stdout>([\s\S]*?)<\/local-command-stdout>/.exec(
                content,
              );
            const err =
              /<local-command-stderr>([\s\S]*?)<\/local-command-stderr>/.exec(
                content,
              );
            if (out !== null) commandOutput(lastCommand, out[1] ?? "");
            if (err !== null) info(err[1] ?? "", "warning");
          }
          return;
        case "result":
          onResult(message);
          return;
        case "rate_limit_event":
          onRateLimit(message);
          return;
        case "active_goal":
          changed({
            goal:
              message.value == null
                ? null
                : {
                    objective: message.value.condition,
                    status: "active",
                    detail: oneLine(
                      `${message.value.iterations} iterations${message.value.last_reason ? `: ${message.value.last_reason}` : ""}`,
                      500,
                    ),
                  },
          });
          return;
        case "command_lifecycle":
          if (message.state === "started" && message.command_uuid)
            onStarted(message.command_uuid);
          return;
        case "system":
          onSystem(message);
          return;
        default:
          return;
      }
    }

    // transcript의 원본 줄이다. getSessionMessages가 주지 않는 줄(cost-state, usage, origin)을 SDK가 읽는 길(importSessionToStore)로
    // 메모리 store에 받는다.
    async function readEntries(id: string) {
      const entries: SessionStoreEntry[] = [];
      try {
        await sdk.importSessionToStore(
          id,
          {
            append: async (key, batch) => {
              if (key.subpath === undefined) entries.push(...batch);
            },
            load: async () => null,
          },
          { dir: cwd, includeSubagents: false },
        );
      } catch {
        // 곁다리다(alpha API). 못 읽어도 다시 그린 대화를 실패로 만들지 않는다.
      }
      return entries;
    }

    // 합계와 비용을 되살린다. cost-state(CLI가 resume에 쓰는 session 누적)가 있으면 그것이고, 없으면 assistant 메시지의 usage를 합한다.
    function restoreUsage(entries: SessionStoreEntry[]) {
      const state = entries.findLast((one) => one.type === "cost-state") as
        | { totalCostUSD?: number; modelUsage?: Record<string, ModelTokens> }
        | undefined;
      if (state !== undefined) {
        for (const one of Object.values(state.modelUsage ?? {})) {
          totals.input += one.inputTokens ?? 0;
          totals.output += one.outputTokens ?? 0;
          totals.read += one.cacheReadInputTokens ?? 0;
          totals.write += one.cacheCreationInputTokens ?? 0;
        }
        cost = { base: 0, last: state.totalCostUSD ?? 0 };
      } else {
        // 같은 API 메시지가 content block마다 줄로 반복된다.
        const seen = new Set<string>();
        for (const one of entries) {
          const message = one.message as
            | { id?: string; usage?: SdkUsage }
            | undefined;
          if (one.type !== "assistant" || message?.usage === undefined)
            continue;
          const key = `${message.id}:${String(one.requestId)}`;
          if (seen.has(key)) continue;
          seen.add(key);
          totals.input += message.usage.input_tokens ?? 0;
          totals.output += message.usage.output_tokens ?? 0;
          totals.read += message.usage.cache_read_input_tokens ?? 0;
          totals.write += message.usage.cache_creation_input_tokens ?? 0;
        }
      }
      changed({ usage: usageNow() });
    }

    // 앞 대화는 resume이 다시 흘리지 않아 transcript를 읽어 같은 길로 그린다. 사람 메시지마다 turn 하나다.
    // 옛 turn의 갱신은 실행기가 새 turn의 출력과 완료로 받지 않도록 snapshot으로 한 번에 반영한다.
    // subagent의 대화는 다시 그리지 않는다(Agent tool 줄만 남고 `child`는 null이다).
    async function replay(id: string) {
      const updates: AcpUpdate[] = [];
      replayUpdates = updates;
      try {
        const list = await sdk.getSessionMessages(id, { dir: cwd });
        // getSessionMessages는 줄의 origin을 주지 않아 원본 줄에서 uuid로 찾는다.
        const entries = await readEntries(id);
        await agentsReady;
        const originOf = new Map(
          entries.map((one) => [one.uuid, one.origin as TranscriptOrigin]),
        );
        const toolResultOf = new Map(
          entries.map((one) => [
            one.uuid,
            (one as { toolUseResult?: unknown }).toolUseResult,
          ]),
        );
        const blocksOf = (message: (typeof list)[number]): Block[] => {
          const raw =
            (message.message as { content?: string | Block[] }).content ?? [];
          return typeof raw === "string" ? [{ type: "text", text: raw }] : raw;
        };
        for (let at = 0; at < list.length; at++) {
          const message = list[at];
          if (message === undefined || message.parent_tool_use_id) continue;
          const blocks = blocksOf(message);
          if (message.type === "assistant") {
            onAssistant(
              root,
              { type: "assistant", uuid: message.uuid },
              blocks,
            );
            continue;
          }
          const text = textOf(blocks);
          const images = blocks.filter((one) => one.type === "image");
          if (text === "" && images.length === 0) {
            onToolResults(root, blocks, toolResultOf.get(message.uuid));
            continue;
          }
          // 사람이 멈춘 자리에 CLI가 user 글로 남기는 표시다. 사람 메시지가 아니라 그 turn이 멈췄다는 뜻이다.
          if (INTERRUPTED.test(text)) {
            onToolResults(root, blocks, toolResultOf.get(message.uuid));
            if (root.turn !== null) endTurn("stopped");
            continue;
          }
          if (root.turn !== null) endTurn("completed");
          const bash = /^<bash-input>([\s\S]*?)<\/bash-input>/.exec(text);
          if (bash !== null) {
            // TUI의 `!`도 같은 꼴로 남는다: 바로 뒤 user entry가 출력이다.
            const next = list[at + 1];
            const after = next?.type === "user" ? textOf(blocksOf(next)) : "";
            const isOutput = /^<bash-std(out|err)>/.test(after);
            if (isOutput) at++;
            const part = (tag: string) =>
              new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(after)?.[1] ??
              "";
            const command = bash[1] ?? "";
            shellEnd(
              shellStart(command),
              command,
              part("bash-stdout") + part("bash-stderr"),
              "ok",
            );
            continue;
          }
          const flags = message as {
            is_meta?: boolean;
            isCompactSummary?: boolean;
          };
          // compact가 남긴 요약은 사람 메시지가 아니다. 그 앞 대화는 이 목록에 없다.
          if (flags.isCompactSummary === true) {
            info("Compacted the conversation");
            continue;
          }
          // TUI에서 친 `/` 명령과 그 출력도 user entry로 남는다. live처럼 명령 출력으로 그린다.
          const command = /^\s*<command-name>\/?([^<]*)<\/command-name>/.exec(
            text,
          );
          if (command !== null) {
            lastCommand = (command[1] ?? "").trim();
            continue;
          }
          const local =
            /^\s*<local-command-(stdout|stderr)>([\s\S]*?)<\/local-command-\1>/.exec(
              text,
            );
          if (local !== null) {
            const body = local[2] ?? "";
            if (local[1] === "stderr") info(body, "warning");
            else commandOutput(lastCommand, body);
            continue;
          }
          const origin = originOf.get(message.uuid);
          // live처럼 줄로 그리지 않는다. 끝남은 Agent 줄과 task가 보인다.
          if (isTaskNotification(text, origin)) continue;
          const received = classifyReceived(text, origin);
          if (received !== null) {
            addReceived(root, received, now(), message.uuid);
          } else if (flags.is_meta === true) {
            continue;
          } else {
            const pictures = await replayImages(
              terminal,
              images.map((one) => {
                const source = (
                  one as { source?: { data?: string; media_type?: string } }
                ).source;
                return { data: source?.data, mimeType: source?.media_type };
              }),
            );
            const notes = images.length - pictures.length;
            const acted = readAction(text, book);
            const recovered = recoverClaudeMentions(
              acted?.text ?? text,
              cwd,
              knownAgents,
            );
            const shown = [recovered.text, ...Array(notes).fill(IMAGE_NOTE)]
              .filter((one) => one !== "")
              .join("\n");
            const mentions =
              recovered.text === "" ? undefined : recovered.mentions;
            const id = ids.newId("msg");
            if (acted !== null) {
              actionOfMessage.set(id, {
                cli: [{ type: "text", text }],
                ref: acted.ui_action,
              });
            }
            addUser(
              root,
              id,
              [
                ...pictures,
                ...(shown === ""
                  ? []
                  : [
                      {
                        type: "text" as const,
                        text: shown,
                        ...(mentions === undefined ? {} : { mentions }),
                      },
                    ]),
              ],
              now(),
              message.uuid,
              acted?.ui_action,
            );
          }
          totals.turns += 1;
        }
        if (root.turn !== null) endTurn("completed");
        restoreUsage(entries);
        // 마지막으로 쓴 mode. init이 오기 전까지만 쓴다.
        const last = entries.findLast(
          (one) => one.type === "permission-mode",
        ) as { permissionMode?: string } | undefined;
        if (last?.permissionMode !== undefined && carry.mode === null)
          changed({ mode: last.permissionMode });
      } catch (cause) {
        endTurn("failed", {
          code: "internal",
          message: `Could not read the earlier conversation: ${cause instanceof Error ? cause.message : String(cause)}`,
        });
      } finally {
        replayUpdates = null;
        if (!closed && updates.length > 0) {
          if (session.commit !== undefined) session.commit(updates);
          else for (const update of updates) session.publish(update);
        }
      }
      void refreshTitle();
    }

    // --- query ------------------------------------------------------------------------------
    let live!: Live;

    function open(
      from: {
        resume?: string;
        sessionId?: string;
        resumeSessionAt?: string;
        fork?: boolean;
      },
      // 이 query가 메시지를 하나도 내지 못하고 끝나면 부른다(rewind·fork가 앞 session으로 돌아간다).
      onNoStart?: (reason: string) => void,
    ): Live {
      const input = inputQueue();
      let onExit: () => void = () => {};
      const exited = new Promise<void>((resolve) => {
        onExit = resolve;
      });
      const bypass =
        !questionOnly &&
        parsedArgs.skipPermissions &&
        (carry.mode === null || carry.mode === "bypassPermissions");
      const mode = questionOnly
        ? "dontAsk"
        : bypass
          ? "bypassPermissions"
          : carry.mode !== null && PASSABLE_MODES.has(carry.mode)
            ? carry.mode
            : null;
      const hasExtraArgs = Object.keys(parsedArgs.extraArgs).length > 0;
      const options: Options = {
        cwd,
        // SDK가 host `process.env`를 복사해 login shell env를 덮지 않도록 빈 객체로 시작해 SDK 주입 env만 받는다.
        env: {},
        // 사람 PATH의 `claude`. 번들 사본은 받지 않는다(root overrides).
        pathToClaudeCodeExecutable: "claude",
        settingSources: questionOnly ? [] : ["user", "project", "local"],
        systemPrompt: { type: "preset", preset: "claude_code" },
        includePartialMessages: true,
        // interrupt가 background task를 죽이지 않게 한다. task는 따로 멈춘다.
        perTaskStopAffordance: true,
        enableFileCheckpointing: !questionOnly,
        canUseTool: questionOnly
          ? async () => ({
              behavior: "deny",
              message: "Side questions use the existing conversation only.",
            })
          : canUseTool,
        ...(from.resume === undefined ? {} : { resume: from.resume }),
        ...(from.sessionId === undefined ? {} : { sessionId: from.sessionId }),
        ...(from.resumeSessionAt === undefined
          ? {}
          : { resumeSessionAt: from.resumeSessionAt }),
        ...(from.fork === true ? { forkSession: true } : {}),
        ...(carry.model === null ? {} : { model: carry.model }),
        ...(carry.effort === null
          ? {}
          : { effort: carry.effort as NonNullable<Options["effort"]> }),
        ...(mode === null
          ? {}
          : { permissionMode: mode as NonNullable<Options["permissionMode"]> }),
        ...(bypass ? { allowDangerouslySkipPermissions: true } : {}),
        ...(hasExtraArgs && !questionOnly
          ? { extraArgs: parsedArgs.extraArgs }
          : {}),
        // flag 층의 설정이라 사람의 설정 file에는 쓰이지 않는다.
        ...(carry.fast === null ? {} : { settings: { fastMode: carry.fast } }),
        ...(carry.thinking === false ? { thinking: { type: "disabled" } } : {}),
        // lophn 팀원·agent는 `lophn`을 부를 Bash를 허락한다.
        ...(questionOnly || (carry.rules.size === 0 && member === undefined)
          ? {}
          : {
              allowedTools: [
                ...carry.rules,
                ...(member === undefined ? [] : [LOPHN_BASH]),
              ],
            }),
        ...(questionOnly || carry.dirs.size === 0
          ? {}
          : { additionalDirectories: [...carry.dirs] }),
        ...(sideChat === undefined ? {} : { persistSession: false }),
        ...(questionOnly
          ? {
              tools: [],
              disallowedTools: ["*"],
              strictMcpConfig: true,
              mcpServers: {},
              verbatimPrompts: true,
              settings: {
                disableAllHooks: true,
                ...(carry.fast === null ? {} : { fastMode: carry.fast }),
              },
            }
          : {}),
        spawnClaudeCodeProcess(spawnOptions: SpawnOptions) {
          const proc = spawn(spawnOptions.command, spawnOptions.args, {
            ...(spawnOptions.cwd === undefined
              ? {}
              : { cwd: spawnOptions.cwd }),
            env: childEnv(spawnOptions),
          });
          proc.onStderr((text) => {
            stderrTail = (stderrTail + text).slice(-500);
          });
          proc.onExit(onExit);
          spawnFailed = proc.pid === undefined;
          spawnError = proc.startError;
          if (spawnFailed) onExit();
          return spawned(proc);
        },
      };
      const q = sdk.query({ prompt: input, options }) as Cancelable;
      const me: Live = { q, input, exited, retired: false };
      void (async () => {
        let got = false;
        try {
          for await (const message of q) {
            if (me.retired || closed) return;
            got = true;
            onMessage(message as unknown as SdkMessage);
          }
          if (!me.retired && !closed) {
            if (!got) onNoStart?.("claude exited.");
            failure("claude exited.");
          }
        } catch (cause) {
          if (!me.retired && !closed) {
            const reason =
              cause instanceof Error ? cause.message : String(cause);
            if (!got) onNoStart?.(reason);
            failure(reason);
          }
        }
      })();
      return me;
    }

    function failure(reason: string) {
      dead = {
        code: "unavailable",
        message: redactCredentials(
          stderrTail === "" ? reason : `${reason}\n${stderrTail.trim()}`,
        ),
      };
      endTurn("failed", dead);
    }

    // rewind·fork: query를 바꾼다. 옛 query는 먼저 내보내(남은 메시지는 버린다) 도는 turn과 줄을 닫고, 끝난 뒤에 새 것을 연다.
    function retire(): Live {
      const old = live;
      old.retired = true;
      shellOutbox.length = 0;
      killShells();
      if (root.turn !== null) endTurn("stopped");
      // process가 끝나면 background subagent와 task도 끝난다.
      for (const call of agentCalls.values()) {
        if (call.agent?.detail.state === "running")
          setAgent(call, { state: "cancelled" });
        if (call.agent !== undefined) call.agent.lane.dead = true;
      }
      agentCalls.clear();
      childTasks.clear();
      lanes.clear();
      liveAgents.clear();
      let stoppedTask = false;
      for (const [id, one] of taskList) {
        if (one.state !== "running") continue;
        taskList.set(id, { ...one, state: "stopped" });
        stoppedTask = true;
      }
      if (stoppedTask) publishTasks();
      for (const [uuid, one] of queued) {
        queued.delete(uuid);
        publish({ type: "message_removed", message: one.id });
      }
      return old;
    }
    // `undo`가 있으면(rewind·fork) 새 CLI가 뜨지 못했을 때 앞 session과 숨긴 구간으로 돌아간다.
    // "떴다"의 표지는 그 query의 첫 메시지다. query()가 바로 던져도 같은 길이고, 그때 false를 돌려준다.
    async function reopen(
      old: Live,
      from: Parameters<typeof open>[0],
      undo?: { what: string; hidden: string | undefined; note: string },
    ): Promise<boolean> {
      old.input.end();
      old.q.close();
      await old.exited;
      const before = { cliSession, empty };
      const restore =
        undo === undefined
          ? undefined
          : (reason: string) => {
              cliSession = before.cliSession;
              empty = before.empty;
              changed({ cli_session: cliSession });
              if (undo.hidden !== undefined)
                publish({ type: "hidden_restored", hidden: undo.hidden });
              info(
                `${undo.what} did not happen: claude could not open the new session (${reason}). The earlier session is kept.${undo.note}`,
                "warning",
              );
            };
      // 새 query가 죽은 CLI의 자리를 잇는다.
      dead = null;
      try {
        live = open(from, restore);
      } catch (cause) {
        if (restore === undefined) throw cause;
        const reason = cause instanceof Error ? cause.message : String(cause);
        restore(reason);
        // 다음 send의 revive가 앞 session을 연다.
        failure(reason);
        return false;
      }
      empty = from.resume === undefined;
      cliSession = from.sessionId ?? from.resume ?? cliSession;
      changed({ cli_session: cliSession });
      // resume한 CLI는 session의 cost-state를 이어 받아 total_cost_usd가 session 누적이다. 새 session은 0부터다.
      const total = cost.base + cost.last;
      cost =
        from.resume === undefined
          ? { base: total, last: 0 }
          : { base: 0, last: total };
      return true;
    }

    live = open(
      resumable
        ? { resume }
        : forkable
          ? { resume: forkFrom, fork: true }
          : { sessionId: cliSession },
    );
    // SDK가 query() 안에서 바로 process를 띄운다.
    if (spawnFailed) {
      live.q.close();
      return {
        ok: false,
        error: (await spawnError) ?? {
          code: "not_found",
          message: "`claude` was not found on PATH.",
        },
      } satisfies Result<never>;
    }

    // CLI를 띄운 뒤라 여기서 던지면 CLI가 남는다.
    try {
      defaults = settingsDefaults(
        await settingsFiles(
          sdk,
          cwd,
          terminal?.env[CLAUDE_CONFIG_DIR_ENV] ?? sdk.userDir,
        ),
      );
      changed({
        title: null,
        cli_session: forkable ? null : cliSession,
        capabilities:
          sideChat === undefined
            ? { ...CAPABILITIES, side_chat: true }
            : {
                ...CAPABILITIES,
                commands: false,
                compact: !questionOnly,
                fork: false,
                rewind: false,
                rewind_files: false,
                rename: false,
                resume: false,
                goal: false,
                mode: !questionOnly,
                shell: !questionOnly,
                ...(questionOnly
                  ? {
                      mention_items: false,
                      stop_child: false,
                      tasks: false,
                      background: false,
                    }
                  : {}),
              },
        ...(sideChat === undefined ? {} : { side_chat: sideChat }),
        models: [],
        model: null,
        modes: MODES.map(([id, label]) => ({ id, label, description: null })),
        mode: questionOnly ? "dontAsk" : (carry.mode ?? defaults.mode),
        commands: [],
        usage: null,
        toggles: [],
        goal: null,
        roles: null,
        harness: "claude",
      });
    } catch (cause) {
      closed = true;
      live.input.end();
      live.q.close();
      return {
        ok: false,
        error: {
          code: "internal",
          message: redactCredentials(
            cause instanceof Error ? cause.message : String(cause),
          ),
        },
      } satisfies Result<never>;
    }
    if (sideChat !== undefined) {
      try {
        await bounded(live.q.initializationResult(), "side conversation");
      } catch (cause) {
        closed = true;
        live.input.end();
        live.q.close();
        return {
          ok: false,
          error: {
            code: "unavailable",
            message: redactCredentials(
              cause instanceof Error ? cause.message : String(cause),
            ),
          },
        };
      }
    }
    // 목록은 첫 메시지 전에도 읽힌다.
    agentsReady = bounded(live.q.supportedAgents(), "agent list", 5_000)
      .then((list) => {
        rawAgents = list;
        knownAgents = new Set(
          list.map((one) => one.name).filter((name) => name !== ""),
        );
      })
      .catch(() => {});
    void (async () => {
      try {
        models = await bounded(live.q.supportedModels(), "model list");
        publishModels();
        rawCommands = await bounded(live.q.supportedCommands(), "command list");
        publishCommands();
      } catch {
        // 목록을 못 읽어도 대화는 이어진다.
      }
      await Promise.all([refreshContext(), refreshUsage()]);
    })();

    const ready = resumable ? replay(resume) : Promise.resolve();

    // --- 사람 입력 ------------------------------------------------------------------------------
    function userMessage(
      uuid: string,
      content: string | unknown[],
      priority?: "now" | "next" | "later",
      appendOnly = false,
    ): SDKUserMessage {
      return {
        type: "user",
        message: { role: "user", content },
        parent_tool_use_id: null,
        uuid: uuid as SDKUserMessage["uuid"],
        ...(priority === undefined ? {} : { priority }),
        // transcript에만 붙이고 turn을 열지 않는다. 글은 `@path`·slash 명령으로 읽지 않는다.
        ...(appendOnly ? { shouldQuery: false, client_composed: true } : {}),
      } as SDKUserMessage;
    }

    // --- `!` shell ------------------------------------------------------------------------------
    // 사람 쪽 tool 줄(`by: "user"`)이다. 도는 동안 출력은 adapter가 쌓았다가 끝날 때 body에 싣는다.
    function shellStart(command: string): string {
      const id = ids.newId("tcl");
      root.emit({
        type: "tool_started",
        item: {
          kind: "tool",
          id,
          seq: ++root.seq,
          at: now(),
          by: "user",
          turn: root.turn,
          tool: "shell",
          category: "command",
          title: oneLine(command.split("\n")[0] ?? "", 120),
          state: "running",
          duration_ms: null,
          detail: { kind: "generic" },
          body: toolBody(command, null),
        },
      });
      return id;
    }
    function shellEnd(
      id: string,
      command: string,
      output: string,
      state: "ok" | "error" | "cancelled",
    ) {
      root.emit({
        type: "tool_ended",
        tool_call: id,
        state,
        at: now(),
        detail: null,
        body: toolBody(command, output),
      });
    }
    // 끝난 결과를 model이 다음 turn에 보게 transcript에 붙인다. 도는 turn이 있으면 그 turn이 끝난 뒤에 넣는다.
    function flushShell() {
      if (root.turn !== null || dead !== null || closed) return;
      for (const one of shellOutbox.splice(0)) {
        const input = uuidOf(ids);
        const output = uuidOf(ids);
        shellUuids.add(input).add(output);
        empty = false;
        live.input.push(
          userMessage(
            input,
            `<bash-input>${one.command}</bash-input>`,
            undefined,
            true,
          ),
        );
        live.input.push(
          userMessage(
            output,
            `<bash-stdout>${one.out}</bash-stdout><bash-stderr>${one.err}</bash-stderr>`,
            undefined,
            true,
          ),
        );
      }
    }
    // 명령마다 새 shell이라 `cd`가 이어지지 않는다. 끝난 cwd를 stdout 끝에 표시해 읽고 다음 `!`가 거기서 돈다.
    let shellCwd = cwd;
    const CWD_MARK = "\n:lophn-cwd:";
    function runShell(command: string) {
      const id = shellStart(command);
      const target = resolveShell(
        sdk.platform ?? process.platform,
        sdk.env ?? process.env,
        sdk.exists ?? existsSync,
        command,
        CWD_MARK,
      );
      const proc = spawn(target.command, target.args, {
        cwd: shellCwd,
        env: {
          ...(member === undefined ? {} : PERSON_SHELL_ENV),
          // `!`로 띄운 중첩 harness CLI가 이 탭의 hook을 쏘지 않게 끊는다.
          [TERMINAL_HOOK_ENV]: "",
        },
      });
      const entry = { proc, killed: false };
      shells.set(id, entry);
      const cap = ACP_TOOL_BODY_LIMIT * 2;
      let out = "";
      let err = "";
      // 출력이 cap을 넘으면 out에서 표시가 잘리므로 끝만 따로 둔다.
      let tail = "";
      let pendingOut = "";
      let sawMark = false;
      let streamed = 0;
      const emitChunk = (chunk: string) => {
        if (chunk === "" || streamed >= ACP_TOOL_BODY_LIMIT) return;
        const piece = chunk.slice(0, ACP_TOOL_BODY_LIMIT - streamed);
        streamed += piece.length;
        root.emit({
          type: "tool_body_appended",
          tool_call: id,
          part: "output",
          text: piece,
        });
      };
      proc.onStdout((text) => {
        out = (out + text).slice(0, cap);
        tail = (tail + text).slice(-8192);
        if (sawMark) return;
        pendingOut += text;
        const mark = pendingOut.indexOf(CWD_MARK);
        if (mark >= 0) {
          emitChunk(pendingOut.slice(0, mark));
          pendingOut = "";
          sawMark = true;
          return;
        }
        const hold = holdBack(pendingOut, CWD_MARK);
        const ready = pendingOut.slice(0, pendingOut.length - hold);
        pendingOut = pendingOut.slice(pendingOut.length - hold);
        emitChunk(ready);
      });
      proc.onStderr((text) => {
        err = (err + text).slice(0, cap);
        emitChunk(text);
      });
      proc.onExit((code) => {
        shells.delete(id);
        if (!sawMark && pendingOut !== "") {
          emitChunk(pendingOut);
          pendingOut = "";
        }
        const mark = tail.lastIndexOf(CWD_MARK);
        if (mark >= 0 && !entry.killed)
          shellCwd = tail.slice(mark + CWD_MARK.length).trim() || shellCwd;
        const cut = out.lastIndexOf(CWD_MARK);
        if (cut >= 0) out = out.slice(0, cut);
        shellEnd(
          id,
          command,
          err === "" ? out : out === "" ? err : `${out}\n${err}`,
          entry.killed ? "cancelled" : code === 0 ? "ok" : "error",
        );
        if (!entry.killed) {
          shellOutbox.push({ command, out, err });
          flushShell();
        }
      });
    }
    function killShells() {
      for (const id of [...shells.keys()]) killShell(id);
    }
    // 그 줄의 process만 죽인다. 줄은 onExit가 cancelled로 닫는다.
    function killShell(id: string) {
      const one = shells.get(id);
      if (one === undefined) return;
      one.killed = true;
      one.proc.kill();
    }

    async function sendText(
      id: string,
      content: ContentBlock[],
      delivery: "next_turn" | "steer" = "next_turn",
      action?: { cli: ContentBlock[]; ref: UiActionRef },
    ) {
      if (action !== undefined) actionOfMessage.set(id, action);
      const uuid = uuidOf(ids);
      const body = await contentOf(sdk, action?.cli ?? content);
      if (dead !== null) {
        if (sideChat !== undefined) {
          info(
            "This side conversation has ended. Open a new one from the original chat.",
            "warning",
          );
          return;
        }
        // CLI가 끝난 뒤 첫 메시지: 같은 session id로 query를 다시 연다. 못 열면 `failure`가 이 turn을 실패로 닫는다.
        const old = retire();
        addUser(root, id, content, now(), uuid, action?.ref);
        await revive(old);
        empty = false;
        live.input.push(userMessage(uuid, body));
        return;
      }
      empty = false;
      if (root.turn === null) {
        addUser(root, id, content, now(), uuid, action?.ref);
        live.input.push(userMessage(uuid, body));
        return;
      }
      const priority = delivery === "steer" ? "next" : "later";
      const wait: Queued = {
        id,
        at: now(),
        content,
        priority,
        ...(action === undefined
          ? {}
          : { cli: action.cli, ui_action: action.ref }),
      };
      queued.set(uuid, wait);
      publish({ type: "message_queued", queued: shown(wait) });
      live.input.push(userMessage(uuid, body, priority));
      // CLI는 도는 foreground tool이 끝나야 줄의 메시지를 읽는다. desktop app처럼 오래 도는 tool을 background로 보내 바로 닿게 한다.
      if (delivery === "steer") detachForSteer(uuid);
    }

    // Bash·Agent처럼 오래 도는 root tool. id 없는 `backgroundTasks()`는 CLI가 풀어 주지 않는다(녹화 steer_background).
    function detachable() {
      return [...root.calls.entries()].filter(
        ([, call]) =>
          !call.done &&
          !call.detached &&
          call.input.run_in_background !== true &&
          (call.tool === "Bash" ||
            call.tool === "PowerShell" ||
            AGENT_TOOLS.includes(call.tool)),
      );
    }
    function detach(useId: string, call: Call) {
      call.detached = true;
      void bounded(live.q.backgroundTasks(useId), "background request").catch(
        () => {
          // background를 못 쓰는 session이면 tool이 끝나길 기다린다.
        },
      );
    }
    // desktop의 runSteerDetach: 3초 넘게 돈 tool을 1초마다 보며 15초 안에, 줄에 steer가 남아 있는 동안 최대 2개를 보낸다.
    function detachForSteer(uuid: string) {
      const until = clock.nowMs() + STEER_DETACH_WINDOW_MS;
      let left = 2;
      const tick = () => {
        if (closed || root.turn === null || !queued.has(uuid)) return;
        if (clock.nowMs() > until) return;
        for (const [useId, call] of detachable()) {
          if (left === 0) return;
          if (clock.nowMs() - call.startedMs < STEER_DETACH_AGE_MS) continue;
          left--;
          detach(useId, call);
        }
        if (left > 0) setTimeout(tick, STEER_DETACH_RETRY_MS);
      };
      tick();
    }

    // 줄에서 못 뺐으면(이미 가져갔거나 CLI가 답하지 않으면) false다.
    const cancelQueued = (uuid: string) =>
      bounded(live.q.cancelAsyncMessage(uuid), "queue change").catch(
        () => false,
      );

    // CLI의 줄은 push한 순서다. 순서나 내용이 바뀌면 줄에 있는 것을 모두 빼고 새 순서로 다시 넣는다.
    async function requeue(next: Queued[]) {
      const before = [...queued.entries()];
      const taken = new Set<string>();
      for (const [uuid] of before) {
        if (!(await cancelQueued(uuid))) taken.add(uuid);
      }
      for (const [uuid, one] of before) {
        queued.delete(uuid);
        if (!taken.has(uuid))
          publish({ type: "message_removed", message: one.id });
        else queued.set(uuid, one);
      }
      for (const one of next) {
        if ([...taken].some((uuid) => queued.get(uuid)?.id === one.id))
          continue;
        const uuid = uuidOf(ids);
        queued.set(uuid, one);
        publish({ type: "message_queued", queued: shown(one) });
        live.input.push(
          userMessage(
            uuid,
            await contentOf(sdk, one.cli ?? one.content),
            one.priority,
          ),
        );
      }
    }

    const queuedList = () => [...queued.values()];

    // 사람이 친 명령(`/compact`, `/context`)은 사람 메시지처럼 보인다.
    async function sendCommand(text: string) {
      lastCommand = text.slice(1).split(" ")[0] ?? "";
      const id = ids.newId("msg");
      await sendText(id, [{ type: "text", text }]);
    }

    // 사람 말풍선 없이 CLI에 보내는 명령.
    function sendSilent(text: string) {
      lastCommand = text.slice(1).split(" ")[0] ?? "";
      const uuid = uuidOf(ids);
      silent.add(uuid);
      empty = false;
      live.input.push(userMessage(uuid, text, "later"));
    }
    // effort는 CLI가 turn마다 정해 도는 turn에는 걸리지 않고 다음 turn부터 걸린다(녹화 model_mid_turn). `/effort`를 입력 줄에 세우면
    // 앞에 줄 선 메시지의 turn이 옛 effort로 돌고 CLI가 명령 turn을 따로 하나 더 돈다.
    async function setEffort(level: string) {
      carry.effort = level;
      await bounded(
        live.q.applyFlagSettings({
          effortLevel: level as NonNullable<Options["effort"]>,
        }),
        "effort change",
      );
    }

    async function setModel(model: string, options: Record<string, string>) {
      carry.model = model;
      try {
        await bounded(live.q.setModel(model), "model change");
        shownModel = model;
      } catch {
        // 지금 process가 거절했다. 다음에 띄울 때 쓰도록 기억만 해 두고 지금 값을 다시 보인다.
      }
      // picker는 건드리지 않은 effort도 함께 싣는다. CLI가 이미 쓰는 값과 같으면 `/effort`를 보내지 않는다
      // (보내면 model만 바꿨는데 effort를 바꿨다는 명령 출력이 뜬다).
      const row = currentRow();
      const using =
        carry.effort ?? (row === undefined ? null : shownEffort(row));
      if (options.effort !== undefined && options.effort !== using)
        await setEffort(options.effort);
      // fast는 이 query의 flag 설정이고 thinking은 토큰 한도를 걷거나 0으로 막는다.
      if (options.fast !== undefined) {
        const on = options.fast === "on";
        if (on !== (carry.fast ?? fastState === "on")) {
          await bounded(
            live.q.applyFlagSettings({ fastMode: on }),
            "fast mode change",
          );
          carry.fast = on;
        }
      }
      if (options.thinking !== undefined) {
        const on = options.thinking !== "off";
        if (on !== (carry.thinking ?? true)) {
          await bounded(
            live.q.setMaxThinkingTokens(on ? null : 0),
            "thinking change",
          );
          carry.thinking = on;
        }
      }
      changed({ model: currentModel() });
    }

    // transcript에서 사람 메시지 `uuid`의 앞(또는 그 turn의 끝) assistant 메시지 uuid. 앞 assistant가 없으면(첫 메시지)
    // undefined이고, transcript에서 그 uuid를 못 찾으면 null이다.
    async function assistantAround(
      uuid: string,
      where: "before" | "turn_end",
    ): Promise<string | undefined | null> {
      const list = await sdk.getSessionMessages(cliSession, { dir: cwd });
      const at = list.findIndex((one) => one.uuid === uuid);
      if (at < 0) return null;
      const isUser = (index: number) => {
        const one = list[index];
        const content = (one?.message as { content?: unknown } | undefined)
          ?.content;
        return (
          one?.type === "user" &&
          (typeof content === "string" ||
            (Array.isArray(content) &&
              content.some((block: Block) => block.type === "text")))
        );
      };
      let end = list.length;
      if (where === "turn_end") {
        for (let i = at + 1; i < list.length; i++) {
          if (isUser(i)) {
            end = i;
            break;
          }
        }
      } else {
        end = at;
      }
      for (let i = end - 1; i >= 0; i--) {
        if (list[i]?.type === "assistant") return list[i]?.uuid;
      }
      return undefined;
    }

    // `from`(항목 id) 이후의 항목을 숨긴 구간으로 접는다.
    function hideFrom(
      fromId: string,
      choice: "restore_all" | "messages_only",
      restored: number,
    ): string | undefined {
      const first = mirror.items.find((one) => one.id === fromId);
      if (first === undefined) return undefined;
      const items = mirror.items
        .filter((one) => one.seq >= first.seq)
        .flatMap((one): AcpEntry[] =>
          one.kind === "hidden" ? one.items : [one],
        );
      if (items.length === 0) return undefined;
      const id = ids.newId("hid");
      publish({
        type: "hidden_added",
        item: {
          kind: "hidden",
          id,
          seq: first.seq,
          at: now(),
          checkpoint: fromId,
          choice,
          count: items.length,
          restored,
          left: [],
          items,
        },
      });
      return id;
    }

    const firstLine = (message: string) =>
      oneLine(
        (contentOfMessage.get(message) ?? [])
          .flatMap((block) => (block.type === "text" ? [block.text] : []))
          .join("\n")
          .trim()
          .split("\n")[0] ?? "",
        80,
      );
    const NOT_FOUND = "Could not find this message in the transcript.";

    async function rewindPreview(message: string): Promise<AcpRewindPreview> {
      const uuid = uuidOfMessage.get(message);
      if (uuid === undefined) return { files: [] };
      const preview = await bounded(
        live.q.rewindFiles(uuid, { dryRun: true }),
        "rewind preview",
      ).catch(() => undefined);
      if (preview === undefined || !preview.canRewind) {
        info(preview?.error ?? "Could not preview the files.");
        return { files: [] };
      }
      // dry run은 file마다 종류를 주지 않는다.
      return {
        files: (preview.filesChanged ?? []).map((path) => ({
          path: relative(cwd, path),
          change: "update" as const,
        })),
      };
    }

    async function rewind(message: string, files: boolean) {
      const uuid = uuidOfMessage.get(message);
      if (uuid === undefined) return;
      // 못 찾으면 아무것도 건드리지 않는다(빈 새 session을 열면 대화를 잃은 것처럼 보인다).
      const before = await assistantAround(uuid, "before");
      if (before === null) {
        info(NOT_FOUND, "warning");
        return;
      }
      if (root.turn !== null) {
        stopping = true;
        await bounded(live.q.interrupt(), "interrupt").catch(() => undefined);
      }
      let restored = 0;
      if (files) {
        // 화면이 확인을 받은 뒤라 미리 보기는 한 줄 알림으로 남기고 바로 되돌린다.
        const preview = await bounded(
          live.q.rewindFiles(uuid, { dryRun: true }),
          "rewind preview",
        );
        if (!preview.canRewind) {
          info(preview.error ?? "Could not rewind the files.");
          return;
        }
        restored = preview.filesChanged?.length ?? 0;
        await bounded(live.q.rewindFiles(uuid), "rewind");
      }
      const title = firstLine(message);
      const old = retire();
      const hidden = hideFrom(
        message,
        files ? "restore_all" : "messages_only",
        restored,
      );
      const fresh = uuidOf(ids);
      const opened = await reopen(
        old,
        before === undefined
          ? { sessionId: fresh }
          : {
              resume: cliSession,
              resumeSessionAt: before,
              fork: true,
              sessionId: fresh,
            },
        {
          what: "Rewind",
          hidden,
          note: files ? " Files already restored stay restored." : "",
        },
      );
      if (!opened) return;
      info(
        `Rewound to “${title}”${files ? ` · ${restored} ${restored === 1 ? "file" : "files"} restored` : ""}`,
      );
      await refreshTitle();
    }

    async function fork(message: string | null) {
      const target = message === null ? undefined : uuidOfMessage.get(message);
      if (message !== null && target === undefined) return;
      const upTo =
        target === undefined
          ? undefined
          : await assistantAround(target, "turn_end");
      if (upTo === null) {
        info(NOT_FOUND, "warning");
        return;
      }
      const from = titled;
      const made = await sdk.forkSession(cliSession, {
        dir: cwd,
        ...(upTo === undefined ? {} : { upToMessageId: upTo }),
      });
      const old = retire();
      let hidden: string | undefined;
      if (message !== null) {
        // 새 session에 없는 뒷부분을 숨긴다.
        const at = mirror.items.findIndex((one) => one.id === message);
        const next = mirror.items.find(
          (one, index) =>
            index > at && one.kind === "message" && one.actor === "user",
        );
        if (next !== undefined) hidden = hideFrom(next.id, "messages_only", 0);
      }
      const opened = await reopen(
        old,
        { resume: made.sessionId },
        { what: "Fork", hidden, note: "" },
      );
      if (!opened) return;
      info(
        from === null
          ? "Forked into a new session. The original session is unchanged."
          : `Forked from “${from}”. The original session is unchanged.`,
      );
      // SDK가 제목을 "… (fork)"로 짓는다.
      await refreshTitle();
    }

    async function revive(old: Live) {
      try {
        await reopen(
          old,
          empty ? { sessionId: cliSession } : { resume: cliSession },
        );
      } catch (cause) {
        failure(cause instanceof Error ? cause.message : String(cause));
        return;
      }
      if (spawnFailed) {
        live.q.close();
        failure(
          (await spawnError)?.message ?? "`claude` was not found on PATH.",
        );
      }
    }

    // 합계·계획·goal·task를 비운다(`/clear`와 session 바꾸기).
    function resetStats() {
      totals.input = totals.output = totals.read = totals.write = 0;
      totals.turns = 0;
      cost = { base: 0, last: 0 };
      contextUsage = null;
      titled = null;
      cancelTitlePoll();
      taskList.clear();
      publishTasks();
      root.todos.clear();
      publish({ type: "plan_changed", entries: [] });
      changed({ title: null, goal: null, usage: usageNow() });
      void refreshContext();
    }

    // `/clear`: CLI에 보내지 않고 같은 탭에서 resume 없는 새 query를 연다. 합계·계획·goal·task도 비운다.
    async function clear() {
      const old = retire();
      const first = mirror.items[0];
      if (first !== undefined) hideFrom(first.id, "messages_only", 0);
      book = createSurfaceBook();
      await reopen(old, { sessionId: uuidOf(ids) });
      resetStats();
    }

    // 같은 탭에서 이 폴더의 다른 CLI session으로 바꾼다. 옛 session의 transcript는 건드리지 않는다.
    async function openSession(target: string) {
      if (target === cliSession && dead === null) return;
      const keep = await saved(target);
      const old = retire();
      publish({ type: "session_reset" });
      book = createSurfaceBook();
      uuidOfMessage.clear();
      contentOfMessage.clear();
      actionOfMessage.clear();
      userOfTurn.clear();
      root.seen.clear();
      lastCommand = "";
      await reopen(old, keep ? { resume: target } : { sessionId: target });
      resetStats();
      if (keep) await replay(target);
      changed({ cli_session: cliSession, model: currentModel() });
    }

    async function sessions(): Promise<AcpCliSession[]> {
      // 다른 worktree의 session은 cwd가 달라 resume이 못 연다.
      const list = await sdk.listSessions({
        dir: cwd,
        limit: 30,
        includeWorktrees: false,
        // GUI session(entrypoint `sdk-cli`)도 보이게 한다(녹화 sessions).
        includeProgrammatic: true,
      });
      return list
        .sort((a, b) => b.lastModified - a.lastModified)
        .map((one) => ({
          id: one.sessionId,
          title: sessionTitleOf(one),
          updated_at: new Date(one.lastModified).toISOString(),
          actions: ["rename"],
        }));
    }

    async function renameSession(id: string, title: string) {
      await sdk.renameSession(id, title, { dir: cwd });
      if (id === cliSession) {
        titled = title;
        cancelTitlePoll();
        changed({ title });
      }
    }

    // `!`로 시작하는 글은 model에 보내지 않는다. 앞 `!`를 떼고 명령으로 돌린다.
    function shellOf(content: ContentBlock[]): string | null {
      const first = content[0];
      if (first?.type !== "text") return null;
      const text = first.text.trimStart();
      return text.startsWith("!") ? text.slice(1).trim() : null;
    }

    async function handle(message: AcpInput) {
      switch (message.type) {
        case "send": {
          if (message.ui_action !== undefined) {
            const taken = takeAction(
              { content: message.content, ui_action: message.ui_action },
              book,
              now(),
            );
            if (taken === null) return;
            await sendText(message.id, message.content, message.delivery, {
              cli: [{ type: "text", text: taken.cliText }],
              ref: taken.ui_action,
            });
            return;
          }
          const command = questionOnly ? null : shellOf(message.content);
          if (command === null)
            await sendText(message.id, message.content, message.delivery);
          else if (command !== "") runShell(command);
          return;
        }
        case "post_surface": {
          // core가 CLI `lophn ui show|update`를 검사해 넘긴 판이다. 판이 책과 이어지지 않으면 버린다.
          const surface = takePosted(message.surface, book);
          if (surface === null) return;
          root.emit({
            type: "message_added",
            item: {
              kind: "message",
              id: ids.newId("msg"),
              seq: ++root.seq,
              at: now(),
              actor: "agent",
              sender: null,
              call: null,
              reply_to: null,
              delivery: "next_turn",
              turn: root.turn,
              origin: null,
              content: [],
              reasoning: null,
              surfaces: [surface],
              complete: true,
            },
          });
          return;
        }
        case "run_shell":
          runShell(message.command);
          return;
        case "stop_shell":
          killShell(message.item);
          return;
        case "open_session":
          await openSession(message.cli_session);
          return;
        case "stop": {
          killShells();
          for (const request of [...approvals.keys()]) {
            if (request !== shownApproval) closeApproval(request, "cancelled");
          }
          if (shownApproval !== null) closeApproval(shownApproval, "cancelled");
          for (const toolCall of [...questions.keys()]) {
            if (toolCall !== shownQuestion) closeQuestion(toolCall, null);
          }
          if (shownQuestion !== null) closeQuestion(shownQuestion, null);
          const restored: ContentBlock[] = [];
          const dropQueued = async (uuids: readonly string[]) => {
            for (const uuid of uuids) {
              const one = queued.get(uuid);
              if (one === undefined) continue;
              if (!(await cancelQueued(uuid))) continue;
              queued.delete(uuid);
              publish({ type: "message_removed", message: one.id });
              if (one.ui_action === undefined) {
                if (restored.length > 0)
                  restored.push({ type: "text", text: "\n" });
                restored.push(...one.content);
              }
            }
          };
          if (queued.size > 0) await dropQueued([...queued.keys()]);
          if (root.turn !== null) {
            stopping = true;
            try {
              const out = (await bounded(
                live.q.interrupt(),
                "interrupt",
                STOP_POLITE_MS,
              )) as { still_queued?: string[] } | void;
              if (
                Array.isArray(out?.still_queued) &&
                out.still_queued.length > 0
              ) {
                await dropQueued(out.still_queued);
              }
            } catch {
              // interrupt가 답하지 못하거나 실패해도 Working이 영구히 남지 않게 turn을 닫는다.
              if (root.turn !== null) endTurn("stopped");
            }
          }
          if (restored.length > 0) {
            publish({
              type: "draft_set",
              key: ids.newId("drf"),
              content: restored,
            });
          }
          return;
        }
        case "retry": {
          if (root.turn !== null) return;
          const original = userOfTurn.get(message.turn);
          const content =
            original === undefined ? undefined : contentOfMessage.get(original);
          const action =
            original === undefined ? undefined : actionOfMessage.get(original);
          if (content !== undefined)
            await sendText(ids.newId("msg"), content, "next_turn", action);
          return;
        }
        case "decide":
          closeApproval(
            message.request,
            message.choice.kind,
            message.choice.kind === "reject"
              ? message.choice.reason
              : undefined,
            message.choice.kind === "mode" ? message.choice.mode : undefined,
          );
          return;
        case "answer": {
          const answered = message.answers.filter(
            (one) => one.status === "answered",
          );
          closeQuestion(
            message.tool_call,
            answered.length === 0
              ? null
              : Object.fromEntries(
                  answered.map((one) => [one.question, one.answer.join(", ")]),
                ),
          );
          return;
        }
        case "send_queued": {
          const entry = [...queued.entries()].find(
            ([, one]) => one.id === message.message,
          );
          if (entry === undefined) return;
          const [uuid, one] = entry;
          if (!(await cancelQueued(uuid))) return;
          queued.delete(uuid);
          // 지금 보내기는 도는 turn을 끊고 이 메시지를 먼저 돌린다. 줄에서는 CLI가 가져갈 때 빠진다.
          const fresh = uuidOf(ids);
          queued.set(fresh, { ...one, priority: "now" });
          if (root.turn !== null) stopping = true;
          live.input.push(
            userMessage(
              fresh,
              await contentOf(sdk, one.cli ?? one.content),
              "now",
            ),
          );
          // desktop처럼 도는 tool을 모두 background로 보낸다. interrupt가 아니라 이 길로 tool이 살아남는다.
          for (const [useId, call] of detachable()) detach(useId, call);
          return;
        }
        case "remove_queued": {
          const entry = [...queued.entries()].find(
            ([, one]) => one.id === message.message,
          );
          if (entry === undefined) return;
          if (!(await cancelQueued(entry[0]))) return;
          queued.delete(entry[0]);
          publish({ type: "message_removed", message: message.message });
          return;
        }
        case "edit_queued": {
          const next = queuedList().map((one) =>
            one.id === message.message && one.cli === undefined
              ? { ...one, content: message.content }
              : one,
          );
          await requeue(next);
          return;
        }
        case "move_queued": {
          const list = queuedList();
          if (swapQueued(list, message.message, message.direction) === null)
            return;
          await requeue(list);
          return;
        }
        case "set_model":
          await setModel(message.model, message.options);
          return;
        case "set_mode":
          await bounded(
            live.q.setPermissionMode(
              message.mode as Parameters<Query["setPermissionMode"]>[0],
            ),
            "mode change",
          );
          setMode(message.mode);
          return;
        case "run_command":
          if (message.name === "clear") await clear();
          else if (message.name === "plan") {
            const next = carry.mode === "plan" ? "default" : "plan";
            await bounded(live.q.setPermissionMode(next), "mode change");
            setMode(next);
          } else
            await sendCommand(
              `/${message.name}${message.argument === "" ? "" : ` ${message.argument}`}`,
            );
          return;
        case "stop_child": {
          const taskId = agentCalls.get(message.child)?.agent?.taskId;
          if (taskId != null)
            await bounded(live.q.stopTask(taskId), "task stop");
          return;
        }
        case "stop_task":
          await bounded(live.q.stopTask(message.task), "task stop");
          return;
        // steer의 detach와 같은 길이지만 3초를 기다리지 않는다.
        case "background_tool":
          for (const [useId, call] of detachable()) detach(useId, call);
          return;
        case "set_goal":
          if (message.objective !== null && !message.paused) {
            sendSilent(`/goal ${message.objective}`);
          } else if (message.objective === null) {
            sendSilent("/goal clear");
          } else {
            info("This CLI cannot pause a goal.", "warning");
          }
          return;
        case "set_toggle":
        case "steer_child":
        case "use_role":
          return;
        case "compact":
          await sendCommand("/compact");
          return;
        case "rewind":
          await rewind(message.message, message.files);
          return;
        case "fork":
          await fork(message.message);
          return;
        case "rename":
          await renameSession(cliSession, message.title);
          return;
        case "refresh_usage":
          await Promise.all([refreshUsage(), refreshContext()]);
          return;
      }
    }
    const run = (message: AcpInput) =>
      handle(message).catch((cause) =>
        info(
          `${message.type} failed: ${cause instanceof Error ? cause.message : String(cause)}`,
          "warning",
        ),
      );
    // 입력은 앞 입력이 끝난 뒤에 처리한다(rewind·fork가 query를 바꾸는 동안 다음 입력이 옛 query에 가지 않게).
    // Stop과 승인·질문 답, 사용량 다시 읽기는 query를 바꾸지 않으니 줄 밖에서 바로 처리한다. 앞 입력이 답 없는 CLI를 기다려도 닿아야 한다.
    let chain: Promise<void> = ready;
    session.onInput((message) => {
      if (
        message.type === "stop" ||
        message.type === "decide" ||
        message.type === "answer" ||
        message.type === "refresh_usage"
      ) {
        void run(message);
        return;
      }
      chain = chain.then(() => run(message));
    });

    await ready;
    return {
      ok: true,
      value: {
        async stop() {
          if (!stopped) {
            stopped = true;
            killShells();
            if (root.turn !== null) {
              stopping = true;
              await bounded(
                live.q.interrupt(),
                "interrupt",
                STOP_POLITE_MS,
              ).catch(() => undefined);
            }
            closed = true;
            cancelTitlePoll();
            for (const wait of approvals.values())
              wait.resolve({ behavior: "deny", message: DENIED });
            for (const wait of questions.values())
              wait.resolve({ behavior: "deny", message: DENIED });
            live.input.end();
            live.q.close();
          }
          await live.exited;
        },
        tuiCommand() {
          if (sideChat !== undefined)
            return { reason: "Side conversations only run in chat view." };
          const bypass =
            parsedArgs.skipPermissions &&
            (carry.mode === null || carry.mode === "bypassPermissions");
          const flags = [
            // 메시지가 없는 session은 --resume이 못 연다("No conversation found")(녹화 clear_resume).
            empty ? "--session-id" : "--resume",
            cliSession,
            ...(bypass
              ? ["--dangerously-skip-permissions"]
              : carry.mode !== null && PASSABLE_MODES.has(carry.mode)
                ? ["--permission-mode", carry.mode]
                : []),
            ...(carry.model === null ? [] : ["--model", carry.model]),
            ...(carry.effort === null ? [] : ["--effort", carry.effort]),
            ...(carry.dirs.size === 0 ? [] : ["--add-dir", ...carry.dirs]),
            ...(carry.rules.size === 0
              ? []
              : ["--allowedTools", ...carry.rules]),
            ...parsedArgs.rawExtra,
            // 고른 fast·thinking만 넘긴다. flag 층이라 사람의 설정 file에는 쓰이지 않는다.
            ...(carry.fast === null && carry.thinking === null
              ? []
              : [
                  "--settings",
                  JSON.stringify({
                    ...(carry.fast === null ? {} : { fastMode: carry.fast }),
                    ...(carry.thinking === null
                      ? {}
                      : { alwaysThinkingEnabled: carry.thinking }),
                  }),
                ]),
          ];
          return { command: "claude", args: flags, cwd };
        },
        sessionId: () => cliSession,
        carry: () => ({
          ...(carry.model === null ? {} : { model: carry.model }),
          ...(carry.effort === null ? {} : { effort: carry.effort }),
          ...(carry.mode === null ? {} : { mode: carry.mode }),
          ...(launchArgs.length === 0 ? {} : { args: launchArgs }),
        }),
        running: () => ({ turn: root.turn !== null, tasks: runningTasks() }),
        sessions,
        async sessionAction(action) {
          if (action.type !== "rename") {
            return err({
              code: "unavailable",
              message: "Claude Code cannot archive local sessions.",
            });
          }
          await renameSession(action.session, action.title);
          return ok(null);
        },
        rewindPreview,
        async mentionItems(query: string, limit: number) {
          await agentsReady;
          const items: MentionCandidate[] = [];
          for (const agent of rawAgents) {
            if (agent.name === "") continue;
            const detail = oneLine(agent.description ?? "", 200);
            items.push({
              id: `agent:${agent.name}`,
              name: agent.name,
              kind: "agent",
              ...(detail === "" ? {} : { detail }),
            });
          }
          return filterMentionCandidates(items, query, limit);
        },
      },
    };
  };

// 모델 목록은 SDK query를 열어 읽는다. 메시지를 하나도 보내지 않아 CLI가 session file을 만들지 않고(persistSession: false도 건다),
// 읽고 나면 query를 닫아 process를 정리한다.
function fetchCatalog(sdk: ClaudeSdk): ClaudeAdapter["fetchCatalog"] {
  return async ({ cwd, spawn, signal }) => {
    const where = cwd ?? process.cwd();
    const input = inputQueue();
    let q: Query | null = null;
    const finish = () => {
      input.end();
      q?.close();
    };
    const aborted = new Promise<never>((_, reject) => {
      const onAbort = () =>
        reject(new Error("The catalog read was cancelled."));
      if (signal.aborted) onAbort();
      else signal.addEventListener("abort", onAbort, { once: true });
    });
    aborted.catch(() => {});
    let stderrTail = "";
    let spawnError: CliProcess["startError"];
    try {
      const options: Options = {
        cwd: where,
        env: {},
        pathToClaudeCodeExecutable: "claude",
        settingSources: ["user", "project", "local"],
        persistSession: false,
        spawnClaudeCodeProcess(spawnOptions: SpawnOptions) {
          const proc = spawn(spawnOptions.command, spawnOptions.args, {
            ...(spawnOptions.cwd === undefined
              ? {}
              : { cwd: spawnOptions.cwd }),
            env: childEnv(spawnOptions),
          });
          if (proc.pid === undefined) {
            spawnError = proc.startError;
            throw new Error("`claude` was not found on PATH.");
          }
          proc.onStderr((text) => {
            stderrTail = (stderrTail + text).slice(-500);
          });
          return spawned(proc);
        },
      };
      q = sdk.query({ prompt: input, options });
      const models = await Promise.race([
        bounded(q.supportedModels(), "model list"),
        aborted,
      ]);
      const files = await settingsFiles(sdk, where);
      let model: string | null = null;
      for (const file of files)
        if (typeof file.model === "string" && file.model !== "")
          model = file.model;
      const effort = settingsDefaults(files).effort;
      return {
        ok: true,
        value: {
          models: modelGroups(models),
          defaults: {
            model,
            options: (effort === null ? {} : { effort }) as Record<
              string,
              string
            >,
          },
        },
      };
    } catch (cause) {
      const startup = await spawnError;
      if (startup !== undefined) return { ok: false, error: startup };
      const message = redactCredentials(
        cause instanceof Error ? cause.message : String(cause),
      );
      return {
        ok: false,
        error: {
          code: "unavailable",
          message:
            stderrTail === "" ? message : `${message}\n${stderrTail.trim()}`,
        },
      };
    } finally {
      finish();
    }
  };
}

export function createClaudeAdapter(sdk: ClaudeSdk): ClaudeAdapter {
  return {
    handoff: "restart",
    catalogScope: "global",
    capabilities: {
      sessions: true,
      sessionActions: true,
      rewindPreview: true,
      mentionItems: true,
    },
    start: start(sdk),
    exitTui: (terminal) => exitTuiWithCtrlC(terminal, "Claude Code"),
    fetchCatalog: fetchCatalog(sdk),
  };
}

export const claudeAdapter = createClaudeAdapter({
  query,
  getSessionMessages,
  getSubagentMessages,
  getSessionInfo,
  importSessionToStore,
  forkSession,
  listSessions,
  renameSession,
  readFile,
  userDir: process.env[CLAUDE_CONFIG_DIR_ENV] ?? join(homedir(), ".claude"),
});
