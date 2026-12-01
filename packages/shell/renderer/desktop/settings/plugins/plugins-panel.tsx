// Settings › Plugins. 기계 plugin(Installed plugins)과 앱 plugin(App plugins)을 나눠 보인다.
import { t } from "@lophn/i18n";
import { ReadState } from "@lophn/ui/feedback";
import { Dialog, Toast } from "@lophn/ui/overlay";
import { Button } from "@lophn/ui/primitives";
import { type ReactNode, useState } from "react";

import {
  type PluginEntry,
  pluginsList,
} from "../../../../../protocol/plugins/routes.ts";
import type { PluginSettingValue } from "../../../../../protocol/plugins/settings.ts";
import { actionIcons, settingsIcons } from "../../../icons/mod.ts";
import { useCoreRead } from "../../connection/core-read.ts";
import { useEventClient } from "../../connection/events/hooks.tsx";
import settingsStyles from "../settings.module.css";
import { SidebarPanelList } from "../shell/sidebar-panel-list.tsx";
import { useShellPrefs } from "../shell/store.tsx";
import { TrayList } from "../shell/tray-list.tsx";
import type { SourceResult } from "../source.ts";
import {
  deletePlugin,
  setEnabled,
  setPluginSetting,
  trust,
  untrust,
} from "./actions.ts";
import { PluginRow } from "./plugin-row.tsx";
import styles from "./plugins.module.css";

const PLUGINS_FOLDER_HINT = "<data root>/plugins/<id>/";

type Notice =
  | { readonly kind: "failed" }
  | { readonly kind: "changed"; readonly name: string };

