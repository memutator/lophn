// 공유 앱 supervisor 진입점. core가 platform 신뢰 child 감독 pipe로 띄운다.
// credential은 hello frame 한 번으로만 받고 argv·환경에는 없다. 자식 앱에는 supervisor의
// machine credential을 주지 않고 자식마다 core가 발급한 app credential을 준다.
import { execFile } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import process from "node:process";
import { Writable } from "node:stream";
import { createIdSource, systemClock } from "../../../base/mod.ts";
import { encodeFrame } from "../../../protocol/base/mod.ts";
import { readMachineIdSync } from "../../machine/mod.ts";
import { createPreparationService } from "../../apps/releases/preparation.ts";
import { procRssReader } from "../../apps/runtime/observations/memory.ts";
import {
  createSocketDirectory,
  SOCKET_SLOTS,
  slotSockets,
} from "../../apps/runtime/processes/mod.ts";
import { attachControlLink } from "../../apps/runtime/supervisor/mod.ts";
import {
  CRASH_LOCATIONS,
  crashDiagnostic,
  installCrashHandler,
} from "../../diagnostics/mod.ts";
import {
  fromReadable,
  toWriter,
} from "../../supervision/responsiveness/pipe.ts";
import { windowsEnvironment } from "../../supervision/security/child-env.ts";
import { assembleSupervisor } from "./assembly.ts";
import { unixControlTransport } from "./control-http.ts";
import { createChildDataRunner } from "./data-runner.ts";
import { createChildPreparationRunner } from "./release-runner.ts";
import { spawnApp } from "./spawn.ts";

// 'data'로 받아 core가 살아 있는 동안 frame이 온다(pipe.ts의 paused mode 우회).
const stdin = fromReadable(process.stdin);

// stdout은 frame 전용이다. 쓰기는 호출 순서대로 이어서 frame이 섞이지 않게 한다.
const stdout = toWriter(process.stdout);
let writing: Promise<void> = Promise.resolve();
function send(message: unknown): Promise<void> {
  return writeFrame(
    encodeFrame({ kind: "json", channel: 0, payload: message }),
  );
}
function sendBytes(channel: number, chunk: Uint8Array): Promise<void> {
  return writeFrame(encodeFrame({ kind: "bytes", channel, payload: chunk }));
}
function sendEnd(channel: number): Promise<void> {
  return writeFrame(encodeFrame({ kind: "end", channel }));
}
function writeFrame(bytes: Uint8Array): Promise<void> {
  writing = writing.then(() => stdout.write(bytes));
  return writing;
}

const port: { value: number } = { value: 0 };

// 자리를 쥔 앱마다 고정 자리의 socket이다. 자리를 쥔 동안 같은 앱은 같은 경로를 쓰므로 이전 자식이 남긴 파일을
// 새 자식 전에 그 경로에서 지우면 되고, socket 경로가 OS의 한도 안에 든다.
// 자리는 자식 process가 끝난 것을 확인한 뒤에 돌려주고(`releaseSockets`), 이전 자식이 남긴 socket 파일은 다음에 그 번호를 받는 자식이 띄우기 전에 지운다.
const slots = new Map<string, number>();
// socket 폴더는 data root마다 나뉘므로 core와 같은 LOPHN_HOME이 있어야 한다.
const dataRoot = process.env.LOPHN_HOME;
// 앱의 broker·control socket 자리. 쥔 자리가 있으면 그것을, 없으면 비어 있는 가장 작은 번호를 준다. 파일은 건드리지 않는다.
function workspaceOf(app: string): { broker: string; control: string } {
  let slot = slots.get(app);
  if (slot === undefined) {
    const taken = new Set(slots.values());
    slot = 0;
    while (taken.has(slot)) slot += 1;
    if (slot >= SOCKET_SLOTS) throw new Error("no free app socket slot");
    slots.set(app, slot);
  }
  if (dataRoot === undefined) throw new Error("LOPHN_HOME is not set");
  const created = createSocketDirectory({
    dataRoot,
    xdgRuntimeDir: process.env.XDG_RUNTIME_DIR,
    uid: process.getuid?.() ?? 0,
    ensureDir: (path, mode) => mkdirSync(path, { recursive: true, mode }),
    tempParent: tmpdir(),
  });
  if (!created.ok) throw new Error(created.error.message);
  const made = slotSockets(created.value.directory, slot, process.platform);
  if (!made.ok) throw new Error(made.error.message);
  return { broker: made.value.brokerSocket, control: made.value.controlSocket };
}

