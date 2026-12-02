// core의 host queue가 `/host-link` 연결(`ctx.hostLink`)로 미는 요청을 받아 그 workspace를 보이는 창에 push한다(agent가 연 탭). 단 browser(`--url`)·artifact(`--artifact`) 탭은
// 그 workspace를 보이는 창이 없으면 가장 최근 일반 창이 page를 만들어 두고(일반 창이 하나도 없으면 focus 없이 하나 연다), page가 붙을 때(bind) core에 답한다.
// core가 시킬 일을 담는 queue는 메모리에 있고(`protocol/lophn-agent/host-queue.ts`), 여기는 보이는 workspace가 바뀔 때 `visible`로 알린다.
// 창을 앞으로 가져오거나 focus하지 않는다(알림의 `reveal()`과 다르다): agent가 연 탭은 사람이 하던 일을 끊지 않는다.
// `browser_call`은 browser·preview·artifact 탭의 page에 CDP로 돌린다(browser/agent/). 창이 탭의 view session을 bind로 알리고,
// agent가 다루는 탭의 take control 상태(사람이 가져왔는가)를 이 메모리가 든다. core는 모른다.
// preview 탭이 기기를 고르면 창이 emulate로 알리고, 같은 debugger를 driver와 나눠 그 view에 건다(browser/agent/emulation.ts).
// 사람이 다른 기기에서 보는 host browser 탭의 frame과 입력과 멀리서 잡기는 `page_*` 연결 요청으로 받는다(browser/agent/stream.ts).
import type { BrowserWindow } from "electron";
import {
  SURFACE_ACK_CHANNEL,
  SURFACE_CONTROL_CHANNEL,
  SURFACE_EMULATE_CHANNEL,
  SURFACE_EMULATION_CHANNEL,
  SURFACE_RELEASE_ID,
  SURFACE_REPORT_CHANNEL,
  SURFACE_REQUEST_CHANNEL,
  SURFACE_TAKE_CHANNEL,
  SURFACE_WORKSPACE_CHANNEL,
  surfaceAckSchema,
  surfaceEmulateSchema,
  type SurfaceEmulateResult,
  type SurfaceEmulationLost,
  surfaceReportSchema,
  type SurfaceRequest,
  surfaceTakeSchema,
  surfaceWorkspaceSchema,
  type SurfaceWorkspace,
} from "../../../ipc/surface.ts";
import {
  type ControlState,
  createTabControl,
} from "../../browser/agent/control.ts";
import {
  type BrowserDriver,
  createBrowserDriver,
} from "../../browser/agent/driver.ts";
import { createEmulation } from "../../browser/agent/emulation.ts";
import { electronLookup } from "../../browser/agent/electron-page.ts";
import { pageOf } from "../../browser/agent/page.ts";
import { createPageStream } from "../../browser/agent/stream.ts";
import type {
  HostRequest,
  HostToolOutput,
} from "../../../../protocol/lophn-agent/host-queue.ts";
import { HOME_TERMINAL_PROJECT } from "../../../../protocol/coding-agent/terminals.ts";
import type { AppFrameService } from "../../app-frame/registry.ts";
import type { ArtifactViews } from "../../artifact/registry.ts";
import { checkCaller, checkInput, type IpcEvent } from "../ipc-guard.ts";
import type { Registered, ShellContext } from "./context.ts";
import { recentWindow } from "./desktop-window.ts";

// 창이 탭 요청을 받지 못했을 때 retry로 답하기 전에 쉬는 시간이다. core는 retry를 맨 뒤로 돌려 다음 밀기(1초마다, 새 요청이
// 들어오면 바로)에 다시 보내므로, 여기서 쉬지 않으면 받지 못할 창에 곧바로 다시 보낼 수 있다.
const RETRY_MS = 1000;
// 보이는 workspace가 바뀌었는지 보는 간격이다. 창 detach는 다른 wiring에서 일어나 들을 곳이 없다.
const VISIBLE_MS = 1000;
// 창이 탭을 열고 ack하는 기한이다. 넘으면 retry로 되돌려 RETRY_MS 뒤 다시 보낸다.
const ACK_TIMEOUT_MS = 1500;
// 창이 없어 browser 탭 열기가 새로 연 창마저 만들지 못했을 때 agent가 받는 문장이다(원인, 다음 할 일, 되풀이가 통하는지).
const NO_WINDOW =
  "No lophn window could be opened, so the browser page cannot be created. Retrying may help once; if it fails again, tell the person.";
