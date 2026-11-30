// 프로젝트 작업대의 앱 패널 탭. 탭의
// 앱 view는 앱 공간과 같은 앱·판·mode 신원과 격리로 main이 열고(place만 panel), 크롬은 이 탭의
// shell renderer가 그린다. 탭이 안 보이거나 다시 mount돼도 view는 남겨 숨기고, 탭이
// layout에서 사라지면 폐기한다.

import { t } from "@lophn/i18n";
import { List, ListItem } from "@lophn/ui/data";
import { EmptyState, ErrorState, Loading, Skeleton } from "@lophn/ui/feedback";
import { Button } from "@lophn/ui/primitives";
import { useEffect, useRef, useState } from "react";
import type { AppFrameViewState } from "../../ipc/app-frame.ts";
import { AppTabIcon } from "../app-frame/app-icon.tsx";
import { useNotRunningFailure } from "../app-frame/app-not-running.tsx";
import {
  type AppRead,
  type AppScreens,
  type ScreensRead,
  useAppViews,
  useAppWorkspace,
} from "../app-frame/app-views.tsx";
import { EmbeddedView } from "../app-frame/embedded-view.tsx";
import { screensSourceOf } from "../app-frame/machine-app-source.ts";
import { ViewChrome } from "../app-frame/view-chrome.tsx";
import { useOptionalEventClient } from "../desktop/connection/events/hooks.tsx";
import { type MachineRef, useMachineHub } from "../desktop/machines/scope.tsx";
import { actionIcons, workspaceIcons } from "../icons/mod.ts";
import styles from "./app-panel-tab.module.css";

/** 탭에 고른 앱 화면. 제목은 사람이 지은 앱 이름이다. */
export interface PanelChoice {
  readonly app: string;
  readonly title: string;
}

/**
 * 앱 화면 목록 읽기. 앱 패널 picker와 activity bar가 같이 쓴다. `enabled`가 false면 읽지 않는다.
 * `machine`을 주면 그 기계의 앱 목록·변경 event를 쓴다(null은 이 컴퓨터). null은 읽는 중이다.
 */
export function useScreensRead(
  enabled = true,
  machine?: MachineRef,
): {
  read: ScreensRead | null;
  retry: () => void;
} {
  const hub = useMachineHub();
  const scopeDeps = useAppViews();
  const scopeEvents = useOptionalEventClient();
  const { appViews: deps, events } = screensSourceOf(
    hub,
    scopeDeps,
    scopeEvents,
    machine,
  );
  const [read, setRead] = useState<ScreensRead | null>(null);
  const [attempt, setAttempt] = useState(0);
  // 앱의 활성 판이 바뀌거나(AppViewChanged activation) core가 (다시) 붙으면(ready) 목록을 다시 읽는다.
  // 처음 한 번만 읽으면 core가 아직 준비 전일 때 실패한 읽기와 새 판의 화면 선언이 창을 다시 열 때까지 남는다.
  const [changes, setChanges] = useState(0);
  useEffect(() => {
    if (!enabled || events === null) return;
    return events.subscribe({ types: ["AppViewChanged"] }, (message) => {
      if (
        message.kind === "ready" ||
        (message.kind === "event" &&
          message.event.type === "AppViewChanged" &&
          message.event.payload.reason === "activation")
      ) {
        setChanges((count) => count + 1);
      }
    });
  }, [events, enabled]);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    if (deps?.screens === undefined) {
      setRead({ ok: false });
      return;
    }
    void deps.screens().then((value) => {
      if (live) setRead(value);
    });
    return () => {
      live = false;
    };
  }, [deps, attempt, changes, enabled]);
  return {
    read,
    retry: () => {
      setRead(null);
      setAttempt((count) => count + 1);
    },
  };
}

/** 데스크톱 화면이 있어 패널로 열 수 있는 앱. */
/** 이 컴퓨터에 설치된 앱의 panel 화면 목록. 다시 읽는 동안에도 목록이 비지 않게 마지막으로 읽은 값을 쓴다. */
export function useAppPanelApps(): {
  apps: readonly AppScreens[];
  loading: boolean;
  failed: boolean;
} {
  const { read } = useScreensRead(true, null);
  const known = useRef<readonly AppScreens[]>([]);
  if (read?.ok) known.current = read.value;
  const apps = known.current;
  return {
    apps,
    loading: read === null && apps.length === 0,
    failed: read !== null && !read.ok && apps.length === 0,
  };
}

export function panelChoices(
  apps: readonly AppScreens[],
): readonly PanelChoice[] {
  return apps
    .filter((app) => app.hasDesktopScreen)
    .map((app) => ({ app: app.app, title: app.name }));
}

interface AppPanelPickerProps {
  onChoose: (choice: PanelChoice) => void;
  onClose: () => void;
}

