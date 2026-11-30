// plugin 줄 하나. 앱은 이름과 상태만 보인다. 이름 아래에 상태 한 줄, 오른쪽 끝에 Switch, 그 왼쪽에 [Trust]와 … menu가 있다.
// 설정을 선언한 plugin은 줄을 눌러 아래에 form을 편다.
import { t } from "@lophn/i18n";
import { StatusMark } from "@lophn/ui/feedback";
import { Switch } from "@lophn/ui/input";
import { MenuIcon, type MenuItem } from "@lophn/ui/overlay";
import { Button, Icon } from "@lophn/ui/primitives";
import { iconPixels } from "@lophn/ui/shared";
import { type ReactNode } from "react";

import type { PluginEntry } from "../../../../../protocol/plugins/routes.ts";
import type { PluginSettingValue } from "../../../../../protocol/plugins/settings.ts";
import { actionIcons, shellIcons, sidebarIcons } from "../../../icons/mod.ts";
import { RowActions, RowMenu } from "../row-actions.tsx";
import settingsStyles from "../settings.module.css";
import { canTrust, canUntrust, formFieldsOf, stateLineOf } from "./model.ts";
import styles from "./plugins.module.css";
import { SettingForm } from "./setting-form.tsx";

interface PluginRowProps {
  readonly entry: PluginEntry;
  readonly expanded: boolean;
  readonly onExpand: () => void;
  readonly onEnabled: (enabled: boolean) => void;
  readonly onTrust: () => void;
  readonly onUntrust: () => void;
  readonly onSet: (id: string, value: PluginSettingValue) => void;
}

export function PluginRow({
  entry,
  expanded,
  onExpand,
  onEnabled,
  onTrust,
  onUntrust,
  onSet,
}: PluginRowProps): ReactNode {
  const machine = entry.owner.kind === "machine";
  const line = stateLineOf(entry);
  const fields = formFieldsOf(entry);
  const hasForm = fields.length > 0;
  const body = (
    <>
      <span className={styles.nameRow}>
        {entry.name}
        {hasForm ? (
          <Icon
            icon={expanded ? shellIcons.expand : sidebarIcons.collapsed}
            pixels={iconPixels("base")}
          />
        ) : null}
      </span>
      {!machine || entry.description === null ? null : (
        <span className={styles.description}>{entry.description}</span>
      )}
      <span className={styles.status} data-plugin-state={entry.state}>
        <StatusMark tone={line.tone} label={t(line.label)} />
        {line.detail === null ? null : (
          <span className={styles.reason}>
            {"· "}
            {line.detail}
          </span>
        )}
      </span>
    </>
  );
  const menu: MenuItem[] = [
    {
      id: "untrust",
      label: t("settings.plugins.untrust"),
      leading: <MenuIcon icon={actionIcons.remove} />,
      data: { "data-action": "untrust-plugin" },
    },
  ];
  return (
    <li
      className={styles.item}
      data-plugin={entry.id}
      data-plugin-expanded={hasForm ? expanded : undefined}
    >
      <div className={styles.head}>
        {hasForm ? (
          <button
            type="button"
            className={styles.main}
            aria-expanded={expanded}
            aria-label={t("settings.plugins.show-settings", {
              name: entry.name,
            })}
            data-action="expand-plugin"
            onClick={onExpand}
          >
            {body}
          </button>
        ) : (
          <div className={styles.main}>{body}</div>
        )}
        <RowActions>
          {canTrust(entry) && entry.sha256 !== null ? (
            <Button
              size="sm"
              icon={actionIcons.approve}
              data-action="trust-plugin"
              onClick={onTrust}
            >
              {t("settings.plugins.trust")}
            </Button>
          ) : null}
          {canUntrust(entry) ? (
            <RowMenu
              label={t("settings.plugins.actions")}
              items={menu}
              data-action="plugin-menu"
              onSelect={onUntrust}
            />
          ) : null}
        </RowActions>
        {machine ? (
          <span className={settingsStyles.switchOnly}>
            <Switch
              label={t("settings.plugins.enabled", { name: entry.name })}
              checked={entry.enabled}
              onCheckedChange={onEnabled}
            />
          </span>
        ) : null}
      </div>
      {hasForm && expanded ? (
        <ul className={styles.form} data-plugin-form="">
          <SettingForm fields={fields} onSet={onSet} />
        </ul>
      ) : null}
    </li>
  );
}
