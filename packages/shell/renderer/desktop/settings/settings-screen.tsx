// Settings 화면. 항목 목록은 Settings 탭의 왼쪽 목록(묶음별로 모든 항목 줄, `SETTINGS_GROUPS`)에 있고, 이 화면은
// 고른 항목(`pane`)의 본문 하나를 가운데 기둥에 그린다. 본문 구역(`h2`)이 둘 이상이면 목차 상태를 왼쪽 sidebar에
// 올려 보내고 스크롤을 따라간다. secret 값은 이 화면이 받지 않고 보호 창이 받는다.

import { t } from "@lophn/i18n";
import { useEffect, useMemo, useRef } from "react";
import { AgentsPanel } from "./agents/agents-panel.tsx";
import type { AgentsSettingsSource } from "./agents/settings-source.ts";
import { AppearancePanel } from "./appearance/appearance-panel.tsx";
import type { AppearanceSource } from "./appearance/source.ts";
import { BrowserPanel } from "./browser/browser-panel.tsx";
import type { BrowserSettingsSource } from "./browser/source.ts";
import { CodingConnectionsPanel } from "./connections/connections-panel.tsx";
import type { CodingConnectionsSource } from "./connections/source.ts";
import { DiagnosticsPanel } from "./diagnostics/diagnostics-panel.tsx";
import type { DiagnosticsSource } from "./diagnostics/source.ts";
import { ExtensionsPanel } from "./extensions/extensions-panel.tsx";
import { GeneralPanel } from "./general/general-panel.tsx";
import { KeyboardPanel } from "./keyboard/keyboard-panel.tsx";
import type { KeyboardSource } from "./keyboard/source.ts";
import type { SettingsPane } from "./model.ts";
import { PluginsPanel } from "./plugins/plugins-panel.tsx";
import { ProviderList } from "./providers/provider-list.tsx";
import type { ProviderSettingsSource } from "./providers/settings-source.ts";
import { RemotePanel } from "./remote/remote-panel.tsx";
import type { RemoteSettingsSource } from "./remote/source.ts";
import styles from "./settings.module.css";
import {
  EMPTY_OUTLINE,
  type SettingsOutlineState,
  useSettingsOutline,
} from "./settings-outline.tsx";
import { ShellRulesPanel } from "./shell-rules/shell-rules-panel.tsx";
import type { ShellRulesSource } from "./shell-rules/source.ts";
import type { SettingsSource } from "./source.ts";
import type { SyncSettingsSource } from "./sync/source.ts";

/** settings 항목마다의 통로 묶음. 제품 조립이 entry에서 만든다. */
export type SettingsPanels = Pick<
  SettingsScreenProps,
  | "providers"
  | "agents"
  | "diagnostics"
  | "shellRules"
  | "coding"
  | "appearance"
  | "browser"
  | "remote"
  | "sync"
  | "keyboard"
>;

interface SettingsScreenProps {
  /** 고른 항목. sidebar가 고르고 이 화면은 그 항목의 본문 하나만 그린다. */
  pane: SettingsPane;
  /** 이 화면 안에서 다른 항목으로 가는 길(Agents의 [Add server], 필수 설정 안내의 [Choose in Agents]). */
  onPane: (pane: SettingsPane) => void;
  /** General과 Tools and skills가 읽고 쓰는 통로. */
  source: SettingsSource;
  /** Providers 항목. 없으면 준비 전 안내다. */
  providers?: ProviderSettingsSource;
  /** Agents 항목. 없으면 준비 전 안내다. */
  agents?: AgentsSettingsSource;
  /** Coding agents 항목. 없으면 준비 전 안내다. */
  coding?: CodingConnectionsSource;
  /** Diagnostics 항목. 없으면 준비 전 안내다. */
  diagnostics?: DiagnosticsSource;
  /** Shell rules 항목. 없으면 준비 전 안내다. */
  shellRules?: ShellRulesSource;
  /** Appearance 항목. 없으면 준비 전 안내다. */
  appearance?: AppearanceSource;
  /** Browser 항목. 없으면 준비 전 안내다. */
  browser?: BrowserSettingsSource;
  /** Remote 항목. 없으면 준비 전 안내다. */
  remote?: RemoteSettingsSource;
  /** Sync 항목. 없으면 준비 전 안내다. */
  sync?: SyncSettingsSource;
  /** Keyboard 항목. 없으면 준비 전 안내다. */
  keyboard?: KeyboardSource;
  /** 활성 항목의 구역 목차 상태를 왼쪽 sidebar로 올린다. */
  onOutline?: (outline: SettingsOutlineState) => void;
}

