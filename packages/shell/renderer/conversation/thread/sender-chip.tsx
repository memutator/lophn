// 받은 메시지의 보낸 쪽 chip과, chip을 누르면 열리는 panel. 사람이 직접 쓰지 않은 입력(다른 agent의 부탁,
// lophn이 보낸 알림, 배달 알림)이 chip을 단다. panel은 답장 대상·근거 링크·보낸 session을 읽어 보인다. 맡긴 글은 늘 보이는
// 본문이라 panel에 다시 두지 않는다. 다른 컴퓨터가 보낸 것은 chip이 "<name> on <computer>"로 서고 panel이 그 컴퓨터와 session을 보인다.

import { type MessageKey, t } from "@lophn/i18n";
import { Tooltip } from "@lophn/ui/overlay";
import { Icon } from "@lophn/ui/primitives";
import { iconPixels } from "@lophn/ui/shared";
import { type ReactElement, type ReactNode, useEffect, useState } from "react";
import { runToastAction } from "../../desktop/connection/toasts/toast-actions.ts";
import { useScopeMachine } from "../../desktop/machines/scope.tsx";
import { commonIcons } from "../../icons/mod.ts";
import { Avatar } from "../../parts/avatar/avatar.tsx";
import {
  PluginSessionScope,
  pluginSessionScopeOf,
} from "../../plugins/session-metadata.ts";
import { AgentProfileSlot } from "../agent-profile-slot.tsx";
import type {
  AgentTabSource,
  Envelope,
  EvidenceRef,
  Sender,
} from "../agent-tab-source.ts";
import type { SenderProfile } from "../sender-profile-source.ts";
import styles from "./thread.module.css";

const EVIDENCE_LABEL: Record<EvidenceRef["kind"], MessageKey> = {
  file: "conversation.label.evidence-file",
  session: "conversation.label.evidence-session",
  annotation: "conversation.label.evidence-annotation",
};

/** chip에 보이는 보낸 쪽 이름. event만으로 이름을 모르면 종류만 말한다. */
function senderLabel(sender: Sender): string {
  switch (sender.kind) {
    case "agent":
      return sender.name ?? t("conversation.label.sender-agent-other");
    case "program":
      return sender.label ?? t("conversation.label.sender-program-unknown");
    case "app":
      return sender.name;
  }
}

interface SenderChipProps {
  sender: Sender;
  profile: SenderProfile | null;
  /** 다른 컴퓨터가 팀원으로 연 session의 첫 메시지(그 팀원을 연 call)다. chip 머리가 팀원이라고 말한다. */
  member?: boolean;
  open: boolean;
  /** 없으면 열 panel이 없어(읽을 상세가 없는 source) 이름만 보인다. */
  onToggle?: (() => void) | undefined;
}

/** "From …" chip. 누르면 panel이 열린다. */
export function SenderChip({
  sender,
  profile,
  member = false,
  open,
  onToggle,
}: SenderChipProps): ReactElement {
  const machine = useScopeMachine();
  const label = profile?.agent.name ?? senderLabel(sender);
  const from = t(
    member
      ? "conversation.label.sender-member-from"
      : "conversation.label.sender-from",
  );
  if (profile !== null) {
    const { title } = profile;
    const session = { ...profile.session, machine };
    return (
      <div className={styles.senderChip} data-sender-chip={sender.kind}>
        <span className={styles.senderFrom}>{from}</span>
        <PluginSessionScope.Provider
          value={pluginSessionScopeOf(session, title)}
        >
          <AgentProfileSlot
            agent={profile.agent}
            session={session}
            className={styles.senderProfile}
            fallback={
              <>
                <Avatar look={profile.agent.avatar} size="sm" />
                <span className={styles.senderName}>{label}</span>
                {title === null ? null : (
                  <Tooltip content={title}>
                    <span className={styles.senderTitle}>{title}</span>
                  </Tooltip>
                )}
              </>
            }
          />
        </PluginSessionScope.Provider>
        {onToggle === undefined ? null : (
          <button
            type="button"
            className={styles.senderToggle}
            aria-expanded={open}
            aria-label={t("conversation.title.sender-details")}
            onClick={onToggle}
          >
            <Icon
              icon={open ? commonIcons.collapse : commonIcons.expand}
              pixels={iconPixels("small")}
            />
          </button>
        )}
      </div>
    );
  }
  if (onToggle === undefined) {
    return (
      <span
        className={styles.senderChip}
        aria-label={t("conversation.label.sender-sent-by", { sender: label })}
        data-sender-chip={sender.kind}
        data-sender-member={member || undefined}
      >
        <span className={styles.senderFrom}>{from}</span>
        <span className={styles.senderName}>{label}</span>
      </span>
    );
  }
  return (
    <button
      type="button"
      className={styles.senderChip}
      aria-expanded={open}
      aria-label={t("conversation.label.sender-sent-by", { sender: label })}
      data-sender-chip={sender.kind}
      data-sender-member={member || undefined}
      onClick={onToggle}
    >
      <span className={styles.senderFrom}>{from}</span>
      <span className={styles.senderName}>{label}</span>
      <Icon
        icon={open ? commonIcons.collapse : commonIcons.expand}
        pixels={iconPixels("small")}
      />
    </button>
  );
}

type Loaded =
  | { readonly state: "idle" }
  | { readonly state: "loading" }
  | { readonly state: "failed" }
  | { readonly state: "ready"; readonly envelope: Envelope };

