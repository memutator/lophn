// agy 대화 안 widget 줄의 봉한 view: partition 봉하기, view 목록과 IPC, `<webview>` 붙이기 판정, 테마. widget file은 그 대화의 core가
// 준다(`acp/widget_read`). 위치·높이는 renderer 몫이다.

import { randomUUID } from "node:crypto";
import { realpath } from "node:fs/promises";
import { join } from "node:path";
import { app, type WebContents } from "electron";
import {
  APPEARANCE_DEFAULTS,
  type Appearance,
  appearanceCss,
  parseAppearance,
} from "../../../../design/appearance.ts";
import { loadThemes } from "../../../../design/themes.ts";
import type { Id } from "../../../../protocol/base/ids.ts";
import { THEMES_SETTING_KEY } from "../../../ipc/appearance.ts";
import {
  HARNESS_WIDGET_EVENT_CHANNEL,
  type HarnessWidgetOpen,
} from "../../../ipc/harness-widget.ts";
import { electronArtifactSession } from "../../artifact/electron-session.ts";
import { createActivation } from "../../browser/activation.ts";
import { isAgyFolder } from "../../harness-widget/agy-folder.ts";
import { electronWidgetViews } from "../../harness-widget/electron.ts";
import {
  createWidgetServer,
  WIDGET_PARTITION,
} from "../../harness-widget/serve.ts";
import { sealWidgetSession } from "../../harness-widget/session.ts";
import { tailwindFile } from "../../harness-widget/tailwind.ts";
import {
  THEMECHANGE_SCRIPT,
  widgetDocumentCss,
} from "../../harness-widget/theme.ts";
import {
  createWidgetViews,
  registerWidgetIpc,
} from "../../harness-widget/view.ts";
import { readInitialAppearance } from "../core/initial-appearance.ts";
import type { BrowserWiring } from "./browser.ts";
import type { Registered, ShellContext } from "./context.ts";

// `acp/widget_read`가 주는 상한(core의 4 MiB)보다 1 byte 크게 읽어 넘치면 거절한다.
const WIDGET_MAX_BYTES = 4 * 1024 * 1024;

