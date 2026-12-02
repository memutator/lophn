// 조립만 한다. 창·single instance·scheme 규칙은 각 모듈에 있고, 영역마다 `wiring/`의
// 한 file이 자기 값을 등록한다. 순서는 core 연결 → browser 탭 → artifact 탭 → 앱 view → 나머지, 창 열기는 맨 끝이다.
// core만 띄우는 intent(`--core`)는 이 조립 전에 ensure만 하고 끝난다. page host(`--page-host`)도 이 조립을 거치지 않는다(page-host/main.ts).
import { appendFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { app } from "electron";
import { startPageHost } from "../page-host/main.ts";
import { loginPathOf } from "./core/login-path.ts";
import { openShellCoreControl, productVersionOf } from "./core/supervise.ts";
import { resolveLaunchMode } from "./launch-mode.ts";
import { readOpenIntent } from "./open-intent.ts";
import { browserDataPath, resolveDataRoot } from "./paths.ts";
import { acquireSingleInstance } from "./single-instance.ts";
import * as annotate from "./wiring/annotate.ts";
import * as appCalls from "./wiring/app-calls.ts";
import * as appViews from "./wiring/app-views.ts";
import * as appearance from "./wiring/appearance.ts";
import * as artifact from "./wiring/artifact.ts";
import * as bookmarks from "./wiring/bookmarks.ts";
import * as browser from "./wiring/browser.ts";
import { createShellContext } from "./wiring/context.ts";
import * as core from "./wiring/core.ts";
import * as crash from "./wiring/crash.ts";
import * as desktop from "./wiring/desktop.ts";
import * as detached from "./wiring/detached.ts";
import * as editor from "./wiring/editor.ts";
import * as harnessWidget from "./wiring/harness-widget.ts";
import * as layout from "./wiring/layout.ts";
import * as machines from "./wiring/machines.ts";
import * as secretInput from "./wiring/secret-input.ts";
import * as surface from "./wiring/surface.ts";
import * as terminal from "./wiring/terminal.ts";
import * as threadBookmarks from "./wiring/thread-bookmarks.ts";

// shell이 띄우는 core가 이 env를 물려받으므로 어느 것보다 먼저 둔다.
const loginPath = loginPathOf(process.platform, process.env);
if (loginPath) process.env.PATH = loginPath;

// `--core`와 `--page-host` intent는 창·tray를 조립하지 않는다.
const mode = resolveLaunchMode({ argv: process.argv });
if (mode.core) void ensureCoreOnly();
else if (mode.pageHost) startPageHost();
else startDesktop();

// core만 ensure하고 끝난다. shell 자원은 하나도 만들지 않는다.
async function ensureCoreOnly(): Promise<void> {
  const dataRoot = resolveDataRoot();
  const reportFailure = async (message: string): Promise<void> => {
    console.error(message);
    // Windows 로그인 시작(HKCU Run)은 stderr를 버려 실패 원인이 보이지 않는다. data root 아래 log file에도 남긴다.
    try {
      const logsDir = join(dataRoot, "logs");
      await mkdir(logsDir, { recursive: true, mode: 0o700 });
      await appendFile(
        join(logsDir, "shell-core.jsonl"),
        `${JSON.stringify({
          at: new Date().toISOString(),
          level: "error",
          component: "shell/core-launch",
          message,
        })}\n`,
        { mode: 0o600 },
      );
    } catch {
      // data root가 없거나 쓰지 못해도 stderr 출력과 exit 1은 그대로 진행한다.
    }
  };
  const repoRoot = core.coreRoot();
  const productVersion = productVersionOf(repoRoot);
  if (productVersion === undefined) {
    await reportFailure(
      "[lophn] package.json 판을 읽지 못해 core를 띄우지 않는다",
    );
    app.exit(1);
    return;
  }
  const control = openShellCoreControl({
    launch: { repoRoot, dataRoot },
    productVersion,
  });
  if (!control.ok) {
    await reportFailure(
      `[lophn] core control 자리를 잡지 못했다: ${control.error.message}`,
    );
    app.exit(1);
    return;
  }
  const ensured = await control.value
    .ensure()
    .catch((error: Error): { ok: false; error: { message: string } } => ({
      ok: false,
      error: { message: error.message },
    }));
  if (!ensured.ok) {
    await reportFailure(
      `[lophn] core를 띄우지 못했다: ${ensured.error.message}`,
    );
  }
  app.exit(ensured.ok ? 0 : 1);
}

function startDesktop(): void {
  // core를 건드리기 전에 lock부터 잡는다. 곧 끝날 두 번째 process가 core를 띄우거나 갈아 띄우지 않게 한다.
  // lock은 userData 폴더에 걸리고, session이 생기기 전에 userData를 데이터 root 안으로 잡아야 한다.
  const dataRoot = resolveDataRoot();
  app.setPath("userData", browserDataPath(dataRoot));
  // 떠 있는 것이 page host면 물러나며 이 시작을 다시 띄운다. page host의 env에는 display가 없어 이 env를 같이 보낸다(page-host/main.ts).
  const lock = {
    requestSingleInstanceLock: (data: { dataRoot: string }) =>
      // Electron의 process.env는 structured clone이 안 돼 lock 요청이 던진다. 평범한 객체로 옮긴다.
      app.requestSingleInstanceLock({ ...data, env: { ...process.env } }),
    quit: () => app.quit(),
  };
  if (!acquireSingleInstance(lock, dataRoot)) return;
  // 떠 있는 shell이 없는 `--quit`은 끌 것이 없다. 창도 core도 띄우지 않고 끝난다(정리 스크립트가 lophn을 새로 띄우지 않게).
  if (readOpenIntent(process.argv).kind === "quit") {
    app.quit();
    return;
  }

  const ctx = createShellContext();
  const add = <T extends { stop(): void }>(area: T): T => {
    ctx.registered.push(area);
    return area;
  };

  add(crash.register(ctx));
  add(core.register(ctx));
  add(machines.register(ctx));
  const bookmarkStore = add(bookmarks.register(ctx));
  const browserViews = add(browser.register(ctx, bookmarkStore));
  const artifacts = add(artifact.register(ctx, browserViews));
  add(harnessWidget.register(ctx, browserViews));
  const views = add(appViews.register(ctx, browserViews, artifacts));
  const calls = add(appCalls.register(ctx, views));
  add(annotate.register(ctx, views, artifacts));
  add(appearance.register(ctx));
  const terminals = add(terminal.register(ctx, calls.appSessions));
  add(threadBookmarks.register(ctx));
  add(editor.register(ctx));
  const detachedWindows = add(detached.register(ctx, views));
  add(layout.register(ctx, detachedWindows));
  const surfaceHost = add(
    surface.register(ctx, views.appFrame, artifacts.views),
  );
  // 보호 입력 창이 agent의 한 번 넣기를 browser driver로 친다. driver는 surface가 만든다.
  add(secretInput.register(ctx, surfaceHost.typeOnce));
  add(desktop.register(ctx, views, terminals));

  // shell 자원과 core 연결을 정리하는 한 번의 순서. Quit·`--quit`·OS 종료가 같이 쓴다.
  // core는 멈추지 않는다(`Stop lophn`만 control stop을 보낸다). 이미 멈췄으면 아무것도 안 한다.
  app.once("will-quit", () => ctx.stopAll());
}
