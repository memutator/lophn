// General 탭. 이름과 icon(한 묶음), 이은 폴더, 기계별 release, 풀리지 않는 구독 경고, 맨 아래에 보관이다.
// 보관은 Home의 Workspaces panel에서 되살리므로 확인 없이 한다. 다른 컴퓨터의 앱이면 고치는 줄이 서지 않는다.
import { type FormEvent, useState } from "react";
import { Button } from "@lophn/ui/primitives";
import { Input } from "@lophn/ui/input";
import { t } from "@lophn/i18n";

import { NamedControl } from "../../desktop/settings/general/named-control.tsx";
import lines from "../../desktop/settings/settings.module.css";
import { actionIcons, commonIcons } from "../../icons/mod.ts";
import { IconUpload } from "../../parts/icon-upload/icon-upload.tsx";
import { WorkspaceMark } from "../../parts/workspace-mark/workspace-mark.tsx";
import { useAppViews } from "../app-views.tsx";
import { FoldersSection } from "./folders-section.tsx";
import { MachinesSection } from "./machines-section.tsx";
import { PaneToast } from "./parts.tsx";
import { useReadOnly } from "./read-only.ts";
import { useIconView } from "./reads.ts";
import type { AppDetailSource } from "./source.ts";
import { SubscriptionsSection } from "./subscriptions-section.tsx";
import styles from "./app-detail.module.css";

interface GeneralTabProps {
  app: string;
  name: string;
  source: AppDetailSource;
  now: () => Date;
  onRenamed?: (name: string) => void;
  onArchived?: () => void;
}

/** 이름 줄. 고친 뒤에만 [Save]가 서고 Enter로도 저장한다. */
function NameLine({
  app,
  name,
  source,
  onRenamed,
}: Pick<GeneralTabProps, "app" | "name" | "source" | "onRenamed">) {
  const [draft, setDraft] = useState(name);
  const [saved, setSaved] = useState(name);
  const [failed, setFailed] = useState(false);
  const trimmed = draft.trim();
  const dirty = trimmed !== "" && trimmed !== saved;

  const rename = async (event: FormEvent) => {
    event.preventDefault();
    if (!dirty) return;
    const reply = await source.rename(app, trimmed);
    setFailed(!reply.ok);
    if (!reply.ok) return;
    setSaved(trimmed);
    setDraft(trimmed);
    onRenamed?.(trimmed);
  };

  return (
    <li className={`${lines.line} ${styles.nameLine}`}>
      {failed ? (
        <PaneToast
          title={t("app-detail.error.rename-failed")}
          error
          onClose={() => setFailed(false)}
        />
      ) : null}
      <NamedControl
        name={t("app-detail.label.name")}
        labelClass={lines.lineName}
      >
        {({ label, provide }) => (
          <>
            <div className={lines.lineMain}>{label}</div>
            <form
              className={styles.nameControl}
              onSubmit={(event) => void rename(event)}
            >
              {provide(
                <Input
                  data-app-name-input=""
                  value={draft}
                  onChange={(event) => setDraft(event.currentTarget.value)}
                />,
              )}
              {dirty ? (
                <Button
                  type="submit"
                  variant="primary"
                  icon={actionIcons.save}
                  data-app-name-save=""
                >
                  {t("app-detail.button.save-name")}
                </Button>
              ) : null}
            </form>
          </>
        )}
      </NamedControl>
    </li>
  );
}

/** icon 줄. 올린 icon이 앱이 선언한 icon보다 앞서고, 지우면 선언한 icon, 그것도 없으면 첫 글자 표식으로 돌아간다. */
function IconLine({
  app,
  name,
  source,
}: Pick<GeneralTabProps, "app" | "name" | "source">) {
  const appIcons = useAppViews()?.icon;
  const view = useIconView(app);

  // 탭 줄·앱 목록의 표식도 바로 다시 읽게 한다.
  const changed = async (done: Promise<{ ok: boolean }>) => {
    const result = await done;
    if (!result.ok) return false;
    appIcons?.forget?.(app);
    return true;
  };

  return (
    <li className={styles.wideLine} data-app-icon="">
      <span className={lines.lineName}>{t("app-detail.label.icon")}</span>
      <div className={styles.wideBody}>
        <IconUpload
          preview={
            <WorkspaceMark
              kind="app"
              id={app}
              name={name}
              {...(view?.src ? { icon: view.src } : {})}
            />
          }
          onUpload={(bytes, type) =>
            changed(source.setIcon(app, { type, bytes }))
          }
          {...(view?.uploaded
            ? { onRemove: () => changed(source.setIcon(app, null)) }
            : {})}
        />
      </div>
    </li>
  );
}

function ArchiveLine({
  app,
  source,
  onArchived,
}: Pick<GeneralTabProps, "app" | "source" | "onArchived">) {
  const [failed, setFailed] = useState(false);

  const archive = async () => {
    const reply = await source.archive(app);
    setFailed(!reply.ok);
    if (reply.ok) onArchived?.();
  };

  return (
    <ul className={lines.lines}>
      <li className={lines.line} data-fit="">
        {failed ? (
          <PaneToast
            title={t("app-detail.error.archive-failed")}
            error
            onClose={() => setFailed(false)}
          />
        ) : null}
        <div className={lines.lineMain}>
          <span className={lines.lineName}>
            {t("app-detail.heading.archive")}
          </span>
          <p className={lines.lineHelp}>{t("app-detail.note.archive")}</p>
        </div>
        <Button
          icon={commonIcons.archive}
          data-app-archive=""
          onClick={() => void archive()}
        >
          {t("app-detail.button.archive")}
        </Button>
      </li>
    </ul>
  );
}

export function GeneralTab({
  app,
  name,
  source,
  now,
  onRenamed,
  onArchived,
}: GeneralTabProps) {
  const readOnly = useReadOnly();
  return (
    <div className={styles.tab} data-tab-body="general">
      {readOnly ? (
        <p className={styles.muted} data-app-read-only="">
          {t("app-detail.note.read-only")}
        </p>
      ) : (
        <ul className={lines.lines} data-app-general="">
          <NameLine
            // 창이 앱 이름을 읽어 오면 초안을 그 값에서 다시 시작한다.
            key={name}
            app={app}
            name={name}
            source={source}
            onRenamed={onRenamed}
          />
          <IconLine app={app} name={name} source={source} />
        </ul>
      )}
      <FoldersSection app={app} source={source} />
      <MachinesSection app={app} now={now} />
      <SubscriptionsSection app={app} />
      {readOnly ? null : (
        <ArchiveLine app={app} source={source} onArchived={onArchived} />
      )}
    </div>
  );
}
