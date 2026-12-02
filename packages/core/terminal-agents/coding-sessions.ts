// coding session: 사람 터미널에서 도는 coding agent CLI 하나다. 목록은 tracker가 runtime에 실은 agent와 GUI handle에서 만들고,
// GUI 화면은 handle의 상태를 그대로 읽어 기존 ACP 길(`acp/snapshot`, `acp/send`, `AcpUpdated`)과 `coding_sessions/*`로 낸다. 탭(`trm_`)이
// 주소이고 handle의 대화는 ledger에 없다(탭이 쥔 대화의 기록은 `recordOf`가 알려 줄 뿐이다). 밖으로 나가는 대화(snapshot, 갱신,
// tool 본문)는 모두 제품 redactor를 지난다(`acp.md`).

import {
  type Clock,
  err,
  type LophnError,
  ok,
  type Result,
} from "../../base/mod.ts";
import { acpRemoteSenderName } from "../../protocol/acp/items.ts";
import {
  type AcpSendInput,
  type AcpState,
  type CliSessionAction,
  withoutToolBodies,
} from "../../protocol/acp/mod.ts";
import type { AcpQueued } from "../../protocol/acp/state.ts";
import { runtimeOfHarness } from "../../protocol/coding-agent/harness-adapter.ts";
import type {
  CodingSession,
  SwitchStops,
} from "../../protocol/coding-agent/relay.ts";
import type { TerminalRuntime } from "../../protocol/coding-agent/terminals.ts";
import type { BusEvent } from "../../protocol/events/bus.ts";
import {
  publishStateChanged,
  type StateChange,
} from "../../protocol/events/changes.ts";
import {
  activityState,
  type SessionActivity,
  UNKNOWN_ACTIVITY,
} from "../../protocol/lophn-agent/session-activity.ts";
import type { TerminalSessionReport } from "../../protocol/lophn-agent/session-lifecycle.ts";
import type { WorkflowOrigin } from "../../protocol/workflows/origin.ts";
import type { AgentSessions, SessionCard } from "../agent-sessions/mod.ts";
import type { HarnessRegistry } from "../harness-registry/mod.ts";
import type { RoutedInput } from "../router/ports.ts";
import { attachBatched, type TabGui } from "./gui.ts";

// session마다 기억하는 입력 key 수. 폰은 다시 붙은 뒤 같은 key로 다시 보내고 adapter는 key를 거르지 않는다.
export const INPUT_KEYS_MAX = 200;
// 다시 보낸 switch를 알아보는 key 수(전체).
const SWITCH_KEYS_MAX = 200;

const SESSION_GONE = "The coding session is not open on the computer.";
const NOT_READY =
  "The computer is still loading its secrets; try again shortly.";

type SwitchPlan = {
  to: "gui" | "tui";
  stops: SwitchStops;
  blocked: "no_session" | "not_running" | null;
};

export type CodingSessionsDeps = {
  registry: Pick<HarnessRegistry, "entry">;
  clock: Clock;
  terminals: { list(): readonly TerminalRuntime[] };
  // 탭이 쥔 대화의 기록(`ses_`). 아직 없으면 null이다.
  recordOf(terminalRef: string): string | null;
  sessions: Pick<AgentSessions, "openCards" | "recent">;
  activityOf?(session: string): SessionActivity | null;
  gui: TabGui;
  after(ms: number, run: () => void): () => void;
  // `AcpUpdated`와 `StateChanged`를 Bus에 낸다.
  publish(event: BusEvent): void;
  // 제품 redactor로 값 안의 모든 글을 거른다. 알려진 secret을 아직 다 모르면 null이다(내지 않는다).
  redact<T>(value: T): T | null;
  // custom harness agent 프로필로 열린 GUI 탭이면 그 agent id와 이름. 내장 coding agent나 일반 터미널은 null이다.
  agentOf?(terminalRef: string): { id: string; name: string } | null;
  // workflow step 또는 그 팀 자식으로 열린 GUI 탭이면 원 workflow 출처.
  workflowOriginOf?(terminalRef: string): WorkflowOrigin | null;
  // 탭이 쥔 기록의 core 줄(다른 agent·앱의 입력, 사람이 기록으로 보낸 말)과 Esc 보류. GUI 화면의 대기열과 이어 하기가 이것을 덧입는다.
  coreQueue?(record: string): {
    held: boolean;
    inputs: readonly RoutedInput[];
  };
};

