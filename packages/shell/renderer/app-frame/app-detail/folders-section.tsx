// General 탭의 Folders 묶음. 앱 source 밖에 이은 폴더 목록이다. 이 앱 workspace의 agent가 이 폴더들을 file tool로
// 읽고 쓴다. 줄 끝 단추가 폴더를 앱에서 빼고(디스크는 그대로), Add folder가 OS 선택기로 폴더를 더한다.
import { useState } from "react";
import { Tooltip } from "@lophn/ui/overlay";
import { Button, IconButton } from "@lophn/ui/primitives";
import { t } from "@lophn/i18n";

import lines from "../../desktop/settings/settings.module.css";
import { actionIcons } from "../../icons/mod.ts";
import { PaneToast } from "./parts.tsx";
import { useReadOnly } from "./read-only.ts";
import { useFolders } from "./reads.ts";
import type { AppDetailSource } from "./source.ts";
import styles from "./app-detail.module.css";

export function FoldersSection({
  app,
  source,
}: {
  app: string;
  source: AppDetailSource;
}) {
  const readOnly = useReadOnly();
  const read = useFolders(app).loaded;
  const folders = read.state === "ready" ? read.value : null;
  // 더하기·빼기가 실패했다. 목록은 apps 변경으로 다시 읽는다.
  const [changeFailed, setChangeFailed] = useState(false);

  const add = async () => {
    setChangeFailed(!(await source.addFolder(app)).ok);
  };

  const remove = async (path: string) => {
    setChangeFailed(!(await source.removeFolder(app, path)).ok);
  };

  return (
    <section
      className={styles.section}
      aria-label={t("app-detail.heading.folders")}
      data-app-folders=""
    >
      {changeFailed ? (
        <PaneToast
          title={t("app-detail.error.folders-failed")}
          error
          onClose={() => setChangeFailed(false)}
        />
      ) : null}
      <div className={styles.sectionTop}>
        <h4 className={styles.heading}>{t("app-detail.heading.folders")}</h4>
        {readOnly ? null : (
          <Button
            size="sm"
            variant="ghost"
            icon={actionIcons.add}
            data-app-folder-add=""
            onClick={() => void add()}
          >
            {t("app-detail.button.add-folder")}
          </Button>
        )}
      </div>
      {read.state === "failed" ? (
        <p className={styles.failed}>{t("app-detail.error.folders-failed")}</p>
      ) : null}
      {folders !== null && folders.length === 0 ? (
        <p className={styles.muted}>{t("app-detail.note.no-folders")}</p>
      ) : null}
      {folders === null || folders.length === 0 ? null : (
        <ul className={lines.lines}>
          {folders.map((path) => (
            <li
              key={path}
              className={lines.line}
              data-fit=""
              data-app-folder={path}
            >
              <span className={styles.mono}>{path}</span>
              {readOnly ? null : (
                <Tooltip content={t("app-detail.button.remove-folder")}>
                  <IconButton
                    size="sm"
                    icon={actionIcons.remove}
                    label={t("app-detail.button.remove-folder")}
                    onClick={() => void remove(path)}
                  />
                </Tooltip>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
