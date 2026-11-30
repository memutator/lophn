import { t } from "@lophn/i18n";
import { ErrorState, Loading, Skeleton } from "@lophn/ui/feedback";
import { useEffect, useState } from "react";
import type { AppFrameViewState } from "../../../ipc/app-frame.ts";
import {
  HeadControls,
  HeadSlotScope,
  useHeadSlot,
} from "../../app-frame/app-tab-head.tsx";
import {
  type AppRead,
  useAppViews,
  useAppWorkspace,
} from "../../app-frame/app-views.tsx";
import { EmbeddedView } from "../../app-frame/embedded-view.tsx";
import { ViewChrome } from "../../app-frame/view-chrome.tsx";
import { useWebviewHost } from "../../app-frame/webview-host.tsx";
import type { SurfaceViewProps } from "../../surface/surface-view.tsx";
import styles from "./app-component.module.css";
import { useSurfaceRows } from "./surface-row.tsx";

export type AppComponentViewProps = Parameters<
  NonNullable<SurfaceViewProps["renderApp"]>
>[0] & {
  surface: string;
  revision: number;
  locked: boolean;
};

function Missing() {
  return (
    <p className={styles.notice}>
      {t("conversation.label.surface-app-component-missing")}
    </p>
  );
}

export function AppComponentView({
  app,
  component,
  props,
  surface,
  revision,
  id,
  locked,
}: AppComponentViewProps) {
  const deps = useAppViews();
  const workspace = useAppWorkspace();
  const webviews = useWebviewHost();
  const rows = useSurfaceRows();
  const [facts, setFacts] = useState<AppRead | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<AppFrameViewState | null>(null);
  const [missing, setMissing] = useState(false);
  const [head, setHead] = useHeadSlot();

  useEffect(() => {
    if (deps === null || webviews === null) return;
    let live = true;
    setFacts(null);
    setMissing(false);
    setState(null);
    void deps.app(app).then((read) => {
      if (live) setFacts(read);
    });
    return () => {
      live = false;
    };
  }, [deps, webviews, app, attempt]);

  if (deps === null || webviews === null) {
    return (
      <p className={styles.notice}>
        {t("conversation.label.surface-app-component", { name: component })}
      </p>
    );
  }
  if (facts === null)
    return (
      <Loading loading placeholder={<Skeleton lines={3} />}>
        {null}
      </Loading>
    );
  if (!facts.ok) {
    return facts.code === "not_found" ? (
      <Missing />
    ) : (
      <ErrorState
        target={component}
        onRetry={() => setAttempt((count) => count + 1)}
      />
    );
  }
  const { name, release, archived } = facts.value;
  if (archived || release === null || missing) return <Missing />;
  const stopped = state?.connectionState === "stopped";
  return (
    <div className={stopped ? undefined : styles.component}>
      {!stopped && (
        <ViewChrome
          name={name}
          mode="live"
          connection={state?.connectionState ?? null}
          viewSession={state?.view_session ?? null}
          health={state?.viewHealth}
          head={<HeadControls spec={head} />}
          onReopen={(view_session) =>
            void deps.views.reopenView({ view_session }).catch(() => {})
          }
        />
      )}
      <div className={stopped ? undefined : styles.view}>
        <HeadSlotScope set={setHead}>
          <EmbeddedView
            views={deps.views}
            app={app}
            mode="live"
            release={release}
            component={component}
            place="component"
            params={props}
            workspace={workspace}
            shown={state === null || state.connectionState === "running"}
            label={component}
            tabHead
            onState={setState}
            onFailed={(code) => {
              if (code === "not_found") setMissing(true);
            }}
            renderFailure={(code) =>
              code === "not_found" ? <Missing /> : null
            }
            onSurfaceAction={({ name: action, context }) => {
              if (!locked && state?.connectionState === "running") {
                rows?.act({
                  surface,
                  revision,
                  component: id,
                  action,
                  context,
                  label: action,
                });
              }
            }}
          />
        </HeadSlotScope>
      </div>
    </div>
  );
}
