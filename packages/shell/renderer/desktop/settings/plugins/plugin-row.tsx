// plugin 줄 하나. 기계 plugin은 오른쪽 끝에 Switch, 그 왼쪽에 [Trust]와 … menu가 있고 설정을 선언하면 줄을 눌러 form을 편다.
// 앱 plugin은 이름·설명·기여 요약과 상태를 보인다.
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
import {
  canDelete,
  canTrust,
  canUntrust,
  contributionsOf,
  formFieldsOf,
  stateLineOf,
} from "./model.ts";
import styles from "./plugins.module.css";
import { SettingForm } from "./setting-form.tsx";

const MAX_VISIBLE_CONTRIBUTIONS = 6;

interface PluginRowProps {
  readonly entry: PluginEntry;
  readonly expanded: boolean;
  readonly onExpand: () => void;
  readonly onEnabled: (enabled: boolean) => void;
  readonly onTrust: () => void;
  readonly onUntrust: () => void;
  readonly onDelete: () => void;
  readonly onSet: (id: string, value: PluginSettingValue) => void;
}

export function PluginRow({
  entry,
  expanded,
  onExpand,
  onEnabled,
  onTrust,
  onUntrust,
  onDelete,
  onSet,
}: PluginRowProps): ReactNode {
  const machine = entry.owner.kind === "machine";
  const line = stateLineOf(entry);
  const fields = formFieldsOf(entry);
  const hasForm = fields.length > 0;
  const contributions = contributionsOf(entry);
  const visibleContributions = contributions.slice(
    0,
    MAX_VISIBLE_CONTRIBUTIONS,
  );
  const hiddenCount = contributions.length - visibleContributions.length;
  const description = entry.description?.trim() ?? "";
  const body = (
    <>
      <span className={styles.nameRow}>
        {entry.name}
        <span className={styles.inlineStatus} data-plugin-state={entry.state}>
          <StatusMark tone={line.tone} label={t(line.label)} />
        </span>
        {hasForm ? (
          <Icon
            icon={expanded ? shellIcons.expand : sidebarIcons.collapsed}
            pixels={iconPixels("base")}
          />
        ) : null}
      </span>
      {description === "" ? null : (
        <span className={styles.description}>{description}</span>
      )}
      {visibleContributions.length === 0 ? null : (
        <ul className={styles.contributes} data-plugin-contributes="">
          {visibleContributions.map((item) => (
            <li key={item.key} className={styles.contribTag}>
              {t(item.label, { title: item.title })}
            </li>
          ))}
          {hiddenCount > 0 ? (
            <li className={styles.contribTag}>
              {t("settings.plugins.contrib-more", { count: hiddenCount })}
            </li>
          ) : null}
        </ul>
      )}
      {line.detail === null ? null : (
        <span className={styles.reason}>{line.detail}</span>
      )}
    </>
  );
  const menu: MenuItem[] = [
    ...(canUntrust(entry)
      ? [
          {
            id: "untrust",
            label: t("settings.plugins.untrust"),
            leading: <MenuIcon icon={actionIcons.remove} />,
            data: { "data-action": "untrust-plugin" },
          },
        ]
      : []),
    ...(canDelete(entry)
      ? [
          {
            id: "delete",
            label: t("settings.plugins.delete"),
            leading: <MenuIcon icon={actionIcons.delete} />,
            data: { "data-action": "delete-plugin" },
          },
        ]
      : []),
  ];
  return (
    <li
      className={styles.item}
      data-plugin={entry.id}
      data-plugin-owner={entry.owner.kind}
      data-plugin-expanded={hasForm ? expanded : undefined}
    >
      <div className={machine ? styles.head : styles.headApp}>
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
        {machine ? (
          <>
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
              {menu.length > 0 ? (
                <RowMenu
                  label={t("settings.plugins.actions")}
                  items={menu}
                  data-action="plugin-menu"
                  onSelect={(id) => {
                    if (id === "untrust") onUntrust();
                    else if (id === "delete") onDelete();
                  }}
                />
              ) : null}
            </RowActions>
            <span className={settingsStyles.switchOnly}>
              <Switch
                label={t("settings.plugins.enabled", { name: entry.name })}
                checked={entry.enabled}
                onCheckedChange={onEnabled}
              />
            </span>
          </>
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