// page가 붙었다(bind)고 core의 browser 탭 열기에 답하는 결과다.
const BIND_OK: HostToolOutput = { content: [{ type: "text", text: "opened" }] };
// page를 둘 창이 열기에 답하기 전에 닫혔다.
const WINDOW_CLOSED =
  "The lophn window that was to hold the browser page was closed, so the tab was not opened. Try `lophn tab open` once more; if it fails again, tell the person.";

// page가 만들어졌다고 알리지 못한 채 닫혔다(예: artifact 열기 실패).
const PAGE_OPEN_FAILED =
  "The page could not be opened in the lophn window. Try `lophn tab open` once more; if it fails again, tell the person.";

type Workspace = NonNullable<SurfaceWorkspace["workspace"]>;
// 창에 보내는 탭 요청이다. target·desk·group은 열기에만 있다. 주인 고치기(`tab_owner`)는 그 workspace를 보이는 창이 그 layout에서 한다.
type TabRequest = SurfaceRequest["request"];

const sameWorkspace = (a: Workspace, b: Workspace) =>
  a.kind === b.kind && (a.kind === "home" || a.id === (b as typeof a).id);
const workspaceKeyOf = (workspace: Workspace) =>
  workspace.kind === "home" ? "home" : `${workspace.kind}:${workspace.id}`;

