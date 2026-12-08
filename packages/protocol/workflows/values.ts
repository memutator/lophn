import { z } from "zod";

export const workflowNameSchema = z
  .string()
  .max(63)
  .regex(/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/);

// 사람과 agent가 보는 이름 `<project 이름>/<name>`이다. 저장하지 않고 도착할 때 project id로 푼다.
export const workflowKeySchema = z.string().refine(
  (s) => {
    const parts = s.split("/");
    return (
      parts.length === 2 &&
      parts[0] !== "" &&
      workflowNameSchema.safeParse(parts[1]).success
    );
  },
  { message: "workflow key must be <project name>/<name>" },
);
