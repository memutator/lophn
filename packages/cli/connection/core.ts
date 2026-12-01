// binary가 core에 붙는 한 길이다. 공용 ensure로 core를 띄우거나 붙어 user 자격을 받고, 부른 자리(탭 표지·기록)를 함께 알린다.
// 그 자리가 turn 중인 harness면 core가 agent 자격도 주고, 그 자격으로만 부른다.
import {
  err,
  ok,
  type OsPlatform,
  type Result,
  systemClock,
} from "../../base/mod.ts";
import type { LophnError } from "../../base/mod.ts";
import {
  type ControlDial,
  controlConnect,
  controlIdentify,
  controlStop,
  type EnsureTimer,
  ensureCore,
  type RpcFetch,
  type SpawnDetached,
} from "../../protocol/client/mod.ts";
import type { CommandCore } from "../commands/types.ts";
import { clientCore } from "./command-core.ts";
import { createCoreClient } from "./client/core.ts";
import {
  type DaemonAddress,
  explicitDaemonAddress,
  LOPHN_DAEMON_URL,
  sameCoreAddress,
} from "./client/daemon.ts";
import { cliDial, spawnDetachedCore } from "./client/node.ts";
import { inAgentShell, placeOf } from "./client/place.ts";

export type CliConnection = {
  core: CommandCore;
  // 출력에서 지울 자격이다. agent 자격이면 그것이고, 아니면 user token이다.
  token: string;
  // 부른 자리가 turn 중인 harness라 agent로 붙었다.
  agent: boolean;
};

type CliIo = {
  env: { get(name: string): string | undefined };
  // 없으면 core socket 경로도, detached 시작도 할 수 없다.
  dataRoot: string | undefined;
  platform: OsPlatform;
  // 설치본의 platform/ 또는 개발 checkout의 root다. core entry와 Electron 자리가 여기서 나온다.
  platformRoot: string;
  // root package.json의 판. identify가 알린 판과 다르면 ensure가 core를 한 번 갈아 띄운다.
  productVersion: string;
  fetch?: RpcFetch;
  // 시험·다른 입구가 끼우는 IO. 없으면 node adapter를 쓴다.
  dial?: ControlDial;
  spawnDetached?: SpawnDetached;
  // `running`이면 사람 명령도 이미 떠 있는 core에만 붙고 띄우지 않는다(`harness install`의 계정 폴더 맞추기).
  start?: "ensure" | "running";
};

const TIMER: EnsureTimer = {
  setTimeout: (callback, ms) => setTimeout(callback, ms),
  clearTimeout: (id) => clearTimeout(id as NodeJS.Timeout),
};

// 붙기만 하는 길이 기동 중인 core를 기다리는 한도. ensure의 ready 기다림과 같다.
const STARTING_MS = 60_000;

type Io = { dial: ControlDial; spawnDetached: SpawnDetached };

// control socket 경로는 data root와 OS에서 나온다. 데이터 root를 모르면 core를 찾을 수도 띄울 수도 없다.
function dataRootOf(request: {
  dataRoot: string | undefined;
}): Result<string, LophnError> {
  const dataRoot = request.dataRoot;
  return dataRoot === undefined || dataRoot === ""
    ? err({ code: "unavailable", message: "lophn data root를 찾지 못했다" })
    : ok(dataRoot);
}

function dialOf(request: {
  env: { get(name: string): string | undefined };
  dataRoot: string;
  platform: OsPlatform;
  dial?: ControlDial;
}): Result<ControlDial> {
  if (request.dial !== undefined) return ok(request.dial);
  const connected = cliDial({
    dataRoot: request.dataRoot,
    platform: request.platform,
    xdgRuntimeDir: request.env.get("XDG_RUNTIME_DIR"),
  });
  return connected.ok
    ? connected
    : err({ code: "unavailable", message: connected.error.message });
}

function ioOf(request: CliIo): Result<Io> {
  const dataRoot = dataRootOf(request);
  if (!dataRoot.ok) return dataRoot;
  const dial = dialOf({ ...request, dataRoot: dataRoot.value });
  if (!dial.ok) return dial;
  return ok({
    dial: dial.value,
    spawnDetached:
      request.spawnDetached ??
      spawnDetachedCore({
        platformRoot: request.platformRoot,
        dataRoot: dataRoot.value,
      }),
  });
}

function clientAt(
  baseUrl: string,
  token: string,
  fetch: RpcFetch | undefined,
): CommandCore {
  return clientCore(
    createCoreClient({
      baseUrl,
      token,
      ...(fetch === undefined ? {} : { fetch }),
    }),
  );
}

