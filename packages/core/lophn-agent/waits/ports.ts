import type { Result } from "../../../base/mod.ts";
import type { Id } from "../../../protocol/base/ids.ts";
import { definePort } from "../../../protocol/base/ports.ts";

// 기다림을 걸 때 대상을 푸는 일. 앱과 job은 다른 module의 것이라 core/main이 끼운다.
export type WaitPolicy = {
  // 앱 id·slug·이름을 앱으로 푼다.
  resolveSource(ref: string): Result<{ app: Id<"app">; slug: string }>;
  // 이 컴퓨터의 job이면 그 제목.
  job(id: Id<"job">): { title: string } | null;
};

export const waitPolicyPort = definePort<WaitPolicy>("lophn-agent.waits");
