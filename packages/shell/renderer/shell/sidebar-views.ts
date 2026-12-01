// 왼쪽 sidebar의 보기. 내장 보기(지금 묶음)와 plugin의 `sidebar_view`가 slot `shell.sidebar_view`에 같이 선다.
// plugin은 묶는 기준, 거르는 조건, 순서만 돌려주고 줄은 lophn이 그린다. 이 file은 React 밖의 규칙(입력 짓기, 결과 풀기, 부르기)과
// 고른 보기를 `localStorage`에 두는 hook이다.
import { t } from "@lophn/i18n";
import { useCallback, useState } from "react";
import { err, ok, type Result } from "../../../base/mod.ts";
import {
  type FailureCode,
  failureKind,
  type SidebarViewInput,
  type SlotRegistration,
  sidebarViewResultSchema,
} from "../../../protocol/plugins/mod.ts";
import { checkProps } from "../plugins/call.ts";
import type { Converter, PluginRender } from "../plugins/converters.ts";
import { reportFailure } from "../plugins/report.ts";
import { workspaceKey } from "./desk-model.ts";
import {
  type SidebarSession,
  type SidebarWorkspace,
  sessionKey,
  type ViewSection,
  withChildren,
} from "./left-sidebar-model.ts";

export const BUILTIN_VIEW_ID = "builtin:workspaces";

/** 내장 보기. `render`는 null이다: 그리는 것은 `LeftSidebar`의 지금 code다. */
export const BUILTIN_SIDEBAR_VIEW: SlotRegistration = {
  slot: "shell.sidebar_view",
  owner: { kind: "builtin" },
  contribution: BUILTIN_VIEW_ID,
  title: t("left-sidebar.heading.workspaces"),
  priority: 0,
  render: null,
};

/** plugin의 `sidebar_view` 기여마다 등록 하나. 보기 함수는 loader가 실은 ui module의 export다. */
export const sidebarViewRegistrations: Converter<"sidebar_view"> = (
  contribution,
  ctx,
) => [
  {
    slot: "shell.sidebar_view",
    owner: { kind: "plugin", plugin: ctx.plugin, sha256: ctx.sha256 },
    contribution: contribution.id,
    title: contribution.title,
    priority: 100,
    render: {
      plugin: ctx.plugin,
      name: ctx.name,
      sha256: ctx.sha256,
      contribution,
      value: ctx.exportOf(contribution.view),
    } satisfies PluginRender,
  },
];

/** 고른 보기를 저장하는 값. 내장은 등록 이름이고 plugin 보기는 `plugin.<plugin>.<id>`다. */
export const viewIdOf = (registration: SlotRegistration): string =>
  registration.owner.kind === "plugin"
    ? `plugin.${registration.owner.plugin}.${registration.contribution}`
    : registration.contribution;

const sessionOf = (item: SidebarSession, recent: boolean) => ({
  key: sessionKey(item),
  kind: item.kind,
  ref: item.ref,
  title: item.title,
  state:
    item.dot === null || item.dot === "failed" ? ("idle" as const) : item.dot,
  recent,
  agent: item.agentId ?? null,
  harness: item.harness ?? null,
  at: Math.max(0, Math.trunc(item.at)),
});

/** 이 창의 모든 workspace 줄(다른 기계 포함)과 그 current 줄(팀 자식과 group 안까지 펼친 것)과 Recent 줄. */
export function viewInputOf(
  workspaces: readonly SidebarWorkspace[],
): SidebarViewInput {
  return {
    workspaces: workspaces.map((workspace) => ({
      ref: workspaceKey(workspace.ref),
      kind: workspace.ref.kind,
      title: workspace.name,
      // 이 컴퓨터는 기계 id가 없다.
      machine: workspace.ref.machine ?? "",
      sessions: [
        ...workspace.current.flatMap((group) =>
          group.items.flatMap(withChildren).map((one) => sessionOf(one, false)),
        ),
        ...workspace.recent.map((one) => sessionOf(one, true)),
      ],
    })),
  };
}

/**
 * 보기 함수의 결과를 계약 schema로 보고, 모든 ref·key가 입력(`viewInputOf(workspaces)`)에 있는지 본 뒤 줄로 푼다.
 * 같은 session이 두 번 서는 것은 plugin의 선택이라 막지 않는다.
 */
