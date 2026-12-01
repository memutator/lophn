// agy 대화 안 widget view 목록. 줄 하나가 봉한 partition의 `<webview>` guest 하나이고, 위치·보임·높이는 renderer가 정한다.
// widget file은 그 대화의 core가 준 bytes다(`acp/widget_read`: 그 대화가 낸 `widgets`의 path이고 그 대화의 artifact 폴더 안만).
// 이 모듈은 폴더를 보지 않고 bytes를 host에 등록해 serve.ts가 내게 한다. 붙이기는 src 하나에 한 번만 받는다(`artifact/registry.ts`와 같다).
import { createHash } from "node:crypto";

import {
  HARNESS_WIDGET_CLOSE_CHANNEL,
  HARNESS_WIDGET_OPEN_CHANNEL,
  type HarnessWidgetOpen,
  type HarnessWidgetReply,
  type HarnessWidgetState,
  harnessWidgetCloseSchema,
  harnessWidgetOpenSchema,
} from "../../ipc/harness-widget.ts";
import {
  type CallerContents,
  type ContentsRegistry,
  checkCaller,
  checkInput,
  type IpcEvent,
} from "../desktop/ipc-guard.ts";
import { WIDGET_PARTITION, WIDGET_PATH, WIDGET_SCHEME } from "./serve.ts";

export interface WidgetContents {
  readonly id: number;
}

/** guest에 거는 hook이 부르는 것. */
export interface WidgetHooks {
  /** 이 view의 origin host. */
  host: string;
  activation: {
    mark(contentsId: number): void;
    /** 이 컴퓨터의 사람의 입력만 센다. OS 앱으로 넘길 때 본다. */
    freshPerson(contentsId: number): boolean;
    forget(contentsId: number): void;
  };
  /** 사용자 입력 직후 view에서 누른 http/https link. */
  openLink(url: string): void;
  /** renderer가 `<webview>`를 지워 guest가 사라졌다. */
  onDestroyed(): void;
}

/** 붙은 guest를 widget view로 감싸는 adapter(Electron 쪽). */
export interface WidgetViewHost {
  guest(contents: unknown, hooks: WidgetHooks): WidgetContents;
}

/** `will-attach-webview`가 받은 붙이기 하나. src 하나에 한 번만 준다. */
export interface AcceptedWidgetGuest {
  readonly src: string;
  readonly partition: string;
}

interface Entry {
  view_session: string;
  window: string;
  host: string;
  mount: number;
  src: string;
  srcUsed: boolean;
  contents: WidgetContents | undefined;
  accepted: AcceptedWidgetGuest | undefined;
}

interface WidgetViewsDeps {
  host: WidgetViewHost;
  activation: WidgetHooks["activation"];
  /** 그 컴퓨터의 core가 그 대화의 widget bytes를 준다. */
  read(
    input: HarnessWidgetOpen,
  ): Promise<
    | { ok: true; bytes: Uint8Array; file: string }
    | { ok: false; code: "not_found" | "unavailable" }
  >;
  /** 봉한 session을 한 번 세운다. 못 세우면 던진다. */
  ensureSession(): Promise<void>;
  /** host의 widget file. serve.ts가 이 표를 읽는다. */
  files: Map<string, Uint8Array>;
  ids: { viewSession(): string };
  pushOpenLink(window: string, view_session: string, url: string): void;
}

export interface WidgetViews {
  open(
    window: string,
    input: HarnessWidgetOpen,
  ): Promise<HarnessWidgetReply<HarnessWidgetState>>;
  close(window: string, view_session: string): boolean;
  acceptGuest(window: string, src: string): AcceptedWidgetGuest | undefined;
  dropGuest(accepted: AcceptedWidgetGuest): void;
  bindGuest(accepted: AcceptedWidgetGuest, guest: unknown): void;
  closeWindow(window: string): void;
  dispose(): void;
}

const srcOf = (entry: Entry) =>
  `${WIDGET_SCHEME}://${entry.host}${WIDGET_PATH}?mount=${entry.mount}`;

