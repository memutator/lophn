// ACP 명세 그대로의 방언이다. 표준 ACP를 말하는 harness는 선언만으로 이것을 쓰고(`gui: {acp: {dialect: false}}`),
// plugin의 backend는 `Partial<AcpDialect>`로 이 위에 덮는다. Antigravity 방언도 명세 그대로인 함수는 여기 것을 쓴다.
// 명세: tool `kind`(read·edit·execute·search·fetch…) → category, 승인 option(`allow_once`·`allow_always`·`reject_*`), `configOptions`·`models`,
// resume은 `session/load`.

import { isAbsolute, join } from "node:path";
import type {
  AcpDialect,
  AcpJson,
  ConfigOption,
  ConfigOptionChoice,
  DialectPermissionAction,
  DialectToolClassification,
  ReactiveWakeupTimers,
  SlashCommandClass,
} from "../../../protocol/acp/dialect.ts";
import type {
  AcpToolDetail,
  AcpToolItem,
} from "../../../protocol/acp/items.ts";
import type {
  AcpCommand,
  AcpModelGroup,
} from "../../../protocol/acp/session.ts";
import type { AcpApprovalSubject } from "../../../protocol/approvals/gate-call.ts";
import { computeTextDiff } from "./text-diff.ts";

export const ACP_CLIENT_VERSION = "0.0.0";
export const ACP_REPLAY_QUIET_MS = 200;
export const ACP_CHILD_POLL_MS = 1000;

export const DEFAULT_REACTIVE_TIMERS: ReactiveWakeupTimers = {
  usageSettleMs: 500,
  quietMs: 20_000,
  runningToolsQuietMs: 120_000,
  maxHoldMs: 30 * 60_000,
};

// 대화를 이 폴더의 지난 대화에서 고르는 `/resume`은 adapter가 여는 화면이다(`sessions` capability).
export const RESUME_COMMANDS: readonly AcpCommand[] = [
  {
    name: "resume",
    aliases: [],
    description: "Open an earlier conversation in this folder",
    argument_hint: null,
    source: "harness",
    opens: "resume",
  },
];

export const isRec = (value: unknown): value is AcpJson =>
  typeof value === "object" && value !== null && !Array.isArray(value);
export const rec = (value: unknown): AcpJson => (isRec(value) ? value : {});
export const arr = (value: unknown): unknown[] =>
  Array.isArray(value) ? value : [];
export const str = (value: unknown): string =>
  typeof value === "string" ? value : "";
export const oneLine = (text: string, max: number): string =>
  text
    .replace(/\s*\n\s*/g, " ")
    .trim()
    .slice(0, max);
export const relativePath = (cwd: string, path: string): string =>
  path.startsWith(`${cwd}/`) ? path.slice(cwd.length + 1) : path;
export const pick = (args: AcpJson, keys: readonly string[]): string => {
  for (const key of keys) {
    const value = str(args[key]);
    if (value !== "") return value;
  }
  return "";
};

const POSIX_SAFE = /^[A-Za-z0-9._/:=+@-]+$/;
export const shq = (value: string): string =>
  POSIX_SAFE.test(value) ? value : `'${value.replace(/'/g, "'\\''")}'`;

const CATEGORIES: Record<string, AcpToolItem["category"]> = {
  execute: "command",
  read: "read",
  search: "search",
  fetch: "web",
};

export function categoryOfKind(kind: string): AcpToolItem["category"] {
  return CATEGORIES[kind] ?? "other";
}

// `configOptions`의 `options`는 낱개이거나 묶음(`options` 안의 `options`)이다.
export function parseConfigOptions(list: unknown): ConfigOption[] {
  if (!Array.isArray(list)) return [];
  return list.map(rec).flatMap((one) => {
    const options: ConfigOptionChoice[] = arr(one.options).flatMap((option) => {
      const inner = rec(option);
      const flat = Array.isArray(inner.options) ? inner.options : [inner];
      return flat.map(rec).map((it) => ({
        value: str(it.value),
        name: str(it.name) || str(it.value),
        description: str(it.description) || null,
      }));
    });
    return str(one.id) === ""
      ? []
      : [{ id: str(one.id), current: str(one.currentValue), options }];
  });
}

