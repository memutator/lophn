import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { BrowserWindow } from "electron";

const BLUR_REGION = "_KDE_NET_WM_BLUR_BEHIND_REGION";
const run = promisify(execFile);

type DesktopWindow = Pick<
  BrowserWindow,
  "getNativeWindowHandle" | "isDestroyed"
>;

interface X11Session {
  readonly ozonePlatform: string;
  readonly display: string | undefined;
  readonly sessionType: string | undefined;
  readonly waylandDisplay: string | undefined;
  readonly waylandSocket: string | undefined;
  readonly pid: number;
}

/** The Plasma X11 session already installs xprop with Xorg. */
export function createKWinBlur(
  session: X11Session,
): ((window: DesktopWindow, enabled: boolean) => void) | undefined {
  const explicitX11 = session.ozonePlatform === "x11";
  const autoX11 =
    ["", "auto"].includes(session.ozonePlatform) &&
    session.sessionType === "x11" &&
    !session.waylandDisplay &&
    !session.waylandSocket;
  const { display } = session;
  if (!display || (!explicitX11 && !autoX11)) return;

  const xprop = async (...args: string[]): Promise<string> => {
    const result = await run("/usr/bin/xprop", ["-display", display, ...args], {
      timeout: 1_000,
      maxBuffer: 64 * 1024,
    });
    return result.stdout;
  };

  // Serialize changes per window so an earlier request cannot overwrite a
  // later theme switch.
  const queues = new WeakMap<DesktopWindow, Promise<boolean>>();
  return (window, enabled) => {
    const previous = queues.get(window);
    if (previous === undefined && !enabled) return;
    queues.set(
      window,
      (previous ?? Promise.resolve(false)).then(async (applied) => {
        if (window.isDestroyed() || enabled === applied) return applied;
        try {
          if (enabled) {
            const supported = await xprop("-root", "-notype", BLUR_REGION);
            if (!supported.startsWith(`${BLUR_REGION} =`)) return false;
          }
          if (window.isDestroyed()) return applied;
          const native = window.getNativeWindowHandle();
          const xid = native.length >= 4 ? native.readUInt32LE() : 0;
          if (xid === 0) return applied;
          const id = `0x${xid.toString(16)}`;
          // Verify the owner even when the launch environment says X11.
          const owner = await xprop("-id", id, "-notype", "_NET_WM_PID");
          if (
            owner.trim() !== `_NET_WM_PID = ${session.pid}` ||
            window.isDestroyed()
          )
            return applied;
          if (enabled) {
            // xprop needs a value to write. A zero-sized rectangle is an
            // empty region, which KWin expands to the whole window.
            await xprop(
              "-id",
              id,
              "-f",
              BLUR_REGION,
              "32c",
              "-set",
              BLUR_REGION,
              "0, 0, 0, 0",
            );
          } else {
            await xprop("-id", id, "-remove", BLUR_REGION);
          }
          return enabled;
        } catch {
          // A missing tool, unavailable display or closed window leaves the
          // ordinary compositor tint in use.
          return applied;
        }
      }),
    );
  };
}
