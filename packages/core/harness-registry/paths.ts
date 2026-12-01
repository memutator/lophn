import type { HarnessTerminal } from "../../protocol/plugins/mod.ts";

// plugin harness가 사람의 home 기준으로 가리키는 자리가 home 안인지 본다. plugin 선언이 home 밖 file을 쓰게 하지 않는다.
// 상대 경로이고 `..` 마디가 없어야 한다(Windows 구분자와 드라이브도 거른다).
export function insideHome(path: string): boolean {
  if (path === "" || path.includes("\0")) return false;
  if (/^[A-Za-z]:/.test(path) || /^[\\/]/.test(path)) return false;
  return path.split(/[\\/]/).every((part) => part !== "..");
}

// 그 harness가 쓰는 home(skill의 project 자리는 project 폴더) 기준 자리 가운데 home 밖이거나 절대 경로인 첫 것이다. 없으면 null이다.
export function pathOutsideHome(terminal: HarnessTerminal): string | null {
  const paths: string[] = [];
  if (terminal.skills !== null) {
    paths.push(terminal.skills.user);
    if (terminal.skills.project !== null) paths.push(terminal.skills.project);
  }
  const hook = terminal.hook;
  if (hook !== null) {
    paths.push(hook.path);
    if (hook.format === "managed_json") paths.push(hook.settings);
    if (hook.format === "yaml_hooks") paths.push(hook.allowlist);
  }
  return paths.find((path) => !insideHome(path)) ?? null;
}