// 도구가 낸 `content` 가운데 글만 이어 붙인다.
export function contentText(rawUpdate: AcpJson): string {
  return arr(rawUpdate.content)
    .map((one) => {
      const inner = rec(rec(one).content);
      return rec(one).type === "content" ? str(inner.text) : "";
    })
    .join("");
}

// `content`의 `diff`(path, oldText, newText)를 edit detail과 compact hunk로 바꾼다.
export function contentDiff(
  rawUpdate: AcpJson,
  cwd: string,
): { detail: AcpToolDetail; patch: string | null } | null {
  const diff = arr(rawUpdate.content)
    .map(rec)
    .find((one) => one.type === "diff");
  const path = str(diff?.path).trim();
  if (diff === undefined || path === "") return null;
  const document = isAbsolute(path) ? path : join(cwd, path);
  const computed = computeTextDiff(
    typeof diff.oldText === "string" ? diff.oldText : undefined,
    str(diff.newText),
  );
  return {
    detail: {
      kind: "edit",
      document,
      path: relativePath(cwd, document),
      added: computed.added,
      removed: computed.removed,
    },
    patch: computed.patch,
  };
}

// 승인 대상이다. 명령을 아는 execute는 shell, 파일을 아는 edit는 file_change, 나머지는 도구 하나다.
export function approvalSubject(input: {
  server: string;
  kind: string;
  name: string;
  command: string;
  call: { path: string } | undefined;
  cwd: string;
}): AcpApprovalSubject {
  const { kind, name, command, call, cwd } = input;
  if (kind === "execute" && command !== "") return { kind: "shell", command };
  if (kind === "edit" && call !== undefined && call.path !== "") {
    return {
      kind: "file_change",
      changes: [
        {
          path: relativePath(cwd, call.path),
          change: name.includes("write") ? "create" : "update",
          added: null,
          removed: null,
        },
      ],
    };
  }
  return {
    kind: "mcp_tool",
    server: input.server,
    tool: name || "tool",
    effect:
      kind === "read" || kind === "search"
        ? "read"
        : kind === "edit"
          ? "write"
          : "external",
  };
}

export type StandardDialectInput = {
  // `plugin.<plugin>.<기여 id>`다. session의 `harness`가 된다.
  id: string;
  label: string;
  // ACP server를 띄우는 argv. 첫 칸이 실행 파일이다.
  command: readonly string[];
  // TUI를 여는 명령(선언의 `terminal.commands[0]`).
  tui: string;
  // TUI가 그 대화를 잇는 인자(선언의 `terminal.session.resume`, `{id}`). null이면 TUI 명령만이다.
  resume: readonly string[] | null;
};

