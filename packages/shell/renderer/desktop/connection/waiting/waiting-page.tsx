// Inbox 탭 본문. 떠 있는 panel(`WaitingLayer`)과 같은 목록·카드를 탭 한 쪽 전체로 보인다.
import { useEffect, useState } from "react";

import { runToastAction } from "../toasts/toast-actions.ts";
import { createHistoryCache } from "./history.ts";
import { useInbox } from "./inbox.ts";
import { useSettled } from "./settled.ts";
import { WaitingPanel } from "./waiting-panel.tsx";

export function WaitingPage({
  active,
  onOpenSession,
}: {
  /** 이 탭을 보고 있는지. 탭을 떠나면 방금 결정한 줄을 치운다(panel을 닫을 때와 같다). */
  active: boolean;
  /** 질문 카드의 [Open session]. */
  onOpenSession: (session: string) => void;
}) {
  const inbox = useInbox();
  const settled = useSettled(inbox);
  const [historyCache] = useState(() => createHistoryCache());
  const { clear } = settled;
  useEffect(() => {
    if (!active) clear();
  }, [active, clear]);
  return (
    <WaitingPanel
      page
      inbox={inbox}
      settled={settled}
      historyCache={historyCache}
      onOpenSession={(session, machine) =>
        machine === null
          ? onOpenSession(session)
          : runToastAction({ kind: "session", session, machine })
      }
      onOpenApp={(app, machine) =>
        runToastAction({
          kind: "session",
          session: null,
          app,
          ...(machine === null ? {} : { machine }),
        })
      }
    />
  );
}