interface SenderPanelProps {
  /** 받은 메시지 id. panel이 열릴 때 봉투를 읽는다. */
  message: string;
  /** 이 메시지가 답하는 부탁의 맡긴 글. */
  replyTo?: string | undefined;
  source: Pick<AgentTabSource, "envelope">;
  /** 파일·session·annotation 근거 링크를 연다. 없으면 링크가 아니라 글이다. */
  onOpenRef?: ((ref: EvidenceRef) => void) | undefined;
  /** 보낸 session의 탭을 연다. 없으면 링크가 아니라 글이다. */
  onOpenSession?: ((session: string) => void) | undefined;
  /** 읽어 보니 답장 대상도 근거도 보낸 session도 없다. 보일 것이 없어 chip이 더는 펼쳐지지 않는다. */
  onEmpty: () => void;
}

/** chip 아래로 펼쳐지는 panel: 답장 대상, 근거 링크, 보낸 session 링크. */
export function SenderPanel({
  message,
  replyTo,
  source,
  onOpenRef,
  onOpenSession,
  onEmpty,
}: SenderPanelProps): ReactElement | null {
  const [loaded, setLoaded] = useState<Loaded>(() =>
    source.envelope === undefined ? { state: "idle" } : { state: "loading" },
  );
  useEffect(() => {
    if (source.envelope === undefined) {
      setLoaded({ state: "idle" });
      return;
    }
    let live = true;
    setLoaded({ state: "loading" });
    void source.envelope(message).then((result) => {
      if (!live) return;
      setLoaded(
        result.ok
          ? { state: "ready", envelope: result.value }
          : { state: "failed" },
      );
    });
    return () => {
      live = false;
    };
  }, [source, message]);
  const envelope = loaded.state === "ready" ? loaded.envelope : null;
  const empty =
    replyTo === undefined &&
    (loaded.state === "idle" ||
      (envelope !== null &&
        envelope.sender.kind !== "remote" &&
        envelope.refs.length === 0 &&
        envelope.session === null));
  useEffect(() => {
    if (empty) onEmpty();
  }, [empty, onEmpty]);

  if (empty) return null;
  const replyBlock =
    replyTo === undefined ? null : (
      <p className={styles.replyTo} data-reply-to="">
        {t("conversation.label.reply-to", { task: replyTo })}
      </p>
    );
  if (loaded.state === "loading" || loaded.state === "failed") {
    return (
      <section
        className={styles.senderPanel}
        aria-label={t("conversation.title.sender-details")}
        data-sender-panel={loaded.state}
      >
        {replyBlock}
        <p className={styles.panelNote}>
          {t(
            loaded.state === "loading"
              ? "conversation.notice.sender-loading"
              : "conversation.notice.sender-unreadable",
          )}
        </p>
      </section>
    );
  }
  const remote =
    envelope !== null && envelope.sender.kind === "remote"
      ? envelope.sender
      : null;
  return (
    <section
      className={styles.senderPanel}
      aria-label={t("conversation.title.sender-details")}
      data-sender-panel="ready"
    >
      {replyBlock}
      {remote === null ? null : (
        <div className={styles.senderBlock} data-sender-remote="">
          <p className={styles.senderHead}>
            {t("conversation.label.sender-computer")}
          </p>
          <p className={styles.sessionLink}>{remote.computer}</p>
          {remote.session === null ? null : (
            <>
              <p className={styles.senderHead}>
                {t("conversation.label.sender-remote-session")}
              </p>
              <p className={styles.sessionLink}>
                <Icon
                  icon={commonIcons.openLink}
                  pixels={iconPixels("small")}
                />
                <TextLink
                  onClick={() =>
                    runToastAction({
                      kind: "session",
                      session: remote.session!,
                      machine: remote.machine,
                    })
                  }
                >
                  {remote.session}
                </TextLink>
              </p>
            </>
          )}
        </div>
      )}
      {envelope === null || envelope.refs.length === 0 ? null : (
        <div className={styles.senderBlock}>
          <p className={styles.senderHead}>
            {t("conversation.label.sender-based-on")}
          </p>
          <ul className={styles.refList}>
            {envelope.refs.map((ref) => (
              <li key={`${ref.kind}:${ref.target}`} className={styles.refRow}>
                <span className={styles.refKind}>
                  {t(EVIDENCE_LABEL[ref.kind])}
                </span>
                <TextLink
                  onClick={
                    ref.kind === "session"
                      ? onOpenSession === undefined
                        ? undefined
                        : () => onOpenSession(ref.target)
                      : onOpenRef === undefined
                        ? undefined
                        : () => onOpenRef(ref)
                  }
                >
                  {ref.text}
                </TextLink>
              </li>
            ))}
          </ul>
        </div>
      )}
      {envelope === null || envelope.session === null ? null : (
        <div className={styles.senderBlock}>
          <p className={styles.senderHead}>
            {t("conversation.label.sender-sent-from")}
          </p>
          <p className={styles.sessionLink}>
            <Icon icon={commonIcons.openLink} pixels={iconPixels("small")} />
            <TextLink
              onClick={
                onOpenSession === undefined
                  ? undefined
                  : () => onOpenSession(envelope.session!.id)
              }
            >
              {envelope.session.title}
            </TextLink>
          </p>
        </div>
      )}
    </section>
  );
}

/** 누르면 탭을 여는 글. 열 길이 없으면 그냥 글이다. */
function TextLink({
  onClick,
  children,
}: {
  onClick: (() => void) | undefined;
  children: ReactNode;
}): ReactElement {
  return onClick === undefined ? (
    <span className={styles.plainRef}>{children}</span>
  ) : (
    <button type="button" className={styles.link} onClick={onClick}>
      {children}
    </button>
  );
}
