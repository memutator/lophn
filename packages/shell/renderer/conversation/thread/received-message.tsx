// 받은 메시지 한 개. 왼쪽에 놓이고(내 메시지는 오른쪽 bubble) 위에 보낸 쪽 chip이 붙는다. chip을 누르면 그 아래로
// panel이 열린다. `replyTo`는 어느 부탁에 대한 답인지 한 줄로 잇는 글이다.

import { t } from "@lophn/i18n";
import {
  type ReactElement,
  type ReactNode,
  useCallback,
  useEffect,
  useState,
} from "react";
import { workspaceSessionRead } from "../../../../protocol/lophn-agent/agent-sessions.ts";
import { followRead, readsOf } from "../../desktop/connection/core-read.ts";
import {
  useMachineEventClient,
  useScopeMachine,
} from "../../desktop/machines/scope.tsx";

import type {
  AgentTabSource,
  EvidenceRef,
  Sender,
} from "../agent-tab-source.ts";
import type {
  SenderProfile,
  SenderProfileReader,
} from "../sender-profile-source.ts";
import { SenderChip, SenderPanel } from "./sender-chip.tsx";
import styles from "./thread.module.css";

interface ReceivedMessageProps {
  /** 받은 메시지 id. */
  message: string;
  sender: Sender;
  senderSession: string | undefined;
  readSenderProfile: SenderProfileReader | undefined;
  /** 다른 컴퓨터가 이 session을 팀원으로 연 메시지다(chip 머리가 팀원이라고 말한다). */
  member?: boolean;
  /** 화면에 보일 시각 글. */
  time: string;
  /** 이 메시지가 답하는 부탁의 맡긴 글. 호출한 쪽이 `replyTo`의 call에서 찾아 준다. */
  replyTo?: string | undefined;
  source: Pick<AgentTabSource, "envelope">;
  onOpenRef?: ((ref: EvidenceRef) => void) | undefined;
  onOpenSession?: ((session: string) => void) | undefined;
  defaultOpen?: boolean;
  children: ReactNode;
}

export function ReceivedMessage({
  message,
  sender,
  senderSession,
  readSenderProfile,
  member = false,
  time,
  replyTo,
  source,
  onOpenRef,
  onOpenSession,
  defaultOpen = false,
  children,
}: ReceivedMessageProps): ReactElement {
  const [open, setOpen] = useState(defaultOpen);
  const client = useMachineEventClient(useScopeMachine());
  const [loaded, setLoaded] = useState<{
    sender: string;
    reader: SenderProfileReader;
    client: typeof client;
    profile: SenderProfile | null;
  } | null>(null);
  const profile =
    loaded !== null &&
    loaded.sender === senderSession &&
    loaded.reader === readSenderProfile &&
    loaded.client === client
      ? loaded.profile
      : null;
  useEffect(() => {
    if (senderSession === undefined || readSenderProfile === undefined) return;
    const publish = (profile: SenderProfile | null) => {
      setLoaded({
        sender: senderSession,
        reader: readSenderProfile,
        client,
        profile,
      });
    };
    if (client !== null) {
      const read = followRead(
        client,
        async () => ({
          ok: true,
          value: { profile: await readSenderProfile(senderSession) },
        }),
        readsOf(workspaceSessionRead, { session: senderSession }),
        (loaded) => {
          if (loaded.state === "ready") publish(loaded.value.profile);
        },
        () => new Date(),
      );
      return read.stop;
    }
    let live = true;
    void readSenderProfile(senderSession).then((value) => {
      if (live) publish(value);
    });
    return () => {
      live = false;
    };
  }, [client, senderSession, readSenderProfile]);
  // 근거도 보낸 session도 없는 봉투: 펼칠 것이 없다.
  const [empty, setEmpty] = useState(false);
  const closeEmpty = useCallback(() => {
    setEmpty(true);
    setOpen(false);
  }, []);
  return (
    <div
      className={styles.received}
      data-message={message}
      data-actor="received"
    >
      <div className={styles.receivedHead}>
        <SenderChip
          sender={sender}
          profile={profile}
          member={member}
          open={open}
          onToggle={
            source.envelope === undefined || empty
              ? undefined
              : () => setOpen(!open)
          }
        />
        <span className={styles.time}>{time}</span>
      </div>
      {open ? (
        <SenderPanel
          message={message}
          source={source}
          onOpenRef={onOpenRef}
          onOpenSession={onOpenSession}
          onEmpty={closeEmpty}
        />
      ) : null}
      {replyTo === undefined ? null : (
        <p className={styles.replyTo} data-reply-to="">
          {t("conversation.label.reply-to", { task: replyTo })}
        </p>
      )}
      <div className={styles.receivedBody}>{children}</div>
    </div>
  );
}