// 다시 보내도 한 번만 가야 하는 입력의 key다. key가 없는 입력(decide, answer, 줄 고치기)은 같은 대상에 두 번 가도 adapter가 거른다.
function inputKey(input: AcpSendInput): string | null {
  if (!("key" in input)) return null;
  return input.type === "send"
    ? `send:${input.id}:${input.key}`
    : `${input.type}:${input.key}`;
}

const running = (state: AcpState) =>
  state.turn !== null && state.turn.phase !== "ended";

function lastActiveOf(state: AcpState): string | null {
  let last: string | null = state.turn?.started_at ?? null;
  for (const item of state.items) {
    if (last === null || item.at > last) last = item.at;
  }
  return last;
}

// core 줄의 입력을 화면의 대기열 줄로. 보낸 시각은 queue가 갖지 않아 읽은 때다.
function queuedOfCore(input: RoutedInput, at: string): AcpQueued {
  const { from } = input;
  const sender: AcpQueued["sender"] =
    from.kind === "human"
      ? undefined
      : from.kind === "program"
        ? { kind: "program" }
        : from.kind === "app"
          ? { kind: "app", app: from.app, name: from.slug }
          : from.kind === "remote"
            ? { kind: "agent", agent: null, name: acpRemoteSenderName(from) }
            : { kind: "agent", agent: null, name: null };
  return {
    id: input.message!,
    at,
    content: input.body,
    ...(sender === undefined ? {} : { sender }),
    ...(input.call === null || input.reply_to !== null
      ? {}
      : { call: input.call }),
    ...(input.reply_to === null ? {} : { reply_to: input.reply_to }),
  };
}

