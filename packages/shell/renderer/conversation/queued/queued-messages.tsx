// agent가 일하는 중 보낸 메시지가 dock의 Queue card 안에 쌓이는 줄. 기본은 다음 turn에 들어가고, 줄 오른쪽 끝의
// [Send now]를 누르면 도는 turn에 steer로 들어가 대화에 steer 표시가 붙는다. 보낸 뒤 마음이 바뀌면 글을
// 고치거나 순서를 바꾸거나 줄을 뺀다. 글은 줄을 눌러 그 자리에서 CodeMirror 입력칸으로 고친다(Enter 저장, Esc 취소).
import { t } from "@lophn/i18n";
import { Button, Icon, IconButton, Kbd } from "@lophn/ui/primitives";
import { iconPixels } from "@lophn/ui/shared";
import { type ReactElement, useEffect, useMemo, useRef, useState } from "react";
import type { Mention } from "../../../../protocol/lophn-agent/content-block.ts";
import type { PluginIcon } from "../../../../protocol/plugins/slots.ts";
import {
  actionIcons,
  conversationIcons,
  workspaceIcons,
} from "../../icons/mod.ts";
import type { QueuedView } from "../agent-tab-source.ts";
import { sameDraftMentions } from "../composer/mention-field.ts";
import {
  MentionInput,
  type MentionInputHandle,
  type MentionKey,
} from "../composer/mention-input.tsx";
import type { DraftMention } from "../drafts.ts";
import { useMentionSources } from "../mentions/registry.ts";
import styles from "./queued-messages.module.css";

const QUEUED_EDITOR_ATTRS = {
  "data-queued-editor": "",
} as const;

interface QueuedMessagesProps {
  items: readonly QueuedView[];
  /** 그 줄을 도는 turn에 steer로 올린다. */
  onSendNow: (id: string) => void;
  onRemove: (id: string) => void;
  /** 그 줄의 글과 칩 범위를 고친다. */
  onEdit: (id: string, text: string, mentions?: readonly Mention[]) => void;
  /** 그 줄을 큐 안에서 위아래로 옮긴다. */
  onMove: (id: string, direction: "up" | "down") => void;
  /** 줄의 단추를 막는다. core 통로가 끊겼을 때 host가 켠다. */
  disabled?: boolean;
  /** `capabilities.steer`. 꺼져 있으면 [Send now]가 없다. 기본은 true다. */
  canSteer?: boolean;
  /** `capabilities.queue_edit`. 꺼져 있으면 글 고치기·옮기기·빼기가 없다. 기본은 true다. */
  canEdit?: boolean;
  /** 보냈지만 아직 줄에 오지 않은 말. 줄 끝에 흐리게 서고 누를 것이 없다. */
  pending?: { readonly id: string; readonly summary: string } | null;
  /** `agent.steer-queued` 단축키 수정키를 누르고 있어 첫 줄을 바로 steer할 미리 보기 상태. */
  highlightFirst?: boolean;
  /** 첫 줄 [Send now] 옆에 보이는 `agent.steer-queued` 단축키 이름. */
  steerShortcut?: string | null;
  /** 사람이 Esc로 멈춰 줄이 보류됐다. 줄 위에 이어 하기가 선다. */
  held?: boolean;
  onResume?: () => void;
}

// 사람 말고 보낸 쪽의 이름표.
function fromLabel(from: NonNullable<QueuedView["from"]>): string {
  if (from.kind === "program") return t("conversation.label.queued-from-lophn");
  return from.name === null
    ? t("conversation.label.queued-from-agent")
    : t("conversation.label.queued-from", { name: from.name });
}

