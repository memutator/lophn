// Settings › Plugins. 이 기계가 가진 plugin을 한 목록으로 보인다: 켜고 끔, 상태 한 줄, hash 승인, 선언한 설정 값.
// log 화면은 없다(상태 한 줄뿐). 앱이 가진 plugin 줄은 app-declaration이 같은 목록에 더한다.
import { t } from "@lophn/i18n";
import { ReadState } from "@lophn/ui/feedback";
import { Toast } from "@lophn/ui/overlay";
import { type ReactNode, useState } from "react";

import { pluginsList } from "../../../../../protocol/plugins/routes.ts";
import type { PluginSettingValue } from "../../../../../protocol/plugins/settings.ts";
import { settingsIcons } from "../../../icons/mod.ts";
import { useCoreRead } from "../../connection/core-read.ts";
import { useEventClient } from "../../connection/events/hooks.tsx";
import type { SourceResult } from "../source.ts";
import settingsStyles from "../settings.module.css";
import { setEnabled, setPluginSetting, trust, untrust } from "./actions.ts";
import styles from "./plugins.module.css";
import { PluginRow } from "./plugin-row.tsx";

type Notice =
  | { readonly kind: "failed" }
  | { readonly kind: "changed"; readonly name: string };

export function PluginsPanel(): ReactNode {
  const plugins = useCoreRead(pluginsList, {});
  const { core } = useEventClient();
  const [expanded, setExpanded] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);

  const rows =
    plugins.loaded.state === "ready"
      ? plugins.loaded.value.plugins.filter(
          (entry) => entry.owner.kind === "machine",
        )
      : [];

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
      <p className={settingsStyles.lead}>{t("settings.plugins.lead")}</p>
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
          message: t("settings.plugins.empty", {
            path: "<data root>/plugins/<id>/",
          }),
          action: {
            label: t("settings.plugins.refresh"),
            onSelect: plugins.reload,
          },
        }}
      >
        <ul className={styles.group}>
          {rows.map((entry) => (
            <PluginRow
              key={entry.id}
              entry={entry}
              expanded={expanded === entry.id}
              onExpand={() =>
                setExpanded(expanded === entry.id ? null : entry.id)
              }
              onEnabled={(enabled) =>
                void act(setEnabled(core, entry.id, enabled))
              }
              onTrust={() =>
                entry.sha256 === null
                  ? undefined
                  : void approve(entry.id, entry.name, entry.sha256)
              }
              onUntrust={() => void act(untrust(core, entry.id))}
              onSet={(key, value) => void setValue(entry.id, key, value)}
            />
          ))}
        </ul>
      </ReadState>
    </div>
  );
}
