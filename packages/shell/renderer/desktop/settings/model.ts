// settings 화면의 순수 규칙. 원시 enum·ID를 화면 말로 바꾸고, 모르는 값을
// 지어내지 않는다. 화면 컴포넌트와 테스트가 같이 쓴다.
import { type MessageKey, t } from "@lophn/i18n";

import type { LucideIcon } from "lucide-react";

import { settingsIcons } from "../../icons/mod.ts";
import type { AuthWay } from "./source.ts";

/** Settings의 항목. Settings 공간 sidebar에 묶음별로 모두 줄지어 놓이고, 고른 항목의 본문 하나가 화면이 된다. */
export type SettingsPane =
  | "general"
  | "appearance"
  | "browser"
  | "remote"
  | "keyboard"
  | "providers"
  | "agents"
  | "tools"
  | "coding"
  | "shell-rules"
  | "plugins"
  | "diagnostics";

export interface SettingsPaneEntry {
  readonly id: SettingsPane;
  /** 항목 이름의 message key. */
  readonly label: MessageKey;
  readonly icon: LucideIcon;
  /** 검색 시 항목 이름과 함께 맞추는 구역 이름·관련 낱말. */
  readonly keywords: readonly string[];
}

interface SettingsGroup {
  readonly id: "general" | "agents" | "system";
  /** 묶음 이름의 message key. */
  readonly label: MessageKey;
  readonly panes: readonly SettingsPaneEntry[];
}

export const DEFAULT_PANE: SettingsPane = "general";

export const SETTINGS_GROUPS: readonly SettingsGroup[] = [
  {
    id: "general",
    label: "settings.label.group-general",
    panes: [
      {
        id: "general",
        label: "settings.label.tab-general",
        icon: settingsIcons.general,
        keywords: [
          "default model",
          "language",
          "permission mode",
          "approvals",
          "worktree",
          "workspace",
          "notifications",
          "updates",
          "retention",
        ],
      },
      {
        id: "appearance",
        label: "settings.label.tab-appearance",
        icon: settingsIcons.appearance,
        keywords: [
          "theme",
          "dark",
          "light",
          "mode",
          "accent",
          "color",
          "font",
          "taskbar",
          "tray",
          "reading width",
          "wallpaper",
        ],
      },
      {
        id: "browser",
        label: "settings.label.tab-browser",
        icon: settingsIcons.browser,
        keywords: [
          "bookmarks",
          "links",
          "profiles",
          "logins",
          "passwords",
          "devices",
          "search engine",
        ],
      },
      {
        id: "remote",
        label: "settings.label.tab-remote",
        icon: settingsIcons.remote,
        keywords: [
          "my computers",
          "devices",
          "hub",
          "relay",
          "port",
          "keep running",
          "keep awake",
          "invite",
          "join",
          "sync",
          "folders",
          "transfers",
          "staged settings",
          "clipboard",
          "osc52",
        ],
      },
      {
        id: "keyboard",
        label: "settings.label.tab-keyboard",
        icon: settingsIcons.keyboard,
        keywords: ["shortcuts", "keybindings", "hotkeys", "tabs", "split"],
      },
    ],
  },
  {
    id: "agents",
    label: "settings.label.group-agents",
    panes: [
      {
        id: "providers",
        label: "settings.label.tab-providers",
        icon: settingsIcons.providers,
        keywords: [
          "accounts",
          "api key",
          "oauth",
          "sign in",
          "anthropic",
          "openai",
          "google",
          "custom provider",
          "models",
          "credentials",
        ],
      },
      {
        id: "agents",
        label: "settings.label.tab-agents",
        icon: settingsIcons.agents,
        keywords: [
          "default agent",
          "chat",
          "running send",
          "detail",
          "subagents",
          "worktree",
        ],
      },
      {
        id: "tools",
        label: "settings.label.tab-extensions",
        icon: settingsIcons.tools,
        keywords: [
          "tools and skills",
          "skills",
          "mcp",
          "servers",
          "extensions",
          "packages",
        ],
      },
      {
        id: "coding",
        label: "settings.label.tab-coding",
        icon: settingsIcons.coding,
        keywords: [
          "coding agents",
          "claude code",
          "codex",
          "opencode",
          "gemini",
          "accounts",
          "favorites",
          "launch command",
          "skill deploy",
        ],
      },
      {
        id: "shell-rules",
        label: "settings.label.tab-shell-rules",
        icon: settingsIcons.shellRules,
        keywords: [
          "permissions",
          "permission rules",
          "shell rules",
          "built in",
          "global",
          "project",
          "allow",
          "ask",
          "deny",
          "local tool trust",
        ],
      },
    ],
  },
  {
    id: "system",
    label: "settings.label.group-system",
    panes: [
      {
        id: "plugins",
        label: "settings.label.tab-plugins",
        icon: settingsIcons.plugins,
        keywords: ["plugins", "installed", "enable", "disable"],
      },
      {
        id: "diagnostics",
        label: "settings.label.tab-diagnostics",
        icon: settingsIcons.diagnostics,
        keywords: ["diagnostics", "health", "checks", "status", "doctor"],
      },
    ],
  },
];

