import { dirname, isAbsolute } from "node:path";
import { mergeCliEnv, prependPath } from "../../base/os/mod.ts";
import { createCliProcesses } from "../supervision/responsiveness/cli-processes.ts";
import { SESSION_MARKER_NAME } from "../terminals/host/env.ts";
import type { PersonEnv } from "../terminals/ports.ts";

// core가 물려받은 내부 env(`ELECTRON_RUN_AS_NODE`, `LOPHN_SERVICE`, 상위 `LOPHN_SESSION_ID` 등)다. 이것이 CLI로 새면 agent가 띄운
// Electron 앱이 Node로 뜨고, agent의 `lophn`이 띄운 core가 service로 뜬다. 터미널 env(`terminals/host/env.ts`)와 같은 이름 규칙이다.
const INTERNAL_NAME = /^(LOPHN_|ELECTRON_|NODE_CHANNEL_FD$)/;

/**
 * extension이 띄우는 CLI(Agent SDK, `codex app-server`, headless harness)의 env. `given`은 extension이 넘긴 값(탭의 session
 * 표지와 hook env, adapter가 바꾸는 칸)이다. core의 내부 env와 상위 session 표지는 지운다. API key 같은 사용자 설정은 지우지 않는다.
 */
export function cliEnv(input: {
  base: Readonly<Record<string, string | undefined>>;
  dataRoot: string;
  given?: Readonly<Record<string, string>>;
}): Record<string, string> {
  const base = Object.fromEntries(
    Object.entries(mergeCliEnv(process.platform, input.base, undefined)).filter(
      ([name]) => !INTERNAL_NAME.test(name),
    ),
  );
  // 띄운 process의 `lophn`이 이 core에 닿게 data root를 넣는다.
  const merged = mergeCliEnv(
    process.platform,
    { ...base, LOPHN_HOME: input.dataRoot },
    input.given,
  );
  return Object.fromEntries(
    Object.entries(merged).filter(([name]) => !SESSION_MARKER_NAME.has(name)),
  );
}

export function createSpawner(deps: { dataRoot: string; person: PersonEnv }) {
  let person: Record<string, string> | undefined;
  const processes = createCliProcesses((given) => {
    // ready 뒤에만 extension이 켜진다.
    const base = person ?? {};
    const cli = deps.person.cli;
    const path =
      cli !== null && isAbsolute(cli)
        ? prependPath(base, dirname(cli), process.platform)
        : undefined;
    return cliEnv({
      base: path === undefined ? base : { ...base, [path.name]: path.value },
      dataRoot: deps.dataRoot,
      ...(given === undefined ? {} : { given }),
    });
  });
  return {
    ...processes,
    // spawn은 기다릴 수 없어 extension을 켜기 전에 사람의 env를 읽어 둔다.
    async ready(): Promise<void> {
      person ??= mergeCliEnv(
        process.platform,
        await deps.person.env(),
        undefined,
      );
    },
  };
}
