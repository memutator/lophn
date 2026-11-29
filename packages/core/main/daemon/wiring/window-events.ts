import { ok } from "../../../../base/mod.ts";
import type { HostWorkspace } from "../../../../protocol/lophn-agent/host-queue.ts";
import type { WiringFactory } from "./context.ts";

// null은 Home이다(`lophn` event의 workspace).
function toWorkspace(workspace: HostWorkspace) {
  return workspace.kind === "home"
    ? null
    : { kind: workspace.kind, id: workspace.id };
}

// shell main이 host link로 올리는 창·보는 workspace·탭의 알림을 `lophn` event로 낸다. 알림일 뿐이라 상태를 들지 않는다:
// 창 열림을 한 번만 보내는 것은 shell main이 지킨다(core는 다시 떠도 지난 창을 모르고 알 필요가 없다).
export const windowEventsWiring: WiringFactory = () => ({
  name: "window-events",
  build(ctx) {
    const { hostLink, lophnEvents } = ctx;
    hostLink.onFrame("window", (frame) => {
      const payload = { window: frame.window, workspace: null };
      if (frame.change === "opened") {
        lophnEvents.publish("window.opened", payload);
      } else if (frame.change === "closed") {
        lophnEvents.publish("window.closed", payload);
      } else lophnEvents.publish("window.focused", payload);
    });
    hostLink.onFrame("viewed", (frame) => {
      lophnEvents.publish("workspace.viewed", {
        window: frame.window,
        workspace: toWorkspace(frame.workspace),
      });
    });
    hostLink.onFrame("tab", (frame) => {
      const payload = {
        window: frame.window,
        tab: frame.tab,
        kind: frame.kind,
        workspace: toWorkspace(frame.workspace),
      };
      lophnEvents.publish(
        frame.change === "opened" ? "tab.opened" : "tab.closed",
        payload,
      );
    });
    return ok({});
  },
});
