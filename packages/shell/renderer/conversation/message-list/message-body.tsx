// Agent 화면 대화 줄 안의 본문. 메시지의 본문(ACP의 content block, reasoning, 앱 카드, surface)을 글(agent는 markdown,
// 사람은 plain)과 앱 카드, surface, reasoning 줄로 보이고, 보내지 못했거나 결과를 모르는 사람 말 아래에 다음 행동을 둔다.

import { t } from "@lophn/i18n";
import { Tooltip } from "@lophn/ui/overlay";
import { IconButton } from "@lophn/ui/primitives";
import type { ReactElement, ReactNode } from "react";
import { memo, useState } from "react";
import { fitMentions } from "../../../../protocol/lophn-agent/content-block.ts";
import { conversationIcons } from "../../icons/mod.ts";
import type { BodyPart } from "../agent-tab-source.ts";
import type { DeliveryAction } from "../delivery-state.ts";
import { ContentPreview } from "../mentions/content-preview.tsx";
import type { MentionContent } from "../mentions/source.ts";
import { useSlotSession } from "../slot-session.ts";
import type { ArtifactsSlice } from "./artifact-text.tsx";
import { ArtifactText } from "./artifact-text.tsx";
import { ChatMarkdown } from "./chat-markdown.tsx";
import { HarnessWidgetRow } from "./harness-widget.tsx";
import { MentionText } from "./mention-text.tsx";
import { MessageAttachments } from "./message-attachments.tsx";
import styles from "./message-body.module.css";
import { Reasoning } from "./reasoning.tsx";
import { surfaceRowItem } from "./row-props.ts";
import { RowSlot } from "./row-slot.tsx";
import { SurfaceRow } from "./surface-row.tsx";

interface MessageBodyProps {
  message: string;
  parts: readonly BodyPart[];
  /** 글 안 artifact path를 link로 그리는 길. 없으면 글 그대로다. */
  artifacts?: ArtifactsSlice | undefined;
  /** image block의 그림 주소. */
  imageUrl?: ((id: string) => Promise<string | null>) | undefined;
  /** 첨부한 파일 chip을 눌렀다. */
  onOpenFile?: ((path: string) => void) | undefined;
  /** 사람 글. markdown으로 읽지 않고 글 그대로 보인다. */
  plain?: boolean;
  /** reasoning part를 그린다. 없으면 false다. 사람 말과 받은 메시지는 넘기지 않는다. */
  reasoning?: boolean;
}