export function QueuedMessages({
  items,
  onSendNow,
  onRemove,
  onEdit,
  onMove,
  disabled,
  canSteer = true,
  canEdit = true,
  pending = null,
  highlightFirst = false,
  steerShortcut = null,
  held = false,
  onResume,
}: QueuedMessagesProps): ReactElement | null {
  const [editing, setEditing] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [mentions, setMentions] = useState<readonly DraftMention[]>([]);
  const editor = useRef<MentionInputHandle>(null);
  const sources = useMentionSources();
  const sourceIcons = useMemo(() => {
    const map = new Map<string, PluginIcon>();
    for (const source of sources) map.set(source.id, source.icon);
    return map;
  }, [sources]);

  useEffect(() => {
    if (editing === null) return;
    editor.current?.focus(true);
  }, [editing]);

  // 보내거나 뺀 줄이 사라지면 고치던 상태도 접는다.
  useEffect(() => {
    if (editing !== null && !items.some((item) => item.id === editing)) {
      setEditing(null);
      setText("");
      setMentions([]);
    }
  }, [items, editing]);

  if (items.length === 0 && pending === null) return null;

  const stop = () => {
    setEditing(null);
    setText("");
    setMentions([]);
  };

  const save = (id: string) => {
    const item = items.find((one) => one.id === id);
    if (item === undefined || text.trim() === "") {
      stop();
      return;
    }
    const prevMentions: readonly DraftMention[] = item.mentions ?? [];
    if (item.text !== text || !sameDraftMentions(prevMentions, mentions)) {
      onEdit(id, text, mentions.length > 0 ? mentions : undefined);
    }
    stop();
  };

  const editKey = (key: MentionKey, id: string): boolean => {
    if (key === "Escape") {
      stop();
      return true;
    }
    if (key === "Enter") {
      save(id);
      return true;
    }
    if (key === "Shift-Enter") {
      editor.current?.newline();
      return true;
    }
    return false;
  };

  return (
    <ul
      className={styles.queued}
      aria-label={t("conversation.label.queued-messages")}
      data-queued=""
      data-held={held ? "" : undefined}
    >
      {held && items.length > 0 ? (
        <li className={styles.row} data-queued-held="">
          <span className={styles.summary}>
            {t("conversation.label.queued-held")}
          </span>
          {onResume === undefined ? null : (
            <Button
              size="sm"
              variant="primary"
              icon={actionIcons.send}
              disabled={disabled}
              data-resume=""
              onClick={onResume}
            >
              {t("conversation.button.queued-resume")}
            </Button>
          )}
        </li>
      ) : null}
      {items.map((item, index) => {
        const editingThis = editing === item.id;
        const previewSteer = index === 0 && highlightFirst && canSteer;
        // 다른 쪽이 보낸 줄은 그 글을 고치거나 사람의 줄 사이로 옮기지 못한다. 보내거나 빼기만 한다.
        const own = item.from === undefined;
        return (
          <li
            key={item.id}
            className={styles.row}
            data-queued-row=""
            data-steer-preview={previewSteer ? "" : undefined}
          >
            <Icon
              icon={conversationIcons.request}
              pixels={iconPixels("small")}
              className={styles.icon}
            />
            <span className={styles.tag}>
              {own ? t("conversation.label.next-turn") : fromLabel(item.from!)}
            </span>
            {editingThis ? (
              <div className={styles.editor} data-key-context="modal">
                <MentionInput
                  ref={editor}
                  text={text}
                  mentions={mentions}
                  ariaLabel={t("conversation.label.queued-edit-message", {
                    text: item.text,
                  })}
                  contentAttributes={QUEUED_EDITOR_ATTRS}
                  sourceIcons={sourceIcons}
                  onKey={(key) => editKey(key, item.id)}
                  onChange={(nextText, nextMentions) => {
                    setText(nextText);
                    setMentions(nextMentions);
                  }}
                />
              </div>
            ) : item.uiAction !== undefined || !own ? (
              // surface의 단추를 누른 말과 다른 쪽이 보낸 입력은 줄에서 고치지 못한다.
              <span className={styles.summary}>{item.summary}</span>
            ) : (
              <button
                type="button"
                className={styles.text}
                aria-label={t("conversation.label.queued-edit-message", {
                  text: item.summary,
                })}
                disabled={disabled || !canEdit}
                onClick={() => {
                  setEditing(item.id);
                  setText(item.text);
                  setMentions(item.mentions ?? []);
                }}
              >
                {item.summary}
              </button>
            )}
            {item.via === undefined ? null : (
              <span className={styles.viaMark} data-via={item.via}>
                {t("conversation.label.via", { app: item.via })}
              </span>
            )}
            {editingThis ? (
              <>
                <Button size="sm" variant="ghost" onClick={stop}>
                  {t("common.button.cancel")}
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  icon={actionIcons.save}
                  disabled={text.trim() === ""}
                  onClick={() => save(item.id)}
                >
                  {t("conversation.button.save")}
                </Button>
              </>
            ) : (
              <>
                {canEdit && own ? (
                  <>
                    <IconButton
                      icon={conversationIcons.moveUp}
                      label={t("conversation.button.queued-move-up")}
                      size="sm"
                      disabled={disabled || index === 0}
                      onClick={() => onMove(item.id, "up")}
                    />
                    <IconButton
                      icon={conversationIcons.moveDown}
                      label={t("conversation.button.queued-move-down")}
                      size="sm"
                      disabled={disabled || index === items.length - 1}
                      onClick={() => onMove(item.id, "down")}
                    />
                  </>
                ) : null}
                {canSteer ? (
                  <Button
                    size="sm"
                    variant={previewSteer ? "primary" : "secondary"}
                    icon={actionIcons.send}
                    disabled={disabled}
                    data-send-now=""
                    onClick={() => onSendNow(item.id)}
                  >
                    {index === 0 && steerShortcut !== null ? (
                      <span className={styles.labelWithKey}>
                        {t("conversation.button.send-now")}
                        <Kbd keys={[steerShortcut]} />
                      </span>
                    ) : (
                      t("conversation.button.send-now")
                    )}
                  </Button>
                ) : null}
                {canEdit ? (
                  <IconButton
                    icon={workspaceIcons.close}
                    label={t("conversation.button.queued-remove")}
                    size="sm"
                    disabled={disabled}
                    onClick={() => onRemove(item.id)}
                  />
                ) : null}
              </>
            )}
          </li>
        );
      })}
      {pending === null ? null : (
        <li
          key={pending.id}
          className={`${styles.row} ${styles.pending}`}
          data-queued-row=""
          data-pending=""
        >
          <Icon
            icon={conversationIcons.request}
            pixels={iconPixels("small")}
            className={styles.icon}
          />
          <span className={styles.tag}>
            {t("conversation.label.next-turn")}
          </span>
          <span className={styles.summary}>{pending.summary}</span>
        </li>
      )}
    </ul>
  );
}
