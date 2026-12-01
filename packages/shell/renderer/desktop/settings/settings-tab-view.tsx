// Settings 탭의 본문. 왼쪽 항목 목록(기계 고르기와 묶음별 항목 줄)과 오른쪽 고른 항목 본문으로 나뉜다.
// 다른 기계를 고르면 그 기계의 core에 걸린 항목(`MACHINE_PANES`)만 서고 나머지 항목은 "이 컴퓨터의 설정" 한 줄이다.
// 이 컴퓨터가 그 기계에서 터미널 입력을 허락받지 못했으면(항목을 열 때마다 묻는다) 열 항목 자리는 그 까닭 한 줄이다.
import { t } from "@lophn/i18n";
import { Icon } from "@lophn/ui/primitives";
import { useEffect, useRef, useState } from "react";

import { useMachineGrant, useMachinesView } from "../machines/context.tsx";
import {
  type MachineRef,
  MachineScope,
  useMachineData,
  useMachineHub,
} from "../machines/scope.tsx";
import {
  MachinePicker,
  SettingsGate,
  ThisComputerOnly,
} from "./machine-picker.tsx";
import {
  DEFAULT_PANE,
  MACHINE_PANES,
  SETTINGS_GROUPS,
  type SettingsPane,
} from "./model.ts";
import { type SettingsPanels, SettingsScreen } from "./settings-screen.tsx";
import styles from "./settings-tab-view.module.css";
import type { SettingsSource } from "./source.ts";

export interface SettingsTabViewProps {
  /** 보일 항목. 없으면 General이다. */
  pane?: SettingsPane;
  /** 항목을 바꿀 때 부른다(탭 fields에 반영). 없으면 내부 상태로 오간다. */
  onPane?: (pane: SettingsPane) => void;
  /** General과 Tools and skills가 읽고 쓰는 통로. 없으면 준비 전 안내다. */
  settings?: SettingsSource;
  /** 항목마다의 통로. 없는 항목은 준비 전 안내다. */
  settingsPanels?: SettingsPanels;
}

export function SettingsTabView({
  pane,
  onPane,
  settings,
  settingsPanels,
}: SettingsTabViewProps) {
  const [localPane, setLocalPane] = useState<SettingsPane>(
    pane ?? DEFAULT_PANE,
  );
  useEffect(() => {
    if (pane !== undefined) setLocalPane(pane);
  }, [pane]);
  const settingsPane =
    onPane !== undefined ? (pane ?? DEFAULT_PANE) : localPane;
  const setSettingsPane = (next: SettingsPane) => {
    if (onPane !== undefined) onPane(next);
    else setLocalPane(next);
  };

  const [machine, setMachine] = useState<MachineRef>(null);
  // 다른 기계를 보는 중에 바깥 요청(예: Appearance·Browser 링크)으로 이 컴퓨터 전용 항목이 열리면 이 컴퓨터로 돌린다.
  const prevPane = useRef(settingsPane);
  useEffect(() => {
    const changed = prevPane.current !== settingsPane;
    prevPane.current = settingsPane;
    if (changed && machine !== null && !MACHINE_PANES.has(settingsPane)) {
      setMachine(null);
    }
  }, [settingsPane, machine]);

  const hub = useMachineHub();
  const view = useMachinesView();
  const others =
    hub === null
      ? []
      : (view?.machines ?? []).filter((one) => one.status !== "removed");
  // 고른 기계가 명단에 없으면(빠졌다) 이름도 모른다.
  const item =
    machine === null
      ? null
      : (others.find((one) => one.id === machine) ?? null);
  const shown = (id: SettingsPane) => machine === null || MACHINE_PANES.has(id);
  const pickMachine = (next: MachineRef) => {
    setMachine(next);
    if (next !== null && !MACHINE_PANES.has(settingsPane)) {
      setSettingsPane(DEFAULT_PANE);
    }
  };
  const title = t("settings.title.screen");

  return (
    <div className={styles.root} data-settings-view="">
      <nav className={styles.nav} aria-label={title}>
        {others.length === 0 ? null : (
          <MachinePicker
            machine={machine}
            machines={others}
            onPick={pickMachine}
          />
        )}
        <div className={styles.navList}>
          {SETTINGS_GROUPS.map((group) => (
            <div key={group.id} className={styles.navGroup}>
              <div className={styles.sectionHead}>{t(group.label)}</div>
              {group.panes
                .filter((entry) => shown(entry.id))
                .map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    className={styles.navRow}
                    data-settings-pane={entry.id}
                    aria-current={entry.id === settingsPane || undefined}
                    onClick={() => setSettingsPane(entry.id)}
                  >
                    <Icon icon={entry.icon} pixels={16} />
                    <span className={styles.rowLabel}>{t(entry.label)}</span>
                  </button>
                ))}
            </div>
          ))}
          {machine === null ? null : (
            <ThisComputerOnly onThisComputer={() => pickMachine(null)} />
          )}
        </div>
      </nav>
      <div className={styles.main}>
        {machine === null ? (
          settings ? (
            <SettingsScreen
              {...settingsPanels}
              pane={settingsPane}
              onPane={setSettingsPane}
              source={settings}
            />
          ) : (
            <p className={styles.notReady} data-not-ready="settings">
              {t("common.empty.not-ready")}
            </p>
          )
        ) : item === null || item.status !== "connected" ? (
          <SettingsGate
            reason={
              item === null
                ? "removed"
                : item.status === "connecting"
                  ? "connecting"
                  : "offline"
            }
            name={item?.name ?? t("machines.label.unknown-name")}
          />
        ) : (
          <MachineScope key={machine} machine={machine}>
            <OtherMachineSettings
              name={item.name}
              pane={settingsPane}
              onPane={setSettingsPane}
            />
          </MachineScope>
        )}
      </div>
    </div>
  );
}

// 다른 기계의 설정. 그 기계 범위 안에서 그린다: 항목의 통로와 허락 묻기가 모두 그 기계로 간다.
function OtherMachineSettings({
  name,
  pane,
  onPane,
}: {
  name: string;
  pane: SettingsPane;
  onPane: (pane: SettingsPane) => void;
}) {
  const data = useMachineData();
  const grant = useMachineGrant(true, pane);
  if (grant === "checking") return null;
  if (grant === "denied") return <SettingsGate reason="no-grant" name={name} />;
  return (
    <SettingsScreen
      {...data.settingsPanels}
      pane={pane}
      onPane={onPane}
      source={data.settings}
    />
  );
}
