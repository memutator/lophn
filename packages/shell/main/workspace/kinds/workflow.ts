// workflow 탭 kind. project의 workflow 정의 하나를 보인다. workflow가 지워졌는지는 탭이 열릴 때 목록을 읽어 보인다.
import { z } from "zod";

import { workflowIdSchema, workflowNameSchema } from "../../../ipc/artifact.ts";
import { defineTabKind } from "./kind.ts";
import { tabKey } from "./values.ts";

const layout = z.strictObject({
  kind: z.literal("workflow"),
  key: tabKey,
  // 정의 id다. workflow.yaml을 읽지 못해 id가 없는 폴더는 이름이다.
  workflow: workflowIdSchema.or(workflowNameSchema),
});

type WorkflowLayout = z.infer<typeof layout>;

export const workflowKind = defineTabKind<WorkflowLayout>({
  kind: "workflow",
  layout,
  restore: (tab) => Promise.resolve({ kind: "tab", tab }),
});