export function register(
  ctx: ShellContext,
  browser: Pick<BrowserWiring, "webviewGuests">,
): Registered {
  const { ipc, windowRef, windowOfRef } = ctx;

  const files = new Map<string, Uint8Array>();
  const serve = createWidgetServer({
    htmlOf: (host) => files.get(host),
    tailwind: tailwindFile(ctx.rendererDist),
  });
  // userData(desktop.ts)를 잡은 뒤 첫 view에서 한 번만 봉한다. 못 봉하면 view를 만들지 않고, 다음 요청이 다시 시도한다.
  let sealed: Promise<void> | undefined;
  const ensureSession = () =>
    (sealed ??= sealWidgetSession(
      electronArtifactSession(WIDGET_PARTITION),
      serve,
    ).catch((error) => {
      sealed = undefined;
      throw error;
    }));

  const isRemoteMachine = (machine: string | undefined): machine is string =>
    machine !== undefined && machine !== ctx.machines.list().this?.id;
  const read = async (input: HarnessWidgetOpen) => {
    const body = { terminal: input.terminal, path: input.path };
    if (isRemoteMachine(input.machine)) {
      const reply = await ctx.machines
        .link(input.machine as Id<"mch">)
        .call({ resource: "acp", method: "widget_read", body })
        .catch(() => undefined);
      if (reply === undefined || !reply.ok) {
        return {
          ok: false as const,
          code:
            reply?.error?.code === "not_found"
              ? ("not_found" as const)
              : ("unavailable" as const),
        };
      }
      const base64 = (reply.value as { base64?: unknown } | null)?.base64;
      return typeof base64 === "string"
        ? {
            ok: true as const,
            bytes: new Uint8Array(Buffer.from(base64, "base64")),
            file: "",
          }
        : { ok: false as const, code: "unavailable" as const };
    }
    const session = ctx.core.session();
    if (session === null) {
      return { ok: false as const, code: "unavailable" as const };
    }
    const reply = await session.readStream(
      "acp",
      "widget_read",
      body,
      WIDGET_MAX_BYTES + 1,
    );
    if (!reply.ok) {
      return {
        ok: false as const,
        code:
          reply.error.code === "not_found"
            ? ("not_found" as const)
            : ("unavailable" as const),
      };
    }
    // [Open]은 core가 본 file이 아니라 이 컴퓨터가 realpath로 푼 file을 연다. 그 값도 agy 대화 폴더 안이어야 한다.
    const file = await realpath(input.path).catch(() => null);
    if (file === null || !isAgyFolder(file)) {
      return { ok: false as const, code: "not_found" as const };
    }
    return { ok: true as const, bytes: reply.value, file };
  };

  // ---- 테마 ----
  // 열린 widget 문서마다 token 정의와 지금 appearance, agy 변수 짝을 넣고, appearance가 바뀌면 CSS를 바꾼 뒤 `themechange`를 보낸다.
  // appearance wiring의 값(`shell.*` 설정과 theme)을 같은 규칙으로 읽는다.
  const initial = readInitialAppearance(ctx.dataRoot);
  let css = initial.css;
  const live = new Set<WebContents>();
  const inserted = new WeakMap<WebContents, string>();
  const queue = new WeakMap<WebContents, Promise<void>>();
  function put(contents: WebContents): void {
    const run = async () => {
      if (contents.isDestroyed()) return;
      const old = inserted.get(contents);
      inserted.delete(contents);
      if (old !== undefined) {
        await contents.removeInsertedCSS(old).catch(() => {});
      }
      if (contents.isDestroyed()) return;
      const key = await contents
        .insertCSS(widgetDocumentCss(css))
        .catch(() => undefined);
      if (key !== undefined) inserted.set(contents, key);
      await contents.executeJavaScript(THEMECHANGE_SCRIPT).catch(() => {});
    };
    queue.set(contents, (queue.get(contents) ?? Promise.resolve()).then(run));
  }
  const unwatch = ctx.settings.watch(() => {
    const appearance: Appearance | undefined = parseAppearance(
      Object.fromEntries(
        Object.keys(APPEARANCE_DEFAULTS).map((field) => [
          field,
          ctx.settings.get(`shell.${field}`),
        ]),
      ),
    );
    if (appearance === undefined) return;
    const themes = loadThemes(
      (ctx.settings.folder(THEMES_SETTING_KEY)?.entries ?? []).map((entry) => ({
        id: entry.id,
        text: JSON.stringify(entry.value),
      })),
    );
    const next = appearanceCss(appearance, themes.list);
    if (next === css) return;
    css = next;
    for (const contents of live) put(contents);
  });
  // 문서를 새로 읽을 때마다(dom-ready) 옛 key는 이미 없다.
  const theme = {
    track(contents: WebContents) {
      live.add(contents);
      contents.once("destroyed", () => live.delete(contents));
      contents.on("dom-ready", () => {
        inserted.delete(contents);
        put(contents);
      });
    },
  };

  const views = createWidgetViews({
    host: electronWidgetViews({ packaged: app.isPackaged, theme }),
    activation: createActivation({ nowMs: () => Date.now() }, (id) =>
      ctx.driverInput.marked(id),
    ),
    read,
    ensureSession,
    files,
    ids: { viewSession: () => `harness-widget-${randomUUID()}` },
    pushOpenLink(window, view_session, url) {
      const target = windowOfRef(window);
      if (target !== undefined && !target.webContents.isDestroyed()) {
        target.webContents.send(HARNESS_WIDGET_EVENT_CHANNEL, {
          kind: "open-link",
          view_session,
          url,
        });
      }
    },
  });

  const removeIpc = registerWidgetIpc(ipc, {
    registry: ctx.overlays.overlayRegistry(),
    windowOf: (sender) => {
      const window = ctx.shellWindowOf(sender);
      return window === undefined ? undefined : windowRef(window);
    },
    views,
  });

  // build가 widget preload를 같은 dist에 .cjs로 낸다. 붙이기에서 강제한다. 붙이기 규칙은 artifact view와 같은 종류("artifact")로 건다.
  const preload = join(ctx.here, "preload-harness-widget.cjs");
  browser.webviewGuests.add((window, src) => {
    const accepted = views.acceptGuest(window, src);
    if (accepted === undefined) return undefined;
    return {
      target: {
        kind: "artifact",
        partition: accepted.partition,
        src: accepted.src,
        preload,
      },
      bind: (guest) => views.bindGuest(accepted, guest),
      drop: () => views.dropGuest(accepted),
    };
  });
  ctx.windowHooks.closed.push(({ ref }) => views.closeWindow(ref));

  return {
    stop() {
      removeIpc();
      unwatch();
      views.dispose();
    },
  };
}
