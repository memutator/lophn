// dock의 Waiting card: 이 session이 걸어 둔 기다림(`lophn wake`, `lophn monitor`). 줄마다 무엇을 기다리는지, 언제까지인지, [Cancel]이다.
// 사람이 거두면 core가 그 session을 한 번 깨운다(쥐고 있던 결과가 부모에게 나간다).
import { t } from "@lophn/i18n";
import { Icon, IconButton } from "@lophn/ui/primitives";
import { iconPixels } from "@lophn/ui/shared";
import { type ReactElement, useCallback, useEffect, useState } from "react";

import {
  type Wait,
  waitCancel,
  waitList,
} from "../../../../protocol/lophn-agent/waits.ts";
import { commandCall } from "../../command-call.ts";
import {
  readRoute,
  useStateChanged,
} from "../../desktop/connection/core-read.ts";
import { useOptionalEventClient } from "../../desktop/connection/events/hooks.tsx";
import { conversationIcons } from "../../icons/mod.ts";
import { newId } from "../../prefixed-id.ts";
import styles from "./composer-dock.module.css";
import { DockCard } from "./dock-card.tsx";

export type DockWait = Pick<Wait, "id" | "label" | "due_at">;

/** 이 session의 걸린 기다림과 거두기. event 연결이 없는 화면(gallery, 다른 source)에서는 늘 빈 목록이다. */
export function useSessionWaits(session: string | null): {
  waits: readonly DockWait[];
  cancel: (wait: string) => void;
} {
  const client = useOptionalEventClient();
  const [waits, setWaits] = useState<readonly DockWait[]>([]);
  const load = useCallback(() => {
    if (client === null || session === null) {
      setWaits([]);
      return;
    }
    void readRoute(client.core, waitList, { session, active: true }).then(
      (read) => {
        if (read.ok) setWaits(read.value.waits);
      },
    );
  }, [client, session]);
  useEffect(load, [load]);
  useStateChanged(["session_waits"], load);
  const cancel = useCallback(
    (wait: string) => {
      if (client === null) return;
      void client.core
        .call(
          commandCall(waitCancel, {
            input: { wait: wait as Wait["id"] },
            compare: {},
            key: `waits-cancel-${wait}-${newId("key")}`,
          }),
        )
        .catch(() => null)
        .then(load);
    },
    [client, load],
  );
  return { waits, cancel };
}

function untilText(at: string): string {
  const date = new Date(at);
  return Number.isNaN(date.getTime())
    ? at
    : date.toLocaleTimeString(undefined, {
        hour: "2-digit",
        minute: "2-digit",
      });
}

export function WaitingCard(props: {
  waits: readonly DockWait[];
  open: boolean;
  onToggle: () => void;
  onCancel: (wait: string) => void;
}): ReactElement {
  return (
    <DockCard
      id="waiting"
      icon={conversationIcons.waiting}
      open={props.open}
      onToggle={props.onToggle}
      summary={t("conversation.label.dock-waiting", {
        count: props.waits.length,
      })}
    >
      <ul className={styles.list}>
        {props.waits.map((wait) => (
          <li key={wait.id} className={styles.run} data-wait={wait.id}>
            <span className={styles.runMain}>
              <Icon
                icon={conversationIcons.waiting}
                pixels={iconPixels("small")}
              />
              <span className={styles.runAgent}>{wait.label}</span>
            </span>
            <span className={styles.trail} data-stoppable="">
              <span className={styles.elapsed}>
                {t("conversation.label.wait-until", {
                  time: untilText(wait.due_at),
                })}
              </span>
              <span className={styles.stop}>
                <IconButton
                  icon={conversationIcons.stop}
                  label={t("conversation.button.stop-wait", {
                    label: wait.label,
                  })}
                  size="sm"
                  onClick={() => props.onCancel(wait.id)}
                />
              </span>
            </span>
          </li>
        ))}
      </ul>
    </DockCard>
  );
}
