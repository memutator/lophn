import { t } from "@lophn/i18n";
import { Skeleton, useDelayedLoading } from "@lophn/ui/feedback";
import { Switch } from "@lophn/ui/input";

import { AppTabIcon } from "../../../app-frame/app-icon.tsx";
import { usePluginsLoaded } from "../../../plugins/loader.tsx";
import { useSlot } from "../../../plugins/slot.tsx";
import styles from "./contribution-list.module.css";
import { type ContributionPick, sameContribution } from "./source.ts";

/** 오른쪽 sidebar에 올릴 앱 기여를 고른다. */
export function SidebarPanelList({
  off,
  onOff,
}: {
  off: readonly ContributionPick[];
  onOff: (next: readonly ContributionPick[]) => void;
}) {
  const loading = !usePluginsLoaded();
  const showLoading = useDelayedLoading(loading);
  const choices = useSlot("shell.sidebar_panel").flatMap(
    ({ owner, contribution, title }) =>
      owner.kind === "app"
        ? [{ app: owner.app, contribution, label: title ?? contribution }]
        : [],
  );
  if (loading) return showLoading ? <Skeleton lines={3} /> : null;
  if (choices.length === 0) {
    return (
      <p className={styles.note}>{t("settings.note.no-sidebar-panels")}</p>
    );
  }
  return (
    <ul className={styles.rows} data-sidebar-panel-rows="">
      {choices.map((choice) => {
        const pick = { app: choice.app, contribution: choice.contribution };
        return (
          <li
            key={`${choice.app}:${choice.contribution}`}
            className={styles.row}
            data-sidebar-panel-row={choice.app}
          >
            <span className={styles.rowName}>
              <AppTabIcon app={choice.app} machine={null} />
              <span className={styles.rowLabel}>{choice.label}</span>
            </span>
            <span className={styles.toggle}>
              <Switch
                size="sm"
                label={t("settings.label.sidebar-panel-show", {
                  name: choice.label,
                })}
                checked={!off.some((item) => sameContribution(item, pick))}
                onCheckedChange={(on) =>
                  onOff(
                    on
                      ? off.filter((item) => !sameContribution(item, pick))
                      : [...off, pick],
                  )
                }
              />
            </span>
          </li>
        );
      })}
    </ul>
  );
}
