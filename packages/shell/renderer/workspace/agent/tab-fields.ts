// Agent 탭이 TabItem.fields에 두는 값(agent·workspace·session)의 읽기와 쓰기.
import type { TabItem } from "../model.ts";

export const SESSION_ID = /^ses_[0-7][0-9a-hjkmnp-tv-z]{25}$/;
export const TAB_KEY = /^[A-Za-z0-9._:-]+$/;

/** 탭이 보는 agent의 id(sidebar의 agent 줄이 주는 값). 맞지 않으면 null이다. */
export function agentOf(tab: TabItem): string | null {
  const agent = tab.fields?.agent;
  return typeof agent === "string" && agent.length > 0 && agent.length <= 128
    ? agent
    : null;
}

/** 탭을 연 자리(project id, app id, Home이면 "home"). 탭을 연 뒤 바꾸지 않는다. */
export function workspaceOf(tab: TabItem): string | null {
  const workspace = tab.fields?.workspace;
  return typeof workspace === "string" &&
    workspace.length > 0 &&
    workspace.length <= 128
    ? workspace
    : null;
}

/** 탭이 보는 session. 없으면 아직 만들지 않은 새 session이다. */
export function sessionOf(tab: TabItem): string | null {
  const session = tab.fields?.session;
  return typeof session === "string" && SESSION_ID.test(session)
    ? session
    : null;
}

export const WORKTREE_ID = /^wkt_[0-7][0-9a-hjkmnp-tv-z]{25}$/;

/** 탭(agent·터미널)이 묶인 worktree. 원래 폴더면 null이다. */
export function worktreeOf(tab: TabItem): string | null {
  const worktree = tab.fields?.worktree;
  return typeof worktree === "string" && WORKTREE_ID.test(worktree)
    ? worktree
    : null;
}

/** 재시작 뒤 복원할 입력 초안의 DraftStore key. */
export function draftKeyOf(tab: TabItem): string | null {
  const key = tab.fields?.draftKey;
  return typeof key === "string" && key.length > 0 && key.length <= 256
    ? key
    : null;
}

/** 재시작 뒤 복원할 입력 초안 글. 공백뿐이면 null이다. */
export function draftTextOf(tab: TabItem): string | null {
  const text = tab.fields?.draftText;
  return typeof text === "string" &&
    text.trim().length > 0 &&
    text.length <= 65536
    ? text
    : null;
}

/** 저장된 layout 탭을 Agent 탭으로 읽는다. session과 초안이 둘 다 없는 빈 새 탭은 null이다. */
export function agentFromStored(
  stored: Readonly<Record<string, unknown>>,
  key: string,
): TabItem | null {
  const session =
    typeof stored.session === "string" && SESSION_ID.test(stored.session)
      ? stored.session
      : null;
  const draftText =
    typeof stored.draft_text === "string" &&
    stored.draft_text.trim().length > 0 &&
    stored.draft_text.length <= 65536
      ? stored.draft_text
      : null;
  if (session === null && draftText === null) return null;
  const agent =
    typeof stored.agent === "string" &&
    stored.agent.length > 0 &&
    stored.agent.length <= 128
      ? stored.agent
      : null;
  const workspace =
    typeof stored.workspace === "string" &&
    stored.workspace.length > 0 &&
    stored.workspace.length <= 128
      ? stored.workspace
      : null;
  const worktree =
    typeof stored.worktree === "string" && WORKTREE_ID.test(stored.worktree)
      ? stored.worktree
      : null;
  const draftKey =
    typeof stored.draft_key === "string" &&
    stored.draft_key.length > 0 &&
    stored.draft_key.length <= 256
      ? stored.draft_key
      : null;
  const title =
    typeof stored.title === "string" && stored.title.length <= 400
      ? stored.title
      : "";
  return {
    key,
    kind: "agent",
    title,
    fields: {
      ...(agent === null ? {} : { agent }),
      ...(workspace === null ? {} : { workspace }),
      ...(session === null ? {} : { session }),
      ...(worktree === null ? {} : { worktree }),
      ...(draftKey === null ? {} : { draftKey }),
      ...(draftText === null ? {} : { draftText }),
    },
  };
}

/** Agent 탭을 layout 저장 값으로 줄인다. session도 초안 글도 없는 빈 "New session" 탭은 저장하지 않는다. */
export function agentToStored(tab: TabItem): Record<string, unknown> | null {
  const session = sessionOf(tab);
  const draftText = draftTextOf(tab);
  if (session === null && draftText === null) return null;
  const agent = agentOf(tab);
  const workspace = workspaceOf(tab);
  const worktree = worktreeOf(tab);
  const draftKey = draftKeyOf(tab);
  const title = tab.title.trim();
  return {
    kind: "agent",
    key: tab.key,
    ...(session === null ? {} : { session }),
    ...(agent === null ? {} : { agent }),
    ...(workspace === null ? {} : { workspace }),
    ...(worktree === null ? {} : { worktree }),
    ...(title.length === 0 || title.length > 400 ? {} : { title }),
    ...(draftKey === null ? {} : { draft_key: draftKey }),
    ...(draftText === null ? {} : { draft_text: draftText }),
  };
}

/** 새 session이 저절로 보낼 첫 말. 보내면 지운다. */
export function promptOf(tab: TabItem): string | undefined {
  const prompt = tab.fields?.prompt;
  return typeof prompt === "string" && prompt.length > 0 ? prompt : undefined;
}

const APP_WORKSPACE = /^app_/;

/** 탭을 연 자리 key를 agent source의 workspace로 옮긴다. app id는 `app_`로 시작해 project id와 갈린다. */
export function sourceWorkspaceOf(
  workspace: string | null,
):
  | { readonly kind: "global"; readonly id: "" }
  | { readonly kind: "project" | "app"; readonly id: string } {
  if (workspace === null || workspace === "home")
    return { kind: "global", id: "" };
  return {
    kind: APP_WORKSPACE.test(workspace) ? "app" : "project",
    id: workspace,
  };
}