/** 앱을 아직 고르지 않은 앱 패널 탭의 본문. 앱 화면 없이 shell이 다 그린다. */
export function AppPanelPicker({ onChoose, onClose }: AppPanelPickerProps) {
  const { read, retry } = useScreensRead();
  const choices = read?.ok ? panelChoices(read.value) : [];

  let body;
  if (read !== null && !read.ok) {
    body = (
      <ErrorState
        target={t("project-workspace.label.choose-app")}
        onRetry={retry}
      />
    );
  } else if (read !== null && choices.length === 0) {
    body = (
      <EmptyState
        icon={workspaceIcons.appPanel}
        message={t("project-settings.notice.no-app-panels")}
        action={{ label: t("common.button.close"), onSelect: onClose }}
      />
    );
  } else {
    body = (
      <Loading loading={read === null} placeholder={<Skeleton lines={4} />}>
        <List>
          {choices.map((choice) => (
            <ListItem
              key={choice.app}
              leading={<AppTabIcon app={choice.app} />}
              title={choice.title}
              onSelect={() => onChoose(choice)}
            />
          ))}
        </List>
      </Loading>
    );
  }
  return (
    <div className={styles.picker} data-app-panel-picker="">
      <h1 className={styles.heading}>{t("app-panel.title.choose")}</h1>
      {body}
    </div>
  );
}

interface AppPanelTabProps {
  app: string;
  /** 칸에 보이는 고른 탭인지. false면 view를 남긴 채 숨긴다. */
  shown: boolean;
  /** Float·Dock·접기로 다시 mount해도 view를 이어 쓰는 이름(탭 key). */
  keepKey?: string;
  onOpenAppSpace?: (app: string) => void;
}

type Facts = AppRead | null;

/** 고른 앱 화면 하나를 panel 자리로 연 탭 본문. */
export function AppPanelTab({
  app,
  shown,
  keepKey,
  onOpenAppSpace,
}: AppPanelTabProps) {
  const deps = useAppViews();
  const workspace = useAppWorkspace();
  const [facts, setFacts] = useState<Facts>(null);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<AppFrameViewState | null>(null);
  const notRunning = useNotRunningFailure(
    app,
    facts?.ok ? facts.value.name : t("project-workspace.label.kind-app-panel"),
  );
  useEffect(() => {
    if (deps === null) return;
    let live = true;
    setFacts(null);
    void deps.app(app).then((read) => {
      if (live) setFacts(read);
    });
    return () => {
      live = false;
    };
  }, [deps, app, attempt]);

  const notice = (message: string, space: boolean) => (
    <div className={styles.notice} data-app-panel-notice="">
      <p className={styles.note}>{message}</p>
      {space && onOpenAppSpace !== undefined ? (
        <Button
          size="sm"
          trailingIcon={actionIcons.open}
          onClick={() => onOpenAppSpace(app)}
        >
          {t("app-panel.button.open-app-space")}
        </Button>
      ) : null}
    </div>
  );

  if (deps === null) return notice(t("common.empty.not-ready"), false);
  if (facts === null) {
    return (
      <Loading loading placeholder={<Skeleton lines={3} />}>
        {null}
      </Loading>
    );
  }
  if (!facts.ok && facts.code === "unavailable") {
    return (
      <ErrorState
        target={t("project-workspace.label.kind-app-panel")}
        onRetry={() => setAttempt((count) => count + 1)}
      />
    );
  }
  if (!facts.ok || facts.value.archived) {
    return notice(t("app-panel.notice.app-gone"), false);
  }
  const release = facts.value.release;
  if (release === null) return notice(t("app-panel.notice.no-version"), false);
  // 탭 이름이 이미 앱 이름이라 평소에는 크롬 줄을 두지 않는다. 탭 줄과 앱 화면 사이에 다른 바탕의 줄이
  // 끼면 탭과 본문이 한 면으로 이어지지 않는다. 화면이 멈추거나 앱이 멈췄을 때만 상태와 [Open again]을 띄운다.
  const troubled =
    (state?.viewHealth !== undefined && state.viewHealth !== "ok") ||
    state?.connectionState === "stopped" ||
    state?.connectionState === "unavailable";
  return (
    <div className={styles.panel} data-app-panel={app}>
      {troubled ? (
        <ViewChrome
          name={facts.value.name}
          mode="live"
          connection={state?.connectionState ?? null}
          viewSession={state?.view_session ?? null}
          health={state?.viewHealth}
          onReopen={(view_session) =>
            void deps.views.reopenView({ view_session }).catch(() => {})
          }
        />
      ) : null}
      <div className={styles.view}>
        <EmbeddedView
          views={deps.views}
          app={app}
          mode="live"
          release={release}
          place="panel"
          workspace={workspace}
          label={facts.value.name}
          shown={shown}
          keepKey={keepKey}
          onState={(next) => {
            notRunning.onOpened();
            setState(next);
          }}
          tabHead
          renderFailure={(code, reopen) =>
            // 데스크톱 화면을 열 수 없으면 앱 공간으로 안내한다.
            code === "invalid_input" || code === "forbidden"
              ? notice(t("app-space.empty.screen-not-ready"), true)
              : notRunning.renderFailure(code, reopen)
          }
        />
      </div>
    </div>
  );
}