export function PluginsPanel(): ReactNode {
  const plugins = useCoreRead(pluginsList, {});
  const { core } = useEventClient();
  const { prefs, set: setPrefs } = useShellPrefs();
  const [expanded, setExpanded] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<{
    readonly id: string;
    readonly name: string;
  } | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);

  const rows =
    plugins.loaded.state === "ready" ? plugins.loaded.value.plugins : [];
  const machineRows = rows.filter((entry) => entry.owner.kind === "machine");
  const appRows = rows.filter((entry) => entry.owner.kind === "app");

  async function act(call: Promise<SourceResult<null>>): Promise<boolean> {
    setNotice(null);
    const done = await call;
    if (!done.ok) setNotice({ kind: "failed" });
    return done.ok;
  }

  async function approve(id: string, name: string, sha256: string) {
    setNotice(null);
    const done = await trust(core, id, sha256);
    if (done.ok) return;
    if (done.code === "conflict") {
      setNotice({ kind: "changed", name });
      plugins.reload();
    } else {
      setNotice({ kind: "failed" });
    }
  }

  async function setValue(id: string, key: string, value: PluginSettingValue) {
    // 설정 값은 plugins 변경 없이 바뀔 수 있어 쓴 뒤 목록을 다시 읽는다.
    if (await act(setPluginSetting(core, id, key, value))) plugins.reload();
  }

  function renderRow(entry: PluginEntry): ReactNode {
    return (
      <PluginRow
        key={entry.id}
        entry={entry}
        expanded={expanded === entry.id}
        onExpand={() => setExpanded(expanded === entry.id ? null : entry.id)}
        onEnabled={(enabled) => void act(setEnabled(core, entry.id, enabled))}
        onTrust={() =>
          entry.sha256 === null
            ? undefined
            : void approve(entry.id, entry.name, entry.sha256)
        }
        onUntrust={() => void act(untrust(core, entry.id))}
        onDelete={() => setDeleting({ id: entry.id, name: entry.name })}
        onSet={(key, value) => void setValue(entry.id, key, value)}
      />
    );
  }

  return (
    <div className={styles.page} data-plugins="">
      {notice === null ? null : (
        <div
          className={settingsStyles.toastSlot}
          data-plugin-notice={notice.kind}
        >
          <Toast
            tone={notice.kind === "failed" ? "error" : "neutral"}
            title={
              notice.kind === "failed"
                ? t("settings.plugins.action-failed")
                : t("settings.plugins.changed-title", { name: notice.name })
            }
            body={
              notice.kind === "changed"
                ? t("settings.plugins.changed-body")
                : undefined
            }
            onClose={() => setNotice(null)}
          />
        </div>
      )}
      <h1 className={settingsStyles.paneTitle}>
        {t("settings.plugins.title")}
      </h1>
      <p className={settingsStyles.lead}>
        {t("settings.plugins.installed-lead")}
      </p>
      <ReadState
        loading={plugins.loaded.state === "loading"}
        failed={
          plugins.loaded.state === "failed"
            ? t("settings.plugins.target")
            : undefined
        }
        onRetry={plugins.reload}
        isEmpty={rows.length === 0}
        empty={{
          icon: settingsIcons.plugins,
          message: t("settings.plugins.empty", { path: PLUGINS_FOLDER_HINT }),
          action: {
            label: t("settings.plugins.refresh"),
            onSelect: plugins.reload,
          },
        }}
      >
        <section className={styles.section} data-plugins-section="installed">
          <h2 className={settingsStyles.groupTitle}>
            {t("settings.plugins.section-installed")}
          </h2>
          {machineRows.length === 0 ? (
            <ul className={settingsStyles.lines} data-plugins-empty="installed">
              <li className={settingsStyles.line} data-fit="">
                <div className={settingsStyles.lineMain}>
                  <span className={settingsStyles.lineHelp}>
                    {t("settings.plugins.empty-installed", {
                      path: PLUGINS_FOLDER_HINT,
                    })}
                  </span>
                </div>
                <div className={settingsStyles.lineControl}>
                  <Button icon={actionIcons.refresh} onClick={plugins.reload}>
                    {t("settings.plugins.refresh")}
                  </Button>
                </div>
              </li>
            </ul>
          ) : (
            <ul className={styles.group}>{machineRows.map(renderRow)}</ul>
          )}
        </section>
        {appRows.length === 0 ? null : (
          <section className={styles.section} data-plugins-section="apps">
            <h2 className={settingsStyles.groupTitle}>
              {t("settings.plugins.section-apps")}
            </h2>
            <p className={styles.sectionLead}>
              {t("settings.plugins.apps-lead")}
            </p>
            <ul className={styles.group}>{appRows.map(renderRow)}</ul>
          </section>
        )}
      </ReadState>
      <section className={styles.section} data-plugins-section="sidebar-panels">
        <h2 className={settingsStyles.groupTitle}>
          {t("settings.heading.sidebar-panels")}
        </h2>
        <SidebarPanelList
          off={prefs.sidebarPanelsOff}
          onOff={(next) => setPrefs("sidebarPanelsOff", next)}
        />
      </section>
      <section className={styles.section} data-plugins-section="tray">
        <h2 className={settingsStyles.groupTitle}>
          {t("settings.heading.tray")}
        </h2>
        <TrayList
          off={prefs.trayOff}
          onOff={(next) => setPrefs("trayOff", next)}
          order={prefs.trayOrder}
          onOrder={(next) => setPrefs("trayOrder", next)}
          positions={prefs.trayPositions}
          onPositions={(next) => setPrefs("trayPositions", next)}
        />
      </section>
      <Dialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
        title={t("settings.plugins.delete-title", {
          name: deleting?.name ?? "",
        })}
        actions={
          <>
            <Button onClick={() => setDeleting(null)}>
              {t("settings.button.cancel")}
            </Button>
            <Button
              variant="danger"
              icon={actionIcons.delete}
              data-action="confirm-delete-plugin"
              onClick={() => {
                if (deleting === null) return;
                const { id } = deleting;
                setDeleting(null);
                void act(deletePlugin(core, id));
              }}
            >
              {t("settings.plugins.delete")}
            </Button>
          </>
        }
      >
        <p className={styles.sectionLead}>
          {t("settings.plugins.delete-body")}
        </p>
      </Dialog>
    </div>
  );
}
