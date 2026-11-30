// App details의 머리 줄. 앱 표식과 이름, 오른쪽 끝에 실행 허용(run_enabled) 토글이 있고 어느 탭에서나 보인다.
// 끄면 앱 process가 멈추고, 켜면 채택한 release가 다시 뜬다. crash loop로 멈춘 앱은 켜진 채라 껐다 켜야 하고,
// 켜면 종료 기록(crash 창)을 비워 다시 띄운다. 돌지 않는 까닭은 이름 아래 한 줄이다.
import { useState } from "react";
import { ErrorState, StaleNote } from "@lophn/ui/feedback";
import { Switch } from "@lophn/ui/input";
import { t } from "@lophn/i18n";

import { WorkspaceMark } from "../../parts/workspace-mark/workspace-mark.tsx";
import { PaneToast } from "./parts.tsx";
import { useReadOnly } from "./read-only.ts";
import { useIconView, useRunView } from "./reads.ts";
import type { AppDetailSource, RunState } from "./source.ts";
import styles from "./app-detail.module.css";

const LABEL: Record<RunState, () => string> = {
  running: () => t("app-detail.label.run-running"),
  stopped: () => t("app-detail.label.run-stopped"),
  unavailable: () => t("app-detail.label.run-unavailable"),
  outdated: () => t("app-detail.label.run-outdated"),
  halted: () => t("app-detail.label.run-halted"),
  preparing: () => t("app-detail.label.run-preparing"),
};

const NOTE: Record<RunState, () => string | null> = {
  running: () => null,
  stopped: () => t("app-detail.note.run-stopped"),
  unavailable: () => t("app-detail.note.run-unavailable"),
  outdated: () => t("app-detail.note.run-outdated"),
  halted: () => t("app-detail.note.run-halted"),
  preparing: () => t("app-detail.note.run-preparing"),
};

export function AppHead({
  app,
  name,
  source,
  now,
}: {
  app: string;
  name: string;
  source: AppDetailSource;
  now: () => Date;
}) {
  const [failed, setFailed] = useState<boolean | null>(null);
  const readOnly = useReadOnly();
  const icon = useIconView(app);
  // 앱 process가 뜨고 멈추는 것은 app_runtime 변경으로 다시 읽는다.
  const read = useRunView(app);
  const loaded = read.loaded;
  const view = loaded.state === "ready" ? loaded.value : null;
  const note = view === null ? null : NOTE[view.state]();

  const change = async (enabled: boolean) => {
    const reply = await source.setRun(app, enabled);
    setFailed(reply.ok ? null : enabled);
  };

  return (
    <>
      {failed === null ? null : (
        <PaneToast
          title={t(
            failed
              ? "app-detail.error.run-failed-on"
              : "app-detail.error.run-failed-off",
          )}
          error
          onClose={() => setFailed(null)}
        />
      )}
      <header className={styles.top}>
        <span className={styles.topMark}>
          <WorkspaceMark
            kind="app"
            id={app}
            name={name}
            {...(icon?.src ? { icon: icon.src } : {})}
          />
        </span>
        <h3 className={styles.name} data-app-detail-name="">
          {name}
        </h3>
        {view === null ? (
          <span />
        ) : (
          <div
            className={styles.run}
            role="group"
            aria-label={t("app-detail.heading.run")}
            data-app-run=""
            data-run-state={view.state}
          >
            {readOnly ? (
              <span>{LABEL[view.state]()}</span>
            ) : (
              // 토글의 이름이 곧 지금 상태다(Running, Stopped). 같은 말을 두 번 쓰지 않는다.
              <Switch
                label={LABEL[view.state]()}
                checked={view.enabled}
                disabled={view.state === "preparing"}
                onCheckedChange={(next) => void change(next)}
              />
            )}
          </div>
        )}
        {note === null ? null : (
          <p className={`${styles.muted} ${styles.topNote}`} data-run-note="">
            {note}
          </p>
        )}
        {loaded.state === "ready" && loaded.staleSince ? (
          <p className={`${styles.muted} ${styles.topNote}`} data-stale="">
            <StaleNote updatedAt={loaded.staleSince} now={now()} />
          </p>
        ) : null}
      </header>
      {loaded.state === "failed" ? (
        <ErrorState
          target={t("app-detail.label.run-target")}
          onRetry={read.reload}
        />
      ) : null}
    </>
  );
}
