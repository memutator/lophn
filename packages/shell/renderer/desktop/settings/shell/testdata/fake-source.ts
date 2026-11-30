// 메모리에만 쥐는 shell 설정. dev mock과 gallery가 쓴다.
import {
  DEFAULT_SHELL_PREFS,
  type ShellPrefs,
  type ShellPrefsSource,
} from "../source.ts";

export function memoryShellPrefsSource(
  initial: ShellPrefs = DEFAULT_SHELL_PREFS,
): ShellPrefsSource {
  let value = initial;
  return {
    read: () => Promise.resolve({ ok: true, value }),
    write(key, next) {
      value = { ...value, [key]: next };
      return Promise.resolve({ ok: true, value: null });
    },
  };
}