/** 본문의 글과 블록을 차례로 보인다. 다 쓴 message는 live 글이 자라도 다시 그리지 않는다. */
export const MessageBody = memo(function MessageBody({
  message,
  parts,
  artifacts,
  imageUrl,
  onOpenFile,
  plain,
  reasoning,
}: MessageBodyProps): ReactElement {
  const session = useSlotSession();
  const [preview, setPreview] = useState<MentionContent | null>(null);
  // 이미지와 링크는 한 줄로 모아 글 위에 보이고, 앱 카드는 본문 순서 그대로 글 사이 자리에 그린다.
  const images = parts.flatMap((part) =>
    part.kind === "image" ? [part.blob] : [],
  );
  const links = parts.flatMap((part) =>
    part.kind === "resource_link" ? [{ uri: part.uri, name: part.name }] : [],
  );
  // plugin 언급이 가리키는 resource는 칩을 눌러 미리 보므로 본문에 따로 그리지 않는다.
  const resourcesByUri = new Map<string, string>();
  const mentionedResourceUris = new Set<string>();
  if (plain) {
    for (const part of parts) {
      if (part.kind === "resource" && !resourcesByUri.has(part.uri)) {
        resourcesByUri.set(part.uri, part.text);
      } else if (part.kind === "text" && part.mentions !== undefined) {
        for (const mention of fitMentions(part.text, part.mentions) ?? []) {
          if (
            mention.source.startsWith("plugin.") &&
            mention.uri !== undefined
          ) {
            mentionedResourceUris.add(mention.uri);
          }
        }
      }
    }
  }
  return (
    <div className={styles.body} data-body="ready">
      <MessageAttachments
        links={links}
        images={images}
        imageUrl={imageUrl}
        onOpenFile={onOpenFile}
      />
      {parts.map((part, index) => {
        switch (part.kind) {
          case "text":
            return plain ? (
              part.mentions === undefined ? (
                <ArtifactText
                  key={index}
                  text={part.text}
                  artifacts={artifacts}
                />
              ) : (
                <MentionText
                  key={index}
                  text={part.text}
                  mentions={part.mentions}
                  artifacts={artifacts}
                  onOpenFile={onOpenFile}
                  resourceTextOf={(uri) => resourcesByUri.get(uri)}
                  onOpenContent={setPreview}
                />
              )
            ) : (
              <ChatMarkdown
                key={index}
                text={part.text}
                artifacts={artifacts}
              />
            );
          case "image":
          case "resource_link":
            return null;
          case "harness_widget":
            return (
              <RowSlot
                key={index}
                name="conversation.surface_row"
                slotKey={part.kind}
                props={{ item: surfaceRowItem(message, part), session }}
                builtin={
                  <HarnessWidgetRow part={part} onOpenFile={onOpenFile} />
                }
              />
            );
          case "ui_surface":
            return (
              <RowSlot
                key={index}
                name="conversation.surface_row"
                slotKey={part.kind}
                props={{ item: surfaceRowItem(message, part), session }}
                builtin={<SurfaceRow part={part} />}
              />
            );
          case "resource":
            if (mentionedResourceUris.has(part.uri)) return null;
            return (
              <div key={index} className={styles.resource} data-resource="">
                <span className={styles.resourceUri}>{part.uri}</span>
                <ArtifactText text={part.text} artifacts={artifacts} />
              </div>
            );
          case "reasoning":
            return reasoning === true ? (
              <Reasoning
                key={index}
                text={part.text}
                durationMs={part.durationMs}
                thinking={false}
                artifacts={artifacts}
              />
            ) : null;
        }
      })}
      {mentionedResourceUris.size > 0 || preview !== null ? (
        <ContentPreview content={preview} onClose={() => setPreview(null)} />
      ) : null}
    </div>
  );
});

interface UserBodyProps extends MessageBodyProps {
  /** 전달 상태가 사람에게 요구하는 다음 행동. 확정 메시지는 "none"이다. */
  action: DeliveryAction;
  onCheck: () => void;
  onResend: () => void;
}

/**
 * 내 말의 본문. 이미지와 파일 chip은 글 위에 보인다. 잘 받은 말에는 표시가 없고, 보내지 못했거나 결과를 모르면
 * 다음 행동을 곁들인다.
 */
export function UserBody({
  action,
  onCheck,
  onResend,
  ...rest
}: UserBodyProps): ReactElement {
  return (
    <div className={styles.mine} data-user-body="">
      <MessageBody {...rest} plain />
      {action === "edit" ? (
        <Notice>{t("conversation.notice.not-sent")}</Notice>
      ) : null}
      {action === "check" ? (
        <Notice
          action={
            <Tooltip content={t("conversation.button.check-delivery")}>
              <IconButton
                icon={conversationIcons.checkDelivery}
                label={t("conversation.button.check-delivery")}
                variant="secondary"
                size="sm"
                data-check-delivery=""
                onClick={onCheck}
              />
            </Tooltip>
          }
        >
          {t("conversation.notice.unconfirmed")}
        </Notice>
      ) : null}
      {action === "resend" ? (
        <Notice
          action={
            <Tooltip content={t("conversation.button.resend")}>
              <IconButton
                icon={conversationIcons.resend}
                label={t("conversation.button.resend")}
                variant="secondary"
                size="sm"
                data-resend=""
                onClick={onResend}
              />
            </Tooltip>
          }
        >
          {t("conversation.notice.not-found")}
        </Notice>
      ) : null}
    </div>
  );
}

function Notice({
  children,
  action,
}: {
  children: ReactNode;
  action?: ReactNode;
}): ReactElement {
  return (
    <div className={styles.notice}>
      <span>{children}</span>
      {action}
    </div>
  );
}