export function register(
  ctx: ShellContext,
  appFrame: Pick<AppFrameService, "senderView">,
  artifacts: Pick<ArtifactViews, "guestId">,
): Registered & Pick<BrowserDriver, "typeOnce"> {
  const registry = ctx.overlays.overlayRegistry();
  // 창(webContents id)이 보이는 workspace.
  const shown = new Map<number, Workspace>();
  const pending = new Map<string, (opened: boolean) => void>();
  // browser·preview·artifact host 탭이 어느 창(webContents id)의 어느 view인지. 창이 bind로 알린다.
  const bound = new Map<string, { window: number; view_session: string }>();
  // 이 main이 창에 보낸 browser·artifact 탭 열기의 workspace와 page를 둔 일반 창. 창이 닫히면 page가 사라지므로 그 탭을 core 표에서 빼야 하는
  // 탭이다. 창은 열기를 보낸 창이고, 다른 일반 창이 bind하면 그 창으로 바뀐다. 닫기·재열기가 bind 전에 오면 이 창으로 보낸다.
  const hostPages = new Map<string, { workspace: Workspace; window: number }>();
  // page가 만들어졌다고(bind) 알리기를 기다리는 browser·artifact 탭 열기. 탭 id로 찾는다.
  const opening = new Map<string, string>();
  // core에 `viewed`로 마지막에 보낸 workspace의 key.
  let lastViewed: string | null = null;
  // 창(webContents id)이 보는 workspace의 탭 목록(layout key → core에 알린 탭 id와 종류). 탭 id는 이 process가 사는 동안 올리는 수다.
  const tabsOf = new Map<
    number,
    { workspace: string; tabs: Map<string, { id: string; kind: string }> }
  >();
  let tabSerial = 0;

  // 그 탭을 가진 창의 renderer에 take control 상태를 민다.
  const pushControl = (tab: string, state: ControlState) => {
    const at = bound.get(tab);
    for (const window of ctx.windows) {
      if (window.isDestroyed() || window.webContents.id !== at?.window)
        continue;
      window.webContents.send(SURFACE_CONTROL_CHANNEL, { tab, ...state });
    }
  };
  const control = createTabControl((tab, state) => {
    pushControl(tab, state);
    stream.controlChanged(tab, state);
  });
  const lookup = electronLookup(appFrame, artifacts, ctx.browserProfiles);
  // 멀리서 보는 것은 host browser 탭뿐이다(preview·artifact는 보지 않는다).
  const stream = createPageStream({
    page: (tab) => {
      const at = bound.get(tab);
      return at === undefined
        ? undefined
        : pageOf(lookup, "browser", at.view_session);
    },
    control,
    send: (frame) => ctx.hostLink.send(frame),
    nowMs: () => Date.now(),
    schedule: (run, ms) => {
      const timer = setTimeout(run, ms);
      return () => clearTimeout(timer);
    },
    input: ctx.driverInput,
  });
  control.onForget((tab) => stream.forget(tab));
  // 풀린 기기는 모든 창에 알리고 그 view session의 preview 탭만 듣는다(사람이 연 preview 탭은 bind하지 않아 창을 모른다).
  const emulation = createEmulation(lookup, (viewSession) => {
    const lost: SurfaceEmulationLost = {
      view_session: viewSession,
      reason: "devtools",
    };
    for (const window of ctx.windows) {
      if (!window.isDestroyed()) {
        window.webContents.send(SURFACE_EMULATION_CHANNEL, lost);
      }
    }
  });
  const driver = createBrowserDriver({
    viewSession: (tab) => bound.get(tab)?.view_session,
    releaseLogin: (request) => ctx.core.releaseLogin(request),
    lookup,
    control,
    nowMs: () => Date.now(),
    input: ctx.driverInput,
  });

  // 최소화되거나 숨겨진 창의 page는 그리지 않는다. 되살아나면 screencast를 다시 켠다(frame이 와야 그린다고 본다).
  ctx.windowHooks.created.push((window) => {
    const id = window.webContents.id;
    const each = (run: (tab: string) => void) => () => {
      for (const [tab, at] of bound) if (at.window === id) run(tab);
    };
    window.on("minimize", each(stream.blank));
    window.on("hide", each(stream.blank));
    // Wayland에서는 `restore()`가 guest를 다시 그리게 하지 못한다(screencast frame 0). hide 뒤 show만 돌아오므로 창이 한 번
    // 깜빡이는 값을 치른다. hide와 show가 blank와 wake를 거쳐 마지막은 wake다.
    const wayland =
      process.platform === "linux" &&
      !process.argv.includes("--ozone-platform=x11") &&
      process.env["ELECTRON_OZONE_PLATFORM_HINT"] !== "x11" &&
      (process.env["XDG_SESSION_TYPE"] === "wayland" ||
        Boolean(process.env["WAYLAND_DISPLAY"]));
    let repainting = false;
    window.on("restore", () => {
      if (window.isDestroyed() || repainting) return;
      const hosts = [...bound.values()].some((at) => at.window === id);
      if (wayland && hosts) {
        repainting = true;
        try {
          window.hide();
          window.show();
        } finally {
          repainting = false;
        }
      } else {
        each(stream.wake)();
      }
    });
    window.on("show", each(stream.wake));
    window.on("focus", () => syncViewed(window));
  });

  ctx.windowHooks.closed.push(({ contentsId }) => {
    shown.delete(contentsId);
    // 창이 닫혀도 layout에 남는 탭은 닫힌 것이 아니라 closed를 보내지 않는다(창의 닫힘은 `window.closed`가 알린다).
    tabsOf.delete(contentsId);
    for (const [tab, at] of bound) {
      if (at.window !== contentsId) continue;
      bound.delete(tab);
      control.forget(tab);
    }
    // page가 창과 함께 사라졌으니 core 표에도 두지 않는다. detached 창은 탭이 원래 창으로 돌아가므로 page를 둔 일반 창만 본다.
    for (const [tab, at] of hostPages) {
      if (at.window !== contentsId) continue;
      hostPages.delete(tab);
      const request = opening.get(tab);
      if (request !== undefined) {
        opening.delete(tab);
        done(request, {
          error: { code: "unavailable", message: WINDOW_CLOSED },
        });
      } else {
        ctx.hostLink.send({ type: "report", tab, state: "closed" });
      }
    }
    syncVisible();
  });

  ctx.ipc.handle(
    SURFACE_WORKSPACE_CHANNEL,
    (event: IpcEvent, input: unknown) => {
      if (!checkCaller(registry, event).ok) return;
      const parsed = checkInput(surfaceWorkspaceSchema, input);
      if (!parsed.ok) return;
      const { workspace, tabs } = parsed.value;
      if (workspace === null) {
        shown.delete(event.sender.id);
        tabsOf.delete(event.sender.id);
      } else {
        shown.set(event.sender.id, workspace);
        if (tabs !== undefined) syncTabs(event.sender.id, workspace, tabs);
      }
      syncVisible();
      syncViewed(
        [...ctx.windows].find(
          (window) =>
            !window.isDestroyed() &&
            window.webContents.id === event.sender.id &&
            window.isFocused(),
        ),
      );
    },
  );
  ctx.ipc.handle(SURFACE_ACK_CHANNEL, (event: IpcEvent, input: unknown) => {
    if (!checkCaller(registry, event).ok) return;
    const parsed = checkInput(surfaceAckSchema, input);
    if (parsed.ok) pending.get(parsed.value.request)?.(parsed.value.opened);
  });
  ctx.ipc.handle(SURFACE_REPORT_CHANNEL, (event: IpcEvent, input: unknown) => {
    if (!checkCaller(registry, event).ok) return;
    const parsed = checkInput(surfaceReportSchema, input);
    if (!parsed.ok) return;
    if ("bind" in parsed.value) {
      const { tab, view_session } = parsed.value.bind;
      const before = bound.get(tab);
      bound.set(tab, { window: event.sender.id, view_session });
      const host = hostPages.get(tab);
      if (host !== undefined && regular(event.sender.id) !== undefined) {
        host.window = event.sender.id;
      }
      releaseOld(tab, before, event.sender.id);
      if (before !== undefined && before.view_session !== view_session) {
        stream.rebind(tab);
      }
      const request = opening.get(tab);
      if (request !== undefined) {
        opening.delete(tab);
        done(request, BIND_OK);
      }
      // 창이 다시 mount했거나 다른 창으로 옮겨 왔으면 지금 상태를 다시 준다.
      const now = control.current(tab);
      if (now !== undefined) pushControl(tab, now);
      return;
    }
    if (parsed.value.state === "closed") {
      const request = opening.get(parsed.value.tab);
      if (request !== undefined) {
        opening.delete(parsed.value.tab);
        done(request, {
          error: { code: "unavailable", message: PAGE_OPEN_FAILED },
        });
      }
      hostPages.delete(parsed.value.tab);
      bound.delete(parsed.value.tab);
      control.forget(parsed.value.tab);
      syncVisible();
    }
    ctx.hostLink.send({ type: "report", ...parsed.value });
  });

  ctx.ipc.handle(SURFACE_TAKE_CHANNEL, (event: IpcEvent, input: unknown) => {
    if (!checkCaller(registry, event).ok) return;
    const parsed = checkInput(surfaceTakeSchema, input);
    if (!parsed.ok) return;
    const { tab, held } = parsed.value;
    // 그 탭을 가진 창만 가져오거나 돌려줄 수 있다.
    if (bound.get(tab)?.window !== event.sender.id) return;
    if (held) control.take(tab);
    else control.release(tab);
  });

  ctx.ipc.handle(
    SURFACE_EMULATE_CHANNEL,
    async (event: IpcEvent, input: unknown): Promise<SurfaceEmulateResult> => {
      const unavailable = { ok: false, reason: "unavailable" } as const;
      if (!checkCaller(registry, event).ok) return unavailable;
      const parsed = checkInput(surfaceEmulateSchema, input);
      if (!parsed.ok) return unavailable;
      return emulation
        .apply(parsed.value.view_session, parsed.value.device)
        .catch(() => unavailable);
    },
  );

  // 그 workspace를 보이는 창 중 가장 최근에 focus를 받은 하나(`windows`의 끝)다. 둘이 같은 탭을 열지 않게 하나에만 보낸다.
  function windowOf(workspace: Workspace) {
    return [...ctx.windows]
      .filter((window) => {
        const at = shown.get(window.webContents.id);
        return (
          !window.isDestroyed() &&
          !ctx.detached.has(window) &&
          at !== undefined &&
          sameWorkspace(at, workspace)
        );
      })
      .at(-1);
  }

  // 지금 어느 창이든 보이는 workspace들. 같은 workspace는 한 번만 담는다.
  function visibleWorkspaces(): Workspace[] {
    const found: Workspace[] = [];
    for (const window of ctx.windows) {
      if (window.isDestroyed()) continue;
      const at = shown.get(window.webContents.id);
      if (
        !ctx.detached.has(window) &&
        at !== undefined &&
        !found.some((item) => sameWorkspace(item, at))
      ) {
        found.push(at);
      }
    }
    return found;
  }

  // 다른 창이 같은 탭의 page를 새로 만들어 bind했다. 그 workspace를 띄우지 않은 옛 창은 자기 page를 놓는다.
  // 띄운 창이면 탭이 layout에 열려 있어 놓지 않는다(알려진 한계).
  function releaseOld(
    tab: string,
    before: { window: number } | undefined,
    now: number,
  ) {
    const workspace = hostPages.get(tab)?.workspace;
    if (
      before === undefined ||
      before.window === now ||
      workspace === undefined
    )
      return;
    const old = [...ctx.windows].find(
      (window) => window.webContents.id === before.window,
    );
    const at = shown.get(before.window);
    if (
      old === undefined ||
      old.isDestroyed() ||
      (at !== undefined && sameWorkspace(at, workspace))
    ) {
      return;
    }
    old.webContents.send(SURFACE_REQUEST_CHANNEL, {
      request: {
        id: SURFACE_RELEASE_ID,
        kind: "tab_close",
        workspace,
        payload: { tab },
      },
    });
  }

  // detached 창과 앱 전용 창이 아닌 살아 있는 창.
  const regular = (id: number | undefined) =>
    [...ctx.windows].find(
      (window) =>
        !window.isDestroyed() &&
        !ctx.detached.has(window) &&
        !ctx.appWindows.has(window) &&
        window.webContents.id === id,
    );

  const isBridgeBrowser = (request: TabRequest) =>
    request.kind === "tab_open" &&
    "browser" in request.payload.target &&
    request.payload.from_terminal !== undefined;
  const isHostPage = (request: TabRequest) =>
    request.kind === "tab_open" &&
    (("browser" in request.payload.target &&
      request.payload.from_terminal === undefined) ||
      "artifact" in request.payload.target);

  // browser·artifact 탭의 page는 어느 workspace를 띄운 창이든 산다. 그 workspace를 띄운 창이 없으면 가장 최근 창이 받는다.
  // 단 터미널 bridge 요청(`from_terminal`)은 그 workspace를 보이는 창에만 보낸다(안 보이면 declined → OS browser).
  // 이미 열린 host page의 닫기·재열기는 page를 가진 창이 먼저고, bind 전이면 열기를 보낸 창이다.
  function windowFor(request: TabRequest) {
    const { tab } = request.payload;
    const host = hostPages.get(tab);
    return (
      ((request.kind === "tab_close" || request.kind === "tab_open") &&
      host !== undefined
        ? (regular(bound.get(tab)?.window) ?? regular(host.window))
        : undefined) ??
      windowOf(request.workspace) ??
      (isHostPage(request) ? recentWindow(ctx) : undefined)
    );
  }

  function offer(
    request: TabRequest,
    payload: unknown,
    window: NonNullable<ReturnType<typeof windowFor>>,
  ): Promise<boolean> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => settle(false), ACK_TIMEOUT_MS);
      // 먼저 온 쪽이 이기고, 끝난 request의 늦은 ack는 pending에 없어 버려진다.
      function settle(opened: boolean) {
        if (!pending.delete(request.id)) return;
        clearTimeout(timer);
        resolve(opened);
      }
      pending.set(request.id, settle);
      window.webContents.send(SURFACE_REQUEST_CHANNEL, payload);
    });
  }

  // 닫힌 탭의 흔적을 지운다. 열기를 기다리던 것도 닫기가 이긴다.
  function forgetTab(tab: string): void {
    bound.delete(tab);
    hostPages.delete(tab);
    opening.delete(tab);
    control.forget(tab);
  }

  // 이 연결로 끝난 요청을 core에 답한다. 끊겨 있으면 버린다: 결과 요청은 core가 이미 끝냈고 탭 요청은 다시 온다.
  const done = (id: string, output?: HostToolOutput) =>
    ctx.hostLink.send({
      type: "response",
      id,
      result: "done",
      ...(output === undefined ? {} : { output }),
    });

  // focus를 가진 창이 보는 workspace가 마지막으로 보낸 것과 다르면 core에 알린다(같은 workspace를 보는 다른 창으로 focus가 옮겨도 같으면
  // 보내지 않는다. 창이 바뀐 것은 `window.focused`가 알린다). 알리지 않은 창(detached, 사람 없이 연 창)은 건너뛴다.
  // 보내지 못했으면(연결이 닫혀 있다) 기준을 바꾸지 않아 다음 focus가 다시 시도한다.
  function syncViewed(window: BrowserWindow | undefined): void {
    if (
      stopped ||
      window === undefined ||
      window.isDestroyed() ||
      !ctx.hostLink.announced(ctx.windowRef(window))
    ) {
      return;
    }
    const at = shown.get(window.webContents.id);
    if (at === undefined || workspaceKeyOf(at) === lastViewed) return;
    if (
      ctx.hostLink.send({
        type: "viewed",
        window: ctx.windowRef(window),
        workspace: at,
      })
    ) {
      lastViewed = workspaceKeyOf(at);
    }
  }

  // renderer가 보낸 탭 목록을 그 창의 앞 목록과 비교해 생긴 탭은 opened, 빠진 탭은 closed로 알린다. 창의 첫 목록과 workspace를 바꾼 뒤의
  // 첫 목록은 기준이다(layout에서 되살린 탭과 다른 workspace에서 돌아온 탭은 열린 것이 아니다). 알리지 않은 창은 보지 않는다.
  function syncTabs(
    contentsId: number,
    workspace: Workspace,
    tabs: readonly { key: string; kind: string }[],
  ): void {
    const window = [...ctx.windows].find(
      (item) => !item.isDestroyed() && item.webContents.id === contentsId,
    );
    if (window === undefined) return;
    const ref = ctx.windowRef(window);
    if (!ctx.hostLink.announced(ref)) return;
    const key = workspaceKeyOf(workspace);
    const before = tabsOf.get(contentsId);
    const now = new Map<string, { id: string; kind: string }>();
    const baseline = before === undefined || before.workspace !== key;
    for (const { key: tabKey, kind } of tabs) {
      const known = baseline ? undefined : before.tabs.get(tabKey);
      const tab = known ?? { id: `wtab-${++tabSerial}`, kind };
      now.set(tabKey, tab);
      if (!baseline && known === undefined) {
        ctx.hostLink.send({
          type: "tab",
          window: ref,
          workspace,
          tab: tab.id,
          kind,
          change: "opened",
        });
      }
    }
    if (!baseline) {
      for (const [tabKey, tab] of before.tabs) {
        if (now.has(tabKey)) continue;
        ctx.hostLink.send({
          type: "tab",
          window: ref,
          workspace,
          tab: tab.id,
          kind: tab.kind,
          change: "closed",
        });
      }
    }
    tabsOf.set(contentsId, { workspace: key, tabs: now });
  }

  // 보이는 workspace를 바뀔 때만 보낸다. 같은 값이면 연결이 보내지 않는다.
  function syncVisible(): void {
    ctx.hostLink.visible({ workspaces: visibleWorkspaces() });
  }
  syncVisible();
  const visibleTimer = setInterval(syncVisible, VISIBLE_MS);

  ctx.hostLink.onRequest("page_stream", (payload) => stream.stream(payload));
  ctx.hostLink.onRequest("page_read", (payload) => stream.read(payload));
  ctx.hostLink.onRequest("page_input", (payload) => stream.input(payload));
  ctx.hostLink.onRequest("page_control", (payload) => stream.control(payload));
  ctx.hostLink.onOpen(() => stream.reset());

  ctx.hostLink.onRequest("browser_call", (payload) => {
    // 호출마다 그 page를 가진 창에 알려 쓴 때를 센다(상한을 넘으면 오래 안 쓴 page부터 놓는다).
    const now = control.current(payload.tab);
    if (now !== undefined) pushControl(payload.tab, now);
    return driver.run(payload);
  });

  // 탭 요청은 받은 차례로 하나씩 연다. 창 하나를 새로 열거나 ack를 기다리는 동안 다음 요청은 기다린다.
  let tabs: Promise<void> = Promise.resolve();
  let stopped = false;
  let retry: ReturnType<typeof setTimeout> | undefined;
  const rest = () =>
    new Promise<void>((resolve) => {
      retry = setTimeout(resolve, RETRY_MS);
    });
  const queueTab = (_: unknown, request: HostRequest) => {
    tabs = tabs.then(() =>
      stopped ? undefined : openTab(request as TabRequest),
    );
    return Promise.resolve(null);
  };
  ctx.hostLink.onRequest("tab_open", queueTab);
  ctx.hostLink.onRequest("tab_close", queueTab);
  ctx.hostLink.onRequest("tab_show", queueTab);
  ctx.hostLink.onRequest("tab_owner", queueTab);

  async function openTab(request: TabRequest): Promise<void> {
    const hostPageOpen = isHostPage(request);
    const bridgeBrowserOpen = isBridgeBrowser(request);
    const { tab } = request.payload;
    // page를 둘 창이 하나도 없으면 focus 없이 하나 연다. 창이 아직 받을 준비가 안 됐으면 아래 ack 기한과 retry가 기다린다.
    const target =
      windowFor(request) ??
      (hostPageOpen
        ? await ctx.desktop.openInactive().catch(() => undefined)
        : undefined);
    if (target === undefined) {
      if (hostPageOpen || bridgeBrowserOpen) {
        // 창을 만들지 못했거나 bridge 요청의 workspace가 안 보인다. core가 기다리지 않고 바로 끝내게 한다.
        done(request.id, {
          error: { code: "unavailable", message: NO_WINDOW },
        });
        return;
      }
      // 창과 함께 page가 사라졌으면 닫을 것이 없다.
      if (request.kind === "tab_close") {
        forgetTab(tab);
        done(request.id);
        return;
      }
      await rest();
      ctx.hostLink.send({ type: "response", id: request.id, result: "retry" });
      return;
    }
    if (hostPageOpen) {
      hostPages.set(tab, {
        workspace: request.workspace,
        window: target.webContents.id,
      });
    }
    const opened = await offer(request, { request }, target);
    if (
      opened &&
      request.kind === "tab_open" &&
      "terminal" in request.payload.target &&
      (request.workspace.kind === "home" ||
        request.workspace.kind === "project")
    ) {
      ctx.terminalWorkspaces.set(
        request.payload.target.terminal.terminal_ref,
        request.workspace.kind === "home"
          ? HOME_TERMINAL_PROJECT
          : request.workspace.id,
      );
    }
    if (opened && request.kind === "tab_close") forgetTab(tab);
    if (opened && bridgeBrowserOpen) {
      // 터미널 bridge가 연 일반 탭은 bind를 기다리지 않고 탭을 열자마자 끝낸다.
      done(request.id, BIND_OK);
      return;
    }
    if (opened && hostPageOpen) {
      // 창이 page를 만들겠다고 답했다. page가 붙어 bind가 오면 core에 알린다.
      if (bound.has(tab)) done(request.id, BIND_OK);
      else opening.set(tab, request.id);
      return;
    }
    // 받지 못한 요청을 바로 다시 받지 않는다.
    if (!opened) await rest();
    ctx.hostLink.send({
      type: "response",
      id: request.id,
      result: opened ? "done" : "retry",
    });
  }

  return {
    // 보호 입력 창의 한 번 넣기가 쓴다(secret-input wiring).
    typeOnce: (input) => driver.typeOnce(input),
    stop() {
      stopped = true;
      clearTimeout(retry);
      clearInterval(visibleTimer);
      stream.reset();
      ctx.ipc.removeHandler(SURFACE_WORKSPACE_CHANNEL);
      ctx.ipc.removeHandler(SURFACE_ACK_CHANNEL);
      ctx.ipc.removeHandler(SURFACE_REPORT_CHANNEL);
      ctx.ipc.removeHandler(SURFACE_TAKE_CHANNEL);
      ctx.ipc.removeHandler(SURFACE_EMULATE_CHANNEL);
    },
  };
}
