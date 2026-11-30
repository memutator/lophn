import { t } from "@lophn/i18n";
import { permissionPath } from "../../../../protocol/apps/declaration/scope.ts";
import {
  appGrantsList,
  GRANT_LIST_MAX_COUNT,
} from "../../../../protocol/apps/grants.ts";
import { useNotRunningFailure } from "../../app-frame/app-not-running.tsx";
import { useAppViews, useAppWorkspace } from "../../app-frame/app-views.tsx";
import { EmbeddedView } from "../../app-frame/embedded-view.tsx";
import {
  readRoute,
  readsOf,
  useFollowedRead,
} from "../../desktop/connection/core-read.ts";
import { useScopeMachine } from "../../desktop/machines/scope.tsx";
import type { AppRender } from "../../plugins/converters.ts";

function filePath(path: string): string {
  if (/^[A-Za-z]:[\\/]|^\\\\/.test(path)) {
    return path.replaceAll("\\", "/").toLowerCase();
  }
  return path;
}

function covers(path: string, root: string, recursive: boolean): boolean {
  const candidate = filePath(path);
  const base = filePath(root).replace(/\/+$/, "");
  return candidate === base || (recursive && candidate.startsWith(`${base}/`));
}

function AppFileView({
  path,
  app,
  release,
  contribution,
}: AppRender<"file_viewer"> & { path: string }) {
  const deps = useAppViews();
  const workspace = useAppWorkspace();
  const machine = useScopeMachine();
  const notRunning = useNotRunningFailure(app, contribution.title);
  const input = { app, status: "active", limit: GRANT_LIST_MAX_COUNT } as const;
  const { loaded } = useFollowedRead(
    async (core) => {
      if (
        machine !== null ||
        path.startsWith("~") ||
        permissionPath(path) !== undefined
      ) {
        return { ok: true, value: false };
      }
      let cursor: string | undefined;
      do {
        const page = await readRoute(core, appGrantsList, {
          ...input,
          ...(cursor === undefined ? {} : { cursor }),
        });
        if (!page.ok) return page;
        if (
          page.value.grants.some(
            ({ app: owner, scope, status }) =>
              owner === app &&
              status === "active" &&
              scope.kind === "fs.read" &&
              covers(path, scope.path, scope.recursive),
          )
        )
          return { ok: true, value: true };
        cursor = page.value.next_cursor ?? undefined;
      } while (cursor !== undefined);
      return { ok: true, value: false };
    },
    readsOf(appGrantsList, input),
    JSON.stringify([app, release, path, machine]),
  );
  if (loaded.state === "loading") return null;
  if (
    deps === null ||
    machine !== null ||
    loaded.state !== "ready" ||
    !loaded.value
  ) {
    return <p role="status">{t("document.error.app-viewer-forbidden")}</p>;
  }
  return (
    <EmbeddedView
      views={deps.views}
      app={app}
      mode="live"
      release={release}
      place="panel"
      params={{ ...contribution.body.app_screen.args, path }}
      workspace={workspace}
      label={contribution.title}
      renderFailure={notRunning.renderFailure}
      onState={notRunning.onOpened}
    />
  );
}

export function appFileViewOf(render: AppRender<"file_viewer">) {
  return function DeclaredFileView({ path }: { path: string }) {
    return <AppFileView key={path} {...render} path={path} />;
  };
}