/** 검색어가 항목 이름이나 관련 낱말과 맞는지 본다. 빈 검색어는 모든 항목을 통과시킨다. */
export function matchesSettingsPane(
  entry: SettingsPaneEntry,
  query: string,
): boolean {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;
  const haystack =
    `${t(entry.label)} ${entry.keywords.join(" ")}`.toLowerCase();
  return tokens.every((token) => haystack.includes(token));
}

/**
 * 다른 기계의 범위에서 여는 항목: 그 기계의 core만 읽고 쓰고 그 기계에서 효과가 나는 것. 나머지(Appearance, Browser, Sync,
 * Keyboard, Extension packages)는 이 컴퓨터의 shell main이나 OS에 붙어 있어 그 범위에서는 한 줄이다. Remote는
 * 그 기계의 Keep running만 열린다(기기·pairing·터미널 입력 허락은 이 컴퓨터의 것이다).
 */
export const MACHINE_PANES: ReadonlySet<SettingsPane> = new Set([
  "general",
  "remote",
  "providers",
  "agents",
  "tools",
  "coding",
  "shell-rules",
  "diagnostics",
]);

/** 항목의 이름. card 머리 breadcrumbs가 쓴다. */
export function paneLabel(pane: SettingsPane): string {
  const entry = SETTINGS_GROUPS.flatMap((group) => group.panes).find(
    (item) => item.id === pane,
  );
  return entry === undefined ? "" : t(entry.label);
}

const KNOWN_PANES: ReadonlySet<string> = new Set(
  SETTINGS_GROUPS.flatMap((group) => group.panes.map((entry) => entry.id)),
);

/** 저장된 layout이나 외부 요청의 값이 유효한 Settings 항목인지 본다. */
export function isSettingsPane(value: unknown): value is SettingsPane {
  return typeof value === "string" && KNOWN_PANES.has(value);
}

/**
 * 내장 정의가 알려 준 연결 방법만, 정해진 순서(로그인, key)로. 인증 없음은 내장 정의에 없고 직접 만든
 * custom provider의 loopback에만 있어 고르는 방법이 아니다.
 */
export function waysOf(ways: readonly AuthWay[]): Exclude<AuthWay, "none">[] {
  const order: Exclude<AuthWay, "none">[] = ["oauth", "api_key"];
  return order.filter((way) => ways.includes(way));
}

/** 인증 없음은 core가 있는 기계 자신의 주소다. 다른 기계의 범위이면 그 기계의 이름(`machine`)으로 말한다. */
export function wayLabel(way: AuthWay, machine?: string): string {
  switch (way) {
    case "oauth":
      return t("settings.label.way-sign-in");
    case "api_key":
      return t("settings.label.way-api-key");
    case "none":
      return machine === undefined
        ? t("settings.label.way-local")
        : t("machines.label.way-local", { name: machine });
  }
}

/** 저장 이름(`next_turn`)처럼 생긴 값은 첫 글자를 키운 낱말로, 사람이 쓴 글은 그대로 둔다. */
export function slugText(value: string): string {
  if (!/^[a-z][a-z0-9]*(?:[-_][a-z0-9]+)*$/.test(value)) return value;
  const words = value.replace(/[-_]/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** 설정 값을 사람의 말로. 목록·객체는 개수로만 말한다. */
export function valueText(value: unknown, resolved: boolean): string {
  if (!resolved) return t("settings.label.value-not-set");
  if (typeof value === "boolean") {
    return value ? t("settings.label.value-on") : t("settings.label.value-off");
  }
  if (typeof value === "number") {
    return new Intl.NumberFormat("en").format(value);
  }
  if (typeof value === "string") {
    return value === "" ? t("settings.label.value-not-set") : slugText(value);
  }
  if (Array.isArray(value)) {
    return t("settings.label.value-items", { count: value.length });
  }
  if (value !== null && typeof value === "object") {
    return t("settings.label.value-custom");
  }
  return t("settings.label.value-not-set");
}
