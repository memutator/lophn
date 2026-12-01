// 작업대 layout과 전역 float 저장·복원.
import { BrowserWindow, type WebContents } from "electron";

import { createGlobalFloatsStore } from "../../workspace/global-floats.ts";
import { moveSessionAddresses } from "../../workspace/session-addresses.ts";
import { createWorkspaceLayoutStore } from "../../workspace/workspace-layout-store.ts";
import {
  registerGlobalFloatsIpc,
  removeGlobalFloatsIpc,
} from "../core/global-floats-ipc.ts";
import { registerLayoutIpc, removeLayoutIpc } from "../core/layout-ipc.ts";
import type { Registered, ShellContext } from "./context.ts";
import type { Detached } from "./detached.ts";

export function register(ctx: ShellContext, detached: Detached): Registered {
  const { dataRoot, overlays, ipc } = ctx;

  const windowOf = (event: unknown) =>
    BrowserWindow.fromWebContents((event as { sender: WebContents }).sender);

  const LEGACY_ID = /^[a-z0-9][a-z0-9_-]{0,63}$/;
  const workspaceStore = createWorkspaceLayoutStore(dataRoot, {
    async migrateCommands(project, commands) {
      const reply = await ctx.coreInternal(
        "memory",
        "project_commands",
        "import",
        {
          project,
          commands: commands.map((item) => {
            const normalized = item.id.toLowerCase();
            return {
              ...(LEGACY_ID.test(normalized) ? { id: normalized } : {}),
              name: item.label.trim() || item.id,
              command: item.command,
              kind: "action",
            };
          }),
        },
      );
      return reply.ok;
    },
  });
  const globalFloats = createGlobalFloatsStore(dataRoot);

  // core에 붙은 뒤 대화의 옛 주소(탭의 가짜 `ses_<탭>`, thread bookmark의 `<harness>:<cli>`)를 기록 `ses_`로 옮긴다. core가 모르는 것은
  // 남겨 두고 다음 기동이 다시 한다.
  ctx.relay.ready.push(() => {
    void (async () => {
      const read = async (resource: string, method: string, body: unknown) => {
        const reply = await ctx.coreInternal("read", resource, method, body);
        return reply.ok ? (reply.value as Record<string, unknown>) : null;
      };
      const live = await read("coding_sessions", "list", {});
      const projects: string[] = ["home"];
      let cursor: string | undefined;
      do {
        const page = await read("projects", "list", {
          status: "active",
          ...(cursor === undefined ? {} : { cursor }),
        });
        if (page === null) break;
        for (const one of (page["projects"] ?? []) as { id: string }[]) {
          projects.push(one.id);
        }
        cursor =
          (page["next_cursor"] as string | null | undefined) ?? undefined;
      } while (cursor !== undefined);
      const byTab = new Map<string, string>();
      const byHarness = new Map<string, string>();
      for (const row of (live?.["sessions"] ?? []) as {
        session: string | null;
        terminal: string;
        harness: string;
        harness_session: string | null;
      }[]) {
        if (row.session === null) continue;
        byTab.set(`ses_${row.terminal.slice(4)}`, row.session);
        if (row.harness_session !== null) {
          byHarness.set(`${row.harness}:${row.harness_session}`, row.session);
        }
      }
      for (const project of projects) {
        const saved = await read("terminals", "saved_sessions", { project });
        for (const row of (saved?.["sessions"] ?? []) as {
          session: string;
          harness: string;
          external_session: string;
        }[]) {
          byHarness.set(`${row.harness}:${row.external_session}`, row.session);
        }
      }
      const moved = await moveSessionAddresses({
        dataRoot,
        lookup: {
          ofTab: (fake) => byTab.get(fake) ?? null,
          ofHarness: (key) => byHarness.get(key) ?? null,
        },
      });
      if (moved > 0) ctx.log(`moved ${moved} session addresses to records`);
    })().catch((error) => ctx.log(`session address step: ${String(error)}`));
  });

  // 지운 workspace의 layout 파일을 걷는다. 앱이면 그 앱 panel을 띄운 전역 float도 닫는다.
  ctx.relay.conditions.push({ types: ["ObjectRemoved"] });
  ctx.relay.events.push((event) => {
    if (
      event.type !== "ObjectRemoved" ||
      event.subject === null ||
      (event.payload.kind !== "app" && event.payload.kind !== "project")
    ) {
      return;
    }
    void workspaceStore.remove(event.subject);
    if (event.payload.kind === "app")
      void globalFloats.removeApp(event.subject);
  });

  // desktop 창 본문만 부르고 파일 schema는 여기서 검사한다.
  registerLayoutIpc(ipc, {
    registry: overlays.overlayRegistry(),
    workspaceStore,
    detachedBounds: (event) => {
      const parent = windowOf(event);
      return parent ? detached.boundsOf(ctx.windowRef(parent)) : new Map();
    },
  });

  // 전역 float는 workspace를 넘으므로 layout 파일과 따로 쓴다.
  registerGlobalFloatsIpc(ipc, {
    registry: overlays.overlayRegistry(),
    store: globalFloats,
  });

  return {
    stop: () => {
      removeLayoutIpc(ipc);
      removeGlobalFloatsIpc(ipc);
    },
  };
}