// 표를 보이는 항목은 기둥을 더 넓게 쓴다.
const WIDE: ReadonlySet<SettingsPane> = new Set(["coding", "diagnostics"]);

export function SettingsScreen({
  pane,
  onPane,
  source,
  providers,
  agents,
  coding,
  diagnostics,
  shellRules,
  appearance,
  browser,
  remote,
  sync,
  keyboard,
  onOutline,
}: SettingsScreenProps) {
  // Agents의 [Add server]는 server form을 가진 Tools and skills 항목으로 옮긴다(form을 두 벌 두지 않는다).
  // 통로가 바뀌어도 Agents를 다시 읽지 않는다.
  const toPane = useRef(onPane);
  toPane.current = onPane;
  const agentsSource = useMemo<AgentsSettingsSource | undefined>(
    () =>
      agents === undefined
        ? undefined
        : {
            ...agents,
            addServer: () => {
              toPane.current("tools");
              return Promise.resolve({ ok: true, value: null });
            },
          },
    [agents],
  );

  const scrollRef = useRef<HTMLElement>(null);
  const columnRef = useRef<HTMLDivElement>(null);
  const outline = useSettingsOutline(scrollRef, columnRef, pane);
  const onOutlineRef = useRef(onOutline);
  onOutlineRef.current = onOutline;
  useEffect(() => {
    onOutlineRef.current?.(outline);
  }, [outline.pane, outline.items, outline.activeKey, outline.scrollTo]);
  useEffect(() => () => onOutlineRef.current?.(EMPTY_OUTLINE), []);
  const body = bodyOf();
  return (
    <section
      ref={scrollRef}
      className={styles.screen}
      data-screen-body="settings"
      data-settings-pane={pane}
    >
      <div className={`${styles.layout} ${WIDE.has(pane) ? styles.wide : ""}`}>
        <div ref={columnRef} className={styles.column}>
          {body ?? (
            <p className={styles.notReady}>{t("common.empty.not-ready")}</p>
          )}
        </div>
      </div>
    </section>
  );

  function bodyOf() {
    switch (pane) {
      case "general":
        return <GeneralPanel source={source} onPane={onPane} />;
      case "appearance":
        return appearance && <AppearancePanel source={appearance} />;
      case "browser":
        return (
          browser && (
            <div className={styles.panel}>
              <BrowserPanel source={browser} />
            </div>
          )
        );
      case "remote":
        return remote && <RemotePanel source={remote} sync={sync} />;
      case "keyboard":
        return keyboard && <KeyboardPanel source={keyboard} />;
      case "providers":
        return (
          providers && (
            <div className={styles.panel}>
              <ProviderList source={providers} />
            </div>
          )
        );
      case "agents":
        return (
          agentsSource && (
            <div className={styles.panel}>
              <AgentsPanel source={agentsSource} />
            </div>
          )
        );
      case "tools":
        return (
          agentsSource && (
            <div className={styles.panel}>
              <ExtensionsPanel source={agentsSource} />
            </div>
          )
        );
      case "coding":
        return coding && <CodingConnectionsPanel source={coding} />;
      case "shell-rules":
        return shellRules && <ShellRulesPanel source={shellRules} />;
      case "plugins":
        return (
          <div className={styles.panel}>
            <PluginsPanel />
          </div>
        );
      case "diagnostics":
        return diagnostics && <DiagnosticsPanel source={diagnostics} />;
    }
  }
}