export function createStandardDialect(input: StandardDialectInput): AcpDialect {
  const [program, ...rest] = input.command;
  if (program === undefined) throw new Error("the ACP command is empty");
  return {
    id: input.id,
    command: program,
    label: input.label,
    clientInfo: { name: "lophn", version: ACP_CLIENT_VERSION },
    clientCapabilities: {
      fs: { readTextFile: false, writeTextFile: false },
      terminal: false,
    },
    resumePreference: "load",
    loadReplayQuietPeriodMs: ACP_REPLAY_QUIET_MS,
    reactiveWakeups: false,
    reactiveTimers: DEFAULT_REACTIVE_TIMERS,
    withheldCommands: [],
    localCommands: RESUME_COMMANDS,
    childPollIntervalMs: ACP_CHILD_POLL_MS,

    // GUI 쪽 flag는 모른다. 받은 인자는 TUI 명령에만 이어 붙는다.
    buildLaunchSpec: (raw) => ({
      args: rest,
      tuiRest: [...raw],
      parsedFlags: {},
    }),

    supportsMidTurnPromptSteer: () => false,

    classifySlashCommand(name): SlashCommandClass {
      return name.toLowerCase() === "resume" ? "local" : "conversational";
    },

    classifyToolCall(tool, cwd): DialectToolClassification {
      const given =
        str(rec(tool.locations[0]).path) ||
        pick(tool.args, ["path", "file_path", "filePath"]);
      const path =
        given === "" ? "" : isAbsolute(given) ? given : join(cwd, given);
      const detail: AcpToolDetail =
        tool.kind === "edit" && path !== ""
          ? {
              kind: "edit",
              document: path,
              path: relativePath(cwd, path),
              added: 0,
              removed: 0,
            }
          : { kind: "generic" };
      return {
        category: categoryOfKind(tool.kind),
        title: oneLine(tool.title, 120) || tool.name || tool.kind,
        path,
        detail,
        outlivesPrompt: false,
      };
    },

    normalizeToolOutput(_tool, rawUpdate, cwd) {
      const text = contentText(rawUpdate);
      let output = text === "" ? null : text;
      const diff = contentDiff(rawUpdate, cwd);
      if (output === null && diff?.patch != null) output = diff.patch;
      return { output, diffDetail: diff?.detail ?? null };
    },

    extractPermissionAction(params, call, cwd): DialectPermissionAction {
      const tc = rec(params.toolCall);
      const options = arr(params.options)
        .map(rec)
        .map((one) => ({
          id: str(one.optionId),
          kind: str(one.kind),
          name: str(one.name) || str(one.optionId),
          securityWarning: null,
        }));
      const kind = call?.kind ?? str(tc.kind);
      const name = call?.name ?? (str(tc.title) || str(tc.name));
      const args = call?.args ?? rec(tc.rawInput);
      return {
        kind: "approval",
        subject: approvalSubject({
          server: input.id,
          kind,
          name,
          command: pick(args, ["command"]),
          call,
          cwd,
        }),
        options,
        alwaysPatterns: options.some((one) => one.kind === "allow_always")
          ? [`Saved permanently to ${input.label}'s permission settings`]
          : [],
        securityWarnings: [],
      };
    },

    isWarningChunk: () => false,
    formatWarningText: (text) => text.trim(),

    parseConfigs: parseConfigOptions,
    buildModelGroups: (configs, legacy) => modelGroups(input, configs, legacy),

    formatMaintenanceOutput: (command) => `Ran /${command}.`,
    checkVersionWarning: () => null,

    buildTuiCommand({ sessionId }) {
      const resume = (input.resume ?? []).map((part) =>
        shq(part.replaceAll("{id}", sessionId)),
      );
      return [input.tui, ...resume].join(" ");
    },
  };
}

// `model` 설정이 있으면 그 option들이 model이고, 지금 model에만 `thought_level` 설정을 effort 축으로 단다.
// 없으면 옛 `models`(`availableModels`)의 id를 그대로 model로 쓴다.
function modelGroups(
  input: StandardDialectInput,
  configs: readonly ConfigOption[],
  legacy: readonly string[],
): AcpModelGroup[] {
  const model = configs.find((one) => one.id === "model");
  const effort = configs.find((one) => one.id === "thought_level");
  const ids =
    model === undefined
      ? legacy.map((id) => ({ value: id, name: id }))
      : model.options.filter((one) => one.value !== "");
  if (ids.length === 0) return [];
  return [
    {
      id: input.id,
      label: input.label,
      models: ids.map((one) => {
        const levels =
          model !== undefined && one.value === model.current
            ? (effort?.options ?? [])
            : [];
        return {
          id: one.value,
          label: one.name,
          axes:
            levels.length === 0
              ? []
              : [
                  {
                    id: "effort",
                    label: "Thinking",
                    kind: "choice" as const,
                    values: levels.map((level) => ({
                      value: level.value,
                      label: level.name,
                    })),
                  },
                ],
        };
      }),
    },
  ];
}
