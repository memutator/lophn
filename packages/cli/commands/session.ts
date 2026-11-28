// `lophn session list`: 닿는 session(부모, 자식, 형제)을 읽는다. 다른 컴퓨터에 spawn --on으로 연 자식도 이 목록에 그 컴퓨터와 배달 상태와 함께 선다.
// route의 actor가 agent뿐이라 binary(사람)에서는 forbidden이다.
import { z } from "zod";
import { ok } from "../../base/mod.ts";
import { a2aSessionList } from "../../protocol/lophn-agent/a2a.ts";
import { WORKSPACE_KINDS } from "../../protocol/lophn-agent/workspaces.ts";
import { defineCommand } from "./types.ts";

const list = defineCommand({
  name: "session.list",
  summary: "List the sessions you can reach",
  description:
    "List the sessions you can reach: your parent, your children and your siblings (session ID, agent handle and name, title, workspace, relation: parent, child or sibling, state: working, idle or dead, and last_answer, the first 160 characters of its last message). Only these can be messaged; a dead child of yours can be resumed, any other dead one cannot (spawn a new one). " +
    "A child you opened on another computer with `spawn --on` is listed too, with its computer and delivery (pending: not there yet, held: waiting in that computer's Inbox, running). " +
    "Sessions the person opened are siblings of each other: at most the 30 most recently active are listed and `omitted_siblings` counts the rest; message any open session of that kind by its ID anyway.",
  input: z.strictObject({}),
  effect: "read",
  routes: [a2aSessionList],
  workspaces: WORKSPACE_KINDS,
  run: async (_input, ctx) => {
    const read = await ctx.core.read(a2aSessionList, {});
    if (!read.ok) return read;
    const { sessions, omitted_siblings } = read.value;
    return ok({
      summary: `${sessions.length} sessions you can reach${omitted_siblings > 0 ? `, ${omitted_siblings} more siblings not listed` : ""}`,
      content: { sessions, omitted_siblings },
      arrayKeys: ["sessions"],
    });
  },
});

export const SESSION_COMMANDS = [list];
