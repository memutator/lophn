import { z } from "zod";
import { idSchema } from "./ids.ts";

export const workflowNameSchema = z
  .string()
  .max(63)
  .regex(/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/);

// session·GUI coding session이 속한 workflow instance와 step이다(`sessions.workflow_origin`).
// step을 넘길 때마다 갱신하고 spawn 자식은 열 때 이어받는다.
export const workflowOriginSchema = z.strictObject({
  project: idSchema("prj"),
  workflow: workflowNameSchema,
  instance: idSchema("wfi"),
  step: z.string().min(1),
  // 이 step을 연 방식. tab만 화면이 workflow desk에 탭으로 모은다. background는 run 화면에서만 보인다.
  // 이 칸이 생기기 전에 넘긴 session에는 없고, 없으면 탭으로 모으지 않는다.
  open: z.enum(["tab", "background"]).optional(),
});
export type WorkflowOrigin = z.infer<typeof workflowOriginSchema>;
