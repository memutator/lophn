// 질문 카드가 쥐는 답의 상태와 그 답을 contract의 답으로 바꾸는 순수 함수.
import type { AskedQuestion, QuestionAnswer } from "../agent-tab-source.ts";

/** Other에 적을 수 있는 글자 수. */
export const OTHER_MAX = 500;

/** 한 질문에서 고른 것. Other를 꺼도 써 둔 글은 지우지 않고 남긴다. */
export interface Pick {
  readonly labels: readonly string[];
  readonly other: boolean;
  readonly text: string;
}

export const NO_PICK: Pick = { labels: [], other: false, text: "" };

/** 선택지 하나(label)나 Other(null)를 누른다. multiSelect가 아니면 하나만 남는다. */
export function togglePick(
  question: AskedQuestion,
  pick: Pick,
  label: string | null,
): Pick {
  if (!question.multiSelect) {
    return label === null
      ? { ...pick, labels: [], other: true }
      : { ...pick, labels: [label], other: false };
  }
  if (label === null) return { ...pick, other: !pick.other };
  return {
    ...pick,
    labels: pick.labels.includes(label)
      ? pick.labels.filter((item) => item !== label)
      : [...pick.labels, label],
  };
}

/** Other를 켠다. multiSelect에서도 이미 켜진 Other를 끄지 않고 써 둔 글을 그대로 살린다. */
export function selectOther(question: AskedQuestion, pick: Pick): Pick {
  if (!question.multiSelect) {
    return { ...pick, labels: [], other: true };
  }
  return pick.other ? pick : { ...pick, other: true };
}

/** Other에 글을 쓰면 Other를 고른 것이다. */
export function typeOther(
  question: AskedQuestion,
  pick: Pick,
  text: string,
): Pick {
  return {
    ...selectOther(question, pick),
    text,
  };
}

/** 고른 label(선택지 순서)과 Other의 글. 아직 답이 아니면 null이다. */
export function answerOf(
  question: AskedQuestion,
  pick: Pick,
): QuestionAnswer | null {
  const text = pick.text.trim();
  const answer = [
    ...question.options
      .map((option) => option.label)
      .filter((label) => pick.labels.includes(label)),
    ...(pick.other && text !== "" ? [text] : []),
  ];
  if (answer.length === 0) return null;
  return { question: question.question, status: "answered", answer };
}

const collapseSpace = (text: string): string =>
  text.replace(/\s+/g, " ").trim();

/** 선택지 설명이 비었거나 label과 같으면 중복해서 보이지 않는다. */
export function optionDescription(option: {
  readonly label: string;
  readonly description: string;
}): string | null {
  const desc = option.description.trim();
  if (desc === "" || collapseSpace(desc) === collapseSpace(option.label)) {
    return null;
  }
  return desc;
}

/** 질문 순서대로 답 전부. 하나라도 비면 null이다. */
export function answersOf(
  questions: readonly AskedQuestion[],
  picks: Readonly<Record<string, Pick>>,
): QuestionAnswer[] | null {
  const answers: QuestionAnswer[] = [];
  for (const question of questions) {
    const answer = answerOf(question, picks[question.id] ?? NO_PICK);
    if (answer === null) return null;
    answers.push(answer);
  }
  return answers;
}

/** 아직 답하지 않은 첫 질문의 위치. 모두 답했으면 -1이다. */
export function firstUnansweredIndex(
  questions: readonly AskedQuestion[],
  picks: Readonly<Record<string, Pick>>,
): number {
  return questions.findIndex(
    (question) => answerOf(question, picks[question.id] ?? NO_PICK) === null,
  );
}

/** 현재 단계 뒤에서 아직 답하지 않은 다음 질문의 위치. 뒤가 모두 답했으면 바로 다음 단계다. */
export function nextUnansweredIndex(
  questions: readonly AskedQuestion[],
  picks: Readonly<Record<string, Pick>>,
  afterIndex: number,
): number {
  if (afterIndex >= questions.length - 1) return -1;
  for (let i = afterIndex + 1; i < questions.length; i++) {
    if (answerOf(questions[i]!, picks[questions[i]!.id] ?? NO_PICK) === null) {
      return i;
    }
  }
  return afterIndex + 1;
}

/** 답이 채워진 질문의 수. */
export function answeredCount(
  questions: readonly AskedQuestion[],
  picks: Readonly<Record<string, Pick>>,
): number {
  let count = 0;
  for (const question of questions) {
    if (answerOf(question, picks[question.id] ?? NO_PICK) !== null) count++;
  }
  return count;
}

/** 질문을 취소할 때 모든 질문을 unanswered로 보낸다. */
export function cancelledAnswersOf(
  questions: readonly AskedQuestion[],
): QuestionAnswer[] {
  return questions.map((question) => ({
    question: question.question,
    status: "unanswered",
    answer: [],
  }));
}
