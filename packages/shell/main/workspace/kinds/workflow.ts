// workflow 탭 kind. project의 workflow 하나(정의 id)와 그 안에서 고른 instance를 보인다.
// layout 파일은 이름과 고른 instance만 기억한다. workflow가 지워졌는지는 탭이 열릴 때 목록을 읽어 보인다.
import { z } from "zod";

import { workflowIdSchema, workflowNameSchema } from "../../../ipc/artifact.ts";
import { defineTabKind } from "./kind.ts";
import { idOf, tabKey } from "./values.ts";

const layout = z.strictObject({
  kind: z.literal("workflow"),
  key: tabKey,
  // 정의 탭은 정의 id, instance 탭은 시작한 때의 이름(기록)이다.
  workflow: workflowIdSchema.or(workflowNameSchema),
  instance: z
    .string()
    .refine((value) => idOf("wfi", value) !== null)
    .optional(),
  // instance 탭이 시작한 정의의 id다. 정의를 지우면 이 id로 탭을 찾는다. 일회성 instance는 없다.
  workflow_id: workflowIdSchema.optional(),
});

type WorkflowLayout = z.infer<typeof layout>;

export const workflowKind = defineTabKind<WorkflowLayout>({
  kind: "workflow",
  layout,
  restore: (tab) => Promise.resolve({ kind: "tab", tab }),
});
