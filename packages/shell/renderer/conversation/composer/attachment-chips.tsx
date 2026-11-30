// composer 입력칸 안 글 위의 이미지 첨부 줄. tile을 누르면 크게 보고 [x]로 뗀다.
import { t } from "@lophn/i18n";
import { AttachmentTile } from "@lophn/ui/input";
import { ImagePreview } from "@lophn/ui/overlay";
import { type ReactElement, useState } from "react";

import type { Attachment } from "../attachments.ts";
import styles from "./agent-composer.module.css";

export function AttachmentChips({
  attachments,
  onRemove,
}: {
  attachments: readonly Attachment[];
  /** 없으면 뗄 수 없다(보내는 중). */
  onRemove?: (item: Attachment) => void;
}): ReactElement | null {
  const [preview, setPreview] = useState<{ src: string; alt: string } | null>(
    null,
  );
  if (attachments.length === 0) return null;
  return (
    <ul className={styles.chips} data-attachments="">
      {attachments.map((item) => {
        const remove =
          onRemove === undefined
            ? {}
            : {
                onRemove: () => onRemove(item),
                removeLabel: t("conversation.button.remove-attachment", {
                  name: item.name,
                }),
              };
        return (
          <li key={item.url}>
            <AttachmentTile
              src={item.url}
              alt={item.name}
              openLabel={t("conversation.button.preview-image", {
                name: item.name,
              })}
              onOpen={() => setPreview({ src: item.url, alt: item.name })}
              {...remove}
            />
          </li>
        );
      })}
      <ImagePreview
        src={preview?.src ?? null}
        alt={preview?.alt ?? ""}
        onClose={() => setPreview(null)}
      />
    </ul>
  );
}
