// memory 항목 목록. 항목마다 그 자리에서 고치고([Edit]) 지운다([Delete]는 한 번 더 묻는다: 사람이 지운 항목은 rewind가 되살리지 않는다).
// 아래에서 새 항목을 더한다. 쓰기가 거절되면(크기, 글 안의 id가 없음) core의 message를 toast로 보이고 글 상자는 그대로 둔다.
import { formatRelativeTime, t } from "@lophn/i18n";
import { Field, Textarea } from "@lophn/ui/input";
import { Toast } from "@lophn/ui/overlay";
import { Button } from "@lophn/ui/primitives";
import { type ReactElement, useEffect, useState } from "react";
import { actionIcons } from "../../icons/mod.ts";
import styles from "./memory-entries.module.css";
import type { ReadResult } from "./source.ts";
import type { MemoryList } from "./views.ts";

/** 쓰고 난 뒤의 목록을 돌려주는 세 쓰기. */
export interface MemoryPort {
  add(text: string): Promise<ReadResult<MemoryList>>;
  update(entry: string, text: string): Promise<ReadResult<MemoryList>>;
  remove(entry: string): Promise<ReadResult<MemoryList>>;
}

interface MemoryEntriesProps {
  readonly list: MemoryList;
  /** 상자 머리 글. 어느 memory인지 말한다. */
  readonly head: string;
  /** 항목이 없을 때의 한 줄. */
  readonly empty: string;
  readonly port: MemoryPort;
  /** true면 더하고 고치고 지우는 단추가 없다. */
  readonly readOnly?: boolean;
}

const KIB = 1024;

function sizeText(bytes: number): string {
  return bytes < KIB ? `${bytes} B` : `${(bytes / KIB).toFixed(1)} KiB`;
}

// 고치는 중인 것: 항목 하나(entry id)이거나 새 항목("new"). 지울지 묻는 중인 항목은 따로 쥔다.
type Editing = { readonly entry: string | "new"; readonly draft: string };

export function MemoryEntries(props: MemoryEntriesProps): ReactElement {
  const [list, setList] = useState(props.list);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // 다른 곳(agent의 쓰기)에서 바뀐 목록이 다시 읽혀 오면 그것을 따른다.
  useEffect(() => setList(props.list), [props.list]);

  // 쓰기를 하나 하고, 되면 새 목록을 쥐고 닫는다. 안 되면 글 상자는 그대로다.
  const write = async (run: Promise<ReadResult<MemoryList>>) => {
    setBusy(true);
    const done = await run;
    setBusy(false);
    if (!done.ok) {
      setFailure(done.message);
      return;
    }
    setList(done.value);
    setEditing(null);
    setDeleting(null);
  };

  const now = new Date();
  const over = list.bytes > list.limit;
  const sizeArgs = { size: sizeText(list.bytes), max: sizeText(list.limit) };
  const writable = props.readOnly !== true;

  return (
    <div className={styles.memory} data-memory-entries="">
      {failure === null ? null : (
        <div className={styles.toastSlot}>
          <Toast
            tone="error"
            title={t("agents.title.change-failed")}
            body={failure}
            onClose={() => setFailure(null)}
          />
        </div>
      )}
      <div className={styles.head}>{props.head}</div>
      {list.entries.length === 0 ? (
        <p className={styles.empty} data-memory-empty="">
          {props.empty}
        </p>
      ) : (
        <ul className={styles.list}>
          {list.entries.map((entry) => (
            <li
              key={entry.id}
              className={styles.entry}
              data-memory-entry={entry.id}
            >
              {editing?.entry === entry.id ? (
                <div className={styles.edit}>
                  <Field label={props.head}>
                    <Textarea
                      rows={4}
                      value={editing.draft}
                      onChange={(event) =>
                        setEditing({
                          entry: entry.id,
                          draft: event.currentTarget.value,
                        })
                      }
                    />
                  </Field>
                  <div className={styles.actions}>
                    <Button disabled={busy} onClick={() => setEditing(null)}>
                      {t("common.button.cancel")}
                    </Button>
                    <Button
                      variant="primary"
                      icon={actionIcons.save}
                      data-action="save-memory"
                      disabled={
                        busy ||
                        editing.draft.trim() === "" ||
                        editing.draft === entry.text
                      }
                      onClick={() =>
                        void write(props.port.update(entry.id, editing.draft))
                      }
                    >
                      {t("settings.button.save")}
                    </Button>
                  </div>
                </div>
              ) : (
                <>
                  <div className={styles.row}>
                    <p className={styles.text}>{entry.text}</p>
                    {writable && deleting !== entry.id ? (
                      <div className={styles.actions}>
                        <Button
                          size="sm"
                          icon={actionIcons.edit}
                          data-action="edit-memory"
                          disabled={busy}
                          onClick={() => {
                            setDeleting(null);
                            setEditing({ entry: entry.id, draft: entry.text });
                          }}
                        >
                          {t("agents.action.memory-edit")}
                        </Button>
                        <Button
                          size="sm"
                          icon={actionIcons.delete}
                          data-action="delete-memory"
                          disabled={busy}
                          onClick={() => setDeleting(entry.id)}
                        >
                          {t("agents.action.memory-delete")}
                        </Button>
                      </div>
                    ) : null}
                  </div>
                  <span className={styles.written}>
                    {t("agents.label.memory-written", {
                      at: formatRelativeTime(new Date(entry.writtenAt), now),
                    })}
                  </span>
                  {deleting === entry.id ? (
                    <>
                      <p className={styles.confirm} role="alert">
                        {t("agents.confirm.memory-delete")}
                      </p>
                      <div className={styles.actions}>
                        <Button
                          disabled={busy}
                          onClick={() => setDeleting(null)}
                        >
                          {t("common.button.cancel")}
                        </Button>
                        <Button
                          variant="danger"
                          icon={actionIcons.delete}
                          data-action="confirm-delete-memory"
                          disabled={busy}
                          onClick={() =>
                            void write(props.port.remove(entry.id))
                          }
                        >
                          {t("agents.action.memory-delete")}
                        </Button>
                      </div>
                    </>
                  ) : null}
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className={styles.foot}>
        {editing?.entry === "new" ? (
          <div className={styles.edit}>
            <Field label={props.head}>
              <Textarea
                rows={4}
                value={editing.draft}
                onChange={(event) =>
                  setEditing({ entry: "new", draft: event.currentTarget.value })
                }
              />
            </Field>
            <div className={styles.actions}>
              <Button disabled={busy} onClick={() => setEditing(null)}>
                {t("common.button.cancel")}
              </Button>
              <Button
                variant="primary"
                icon={actionIcons.save}
                data-action="save-memory"
                disabled={busy || editing.draft.trim() === ""}
                onClick={() => void write(props.port.add(editing.draft))}
              >
                {t("settings.button.save")}
              </Button>
            </div>
          </div>
        ) : writable ? (
          <div className={styles.actions}>
            <Button
              size="sm"
              icon={actionIcons.add}
              data-action="add-memory"
              disabled={busy}
              onClick={() => setEditing({ entry: "new", draft: "" })}
            >
              {t("agents.action.memory-add")}
            </Button>
          </div>
        ) : null}
        <p className={styles.size} data-memory-size="">
          {over
            ? t("agents.label.memory-size-over", sizeArgs)
            : t("agents.label.memory-size", sizeArgs)}
        </p>
      </div>
    </div>
  );
}
