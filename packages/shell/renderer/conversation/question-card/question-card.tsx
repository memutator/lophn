// composer 자리의 질문 카드(접으면 얇은 띠)와 답한 뒤 대화에 남는 해결 영수증.
// 카드가 펼쳐져 있으면 modal 키 문맥으로 숫자·방향키·Enter·Esc를 받고, Esc나 접기 단추로 접어 composer를 다시 열 수 있다.

import { t } from "@lophn/i18n";
import { Tooltip } from "@lophn/ui/overlay";
import { Button, Icon, IconButton, Kbd } from "@lophn/ui/primitives";
import { iconPixels } from "@lophn/ui/shared";
import {
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { actionIcons, commonIcons } from "../../icons/mod.ts";
import type {
  AnsweredLine,
  AskedQuestion,
  QuestionAnswer,
  QuestionOutcome,
} from "../agent-tab-source.ts";
import {
  answeredCount,
  answerOf,
  answersOf,
  firstUnansweredIndex,
  NO_PICK,
  nextUnansweredIndex,
  OTHER_MAX,
  optionDescription,
  type Pick,
  selectOther,
  togglePick,
  typeOther,
} from "./ask-model.ts";
import styles from "./question-card.module.css";

const MOUNT_ENTER_GUARD_MS = 400;
const AUTO_ADVANCE_MS = 200;
const OTHER_MAX_HEIGHT_PX = 120;

interface QuestionCardProps {
  /** 묻는 agent의 이름. */
  agent: string;
  questions: readonly AskedQuestion[];
  /** 카드가 처음 나올 때 첫 선택지로 초점을 옮긴다. composer에 쓰던 글이 있으면 빼앗지 않는다. */
  focusOnMount: boolean;
  /** true면 얇은 띠로 접어 composer를 드러낸다. 입력한 답은 유지된다. */
  collapsed?: boolean;
  onCollapsedChange?: (collapsed: boolean) => void;
  /** 답 전부를 한 번에 낸다. 접수되었는지 돌려준다. */
  onSubmit: (answers: readonly QuestionAnswer[]) => Promise<boolean>;
  /** 대기 중인 질문을 취소한다(`outcome: "cancelled"`). */
  onCancel?: () => Promise<boolean>;
}

export function QuestionCard({
  agent,
  questions,
  focusOnMount,
  collapsed = false,
  onCollapsedChange,
  onSubmit,
  onCancel,
}: QuestionCardProps): ReactElement {
  const root = useRef<HTMLElement>(null);
  const stripButton = useRef<HTMLButtonElement>(null);
  const choiceRefs = useRef<(HTMLDivElement | null)[]>([]);
  const otherInputRef = useRef<HTMLTextAreaElement>(null);
  const mountedAt = useRef(Date.now());
  const focusedOnMount = useRef(false);
  const prevCollapsed = useRef(collapsed);
  const prevIndex = useRef(0);
  const autoAdvanceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [picks, setPicks] = useState<Record<string, Pick>>({});
  const [index, setIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [alertQuestionId, setAlertQuestionId] = useState<string | null>(null);

  const question = questions[index]!;
  const pick = picks[question.id] ?? NO_PICK;
  const last = index === questions.length - 1;
  const totalAnswered = answeredCount(questions, picks);
  const showAlert = alertQuestionId === question.id;

  const cancelAutoAdvance = () => {
    if (autoAdvanceTimer.current !== null) {
      clearTimeout(autoAdvanceTimer.current);
      autoAdvanceTimer.current = null;
    }
  };

  useEffect(() => cancelAutoAdvance, []);

  const focusStep = (targetQuestion: AskedQuestion, targetPick: Pick) => {
    const selectedLabel = targetPick.labels[0];
    if (selectedLabel !== undefined) {
      const idx = targetQuestion.options.findIndex(
        (option) => option.label === selectedLabel,
      );
      if (idx >= 0) {
        choiceRefs.current[idx]?.focus();
        return;
      }
    }
    if (targetPick.other) {
      otherInputRef.current?.focus();
      return;
    }
    choiceRefs.current[0]?.focus();
  };

  // 처음 나올 때 한 번만 초점을 옮긴다. composer에 쓰던 글이 있으면 건드리지 않는다.
  useEffect(() => {
    if (focusedOnMount.current) return;
    focusedOnMount.current = true;
    if (focusOnMount && !collapsed) {
      choiceRefs.current[0]?.focus();
    }
  }, [focusOnMount, collapsed]);

  // 접기/펼치기 전환 시 초점을 알맞은 곳에 둔다.
  useEffect(() => {
    if (prevCollapsed.current === collapsed) return;
    prevCollapsed.current = collapsed;
    cancelAutoAdvance();
    if (!collapsed) {
      mountedAt.current = Date.now();
      focusStep(question, pick);
    } else {
      stripButton.current?.focus();
    }
  }, [collapsed]);

  // 질문 단계가 바뀌면 새 질문의 선택지로 초점을 이어 간다.
  useEffect(() => {
    if (prevIndex.current === index) return;
    prevIndex.current = index;
    if (!collapsed) {
      focusStep(question, pick);
    }
  }, [index]);

  // Other 입력칸 높이를 내용에 맞게 늘린다.
  useEffect(() => {
    const el = otherInputRef.current;
    if (el === null || collapsed) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, OTHER_MAX_HEIGHT_PX)}px`;
  }, [pick.text, index, collapsed]);

  const applyPick = (next: Pick): Record<string, Pick> => {
    const nextPicks = { ...picks, [question.id]: next };
    setPicks(nextPicks);
    if (alertQuestionId === question.id && answerOf(question, next) !== null) {
      setAlertQuestionId(null);
    }
    return nextPicks;
  };

  const scheduleAutoAdvance = (
    nextPicks: Record<string, Pick>,
    fromIndex: number,
  ) => {
    cancelAutoAdvance();
    if (fromIndex >= questions.length - 1) return;
    const target = nextUnansweredIndex(questions, nextPicks, fromIndex);
    if (target === -1) return;
    autoAdvanceTimer.current = setTimeout(() => {
      autoAdvanceTimer.current = null;
      setIndex(target);
    }, AUTO_ADVANCE_MS);
  };

  const pickOption = (label: string) => {
    const next = togglePick(question, pick, label);
    const nextPicks = applyPick(next);
    if (!question.multiSelect) {
      scheduleAutoAdvance(nextPicks, index);
    } else {
      cancelAutoAdvance();
    }
  };

  const activateOther = (focusInput = true) => {
    cancelAutoAdvance();
    applyPick(selectOther(question, pick));
    if (focusInput) {
      otherInputRef.current?.focus();
    }
  };

  const toggleOtherIndicator = () => {
    cancelAutoAdvance();
    const next = togglePick(question, pick, null);
    applyPick(next);
    if (next.other) {
      otherInputRef.current?.focus();
    }
  };

  const goTo = (nextIndex: number) => {
    cancelAutoAdvance();
    setIndex(nextIndex);
  };

  async function submit(ready: readonly QuestionAnswer[]) {
    cancelAutoAdvance();
    setBusy(true);
    setFailed(false);
    const done = await onSubmit(ready);
    if (done) return;
    setBusy(false);
    setFailed(true);
  }

  async function cancel() {
    if (onCancel === undefined || busy) return;
    cancelAutoAdvance();
    setBusy(true);
    setFailed(false);
    const done = await onCancel();
    if (done) return;
    setBusy(false);
    setFailed(true);
  }

  const confirmOrAdvance = (currentPicks: Record<string, Pick> = picks) => {
    cancelAutoAdvance();
    if (!last) {
      const stepPick = currentPicks[question.id] ?? NO_PICK;
      if (answerOf(question, stepPick) === null) {
        setAlertQuestionId(question.id);
        return;
      }
      setIndex(index + 1);
      return;
    }
    const ready = answersOf(questions, currentPicks);
    if (ready !== null) {
      void submit(ready);
      return;
    }
    const missing = firstUnansweredIndex(questions, currentPicks);
    if (missing !== -1) {
      setAlertQuestionId(questions[missing]!.id);
      if (missing !== index) {
        setIndex(missing);
      } else {
        focusStep(question, currentPicks[question.id] ?? NO_PICK);
      }
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.nativeEvent.isComposing) return;
    const target = event.target as HTMLElement;
    const inOtherInput = target === otherInputRef.current;
    const hasMod = event.ctrlKey || event.metaKey || event.altKey;

    // Esc는 절대 바깥(agent.interrupt)으로 새지 않는다. Other 입력 중이면 카드로, 카드에서는 접기로 간다.
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (busy) return;
      if (inOtherInput) {
        choiceRefs.current[question.options.length]?.focus();
        return;
      }
      cancelAutoAdvance();
      onCollapsedChange?.(true);
      return;
    }

    if (hasMod) return;

    if (
      !event.shiftKey &&
      (event.key === "ArrowUp" || event.key === "ArrowDown")
    ) {
      const total = question.options.length + 1;
      if (inOtherInput) {
        const input = otherInputRef.current!;
        const start = input.selectionStart ?? 0;
        const end = input.selectionEnd ?? 0;
        if (event.key === "ArrowUp") {
          if (start === end && !input.value.slice(0, start).includes("\n")) {
            event.preventDefault();
            event.stopPropagation();
            cancelAutoAdvance();
            choiceRefs.current[question.options.length - 1]?.focus();
          }
          return;
        }
        if (start === end && !input.value.slice(end).includes("\n")) {
          event.preventDefault();
          event.stopPropagation();
          cancelAutoAdvance();
          choiceRefs.current[0]?.focus();
        }
        return;
      }
      const choiceEl = target.closest<HTMLElement>("[data-choice-index]");
      const current = choiceEl ? Number(choiceEl.dataset.choiceIndex) : -1;
      event.preventDefault();
      event.stopPropagation();
      cancelAutoAdvance();
      const next =
        current === -1
          ? event.key === "ArrowDown"
            ? 0
            : total - 1
          : (current + (event.key === "ArrowDown" ? 1 : -1) + total) % total;
      if (next === question.options.length) {
        const input = otherInputRef.current;
        if (input !== null) {
          input.focus();
          const pos = event.key === "ArrowUp" ? input.value.length : 0;
          input.setSelectionRange(pos, pos);
        }
      } else {
        choiceRefs.current[next]?.focus();
      }
      return;
    }

    if (
      !event.shiftKey &&
      !inOtherInput &&
      questions.length > 1 &&
      (event.key === "ArrowLeft" || event.key === "ArrowRight")
    ) {
      if (event.key === "ArrowLeft" && index > 0) {
        event.preventDefault();
        event.stopPropagation();
        goTo(index - 1);
      } else if (event.key === "ArrowRight" && index < questions.length - 1) {
        event.preventDefault();
        event.stopPropagation();
        goTo(index + 1);
      }
      return;
    }

    if (event.key === "Enter" && !event.shiftKey) {
      if (busy) return;
      if (Date.now() - mountedAt.current < MOUNT_ENTER_GUARD_MS) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (target.closest("button")) return;
      if (inOtherInput) {
        event.preventDefault();
        event.stopPropagation();
        if (pick.text.trim() !== "" && !pick.other) {
          const nextPicks = applyPick(selectOther(question, pick));
          confirmOrAdvance(nextPicks);
        } else {
          confirmOrAdvance(picks);
        }
        return;
      }
      const choiceEl = target.closest<HTMLElement>("[data-choice-index]");
      if (choiceEl !== null) {
        event.preventDefault();
        event.stopPropagation();
        const pos = Number(choiceEl.dataset.choiceIndex);
        if (!question.multiSelect) {
          if (pos < question.options.length) {
            const option = question.options[pos]!;
            const nextPicks = applyPick(
              togglePick(question, pick, option.label),
            );
            confirmOrAdvance(nextPicks);
          } else if (pick.text.trim() === "") {
            activateOther(true);
          } else {
            const nextPicks = applyPick(selectOther(question, pick));
            confirmOrAdvance(nextPicks);
          }
        } else if (answerOf(question, pick) !== null) {
          confirmOrAdvance(picks);
        } else if (pos < question.options.length) {
          pickOption(question.options[pos]!.label);
        } else {
          activateOther(true);
        }
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      confirmOrAdvance(picks);
      return;
    }

    if (event.shiftKey || inOtherInput) return;

    if (event.key === " " && !target.closest("button")) {
      const choiceEl = target.closest<HTMLElement>("[data-choice-index]");
      if (choiceEl !== null) {
        event.preventDefault();
        event.stopPropagation();
        const pos = Number(choiceEl.dataset.choiceIndex);
        if (pos < question.options.length) {
          pickOption(question.options[pos]!.label);
        } else if (question.multiSelect) {
          toggleOtherIndicator();
        } else {
          activateOther(true);
        }
      }
      return;
    }

    if (!/^[1-9]$/.test(event.key)) return;
    const number = Number(event.key);
    if (number <= question.options.length) {
      event.preventDefault();
      event.stopPropagation();
      choiceRefs.current[number - 1]?.focus();
      pickOption(question.options[number - 1]!.label);
    } else if (number === question.options.length + 1) {
      event.preventDefault();
      event.stopPropagation();
      activateOther(true);
    }
  };

  if (collapsed) {
    return (
      <div
        className={styles.strip}
        role="region"
        aria-label={t("conversation.label.question-card", { agent })}
      >
        <button
          ref={stripButton}
          type="button"
          className={styles.stripButton}
          onClick={() => onCollapsedChange?.(false)}
        >
          <span className={styles.stripIcon} aria-hidden="true">
            <Icon
              icon={commonIcons.stateYourTurn}
              pixels={iconPixels("small")}
            />
          </span>
          <span className={styles.stripTitle}>
            {t("conversation.title.question-asking", { agent })}
          </span>
          {questions.length > 1 ? (
            <span className={styles.stripProgress}>
              {t("conversation.label.question-strip-progress", {
                answered: totalAnswered,
                total: questions.length,
              })}
            </span>
          ) : null}
          <span className={styles.stripPreview}>{question.question}</span>
          <span className={styles.stripAction}>
            {t("conversation.button.question-expand")}
            <Icon icon={commonIcons.expand} pixels={iconPixels("small")} />
          </span>
        </button>
        {onCancel !== undefined ? (
          <Tooltip content={t("conversation.button.question-cancel")}>
            <IconButton
              size="sm"
              variant="ghost"
              icon={actionIcons.deny}
              label={t("conversation.button.question-cancel")}
              disabled={busy}
              onClick={() => void cancel()}
            />
          </Tooltip>
        ) : null}
      </div>
    );
  }

  return (
    <section
      ref={root}
      className={styles.card}
      data-key-context="modal"
      aria-label={t("conversation.label.question-card", { agent })}
      onKeyDown={onKeyDown}
    >
      <header className={styles.head}>
        <span className={styles.title}>
          {t("conversation.title.question-asking", { agent })}
        </span>
        {questions.length > 1 ? (
          <span className={styles.nav}>
            <Button
              size="sm"
              variant="ghost"
              aria-label={t("conversation.label.question-previous")}
              disabled={index === 0}
              onClick={() => goTo(index - 1)}
            >
              ‹
            </Button>
            <span className={styles.count}>
              {t("conversation.label.request-position", {
                current: index + 1,
                total: questions.length,
              })}
            </span>
            <Button
              size="sm"
              variant="ghost"
              aria-label={t("conversation.label.question-following")}
              disabled={last}
              onClick={() => goTo(index + 1)}
            >
              ›
            </Button>
          </span>
        ) : null}
        <span className={styles.headActions}>
          {onCollapsedChange !== undefined ? (
            <Tooltip content={t("conversation.button.question-collapse")}>
              <IconButton
                size="sm"
                variant="ghost"
                icon={commonIcons.collapse}
                label={t("conversation.button.question-collapse")}
                disabled={busy}
                onClick={() => {
                  cancelAutoAdvance();
                  onCollapsedChange(true);
                }}
              />
            </Tooltip>
          ) : null}
          {onCancel !== undefined ? (
            <Tooltip content={t("conversation.button.question-cancel")}>
              <IconButton
                size="sm"
                variant="ghost"
                icon={actionIcons.deny}
                label={t("conversation.button.question-cancel")}
                disabled={busy}
                onClick={() => void cancel()}
              />
            </Tooltip>
          ) : null}
        </span>
      </header>

      {questions.length > 1 ? (
        <nav
          className={styles.progress}
          aria-label={t("conversation.label.question-progress")}
        >
          {questions.map((step, stepIndex) => {
            const answered = answerOf(step, picks[step.id] ?? NO_PICK) !== null;
            const current = stepIndex === index;
            const alert = alertQuestionId === step.id;
            const state = current
              ? "current"
              : answered
                ? "answered"
                : "unanswered";
            return (
              <Tooltip
                key={step.id}
                content={`${stepIndex + 1}. ${step.header} — ${step.question}`}
              >
                <button
                  type="button"
                  className={styles.segment}
                  data-state={state}
                  data-answered={answered ? "" : undefined}
                  data-alert={alert ? "" : undefined}
                  aria-current={current ? "step" : undefined}
                  aria-label={t(
                    answered
                      ? "conversation.label.question-step-answered"
                      : "conversation.label.question-step-unanswered",
                    { header: step.header },
                  )}
                  onClick={() => goTo(stepIndex)}
                >
                  <span className={styles.segmentBar} aria-hidden="true" />
                  <span className={styles.segmentMeta}>
                    <span className={styles.segmentMark} aria-hidden="true">
                      {answered ? "✓" : String(stepIndex + 1)}
                    </span>
                    <span className={styles.segmentLabel}>{step.header}</span>
                  </span>
                </button>
              </Tooltip>
            );
          })}
        </nav>
      ) : null}

      <div className={styles.body}>
        <div
          key={question.id}
          className={styles.ask}
          role={question.multiSelect ? "group" : "radiogroup"}
          aria-label={question.question}
        >
          <p className={styles.askHead}>
            <span
              className={styles.tag}
              data-alert={showAlert ? "" : undefined}
            >
              {question.header}
            </span>
            {question.multiSelect ? (
              <span className={styles.multi}>
                {t("conversation.label.question-pick-any")}
              </span>
            ) : null}
          </p>
          <p className={styles.text}>{question.question}</p>
          {question.options.map((option, position) => {
            const description = optionDescription(option);
            return (
              <Choice
                key={option.label}
                choiceRef={(el) => {
                  choiceRefs.current[position] = el;
                }}
                choiceIndex={position}
                multi={question.multiSelect}
                checked={pick.labels.includes(option.label)}
                number={position + 1}
                onClick={() => pickOption(option.label)}
              >
                <span className={styles.choiceLabel}>{option.label}</span>
                {description === null ? null : (
                  <span className={styles.choiceDesc}>{description}</span>
                )}
              </Choice>
            );
          })}
          <Choice
            choiceRef={(el) => {
              choiceRefs.current[question.options.length] = el;
            }}
            choiceIndex={question.options.length}
            multi={question.multiSelect}
            checked={pick.other}
            number={question.options.length + 1}
            onIndicatorClick={
              question.multiSelect ? toggleOtherIndicator : undefined
            }
            onClick={() => activateOther(true)}
          >
            <span className={styles.choiceLabel}>
              {t("common.label.other")}
            </span>
            <textarea
              ref={otherInputRef}
              rows={1}
              className={styles.otherInput}
              aria-label={t("conversation.label.question-own-answer", {
                prompt: question.question,
              })}
              placeholder={t(
                "conversation.label.question-own-answer-placeholder",
              )}
              maxLength={OTHER_MAX}
              value={pick.text}
              onClick={(event) => {
                event.stopPropagation();
                activateOther(false);
              }}
              onChange={(event) => {
                cancelAutoAdvance();
                applyPick(typeOther(question, pick, event.currentTarget.value));
              }}
            />
          </Choice>
        </div>
      </div>

      <footer className={styles.foot}>
        <p
          className={
            failed || showAlert ? `${styles.note} ${styles.error}` : styles.note
          }
          role={failed || showAlert ? "alert" : undefined}
        >
          {failed
            ? t("conversation.notice.answer-failed")
            : showAlert
              ? t("conversation.notice.question-answer-required")
              : t("conversation.notice.question-waiting")}
        </p>
        {last ? (
          <Button
            size="sm"
            variant="primary"
            icon={actionIcons.send}
            disabled={busy}
            onClick={() => confirmOrAdvance(picks)}
          >
            {t("conversation.button.question-submit")}
          </Button>
        ) : (
          <Button
            size="sm"
            variant="primary"
            trailingIcon={commonIcons.expand}
            disabled={busy}
            onClick={() => goTo(index + 1)}
          >
            {t("conversation.button.question-next")}
          </Button>
        )}
      </footer>
    </section>
  );
}

function Choice({
  choiceRef,
  choiceIndex,
  multi,
  checked,
  number,
  onClick,
  onIndicatorClick,
  children,
}: {
  choiceRef: (el: HTMLDivElement | null) => void;
  choiceIndex: number;
  multi: boolean;
  checked: boolean;
  number: number;
  onClick: () => void;
  onIndicatorClick?: () => void;
  children: ReactNode;
}) {
  return (
    <div
      ref={choiceRef}
      className={styles.choice}
      data-choice-index={choiceIndex}
      role={multi ? "checkbox" : "radio"}
      aria-checked={checked}
      tabIndex={0}
      onClick={onClick}
    >
      <span
        className={multi ? styles.checkBox : styles.radioDot}
        data-on={checked ? "" : undefined}
        aria-hidden="true"
        onClick={
          onIndicatorClick === undefined
            ? undefined
            : (event) => {
                event.stopPropagation();
                onIndicatorClick();
              }
        }
      >
        {checked && multi ? "✓" : null}
      </span>
      <span className={styles.choiceText}>{children}</span>
      {number <= 9 ? <Kbd keys={[String(number)]} /> : null}
    </div>
  );
}

interface QuestionSummaryProps {
  outcome: QuestionOutcome;
  /** 질문 순서대로 header와 답. */
  lines: readonly AnsweredLine[];
  /** `parent_reply`일 때 부모의 답 글. */
  reply?: string;
}

/**
 * 풀린 묶음이 대화에 남는 인라인 해결 영수증. 접지 않고 질문과 고른 답을 바로 보인다.
 */
export function QuestionSummary({
  outcome,
  lines,
  reply,
}: QuestionSummaryProps): ReactElement {
  const submitted = outcome === "submitted";
  return (
    <div className={styles.summary}>
      <div className={styles.summaryHead}>
        {submitted ? (
          <>
            <span className={styles.ok}>✓</span>{" "}
            {t("conversation.label.questions-answered", {
              count: lines.length,
            })}
          </>
        ) : outcome === "cancelled" ? (
          t("conversation.label.question-cancelled")
        ) : outcome === "parent_reply" ? (
          <>
            <span className={styles.ok}>✓</span>{" "}
            {t("conversation.label.question-answered-by-parent")}
          </>
        ) : (
          t("conversation.label.questions-ended-by-message")
        )}
      </div>
      {outcome === "human_message" ? (
        <p className={styles.summaryPlain}>
          {t("conversation.notice.questions-ended-by-message")}
        </p>
      ) : null}
      {outcome === "parent_reply" && reply !== undefined ? (
        <p className={styles.summaryReply}>{reply}</p>
      ) : null}
      {outcome !== "parent_reply" && lines.length > 0 ? (
        <dl className={styles.summaryList}>
          {lines.map((line, i) => (
            <div key={`${line.header}-${i}`} className={styles.summaryRow}>
              <dt className={styles.summaryKey}>{line.header}</dt>
              <dd className={styles.summaryValue}>
                {line.answer !== null ? (
                  line.answer
                ) : (
                  <span className={styles.summaryNone}>
                    {submitted
                      ? t("conversation.label.question-answered-elsewhere")
                      : t("conversation.label.question-no-answer")}
                  </span>
                )}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
    </div>
  );
}
