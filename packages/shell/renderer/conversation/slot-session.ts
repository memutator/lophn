// 대화 화면이 plugin에 주는 session 값(`SlotSession`)과 그 값을 화면 안으로 나르는 context. `AgentView`가 한 곳에서 만들어
// 틀 slot 넷(머리 단추, dock card, composer pill, 상태 줄)과 대화 줄 slot이 같이 쓴다. provider가 없으면(대화 조각만 그리는 gallery)
// session이 없는 것으로 보아 내장 항목만 선다.
import { createContext, useContext } from "react";

import type {
  SlotRegistration,
  SlotSession,
} from "../../../protocol/plugins/mod.ts";
import { sourceWorkspaceOf } from "../workspace/agent/tab-fields.ts";

/** 탭이 놓인 자리 key(`workspaceOf`: project id, app id, Home은 `home`)를 plugin이 받는 꼴로 옮긴다. Home은 `{home, home}`이다: `sourceWorkspaceOf`의 `global`은 schema가 거절한다. */
export function slotWorkspaceOfKey(
  key: string | null,
): SlotSession["workspace"] {
  if (key === null) return null;
  const workspace = sourceWorkspaceOf(key);
  return workspace.kind === "global" ? { kind: "home", id: "home" } : workspace;
}

/**
 * `session`이 null(아직 만들지 않은 새 session)이면 null이다. `kind`는 harness가 있으면 `coding`, 아니면 `lophn`이고
 * `machine`은 null이 이 컴퓨터다(`SessionRef.machine`과 같다).
 */
export function slotSessionOf(input: {
  session: string | null;
  harness: string | null;
  workspace: SlotSession["workspace"];
  machine: string | null;
}): SlotSession | null {
  if (input.session === null) return null;
  return {
    id: input.session,
    kind: input.harness === null ? "lophn" : "coding",
    harness: input.harness,
    workspace: input.workspace,
    machine: input.machine,
  };
}

interface ConversationSlots {
  session: SlotSession | null;
  /** `open_url` 단추가 여는 길: 그 탭의 browser 탭. */
  openUrl: (url: string) => void;
}

const NONE: ConversationSlots = { session: null, openUrl: () => {} };

const ConversationSlotsContext = createContext<ConversationSlots>(NONE);

export const ConversationSlotsProvider = ConversationSlotsContext.Provider;

export const AgentProfileTitleContext = createContext<string | null>(null);

export function useSlotSession(): SlotSession | null {
  return useContext(ConversationSlotsContext).session;
}

export function useSlotOpenUrl(): (url: string) => void {
  return useContext(ConversationSlotsContext).openUrl;
}

/** `agent:<id>` → `harness:<id>` → `*`(또는 key 없음) 순으로 첫 등록을 고른다. */
export function pickAgentOrHarnessRegistration(
  registrations: readonly SlotRegistration[],
  target: { agent: string; harness: string | null },
): SlotRegistration | undefined {
  return (
    registrations.find((one) => one.key === `agent:${target.agent}`) ??
    (target.harness === null
      ? undefined
      : registrations.find((one) => one.key === `harness:${target.harness}`)) ??
    registrations.find((one) => one.key === "*" || one.key === undefined)
  );
}
