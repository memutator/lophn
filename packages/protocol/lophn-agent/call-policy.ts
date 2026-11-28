import { z } from "zod";
import { idSchema } from "../base/ids.ts";
import type { Workspace } from "./workspaces.ts";

// apps·jobs·events가 어느 workspace 쌍으로 닿을 수 있는가. agent가 보내는 call은 정책을 보지 않는다.
// 판정 순서: workspace 쌍 규칙 → 같은 workspace → private workspace → 기본(허용). 같은 쌍이 여럿이면 먼저 적힌 것이 이긴다.
// 기본은 모두 허용이다. 사람이 workspace를 private으로 골라 통째로 떼어 놓고(방향을 나누면 경우가 너무 많아진다),
// 쌍 규칙으로 예외를 둔다.
export const CALL_POLICY_SETTING_KEY = "lophn-agent.call_policy";

const projectWorkspaceSchema = z.strictObject({
  kind: z.literal("project"),
  id: idSchema("prj"),
});
const appWorkspaceSchema = z.strictObject({
  kind: z.literal("app"),
  id: idSchema("app"),
});

export const callWorkspaceSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("home") }),
  projectWorkspaceSchema,
  appWorkspaceSchema,
]);
export type CallWorkspace = z.infer<typeof callWorkspaceSchema>;

export const callPolicySchema = z.strictObject({
  // 다른 workspace와 call을 주고받지 않는 workspace. home은 전역 agent가 어디서든 불리는 자리라 고르지 않는다.
  private: z.array(
    z.discriminatedUnion("kind", [projectWorkspaceSchema, appWorkspaceSchema]),
  ),
  workspaces: z.array(
    z.strictObject({
      from: callWorkspaceSchema,
      to: callWorkspaceSchema,
      allow: z.boolean(),
    }),
  ),
});
export type CallPolicy = z.infer<typeof callPolicySchema>;

export const DEFAULT_CALL_POLICY: CallPolicy = {
  private: [],
  workspaces: [],
};

export function callWorkspaceOf(workspace: Workspace | null): CallWorkspace {
  return workspace === null ? { kind: "home" } : workspace;
}

function sameWorkspace(a: CallWorkspace, b: CallWorkspace): boolean {
  return (
    a.kind === b.kind && (a.kind === "home" || a.id === (b as typeof a).id)
  );
}

// 그 workspace가 private인가(Home은 늘 아니다). 다른 기계를 부르고 다른 기계에서 불리는 것은 workspace 쌍 규칙을 보지 않고(그 key는 기계마다의 id다) 이것만 본다.
export function isPrivate(
  policy: CallPolicy,
  workspace: Workspace | null,
): boolean {
  const target = callWorkspaceOf(workspace);
  return policy.private.some((entry) => sameWorkspace(entry, target));
}

// workspace 쌍 규칙 → 같은 workspace → private만 본다. agent가 없는 쪽(앱 workspace의 앱 process와 화면)이
// 그 workspace에 사는 agent와 같은 시야를 갖게 할 때 쓴다(앱이 보는 session은 그 앱 workspace의 agent가 call로 닿을 수 있는 session이다).
export function mayReachWorkspace(
  policy: CallPolicy,
  from: Workspace | null,
  to: Workspace | null,
): boolean {
  const fromWorkspace = callWorkspaceOf(from);
  const toWorkspace = callWorkspaceOf(to);
  const byWorkspace = policy.workspaces.find(
    (rule) =>
      sameWorkspace(rule.from, fromWorkspace) &&
      sameWorkspace(rule.to, toWorkspace),
  );
  if (byWorkspace !== undefined) return byWorkspace.allow;
  if (sameWorkspace(fromWorkspace, toWorkspace)) return true;
  return !policy.private.some(
    (workspace) =>
      sameWorkspace(workspace, fromWorkspace) ||
      sameWorkspace(workspace, toWorkspace),
  );
}
