// ShellPrefsSource를 shell 설정의 읽기·쓰기로 만든다.
import type { CoreSource } from "../../connection/connection.ts";
import { chooseSetting, readEffective } from "../declared.ts";
import {
  chatDetailFromValue,
  chatRunningSendFromValue,
  floatRectsFromValue,
  languageFromValue,
  picksFromValue,
  type ShellPrefs,
  type ShellPrefsSource,
  trayPositionsFromValue,
} from "./source.ts";

// packages/core/config/shell-settings.ts의 key와 같은 글자다(shell은 core를 import하지 못한다).
const KEYS = {
  appPanelFloatRects: "shell.app_panel_float_rects",
  taskbar: "shell.taskbar",
  sidebarPanelsOff: "shell.sidebar_panels_off",
  trayOff: "shell.tray_off",
  trayOrder: "shell.tray_order",
  trayPositions: "shell.tray_positions",
  chatDetail: "shell.chat.detail",
  chatRunningSend: "shell.chat.running_send",
  language: "shell.language",
} as const satisfies Record<keyof ShellPrefs, string>;

export function coreShellPrefsSource(core: CoreSource): ShellPrefsSource {
  return {
    async read() {
      const read = await readEffective(core, Object.values(KEYS));
      if (!read.ok) return read;
      return {
        ok: true,
        value: {
          appPanelFloatRects: floatRectsFromValue(
            read.value.get(KEYS.appPanelFloatRects),
          ),
          taskbar: read.value.get(KEYS.taskbar) !== false,
          sidebarPanelsOff: picksFromValue(
            read.value.get(KEYS.sidebarPanelsOff),
          ),
          trayOff: picksFromValue(read.value.get(KEYS.trayOff)),
          trayOrder: picksFromValue(read.value.get(KEYS.trayOrder)),
          trayPositions: trayPositionsFromValue(
            read.value.get(KEYS.trayPositions),
          ),
          chatDetail: chatDetailFromValue(read.value.get(KEYS.chatDetail)),
          chatRunningSend: chatRunningSendFromValue(
            read.value.get(KEYS.chatRunningSend),
          ),
          language: languageFromValue(read.value.get(KEYS.language)),
        },
      };
    },
    write: (key, value) => chooseSetting(core, KEYS[key], value),
  };
}
