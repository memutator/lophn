import assert from "node:assert/strict";
import { test } from "node:test";

import type { AcpCommand } from "../../../protocol/acp/mod.ts";
import type { AskedQuestion } from "./agent-tab-source.ts";
import { runningSendDelivery, slashEntriesOf } from "./agent-view-model.ts";
import {
  answeredCount,
  answerOf,
  cancelledAnswersOf,
  firstUnansweredIndex,
  NO_PICK,
  nextUnansweredIndex,
  optionDescription,
  selectOther,
  togglePick,
  typeOther,
} from "./question-card/ask-model.ts";

function command(
  name: string,
  description: string,
  over: Partial<AcpCommand> = {},
): AcpCommand {
  return {
    name,
    aliases: [],
    description,
    argument_hint: null,
    source: "harness",
    opens: null,
    ...over,
  };
}

// `/status`에서 설명에 "status"가 든 MCP가 돌고, `/context`가 네 번째로 나온 일이 있었다.
test("`/` 메뉴는 이름이 맞은 명령을 설명만 맞은 명령 위에 둔다", () => {
  const commands = [
    command("compact", "Free up context by summarizing", { source: "app" }),
    command("linear:context", "Pull context from Linear", { source: "mcp" }),
    command("contract", "Review a contract", { source: "skill" }),
    command("context", "Show the context window", {
      source: "app",
      opens: "context",
    }),
    command("config", "Open the settings", { aliases: ["settings"] }),
  ];
  const names = (query: string) =>
    slashEntriesOf(commands, query, true).map((entry) => entry.name);

  // 이름 정확 → 이름 앞부분(짧은 것이 위) → 이름 조각 → 설명 단어
  assert.deepStrictEqual(names("context"), [
    "context",
    "linear:context",
    "compact",
  ]);
  assert.deepStrictEqual(names("con"), [
    "config",
    "context",
    "contract",
    "linear:context",
    "compact",
  ]);
  // 별칭으로 맞은 명령은 어느 별칭인지 알린다.
  assert.equal(
    slashEntriesOf(commands, "settings", true)[0]?.alias,
    "settings",
  );
});

test("optionDescription hides blank or duplicate descriptions and keeps distinct ones", () => {
  const longLabel =
    "(Recommended) 대화 승인 카드로 한 번 확인 후 바로 시작 — 요약(단계·참가자·변경점)을 보고 승인 한 번으로 즉시 실행·전용 desk 열림.";
  assert.equal(
    optionDescription({ label: longLabel, description: longLabel }),
    null,
  );
  assert.equal(
    optionDescription({
      label: "First line\nSecond line",
      description: "First line Second line",
    }),
    null,
  );
  assert.equal(optionDescription({ label: "Tabs", description: "   " }), null);
  assert.equal(
    optionDescription({
      label: "Tabs",
      description: "Use tab characters for indentation",
    }),
    "Use tab characters for indentation",
  );
});

const singleQ: AskedQuestion = {
  id: "q1",
  header: "Format",
  question: "Tabs or spaces?",
  multiSelect: false,
  options: [
    { label: "Tabs", description: "Tab indentation" },
    { label: "Spaces", description: "Space indentation" },
  ],
};

const multiQ: AskedQuestion = {
  id: "q2",
  header: "Sections",
  question: "Which sections?",
  multiSelect: true,
  options: [
    { label: "Summary", description: "Top summary" },
    { label: "Details", description: "Deep dive" },
  ],
};

test("ask-model preserves custom Other text across option switches and multiSelect clicks", () => {
  // Single-select: typing Other, switching to a predefined option, and returning to Other keeps the typed text.
  let pick = typeOther(singleQ, NO_PICK, "4 spaces");
  assert.deepEqual(answerOf(singleQ, pick)?.answer, ["4 spaces"]);

  pick = togglePick(singleQ, pick, "Tabs");
  assert.equal(pick.other, false);
  assert.equal(pick.text, "4 spaces");
  assert.deepEqual(answerOf(singleQ, pick)?.answer, ["Tabs"]);

  pick = selectOther(singleQ, pick);
  assert.equal(pick.other, true);
  assert.deepEqual(pick.labels, []);
  assert.equal(pick.text, "4 spaces");
  assert.deepEqual(answerOf(singleQ, pick)?.answer, ["4 spaces"]);

  // Multi-select: selectOther never toggles Other off and combines checked options with custom text.
  let multi = togglePick(multiQ, NO_PICK, "Summary");
  multi = selectOther(multiQ, multi);
  assert.equal(multi.other, true);
  // Empty Other doesn't invalidate an already-checked option in multiSelect.
  assert.deepEqual(answerOf(multiQ, multi)?.answer, ["Summary"]);

  multi = typeOther(multiQ, multi, "Appendix");
  multi = selectOther(multiQ, multi);
  assert.equal(multi.other, true);
  assert.deepEqual(answerOf(multiQ, multi)?.answer, ["Summary", "Appendix"]);
});

test("ask-model navigation helpers find unanswered steps and build cancelled payload", () => {
  const questions = [singleQ, multiQ];
  assert.equal(firstUnansweredIndex(questions, {}), 0);
  assert.equal(nextUnansweredIndex(questions, {}, 0), 1);
  assert.equal(nextUnansweredIndex(questions, {}, 1), -1);
  assert.equal(answeredCount(questions, {}), 0);

  const onlySecond = { q2: togglePick(multiQ, NO_PICK, "Summary") };
  assert.equal(firstUnansweredIndex(questions, onlySecond), 0);
  assert.equal(answeredCount(questions, onlySecond), 1);

  const both = {
    q1: togglePick(singleQ, NO_PICK, "Tabs"),
    q2: togglePick(multiQ, NO_PICK, "Summary"),
  };
  assert.equal(firstUnansweredIndex(questions, both), -1);
  assert.equal(answeredCount(questions, both), 2);

  assert.deepEqual(cancelledAnswersOf(questions), [
    { question: "Tabs or spaces?", status: "unanswered", answer: [] },
    { question: "Which sections?", status: "unanswered", answer: [] },
  ]);
});

test("runningSendDelivery는 설정과 반대 동작(Mod+Enter)을 고르고 steer 불가 session은 next_turn으로 내린다", () => {
  assert.equal(runningSendDelivery("queue", true, false), "next_turn");
  assert.equal(runningSendDelivery("queue", true, true), "steer");
  assert.equal(runningSendDelivery("steer", true, false), "steer");
  assert.equal(runningSendDelivery("steer", true, true), "next_turn");
  assert.equal(runningSendDelivery("steer", false, false), "next_turn");
  assert.equal(runningSendDelivery("queue", false, true), "next_turn");
});
