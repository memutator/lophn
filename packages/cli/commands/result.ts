// `lophn result`: 받은 result call의 결과에 산출물 경로(refs), 구조화 값(data), workflow step이면 다음 step(next)을 적는다. 결과의 글은 turn이 끝날 때
// 마지막 응답이 call의 결과로 저절로 돌아가므로 이 명령은 글을 받지 않는다. 같은 turn에서 다시 부르면 준 칸만 덮는다.
// route의 actor가 agent뿐이라 binary(사람)에서는 forbidden이다.
import { z } from "zod";
import { ok } from "../../base/mod.ts";
import { idSchema } from "../../protocol/base/ids.ts";
import {
  a2aResult,
  type CallResultNextOutcome,
  callResultDataSchema,
  callResultRefsSchema,
  callResultSessionSchema,
} from "../../protocol/lophn-agent/call-result.ts";
import { WORKSPACE_KINDS } from "../../protocol/lophn-agent/workspaces.ts";
import { defineCommand } from "./types.ts";

function outcomeText(item: CallResultNextOutcome): string {
  const waits =
    item.waiting_for.length > 0
      ? item.waiting_for.map((w) => `${w.task} (${w.state})`).join(", ")
      : "nothing";
  switch (item.outcome) {
    case "started":
      return `${item.task} starts when your turn ends`;
    case "waiting":
      return `${item.task} waits for ${waits}`;
    case "attached":
      return `joins ${item.task}, which waits for ${waits}`;
    case "cancelled":
      return `${item.task} is cancelled`;
  }
}

const result = defineCommand({
  name: "result",
  summary:
    "Attach files, data or the next steps to the result of the task you were given",
  description:
    'Your final message of the turn is the result of the call you are working on (the input with reply="result"). This command adds to that result what text cannot carry: --refs lists output file paths (repeat the flag), --data attaches structured JSON, and --next names what runs after a workflow task (a step name, comma-separated steps that run in parallel, or end; --session same lets the next task reuse your session of this branch). Without --next the task is not finished: unless its step is the last one (it lists only end), it stops as stalled and the person sees it, so end a middle step with --next <step> or --next end. ' +
    "--next is only for a call that came from a workflow (it has instance and task attributes): lophn checks it now and answers what would start or wait, or invalid_input for a step that does not exist (nothing is recorded then). Nothing starts until your turn ends. " +
    "Run it before you end the turn; running it again in the same turn overwrites the fields you give. If you are working on more than one call that takes a result, pass --call <id>.",
  input: z.strictObject({
    call: idSchema("cal").optional(),
    refs: callResultRefsSchema.optional(),
    data: callResultDataSchema.optional(),
    next: z
      .string()
      .min(1)
      .optional()
      .describe("next step, comma-separated steps to run in parallel, or end"),
    session: callResultSessionSchema
      .optional()
      .describe(
        "with --next: same reuses this branch's session of the same agent, new (default) opens one",
      ),
  }),
  effect: "read",
  routes: [a2aResult],
  workspaces: WORKSPACE_KINDS,
  run: async (input, ctx) => {
    const next = input.next
      ?.split(",")
      .map((step) => step.trim())
      .filter((step) => step.length > 0);
    const sent = await ctx.core.command(
      a2aResult,
      {
        ...(input.call === undefined ? {} : { call: input.call }),
        ...(input.refs === undefined ? {} : { refs: input.refs }),
        ...(input.data === undefined ? {} : { data: input.data }),
        ...(next === undefined || next.length === 0 ? {} : { next }),
        ...(input.session === undefined ? {} : { session: input.session }),
      },
      { key: ctx.key },
    );
    if (!sent.ok) return sent;
    const lines = (sent.value.next ?? []).map(outcomeText);
    return ok({
      summary: ["result noted", ...lines].join("; "),
      content: sent.value,
      text: [`call: ${sent.value.call}`, ...lines].join("\n"),
    });
  },
});

export const RESULT_COMMANDS = [result];