export function createWidgetViews(deps: WidgetViewsDeps): WidgetViews {
  const entries = new Map<string, Entry>();
  const pending = new Map<AcceptedWidgetGuest, Entry>();

  // host마다 widget 하나다: 같은 file은 늘 같은 origin이다.
  const hostOf = (input: HarnessWidgetOpen) =>
    `w-${createHash("sha256")
      .update(`${input.machine ?? ""}\0${input.terminal}\0${input.path}`)
      .digest("hex")
      .slice(0, 24)}`;

  function forget(entry: Entry): void {
    entries.delete(entry.view_session);
    if (entry.accepted !== undefined) pending.delete(entry.accepted);
    // 같은 widget을 연 다른 view가 남았으면 file은 둔다.
    if (![...entries.values()].some((one) => one.host === entry.host)) {
      deps.files.delete(entry.host);
    }
  }

  return {
    async open(window, input) {
      const read = await deps.read(input);
      if (!read.ok) {
        return {
          ok: false,
          error: { code: read.code, message: "widget could not be read" },
        };
      }
      try {
        // 붙이기가 sync로 받아야 해서 guest가 생기기 전에 봉해 둔다.
        await deps.ensureSession();
      } catch {
        return {
          ok: false,
          error: {
            code: "unavailable",
            message: "widget view could not be sealed",
          },
        };
      }
      const host = hostOf(input);
      deps.files.set(host, read.bytes);
      const entry: Entry = {
        view_session: deps.ids.viewSession(),
        window,
        host,
        mount: 0,
        src: "",
        srcUsed: false,
        contents: undefined,
        accepted: undefined,
      };
      entry.src = srcOf(entry);
      entries.set(entry.view_session, entry);
      return {
        ok: true,
        value: {
          view_session: entry.view_session,
          src: entry.src,
          file: read.file,
        },
      };
    },

    close(window, view_session) {
      const entry = entries.get(view_session);
      if (entry === undefined || entry.window !== window) return false;
      forget(entry);
      return true;
    },

    acceptGuest(window, src) {
      for (const entry of entries.values()) {
        if (entry.window !== window || entry.src !== src) continue;
        if (entry.srcUsed || entry.contents !== undefined) return undefined;
        entry.srcUsed = true;
        const accepted: AcceptedWidgetGuest = Object.freeze({
          src: entry.src,
          partition: WIDGET_PARTITION,
        });
        entry.accepted = accepted;
        pending.set(accepted, entry);
        return accepted;
      }
      return undefined;
    },

    dropGuest(accepted) {
      const entry = pending.get(accepted);
      if (entry === undefined || entry.accepted !== accepted) return;
      pending.delete(accepted);
      entry.accepted = undefined;
    },

    bindGuest(accepted, guest) {
      const entry = pending.get(accepted);
      if (entry === undefined) return;
      pending.delete(accepted);
      if (
        entry.accepted !== accepted ||
        entries.get(entry.view_session) !== entry
      ) {
        return;
      }
      entry.accepted = undefined;
      let bound: WidgetContents | undefined;
      bound = deps.host.guest(guest, {
        host: entry.host,
        activation: deps.activation,
        openLink(url) {
          if (entries.get(entry.view_session) !== entry) return;
          if (bound === undefined || entry.contents !== bound) return;
          deps.pushOpenLink(entry.window, entry.view_session, url);
        },
        onDestroyed() {
          if (bound === undefined || entry.contents !== bound) return;
          entry.contents = undefined;
        },
      });
      entry.contents = bound;
    },

    closeWindow(window) {
      for (const entry of [...entries.values()]) {
        if (entry.window === window) forget(entry);
      }
    },

    dispose() {
      for (const entry of [...entries.values()]) forget(entry);
    },
  };
}

interface WidgetIpcDeps {
  registry: ContentsRegistry;
  /** sender webContents가 본문인 창. desktop 창이 아니면 undefined다. */
  windowOf(sender: CallerContents): string | undefined;
  views: Pick<WidgetViews, "open" | "close">;
}

interface WidgetIpcMain {
  handle(
    channel: string,
    listener: (event: IpcEvent, input: unknown) => Promise<unknown>,
  ): void;
  removeHandler(channel: string): void;
}

/** 매 요청마다 sender가 살아 있는 desktop 창 main frame인지, 입력이 schema에 맞는지 본다. 창은 sender에서 main이 정한다. */
export function registerWidgetIpc(
  ipc: WidgetIpcMain,
  deps: WidgetIpcDeps,
): () => void {
  function callerWindow(event: IpcEvent): HarnessWidgetReply<string> {
    const caller = checkCaller(deps.registry, event);
    if (!caller.ok) return caller;
    const window =
      caller.value.origin.host === "desktop"
        ? deps.windowOf(event.sender)
        : undefined;
    if (window === undefined) {
      return {
        ok: false,
        error: { code: "forbidden", message: "caller is not a desktop window" },
      };
    }
    return { ok: true, value: window };
  }
  ipc.handle(HARNESS_WIDGET_OPEN_CHANNEL, async (event, input) => {
    const window = callerWindow(event);
    if (!window.ok) return window;
    const checked = checkInput(harnessWidgetOpenSchema, input);
    if (!checked.ok) return checked;
    return await deps.views.open(window.value, checked.value);
  });
  ipc.handle(HARNESS_WIDGET_CLOSE_CHANNEL, (event, input) => {
    const window = callerWindow(event);
    if (!window.ok) return Promise.resolve(window);
    const checked = checkInput(harnessWidgetCloseSchema, input);
    if (!checked.ok) return Promise.resolve(checked);
    return Promise.resolve(
      deps.views.close(window.value, checked.value.view_session)
        ? { ok: true as const, value: null }
        : {
            ok: false as const,
            error: {
              code: "invalid_input" as const,
              message: "view is not open",
            },
          },
    );
  });
  return () => {
    ipc.removeHandler(HARNESS_WIDGET_OPEN_CHANNEL);
    ipc.removeHandler(HARNESS_WIDGET_CLOSE_CHANNEL);
  };
}
