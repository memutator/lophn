// `lophn session list`: 닿는 session(부모, 자식, 형제)을 읽는다.
// `--on <컴퓨터>`는 그 컴퓨터에서 부를 수 있는 session이다(이 컴퓨터의 mail이 거기서 연 session). route의 actor가 agent뿐이라
// binary(사람)에서는 forbidden이다.
import { z } from "zod";
import { ok } from "../../base/mod.ts";
import {
  a2aSessionList,
  machinesSessions,
} from "../../protocol/lophn-agent/a2a.ts";
import { WORKSPACE_KINDS } from "../../protocol/lophn-agent/workspaces.ts";
import { defineCommand } from "./types.ts";

const list = defineCommand({
  name: "session.list",
  summary: "List the sessions you can reach",
  description:
    "List the sessions you can reach: your parent, your children and your siblings (session ID, agent handle and name, title, workspace, relation: parent, child or sibling, state: working, idle or dead, and last_answer, the first 160 characters of its last message). Only these can be messaged; a dead one cannot. " +
    "--on <computer> lists the sessions you opened on another computer of the person with `spawn --on`.",
  input: z.strictObject({ on: z.string().min(1).optional() }),
  effect: "read",
  routes: [a2aSessionList, machinesSessions],
  workspaces: WORKSPACE_KINDS,
  run: async (input, ctx) => {
    if (input.on !== undefined) {
      const read = await ctx.core.read(machinesSessions, {
        machine: input.on,
      });
      if (!read.ok) return read;
      const { machine, sessions } = read.value;
      return ok({
        summary: `${sessions.length} sessions on ${machine.name}`,
        content: { machine, sessions },
        arrayKeys: ["sessions"],
      });
    }
    const read = await ctx.core.read(a2aSessionList, {});
    if (!read.ok) return read;
    const { sessions } = read.value;
    return ok({
      summary: `${sessions.length} sessions you can reach`,
      content: { sessions },
      arrayKeys: ["sessions"],
    });
  },
});

export const SESSION_COMMANDS = [list];
