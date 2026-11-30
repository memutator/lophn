// 내용 첨부(plugin source) 하나를 미리 보는 dialog. 보낸 말풍선의 칩과 입력칸의 칩(wave 3)이 같이 연다.
// 인터넷에서 온 글이라 markdown·link·그림으로 읽지 않고 고정폭이 아닌 plain 글 그대로 보인다.
import { t } from "@lophn/i18n";
import { Dialog } from "@lophn/ui/overlay";
import { Button } from "@lophn/ui/primitives";
import type { ReactElement } from "react";
import styles from "../message-list/message-body.module.css";
import type { MentionContent } from "./source.ts";

export interface ContentPreviewProps {
  content: MentionContent | null;
  onClose: () => void;
}

export function ContentPreview({
  content,
  onClose,
}: ContentPreviewProps): ReactElement {
  return (
    <Dialog
      open={content !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={
        content !== null && content.title.trim() !== ""
          ? content.title
          : t("conversation.title.mention-preview")
      }
      width="wide"
      actions={<Button onClick={onClose}>{t("common.button.close")}</Button>}
    >
      {content === null ? null : (
        <div className={styles.preview} data-mention-preview="">
          <div className={styles.previewMeta}>
            <span className={styles.previewUri} data-mention-preview-uri="">
              {content.uri}
            </span>
            {content.truncated ? (
              <span
                className={styles.previewTruncated}
                data-mention-preview-truncated=""
              >
                {t("conversation.note.mention-preview-truncated")}
              </span>
            ) : null}
          </div>
          <div className={styles.previewText} data-mention-preview-text="">
            {content.text}
          </div>
        </div>
      )}
    </Dialog>
  );
}
