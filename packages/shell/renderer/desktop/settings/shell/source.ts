import { parseLocale, type SupportedLocale } from "@lophn/i18n";
import type { FloatRect } from "../../../shell/desk-model.ts";
import type { SourceResult } from "../source.ts";

export type ChatDetail = "messages" | "compact" | "everything";
export type ChatRunningSend = "queue" | "steer";
export type ShellLanguage = SupportedLocale;

export interface ShellPrefs {
  /** 사람이 마지막으로 옮기거나 크기를 바꾼 앱 panel float 자리. */
  readonly appPanelFloatRects: Readonly<Record<string, FloatRect>>;
  /** workspace 창 맨 아래 작업 표시줄(`shell.taskbar`). */
  readonly taskbar: boolean;
  /** 사람이 끈 오른쪽 sidebar 앱 panel(`shell.sidebar_panels_off`). */
  readonly sidebarPanelsOff: readonly ContributionPick[];
  /** 사람이 끈 작업 표시줄(꺼져 있으면 title bar) tray 항목(`shell.tray_off`). */
  readonly trayOff: readonly ContributionPick[];
  /** 사람이 정한 tray 항목 순서(`shell.tray_order`). 없는 기여는 뒤에 선언 순서로 선다. */
  readonly trayOrder: readonly ContributionPick[];
  /** 사람이 바꾼 tray 항목 자리(`shell.tray_positions`). 없는 기여는 앱 선언의 position을 따른다. */
  readonly trayPositions: readonly TrayPositionPick[];
  /** 대화 화면의 기본 상세 단계(`shell.chat.detail`). */
  readonly chatDetail: ChatDetail;
  /** turn이 도는 중 Enter의 기본 전달 방식(`shell.chat.running_send`). */
  readonly chatRunningSend: ChatRunningSend;
  /** 화면 표시 언어(`shell.language`). */
  readonly language: ShellLanguage;
}

export interface ContributionPick {
  readonly app: string;
  readonly contribution: string;
}

export interface TrayPositionPick extends ContributionPick {
  readonly position: "left" | "right";
}

export interface ShellPrefsSource {
  read(): Promise<SourceResult<ShellPrefs>>;
  write<K extends keyof ShellPrefs>(
    key: K,
    value: ShellPrefs[K],
  ): Promise<SourceResult<null>>;
}

export const DEFAULT_SHELL_PREFS: ShellPrefs = {
  appPanelFloatRects: {},
  taskbar: true,
  sidebarPanelsOff: [],
  trayOff: [],
  trayOrder: [],
  trayPositions: [],
  chatDetail: "compact",
  chatRunningSend: "queue",
  language: "en",
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function rectFromValue(value: unknown): FloatRect | undefined {
  if (!isRecord(value)) return undefined;
  const { x, y, width, height } = value;
  return typeof x === "number" &&
    typeof y === "number" &&
    typeof width === "number" &&
    typeof height === "number"
    ? { x, y, width, height }
    : undefined;
}

export function floatRectsFromValue(
  value: unknown,
): ShellPrefs["appPanelFloatRects"] {
  if (!isRecord(value)) return {};
  return Object.fromEntries(
    Object.entries(value).flatMap(([app, item]) => {
      const rect = rectFromValue(item);
      return rect === undefined ? [] : [[app, rect]];
    }),
  );
}

// `shell.sidebar_panels_off`, `shell.tray_off`, `shell.tray_order`가 같은 모양이다.
export function picksFromValue(value: unknown): ContributionPick[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item: unknown) =>
    isRecord(item) &&
    typeof item.app === "string" &&
    typeof item.contribution === "string"
      ? [{ app: item.app, contribution: item.contribution }]
      : [],
  );
}

/** `order`에 든 것을 그 순서로 앞에 두고, 나머지는 받은 순서대로 뒤에 둔다. */
export function byTrayOrder<T extends ContributionPick>(
  items: readonly T[],
  order: readonly ContributionPick[],
): T[] {
  const rank = (item: T) => {
    const at = order.findIndex((pick) => sameContribution(pick, item));
    return at < 0 ? order.length : at;
  };
  return items
    .map((item, at) => ({ item, at, rank: rank(item) }))
    .sort((a, b) => a.rank - b.rank || a.at - b.at)
    .map(({ item }) => item);
}

export const sameContribution = (a: ContributionPick, b: ContributionPick) =>
  a.app === b.app && a.contribution === b.contribution;

export function trayPositionsFromValue(value: unknown): TrayPositionPick[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item: unknown) =>
    isRecord(item) &&
    typeof item.app === "string" &&
    typeof item.contribution === "string" &&
    (item.position === "left" || item.position === "right")
      ? [
          {
            app: item.app,
            contribution: item.contribution,
            position: item.position,
          },
        ]
      : [],
  );
}

export function trayPositionOf(
  pick: ContributionPick,
  defaultPosition: "left" | "right",
  overrides: readonly TrayPositionPick[],
): "left" | "right" {
  return (
    overrides.find((item) => sameContribution(item, pick))?.position ??
    defaultPosition
  );
}

export function chatDetailFromValue(value: unknown): ChatDetail {
  return value === "messages" || value === "compact" || value === "everything"
    ? value
    : DEFAULT_SHELL_PREFS.chatDetail;
}

export function chatRunningSendFromValue(value: unknown): ChatRunningSend {
  return value === "queue" || value === "steer"
    ? value
    : DEFAULT_SHELL_PREFS.chatRunningSend;
}

export function languageFromValue(value: unknown): ShellLanguage {
  return parseLocale(value) ?? DEFAULT_SHELL_PREFS.language;
}
