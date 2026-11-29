import { z } from "zod";
import { defineCommand } from "../base/route.ts";
import { objectRefSchema } from "./kinds.ts";

// file에 사는 kind(workflow, artifact)를 memory route가 지울 때 core main이 core 안 machine 자격으로만 낸다.
// memory route에는 Tx가 없어 writer를 지나려는 길이다. 권한 검사는 그 memory route가 한다.
// 지운 object는 `ObjectRemoved`가 알리므로 changes는 비어 있다.
export const objectRemove = defineCommand({
  resource: "objects",
  method: "remove",
  name: "objects.remove",
  input: objectRefSchema,
  output: z.object({ removed: z.array(objectRefSchema) }),
  actors: ["machine"],
  errors: ["invalid_input", "not_found", "conflict", "internal"],
  changes: [],
});

export const OBJECT_ROUTES = [objectRemove] as const;
