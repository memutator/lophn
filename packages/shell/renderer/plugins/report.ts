// 창이 잡은 실패와 plugin의 console을 core(`plugins/report`)에 올린다. 창 하나에 queue 하나인 module 값이다(window-slots.ts의 `windowSlots`와 같은 까닭).
// 1초마다, 50줄이 모이면, `pagehide`에 묶어 보낸다. 보내지 못한 묶음은 버린다(창의 메모리에 쌓지 않는다).
// 같은 실패는 창 하나에서 (plugin sha256, contribution, code)마다 한 번만 올린다. 같은 값으로 다시 그릴 때 실패가 쌓이지 않게 한다.
import type { Clock } from "../../../base/mod.ts";
import {
  type FailureInput,
  type LogInput,
  PLUGIN_FAILURE_MESSAGE_MAX,
  PLUGIN_LOG_TEXT_MAX,
  type PluginId,
} from "../../../protocol/plugins/mod.ts";
import type { CoreSource } from "../desktop/connection/connection.ts";

const FLUSH_MS = 1000;
const FLUSH_LINES = 50;

export interface RegistrationReport {
  slot: string;
  plugin: PluginId;
  contribution: string;
  state: "on" | "fallback" | "off";
}
export interface RenderedReport {
  plugin: PluginId;
  sha256: string;
  ok: boolean;
}

// 시작하기 전(창이 plugin을 싣기 전)에는 받지 않는다.
let target: { core: CoreSource; window: string } | null = null;
let failures: FailureInput[] = [];
let logs: LogInput[] = [];
let registrations: RegistrationReport[] | undefined;
let rendered: RenderedReport[] = [];
const seen = new Set<string>();

export function reportFailure(failure: FailureInput): void {
  if (target === null) return;
  const key = `${failure.plugin_sha256}|${failure.contribution}|${failure.code}`;
  if (seen.has(key)) return;
  seen.add(key);
  failures.push({
    ...failure,
    message: failure.message.slice(0, PLUGIN_FAILURE_MESSAGE_MAX),
  });
  if (failures.length + logs.length >= FLUSH_LINES) flush();
}

export function reportLog(line: LogInput): void {
  if (target === null) return;
  logs.push({ ...line, text: line.text.slice(0, PLUGIN_LOG_TEXT_MAX) });
  if (failures.length + logs.length >= FLUSH_LINES) flush();
}

/** 창의 등록 상태 전체다. 바뀔 때마다 마지막 것만 보낸다. */
export function reportRegistrations(list: RegistrationReport[]): void {
  if (target !== null) registrations = list;
}

export function reportRendered(result: RenderedReport): void {
  if (target !== null) rendered.push(result);
}

function flush(): void {
  if (target === null) return;
  const { core, window } = target;
  const batch = { failures, logs, registrations, rendered };
  failures = [];
  logs = [];
  registrations = undefined;
  rendered = [];
  // `rendered`는 보고 하나에 하나라서 여럿이면 보고를 나눈다.
  const renders = batch.rendered.length === 0 ? [undefined] : batch.rendered;
  renders.forEach((one, index) => {
    const first = index === 0;
    const body = {
      window,
      failures: first ? batch.failures : [],
      logs: first ? batch.logs : [],
      ...(first && batch.registrations
        ? { registrations: batch.registrations }
        : {}),
      ...(one ? { rendered: one } : {}),
    };
    if (
      body.failures.length === 0 &&
      body.logs.length === 0 &&
      !("registrations" in body) &&
      !("rendered" in body)
    ) {
      return;
    }
    void core
      .call({ kind: "memory", resource: "plugins", method: "report", body })
      .catch(() => {});
  });
}

const PLUGIN_STACK =
  /lophn-shell:\/\/desktop\/plugins\/([a-z][a-z0-9-]{0,63})\//;

const pluginOf = (stack: string | undefined): PluginId | null =>
  PLUGIN_STACK.exec(stack ?? "")?.[1] ?? null;

function textOf(value: unknown): string {
  if (typeof value === "string") return value;
  if (value instanceof Error) return value.message;
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

const LEVELS = ["log", "warn", "error"] as const;

/**
 * 창의 report를 시작한다. 창의 console을 한 번 감싸 부른 stack에 plugin 주소가 있으면 그 plugin의 `ui` log로 올리고,
 * 창의 `error`·`unhandledrejection`도 stack이 plugin 주소면 `error` 줄로 올린다. 돌려주는 함수가 모두 되돌린다.
 */
export function startPluginReports(deps: {
  core: CoreSource;
  window: string;
  clock: Clock;
}): () => void {
  target = { core: deps.core, window: deps.window };
  const line = (plugin: PluginId, level: LogInput["level"], text: string) =>
    reportLog({ at: deps.clock.now(), source: "ui", level, text, plugin });

  const originals = LEVELS.map((level) => console[level]);
  LEVELS.forEach((level, index) => {
    const original = originals[index] as typeof console.log;
    console[level] = (...args: unknown[]) => {
      const plugin = pluginOf(new Error().stack);
      if (plugin !== null) line(plugin, level, args.map(textOf).join(" "));
      original.apply(console, args);
    };
  });
  const onError = (event: ErrorEvent) => {
    const plugin = pluginOf((event.error as Error | undefined)?.stack);
    if (plugin !== null) line(plugin, "error", event.message);
  };
  const onRejection = (event: PromiseRejectionEvent) => {
    const plugin = pluginOf((event.reason as Error | undefined)?.stack);
    if (plugin !== null) line(plugin, "error", textOf(event.reason));
  };
  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onRejection);
  window.addEventListener("pagehide", flush);
  const timer = setInterval(flush, FLUSH_MS);

  return () => {
    clearInterval(timer);
    window.removeEventListener("error", onError);
    window.removeEventListener("unhandledrejection", onRejection);
    window.removeEventListener("pagehide", flush);
    LEVELS.forEach((level, index) => {
      console[level] = originals[index] as typeof console.log;
    });
    flush();
    target = null;
  };
}