export function viewSectionsOf(
  result: unknown,
  workspaces: readonly SidebarWorkspace[],
): Result<ViewSection[]> {
  const parsed = sidebarViewResultSchema.safeParse(result);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .slice(0, 5)
      .map((issue) => `${issue.path.join(".") || "(root)"} ${issue.message}`);
    return err({ code: "invalid_input", message: issues.join("; ") });
  }
  const byRef = new Map(
    workspaces.map((workspace) => [workspaceKey(workspace.ref), workspace]),
  );
  const bySession = new Map<
    string,
    { workspace: SidebarWorkspace; item: SidebarSession; recent: boolean }
  >();
  for (const workspace of workspaces) {
    const rows = [
      ...workspace.current.flatMap((group) =>
        group.items
          .flatMap(withChildren)
          .map((item) => ({ item, recent: false })),
      ),
      ...workspace.recent.map((item) => ({ item, recent: true })),
    ];
    for (const { item, recent } of rows) {
      const key = sessionKey(item);
      if (!bySession.has(key)) bySession.set(key, { workspace, item, recent });
    }
  }
  const sections: ViewSection[] = [];
  for (const section of parsed.data.sections) {
    const items: ViewSection["items"][number][] = [];
    for (const one of section.items) {
      if ("workspace" in one) {
        const workspace = byRef.get(one.workspace);
        if (workspace === undefined) {
          return err({
            code: "invalid_input",
            message: `workspace ${one.workspace} is not in the input`,
          });
        }
        items.push({ kind: "workspace", workspace });
      } else {
        const found = bySession.get(one.session);
        if (found === undefined) {
          return err({
            code: "invalid_input",
            message: `session ${one.session} is not in the input`,
          });
        }
        items.push({ kind: "session", ...found });
      }
    }
    sections.push({ title: section.title, items });
  }
  return ok(sections);
}

/**
 * plugin 보기를 불러 줄로 푼다. 던지거나 결과가 틀리면 report만 하고 오류를 돌려준다(부르는 쪽이 내장으로 그린다).
 * registry에서 그 등록을 빼지 않는다: 그리는 동안 registry를 바꾸면 안 되고, 빼면 고른 보기가 목록에서 사라져 저장한 값이 내장으로 돌아간다.
 */
export function runSidebarView(
  registration: SlotRegistration,
  workspaces: readonly SidebarWorkspace[],
): Result<ViewSection[]> {
  const owner = registration.owner;
  const fail = (
    code: FailureCode,
    message: string,
    trace: string | null = null,
  ) => {
    reportFailure({
      kind: failureKind(code, { builtin: false, pluginOff: false }),
      plugin: owner.kind === "plugin" ? owner.plugin : null,
      app: null,
      contribution: registration.contribution,
      place: registration.slot,
      code,
      message,
      trace,
      plugin_sha256: owner.kind === "plugin" ? owner.sha256 : null,
      contract_version: null,
    });
    return err({ code: "internal" as const, message });
  };
  const input = viewInputOf(workspaces);
  const bad = checkProps(registration.slot, input);
  if (bad !== null) return fail(bad.code, bad.message);
  let value: unknown;
  try {
    value = (
      (registration.render as PluginRender).value as (input: unknown) => unknown
    )(input);
  } catch (thrown) {
    return fail(
      "render_threw",
      thrown instanceof Error ? thrown.message : String(thrown),
      thrown instanceof Error ? (thrown.stack ?? null) : null,
    );
  }
  // Promise는 schema가 거절한다. 나중의 reject가 처리되지 않은 채 남지 않게 한다.
  if (typeof (value as { then?: unknown } | null)?.then === "function") {
    (value as PromiseLike<unknown>).then(undefined, () => {});
  }
  const sections = viewSectionsOf(value, workspaces);
  return sections.ok
    ? sections
    : fail(
        "result_invalid",
        `${registration.contribution} result: ${sections.error.message}`,
      );
}

const VIEW_KEY = "lophn.shell.sidebar-view";

/** 고른 보기 id. 창 UI 값이라 `useSidebarOpen`처럼 `localStorage`에 두고 모든 창이 같이 쓴다. */
export function useSidebarView(): [string, (id: string) => void] {
  const [id, setId] = useState(
    () => globalThis.localStorage?.getItem(VIEW_KEY) ?? BUILTIN_VIEW_ID,
  );
  const set = useCallback((next: string) => {
    globalThis.localStorage?.setItem(VIEW_KEY, next);
    setId(next);
  }, []);
  return [id, set];
}