export function createCodingSessions(deps: CodingSessionsDeps) {
  const { gui } = deps;
  const labelOf = (harness: string) =>
    deps.registry.entry(harness)?.label ?? harness;
  const inputKeys = new Map<string, Set<string>>();
  const switches = new Map<string, Promise<Result<{ ok: true }>>>();
  const listeners = new Set<() => void>();
  let listed = "";

  // 터미널마다 지금 도는 coding agent. service가 runtime.agent에 통합 상태(`source: "gui" | "pty"`)를 싣는다.
  // standalone unit test처럼 runtime.agent에 source가 없을 때만 GUI handle(`gui.tabSessions()`)을 보조로 읽는다.
  function reports(): TerminalSessionReport[] {
    const tabs = new Map(
      gui.tabSessions().map((tab) => [tab.terminal_ref, tab]),
    );
    return deps.terminals.list().flatMap((runtime) => {
      if (runtime.dedicated) return [];
      const { agent } = runtime;
      const tab = tabs.get(runtime.terminal_ref);
      const session = deps.recordOf(runtime.terminal_ref);
      const foreground = agent?.foreground === true;
      const unifiedGui = agent?.source === "gui";
      const guided =
        !unifiedGui &&
        tab !== undefined &&
        (tab.view === "gui" || agent === undefined);
      if (
        (agent === undefined && !guided) ||
        (session === null && tab === undefined && !foreground) ||
        runtime.state === "exited" ||
        runtime.state === "unknown"
      ) {
        return [];
      }
      const harness = guided ? tab.harness : (agent?.harness ?? "");
      return [
        {
          terminal_ref: runtime.terminal_ref,
          session,
          project: runtime.project,
          harness,
          state: guided ? tab.state : (agent?.state ?? "unknown"),
          harness_session: guided
            ? (tab.cli_session ?? agent?.session ?? null)
            : (agent?.session ?? tab?.cli_session ?? null),
          title: guided
            ? (tab.title ?? agent?.name ?? agent?.title ?? null)
            : (agent?.name ?? agent?.title ?? tab?.title ?? null),
          cwd: runtime.cwd_at_start,
          shell_pid: runtime.shell_pid ?? null,
          view: unifiedGui ? "gui" : (tab?.view ?? "tui"),
          // 직접 연 TUI는 shared harness도 처음 GUI로 넘길 때 CLI를 다시 띄운다.
          handoff:
            tab?.handoff ??
            ((unifiedGui || foreground) && deps.registry.entry(harness)?.gui
              ? "restart"
              : null),
          foreground,
        },
      ];
    });
  }

  const reportOf = (terminal: string) =>
    reports().find((one) => one.terminal_ref === terminal);

  // GUI handle이 없으면 GUI로 넘길 수 있는 foreground TUI가 필요하다. 도는 턴을 이어야 할 때만 CLI session id가 필요하다.
  function blockedOf(report: TerminalSessionReport): SwitchPlan["blocked"] {
    if (gui.current(report.terminal_ref)?.handle.sideChat !== undefined)
      return "not_running";
    if (report.view === "gui") return null;
    if (gui.current(report.terminal_ref) !== null) return null;
    if (!report.foreground || report.handoff === null) return "not_running";
    if (report.harness_session === null && stopsOf(report).turn) {
      return "no_session";
    }
    return null;
  }

  function row(
    report: TerminalSessionReport,
    card: SessionCard | undefined,
  ): CodingSession {
    const handle = gui.current(report.terminal_ref)?.handle;
    const terminalState = card === undefined ? handle?.state() : undefined;
    const activity =
      card === undefined ? null : (deps.activityOf?.(card.session) ?? null);
    const blocked = blockedOf(report);
    const agent = deps.agentOf?.(report.terminal_ref) ?? null;
    const workflowOrigin = deps.workflowOriginOf?.(report.terminal_ref) ?? null;
    return {
      session: report.session as CodingSession["session"],
      terminal: report.terminal_ref,
      harness: report.harness,
      label: labelOf(report.harness),
      ...(handle?.sideChat === undefined ? {} : { side_chat: handle.sideChat }),
      ...(agent === null ? {} : { agent: agent.id, agent_name: agent.name }),
      ...(workflowOrigin === null ? {} : { workflow_origin: workflowOrigin }),
      project: card?.project ?? report.project,
      cwd: report.cwd,
      title: card?.name ?? card?.title ?? report.title,
      state:
        card === undefined
          ? report.state
          : activityState(activity ?? UNKNOWN_ACTIVITY),
      view: report.view,
      handoff: report.handoff,
      harness_session:
        card === undefined ? report.harness_session : card.harness_id,
      last_active_at:
        card !== undefined && card.last_at > 0
          ? new Date(card.last_at).toISOString()
          : terminalState === undefined
            ? null
            : lastActiveOf(terminalState),
      switch: blocked === null ? null : { blocked },
    };
  }

  const openSessionIds = (harness: string) =>
    new Set(
      reports()
        .filter(
          (one) =>
            one.harness === harness && (one.view === "gui" || one.foreground),
        )
        .map((one) => one.harness_session),
    );

  function list(project?: string): CodingSession[] {
    const terminals = reports();
    const ids = terminals.flatMap(({ session }) =>
      session === null ? [] : [session],
    );
    const read = ids.length === 0 ? ok([]) : deps.sessions.openCards(ids);
    const cards = new Map(
      read.ok ? read.value.map((card) => [card.session, card]) : [],
    );
    return terminals.flatMap((report) => {
      const card =
        report.session === null ? undefined : cards.get(report.session);
      if (report.session !== null && card === undefined) return [];
      const session = row(report, card);
      return project === undefined || session.project === project
        ? [session]
        : [];
    });
  }

  function publishChanges(changes: StateChange[]) {
    publishStateChanged(
      { publish: (event) => deps.publish(event as BusEvent) },
      deps.clock.now(),
      changes,
    );
  }

  const handleOf = (terminal: string) => gui.current(terminal)?.handle;

  // 대화를 내보내는 화면은 handle마다 붙는다. snapshot이 바뀌면(열림, 닫힘) 화면이 `acp/snapshot`을 다시 읽게 알린다.
  const attached = new Map<string, () => void>();
  const offHandle = gui.onHandle((handle) => {
    const terminal = handle.terminal;
    attached.get(terminal)?.();
    const stop = attachBatched(handle, deps.after, {
      snapshot: () =>
        publishChanges([{ name: "coding_sessions", id: terminal }]),
      updates(updates) {
        const redacted = deps.redact(updates);
        // 알려진 secret을 아직 다 모른다. 거르지 못한 글을 내지 않고 화면이 snapshot을 다시 읽게 한다.
        if (redacted === null) {
          publishChanges([{ name: "coding_sessions", id: terminal }]);
          return;
        }
        const at = deps.clock.now();
        for (const update of redacted) {
          deps.publish({
            type: "AcpUpdated",
            terminal,
            subject: null,
            at,
            payload: { terminal, update },
          } as BusEvent);
        }
      },
      closed() {
        if (attached.get(terminal) === stop) attached.delete(terminal);
        inputKeys.delete(terminal);
        publishChanges([{ name: "coding_sessions", id: terminal }]);
      },
    });
    attached.set(terminal, stop);
  });

  const gone = () => err({ code: "not_found" as const, message: SESSION_GONE });

  return {
    reports,
    list,

    // 목록이 바뀌었을 수 있다(tracker의 agent, GUI handle, 터미널 runtime). 바뀌었으면 `StateChanged{coding_sessions}`를 내고
    // 듣는 쪽에 알린다.
    changed(): void {
      const next = JSON.stringify(reports());
      if (next === listed) return;
      listed = next;
      publishChanges([{ name: "coding_sessions", id: null }]);
      for (const listener of [...listeners]) listener();
    },

    // 목록이 바뀌었다(터미널이 빠지는 것 포함). 끊는 함수를 돌려준다.
    onChange(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    has: (terminal: string) => handleOf(terminal) !== undefined,

    // 이 탭에 연결된 기록의 카드나 활동이 바뀌면 화면이 목록을 다시 읽는다.
    recordChanged(terminal: string): void {
      publishChanges([{ name: "coding_sessions", id: terminal }]);
    },

    // handle 상태에 core 줄과 보류를 덧입혀 redaction을 거쳐 준다. 그 탭의 handle이 없으면 undefined다.
    snapshot(terminal: string): Result<AcpState> | undefined {
      const handle = handleOf(terminal);
      if (handle === undefined) return undefined;
      const record = deps.recordOf(terminal);
      const core = record === null ? undefined : deps.coreQueue?.(record);
      const state = handle.state();
      const merged: AcpState =
        core === undefined
          ? state
          : {
              ...state,
              queued: [
                ...core.inputs.flatMap((input) =>
                  input.message === null
                    ? []
                    : [queuedOfCore(input, deps.clock.now())],
                ),
                ...state.queued,
              ],
              ...(core.held ? { held: true } : {}),
            };
      const redacted = deps.redact(withoutToolBodies(merged));
      return redacted === null
        ? err({ code: "unavailable", message: NOT_READY })
        : ok(redacted);
    },

    // 화면의 입력을 handle에 그대로 넘긴다. 같은 key의 입력은 한 번만 넘긴다.
    send(
      input: AcpSendInput & { terminal: string },
    ): Result<Record<string, never>> {
      const { terminal } = input;
      const current = gui.current(terminal);
      if (current === null) return gone();
      const side = current.handle.sideChat;
      if (
        side !== undefined &&
        (input.type === "open_session" ||
          input.type === "fork" ||
          input.type === "rewind" ||
          input.type === "run_command" ||
          input.type === "rename" ||
          input.type === "set_goal" ||
          (side === "btw" &&
            (input.type === "run_shell" ||
              input.type === "set_mode" ||
              input.type === "set_toggle" ||
              input.type === "compact" ||
              input.type === "decide" ||
              input.type === "answer")))
      ) {
        return err({
          code: "invalid_input",
          message: "That action is unavailable in this side conversation.",
        });
      }
      // 이미 닫혔거나 다른 요청으로 바뀐 승인·질문·turn에 대한 입력을 ok로 삼키면 원격 카드가 굳거나 새 turn이 끊긴다.
      if (input.type === "decide") {
        const pending = current.handle.state().pending.approval;
        if (pending?.id !== input.request) {
          return err({
            code: "conflict",
            message: "That approval request is no longer pending.",
          });
        }
      }
      if (input.type === "answer") {
        const pending = current.handle.state().pending.question;
        if (pending?.tool_call !== input.tool_call) {
          return err({
            code: "conflict",
            message: "That question is no longer pending.",
          });
        }
      }
      if (input.type === "stop") {
        const turn = current.handle.state().turn;
        if (turn === null || turn.id !== input.turn || turn.phase === "ended") {
          return err({
            code: "conflict",
            message: "That turn is no longer running.",
          });
        }
      }
      const key = inputKey(input);
      const seen = inputKeys.get(terminal) ?? new Set<string>();
      if (key !== null && seen.has(key)) return ok({});
      // 넘기지 못한 입력을 받은 것으로 적으면 같은 key의 다시 보내기가 말없이 삼켜진다.
      if (!gui.input(terminal, input)) return gone();
      if (key !== null) {
        inputKeys.set(terminal, seen);
        seen.add(key);
        while (seen.size > INPUT_KEYS_MAX) {
          seen.delete(seen.values().next().value!);
        }
      }
      return ok({});
    },

    // 펼친 tool 줄의 본문 한 쪽. 내는 상태에는 본문이 없어 handle에서 읽고 같은 redactor를 지나 낸다.
    toolBody(input: {
      terminal: string;
      tool_call: string;
      part: "input" | "output";
    }): Result<{ value: string; truncated: boolean }> {
      const { terminal } = input;
      if (gui.current(terminal) === null) return gone();
      const body = gui.toolBody(terminal, input.tool_call, input.part);
      if (body === null) {
        return err({
          code: "not_found",
          message: "That tool call has no such body.",
        });
      }
      const redacted = deps.redact(body);
      return redacted === null
        ? err({ code: "unavailable", message: NOT_READY })
        : ok(redacted);
    },

    // 폰이 붙인 그림을 그 탭의 임시 폴더에 쓰고 경로를 준다. 메시지는 그 경로의 `file://` link를 싣는다. 폰의 그림에는 이름이 없다.
    async writeImage(
      terminal: string,
      bytes: Uint8Array,
    ): Promise<Result<{ path: string }>> {
      if (gui.current(terminal) === null) return gone();
      const path = await gui.uploadImage(terminal, {
        name: "phone-image",
        data: bytes,
      });
      return path === null
        ? err({
            code: "invalid_input",
            message: "The picture could not be saved.",
          })
        : ok({ path });
    },

    // 그 탭의 임시 폴더에 쓴 그림(대화의 `file://` link)을 읽는다.
    async readImage(
      terminal: string,
      path: string,
    ): Promise<Result<{ mime: string; bytes: Uint8Array }>> {
      if (gui.current(terminal) === null) return gone();
      const image = await gui.readImage(terminal, path);
      return image === null
        ? err({ code: "not_found", message: "No such picture in this chat." })
        : ok({ mime: image.mime, bytes: image.data });
    },

    async cliSessions(terminal: string) {
      const report = reportOf(terminal);
      if (report === undefined) return gone();
      const sessions = await gui.sessions(terminal);
      const open = openSessionIds(report.harness);
      const saved = deps.sessions.recent(report.project);
      const cards = new Map(
        (saved.ok ? saved.value : [])
          .filter((card) => card.harness === runtimeOfHarness(report.harness))
          .map((card) => [card.harness_id, card]),
      );
      return ok({
        sessions: sessions.map((entry) => {
          const card = cards.get(entry.id);
          const title = card?.pinned
            ? card.name
            : (entry.title ?? card?.name ?? card?.title ?? null);
          const actions =
            open.has(entry.id) && entry.actions?.includes("archive")
              ? entry.actions.filter((action) => action !== "archive")
              : entry.actions;
          return {
            ...entry,
            title,
            ...(actions === undefined ? {} : { actions }),
          };
        }),
      });
    },

    async cliSessionAction(input: {
      terminal: string;
      action: CliSessionAction;
    }): Promise<Result<null>> {
      const { terminal, action } = input;
      const report = reportOf(terminal);
      const current = gui.current(terminal);
      if (report === undefined || current === null) return gone();
      if (current.handle.sideChat !== undefined) {
        return err({
          code: "invalid_input",
          message: "That action is unavailable in this side conversation.",
        });
      }
      if (
        action.type === "archive" &&
        openSessionIds(report.harness).has(action.session)
      ) {
        return err({
          code: "conflict",
          message: "Close the session before archiving it.",
        });
      }
      return gui.sessionAction(terminal, action);
    },

    async rewindPreview(terminal: string, message: string) {
      if (reportOf(terminal) === undefined) return gone();
      return ok({ preview: await gui.rewindPreview(terminal, message) });
    },

    async mentionItems(terminal: string, query: string, limit: number) {
      if (reportOf(terminal) === undefined) return gone();
      return ok({
        candidates: await gui.mentionItems(terminal, query, limit),
      });
    },

    switchPlan(terminal: string): Result<SwitchPlan> {
      const report = reportOf(terminal);
      if (report === undefined) return gone();
      if (report.view === "tui") {
        return ok({
          to: "gui",
          stops: stopsOf(report),
          blocked: blockedOf(report),
        });
      }
      return ok({
        to: "tui",
        stops: stopsOf(report),
        blocked: null,
      });
    },

    // 사람이 확인한 view 바꾸기다(`confirmed`는 route 입력 검사가 본다). 같은 key는 한 번만 바꾼다.
    switch(input: {
      terminal: string;
      to: "gui" | "tui";
      key: string;
      stops?: SwitchStops;
    }): Promise<Result<{ ok: true }>> {
      const seen = switches.get(input.key);
      if (seen !== undefined) return seen;
      const sent = switchView(input);
      switches.set(input.key, sent);
      while (switches.size > SWITCH_KEYS_MAX) {
        switches.delete(switches.keys().next().value!);
      }
      void sent.then((done) => {
        if (!done.ok && switches.get(input.key) === sent) {
          switches.delete(input.key);
        }
      });
      return sent;
    },

    stop(): void {
      offHandle();
      for (const stop of attached.values()) stop();
      attached.clear();
    },
  };

  function stopsOf(report: TerminalSessionReport): SwitchStops {
    if (report.view === "tui") {
      return {
        turn: report.state === "running" || report.state === "waiting",
        tasks: 0,
        queued: 0,
      };
    }
    const state = handleOf(report.terminal_ref)?.state();
    return {
      turn: state !== undefined && running(state),
      tasks:
        state?.tasks.filter((task) => task.state === "running").length ?? 0,
      queued: state?.queued.length ?? 0,
    };
  }

  async function switchView(input: {
    terminal: string;
    to: "gui" | "tui";
    stops?: SwitchStops;
  }): Promise<Result<{ ok: true }>> {
    const report = reportOf(input.terminal);
    if (report === undefined) return gone();
    if (report.view === input.to) {
      return err({
        code: "conflict",
        message: `The coding session is already in ${input.to === "gui" ? "chat" : "the terminal"}.`,
      });
    }
    if (input.stops !== undefined) {
      const current = stopsOf(report);
      if (
        current.turn !== input.stops.turn ||
        current.tasks !== input.stops.tasks ||
        current.queued !== input.stops.queued
      ) {
        return refused(
          "conflict",
          "What would stop has changed since the switch plan was checked.",
          "stale_plan",
        );
      }
    }
    const reply = await gui.toggle({
      terminal_ref: report.terminal_ref,
      to: input.to,
    });
    if (reply.ok) return ok({ ok: true });
    return refused(
      reply.reason === "no_session" || reply.reason === "not_running"
        ? "invalid_input"
        : "unavailable",
      reply.message,
      reply.reason,
    );
  }
}

function refused(
  code: LophnError["code"],
  message: string,
  reason: string,
): Result<never> {
  return err({ code, message, details: { reason } });
}

export type CodingSessions = ReturnType<typeof createCodingSessions>;