// 이미 서 있는 core에만 붙는다. 명시 주소가 있으면 identify가 알린 주소와 같은 core인지 먼저 확인하고,
// 다르면 자격을 받기 전에 실패한다. 한 core의 자격을 다른 loopback server로 보내지 않는다.
// ensure가 띄우는 core는 주소를 정하지 않는다.
// 기동 중(starting)인 core는 ready를 기다린다. core가 afterReady에서 부른 CLI가 control의 ready보다 먼저 닿을 수 있다.
async function joinRunning(
  io: Io,
  explicit: DaemonAddress | undefined,
): Promise<Result<{ apiUrl: string }, LophnError>> {
  const deadline = systemClock.nowMs() + STARTING_MS;
  let identified = await controlIdentify({ dial: io.dial });
  while (
    identified.ok &&
    identified.value.state === "starting" &&
    systemClock.nowMs() < deadline
  ) {
    await new Promise<void>((resolve) => TIMER.setTimeout(resolve, 100));
    identified = await controlIdentify({ dial: io.dial });
  }
  if (!identified.ok) return identified;
  const apiUrl = identified.value.api_url;
  if (apiUrl === null) {
    return err({ code: "unavailable", message: "core가 준비되지 않았다" });
  }
  if (explicit !== undefined && !sameCoreAddress(explicit.url, apiUrl)) {
    return err({
      code: "unavailable",
      message: `명시 daemon 주소(${explicit.url})가 core의 API 주소(${apiUrl})와 다르다`,
    });
  }
  return ok({ apiUrl: explicit?.url ?? apiUrl });
}

function connectionOf(
  request: CliIo,
  apiUrl: string,
  connected: { user_token: string; agent_token?: string },
): CliConnection {
  const token = connected.agent_token ?? connected.user_token;
  return {
    core: clientAt(apiUrl, token, request.fetch),
    token,
    agent: connected.agent_token !== undefined,
  };
}

// 명시 주소가 있거나 띄우지 말라고 했으면 서 있는 core에 붙기만 한다. 자격은 같은 core의 connect로 받는다.
async function joinAtAddress(
  request: CliIo,
  io: Io,
  explicit: DaemonAddress | undefined,
  place: string | undefined,
): Promise<Result<CliConnection, LophnError>> {
  const joined = await joinRunning(io, explicit);
  if (!joined.ok) return joined;
  const connected = await controlConnect({ dial: io.dial }, "cli", place);
  if (!connected.ok) return connected;
  return ok(connectionOf(request, joined.value.apiUrl, connected.value));
}

// 명령은 ensure 뒤에 부른다. core가 없으면 띄우고, 판이 다르면 한 번 갈아 띄운다.
async function ensureAndJoin(
  request: CliIo,
  io: Io,
  place: string | undefined,
): Promise<Result<CliConnection, LophnError>> {
  const ensured = await ensureCore(
    {
      dial: io.dial,
      spawnDetached: io.spawnDetached,
      clock: systemClock,
      timer: TIMER,
    },
    {
      client: "cli",
      productVersion: request.productVersion,
      ...(place === undefined ? {} : { place }),
    },
  );
  if (!ensured.ok) return err(ensured.error);
  return ok(connectionOf(request, ensured.value.api_url, ensured.value));
}

export async function openConnection(
  request: CliIo,
): Promise<Result<CliConnection, LophnError>> {
  const explicit = explicitDaemonAddress({
    env: request.env.get(LOPHN_DAEMON_URL),
  });
  if (!explicit.ok) return explicit;
  // agent shell에서 사람 자격을 받거나 core를 새로 띄우지 않는다.
  if (inAgentShell(request.env)) {
    return err({
      code: "forbidden",
      message:
        'lophn commands do not run inside the shell tool. Call the lophn tool with the same words instead, e.g. args ["tab", "open", "--url", "https://example.com"].',
    });
  }
  const io = ioOf(request);
  if (!io.ok) return io;
  const place = placeOf(request.env);
  if (explicit.value !== undefined || request.start === "running") {
    return joinAtAddress(request, io.value, explicit.value, place);
  }
  return ensureAndJoin(request, io.value, place);
}

// `lophn core stop`. core를 띄우지 않고 control에 stop만 보낸다. turn 중인 agent는 core를 멈출 수 없다.
export async function stopCore(request: {
  env: { get(name: string): string | undefined };
  dataRoot: string | undefined;
  platform: OsPlatform;
  dial?: ControlDial;
}): Promise<Result<null, LophnError>> {
  const forbidden = err({
    code: "forbidden" as const,
    message: "an agent cannot stop core",
  });
  if (inAgentShell(request.env)) return forbidden;
  const dataRoot = dataRootOf(request);
  if (!dataRoot.ok) return dataRoot;
  const dial = dialOf({ ...request, dataRoot: dataRoot.value });
  if (!dial.ok) return dial;
  const place = placeOf(request.env);
  if (place !== undefined) {
    const connected = await controlConnect({ dial: dial.value }, "cli", place);
    if (connected.ok && connected.value.agent_token !== undefined) {
      return forbidden;
    }
  }
  return controlStop({ dial: dial.value });
}
