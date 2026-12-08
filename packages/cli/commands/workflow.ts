// `lophn workflow list`: project의 workflow 정의를 읽는다. 시작은 사람이 Workflows 탭의 폼으로 한다.
// 정의를 쓴 agent가 폴더가 읽혔는지, 왜 시작할 수 없는지(`problem`)를 스스로 확인하는 길이다.
import { z } from "zod";
import { ok } from "../../base/mod.ts";
import { WORKSPACE_KINDS } from "../../protocol/lophn-agent/workspaces.ts";
import { workflowList } from "../../protocol/workflows/mod.ts";
import { defineCommand } from "./types.ts";

const list = defineCommand({
  name: "workflow.list",
  summary: "List the workflows of a project",
  description:
    "List the workflows of a project: key, coordinator, whether it can be started (`startable`) and, when it cannot, the `problem` (reason and message). Run it after writing or changing a workflow folder to check that it reads. Give the project by name or id; in a project workspace you may omit it. A workflow is started by the person from the Workflows tab, not from here.",
  input: z.strictObject({ project: z.string().min(1).optional() }),
  effect: "read",
  routes: [workflowList],
  workspaces: WORKSPACE_KINDS,
  run: async (input, ctx) => {
    const read = await ctx.core.read(workflowList, input);
    if (!read.ok) return read;
    // 지침 글(doc)은 file에 있다. 목록에서는 뺀다(context를 채울 뿐이다).
    const workflows = read.value.workflows.map(
      ({ doc: _doc, ...rest }) => rest,
    );
    return ok({
      summary: `${workflows.length} workflows`,
      content: { workflows },
      arrayKeys: ["workflows"],
    });
  },
});

export const WORKFLOW_COMMANDS = [list];
