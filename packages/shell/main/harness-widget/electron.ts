// widget view의 `<webview>` guest를 Electron에 잇는다. 붙이기 판정(partition·preload·webPreferences)은 browser/webview-guest.ts가
// 하고, 이 모듈은 이미 붙은 guest 하나에 탐색 규칙·새 창 거절·활동 신호·테마를 건다(`artifact/electron-view.ts`의 같은 자리).
import type { Event as ElectronEvent, WebContents } from "electron";

import { decideWidgetNavigation } from "./navigation.ts";
import type { WidgetViewHost } from "./view.ts";

type NavigationEvent = ElectronEvent & { url: string; isMainFrame: boolean };

export function electronWidgetViews(input: {
  packaged: boolean;
  /** 문서를 새로 읽을 때마다(dom-ready) 지금 테마를 넣고, 바뀌면 열린 문서에 다시 넣는다. */
  theme: { track(contents: WebContents): void };
}): WidgetViewHost {
  return {
    guest(guest, hooks) {
      const contents = guest as WebContents;
      const id = contents.id;

      // 입력 없이 page가 스스로 보낸 이동은 조용히 버린다(artifact view와 같다: will-frame-navigate에서 막는다).
      const guard = (event: NavigationEvent) => {
        const decision = decideWidgetNavigation({
          url: event.url,
          isMainFrame: event.isMainFrame,
          host: hooks.host,
        });
        if (decision.allow) return;
        event.preventDefault();
        if (
          decision.external &&
          event.isMainFrame &&
          hooks.activation.freshPerson(id)
        ) {
          hooks.openLink(event.url);
        }
      };
      contents.on("will-redirect", guard);
      contents.on("will-frame-navigate", guard);
      contents.setWindowOpenHandler((details) => {
        const decision = decideWidgetNavigation({
          url: details.url,
          isMainFrame: true,
          host: hooks.host,
        });
        if (
          !decision.allow &&
          decision.external &&
          hooks.activation.freshPerson(id)
        ) {
          hooks.openLink(details.url);
        }
        return { action: "deny" };
      });
      contents.on("will-attach-webview", (event) => event.preventDefault());
      if (input.packaged) {
        contents.on("devtools-opened", () => contents.closeDevTools());
      }
      // before-input-event는 keyboard만 준다. mouse는 input-event로 듣는다.
      contents.on("input-event", (_event, event) => {
        if (event.type === "mouseDown") hooks.activation.mark(id);
        else if (
          (event.type === "keyDown" || event.type === "rawKeyDown") &&
          !event.modifiers?.includes("isautorepeat")
        ) {
          hooks.activation.mark(id);
        }
      });
      contents.once("destroyed", () => {
        hooks.activation.forget(id);
        hooks.onDestroyed();
      });
      input.theme.track(contents);
      return { id };
    },
  };
}
