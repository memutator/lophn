// Settings › Appearance › Tray. 앱의 tray 기여마다 줄 하나와 위·아래 단추, Switch. 켜 둔 것이 이 순서로 tray 항목이 된다.
// 기본은 켜짐이고 끈 것만 전역 값에 쌓인다. 순서를 옮기면 지금 보이는 줄 전부의 순서를 쓴다.
import { t } from "@lophn/i18n";
import { Skeleton, useDelayedLoading } from "@lophn/ui/feedback";
import { SegmentedControl, Switch } from "@lophn/ui/input";
import { IconButton } from "@lophn/ui/primitives";

import { AppTabIcon } from "../../../app-frame/app-icon.tsx";
import { actionIcons } from "../../../icons/mod.ts";
import { usePluginsLoaded } from "../../../plugins/loader.tsx";
import { useSlot } from "../../../plugins/slot.tsx";
import styles from "./contribution-list.module.css";
import {
  byTrayOrder,
  type ContributionPick,
  sameContribution,
  trayPositionOf,
  type TrayPositionPick,
} from "./source.ts";

export function TrayList({
  off,
  onOff,
  order,
  onOrder,
  positions,
  onPositions,
}: {
  off: readonly ContributionPick[];
  onOff: (next: readonly ContributionPick[]) => void;
  order: readonly ContributionPick[];
  onOrder: (next: readonly ContributionPick[]) => void;
  positions: readonly TrayPositionPick[];
  onPositions: (next: readonly TrayPositionPick[]) => void;
}) {
  const loading = !usePluginsLoaded();
  const showLoading = useDelayedLoading(loading);
  const declared = useSlot("shell.tray").flatMap(
    ({ owner, contribution, title, position }) =>
      owner.kind === "app"
        ? [
            {
              app: owner.app,
              contribution,
              label: title ?? contribution,
              defaultPosition: position ?? "right",
              position: trayPositionOf(
                { app: owner.app, contribution },
                position ?? "right",
                positions,
              ),
            },
          ]
        : [],
  );
  const choices = byTrayOrder(declared, order);
  const move = (at: number, to: number) => {
    const next = choices.map(({ app, contribution }) => ({
      app,
      contribution,
    }));
    [next[at], next[to]] = [next[to]!, next[at]!];
    onOrder([
      ...next,
      ...order.filter(
        (pick) => !declared.some((item) => sameContribution(item, pick)),
      ),
    ]);
  };
  if (loading) return showLoading ? <Skeleton lines={3} /> : null;
  if (choices.length === 0) {
    return <p className={styles.note}>{t("settings.note.no-tray")}</p>;
  }
  return (
    <ul className={styles.rows} data-tray-rows="">
      {choices.map((choice, index) => {
        const previous = choices.findLastIndex(
          (item, at) => at < index && item.position === choice.position,
        );
        const next = choices.findIndex(
          (item, at) => at > index && item.position === choice.position,
        );
        const pick = { app: choice.app, contribution: choice.contribution };
        return (
          <li
            key={`${choice.app}:${choice.contribution}`}
            className={styles.row}
            data-tray-row={choice.app}
          >
            <span className={styles.rowName}>
              <AppTabIcon app={choice.app} machine={null} />
              <span className={styles.rowLabel}>{choice.label}</span>
            </span>
            <SegmentedControl
              size="sm"
              label={t("settings.label.tray-position", { name: choice.label })}
              options={[
                { value: "left", label: t("settings.label.tray-left") },
                { value: "right", label: t("settings.label.tray-right") },
              ]}
              value={choice.position}
              onValueChange={(next) => {
                const pos = next === "left" ? "left" : "right";
                const rest = positions.filter(
                  (item) => !sameContribution(item, pick),
                );
                onPositions(
                  pos === choice.defaultPosition
                    ? rest
                    : [...rest, { ...pick, position: pos }],
                );
              }}
            />
            <IconButton
              icon={actionIcons.moveUp}
              label={t("project-settings.button.move-up")}
              size="sm"
              disabled={previous === -1}
              onClick={() => move(index, previous)}
            />
            <IconButton
              icon={actionIcons.moveDown}
              label={t("project-settings.button.move-down")}
              size="sm"
              disabled={next === -1}
              onClick={() => move(index, next)}
            />
            <span className={styles.toggle}>
              <Switch
                size="sm"
                label={t("settings.label.tray-show", {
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