// 이전 자식이 남긴 socket 파일은 종료 확인 뒤 새 자식을 띄울 때 지운다. 정지할 때는 아무것도 지우지 않는다.
// 이 폴더는 core socket과 core 터미널 bridge의 `core-<pid>/`가 같이 쓴다. 판이 바뀌어 옛 core를 멈출 때 옛 supervisor가
// 폴더를 지우면 이미 떠 있는 새 core의 init file·hook socket이 사라진다.
function socketPathsOf(app: string): { broker: string; control: string } {
  const made = workspaceOf(app);
  // Windows의 named pipe는 파일이 아니라 낡은 것이 남지 않는다.
  if (process.platform === "win32") return made;
  for (const path of [made.broker, made.control]) {
    try {
      rmSync(path);
    } catch {
      /* 없으면 지울 것이 없다 */
    }
  }
  return made;
}

async function readBody(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

// core 기동이 이미 `machine.json`을 만들었다. 읽지 못하면 앱 시작 줄을 만들 수 없으므로 supervisor가 뜨지 않는다.
if (dataRoot === undefined) throw new Error("LOPHN_HOME is not set");
const machine = readMachineIdSync(dataRoot);
if (!machine.ok) throw new Error(machine.error.message);

const credential: { value: string } = { value: "" };

// release 준비는 core가 data root(LOPHN_HOME)와 함께 띄우는 이 supervisor가 요청마다 자식으로 돌린다.
// 진행은 이 프로세스의 메모리다(apps/releases).
const preparation =
  dataRoot === undefined
    ? undefined
    : createPreparationService(
        createChildPreparationRunner({
          dataRoot,
        }),
      );

const assembled = assembleSupervisor({
  machine: machine.value,
  ...(dataRoot === undefined ? {} : { dataRoot }),
  ...(preparation === undefined ? {} : { preparation }),
  // activation의 backup·migration·restore는 종료 확인 뒤 앱 전용 data worker가 한다.
  ...(dataRoot === undefined
    ? {}
    : {
        data: createChildDataRunner({ dataRoot }),
      }),
  clock: systemClock,
  ids: createIdSource({
    clock: systemClock,
    random: { fill: (bytes: Uint8Array) => crypto.getRandomValues(bytes) },
  }),
  environment: {
    ...(process.env.HOME ? { home: process.env.HOME } : {}),
    ...(process.env.XDG_CACHE_HOME
      ? { xdgCacheHome: process.env.XDG_CACHE_HOME }
      : {}),
    ...(process.env.PATH ? { path: process.env.PATH } : {}),
    windows: windowsEnvironment(),
  },
  socketPaths: socketPathsOf,
  releaseSockets: (key) => void slots.delete(key),
  nonce: () => crypto.randomUUID(),
  wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  spawn: (launch) => spawnApp(launch),
  async post(path, bearer, body) {
    const response = await fetch(`http://127.0.0.1:${port.value}/${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${bearer}`,
      },
      body: JSON.stringify(body),
    });
    return { status: response.status, body: await readBody(response) };
  },
  control: unixControlTransport,
  send,
  rss: procRssReader(
    process.platform,
    "/proc",
    (command, args) =>
      new Promise((resolve) => {
        execFile(command, args, { timeout: 2_000 }, (error, stdout) =>
          resolve(error === null ? stdout : undefined),
        );
      }),
  ),
});

const link = attachControlLink(assembled.supervisor, stdin, {
  send,
  sendBytes,
  sendEnd,
  ops: assembled.ops,
  onHello(hello) {
    port.value = hello.apiPort;
    credential.value = hello.credential;
    assembled.onHello({
      credential: hello.credential,
      apiPort: hello.apiPort,
    });
  },
  onCredential: (response) => assembled.onCredential(response),
});

// supervisor가 예상 밖으로 죽어도 detached 앱 자식을 남기지 않는다.
// 정지는 한 번만 돈다. 신호와 crash가 겹쳐도 같은 promise를 기다린다.
let stopping: Promise<void> | undefined;
const stopOnce = () => (stopping ??= assembled.supervisor.stop());
const shutdown = () => {
  void stopOnce().finally(() => process.exit(0));
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
installCrashHandler({
  // core에 한 줄 보내고 앱 자식을 정지한 뒤 종료한다. core가 component·location을 정해 log에 쓴다.
  write: async () => {
    await send(
      crashDiagnostic({
        component: "platform/app-supervisor",
        location: CRASH_LOCATIONS.appSupervisor,
        at: systemClock.now(),
      }),
    ).catch(() => {});
    await stopOnce();
  },
  stderr: Writable.toWeb(process.stderr) as WritableStream<Uint8Array>,
  redact: (text) => text,
  exit: process.exit,
  // 앱 정지 유예(10초)와 강제 종료 확인이 들어갈 시간이다.
  deadlineMs: 15_000,
});

await link.closed;
assembled.shutdown();
// 열린 timer(관측·ready 기한)가 남아 있어도 core가 끝난 supervisor는 끝낸다.
process.exit(0);
