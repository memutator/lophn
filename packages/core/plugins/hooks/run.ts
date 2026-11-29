import type { z } from "zod";
import {
  type FailureCode,
  HOOK_INPUT,
  HOOK_OUTPUT,
  HOOK_TEXT_MAX_BYTES,
  type HookPoint,
  isLockedEnv,
} from "../../../protocol/plugins/mod.ts";
import type { PluginBackends } from "../backends.ts";
import type { PluginHost } from "../host.ts";
import type { PluginFailures, PluginLogs } from "../records.ts";

// 지점마다 켜진 plugin의 hook을 order, plugin id, 선언 순으로 하나씩 묻는다(기계가 가진 plugin의 backend만).
// hook은 더 막을 수만 있다: 권한 규칙과 승인은 이 뒤에서 그대로 돈다. 다음 hook은 앞이 고친 입력을 받는다.
// 기한을 넘기거나 process가 없으면 그 hook의 `on_error`대로 하고(`pass`는 건너뜀, `deny`는 막음), 첫 `deny`에서 멈춘다.

type Input<P extends HookPoint> = z.infer<(typeof HOOK_INPUT)[P]>;
type Output<P extends HookPoint> = z.infer<(typeof HOOK_OUTPUT)[P]>;

export type HookApplied = {
  plugin: string;
  hook: string;
  action: "pass" | "deny" | "change";
};
export type HookRun<P extends HookPoint> = {
  output: Output<P>;
  applied: HookApplied[];
};

export type HookDeps = {
  host: Pick<PluginHost, "list">;
  backends: Pick<PluginBackends, "ask">;
  failures: Pick<PluginFailures, "record">;
  logs: Pick<PluginLogs, "append">;
};

// 막는 까닭을 agent와 화면에 그대로 싣지 않게 줄인다(기록 열의 summary 한도 안이다).
const REASON_MAX = 300;

// 터미널에 치는 줄에 붙는 인자다. shell 따옴표가 OS마다 달라 따옴표가 필요 없는 글자뿐인 것만 싣는다.
const TYPABLE_ARG = /^[A-Za-z0-9._=:/@%+,-]+$/;
export const isTypableArg = (arg: string) => TYPABLE_ARG.test(arg);

const bytes = (text: string) => new TextEncoder().encode(text).length;
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function runHooks(deps: HookDeps) {
  return async function run<P extends HookPoint>(
    point: P,
    input: Input<P>,
    // `typed`: 인자가 터미널에 치는 줄에 붙는다(`session.opening`).
    options: { toolInput?: z.ZodType; typed?: boolean } = {},
  ): Promise<HookRun<P>> {
    const hooks = deps.host
      .list()
      .flatMap((entry) =>
        entry.contributes.flatMap((one, index) =>
          one.kind === "hook" && one.point === point
            ? [{ plugin: entry.id, hook: one, index }]
            : [],
        ),
      )
      .sort(
        (a, b) =>
          a.hook.order - b.hook.order ||
          (a.plugin < b.plugin ? -1 : a.plugin > b.plugin ? 1 : 0) ||
          a.index - b.index,
      );

    let current: Record<string, unknown> = { ...input };
    const acc: {
      env?: Record<string, string>;
      args: string[];
      system: string;
      append: string;
      input?: unknown;
      deny?: string;
    } = { args: [], system: "", append: "" };
    const applied: HookApplied[] = [];

    const fail = (
      plugin: string,
      hook: string,
      code: FailureCode,
      message: string,
    ) => deps.failures.record({ plugin, contribution: hook, code, message });
    const log = (plugin: string, text: string) =>
      deps.logs.append(plugin, { source: "backend", level: "log", text });

    for (const { plugin, hook } of hooks) {
      const answered = await deps.backends.ask(
        plugin,
        {
          type: "hook",
          hook: hook.id,
          point,
          input: current,
          deadline_ms: hook.timeout_ms,
        },
        hook.timeout_ms,
      );
      if (!answered.ok) {
        const reason = (
          answered.error.details as { reason?: string } | undefined
        )?.reason;
        // 던진 hook은 `PluginBackends`가 이미 한 번 적었다.
        if (reason === "timeout") {
          await fail(
            plugin,
            hook.id,
            "timeout",
            `hook ${hook.id} did not answer in ${hook.timeout_ms} ms`,
          );
        } else if (reason !== "handler_threw") {
          await fail(
            plugin,
            hook.id,
            "process_exited",
            `hook ${hook.id} could not be asked: the backend is not running`,
          );
        }
        if (hook.on_error === "deny") {
          acc.deny = `plugin ${plugin}가 답하지 않았다`;
          applied.push({ plugin, hook: hook.id, action: "deny" });
          await log(plugin, `hook ${hook.id} ${point}: denied`);
          break;
        }
        applied.push({ plugin, hook: hook.id, action: "pass" });
        continue;
      }

      const raw = answered.value ?? {};
      const invalid: string[] = [];
      const changed: string[] = [];
      const good: Record<string, unknown> = {};
      if (!isRecord(raw)) {
        invalid.push("the answer is not an object");
      } else {
        const shape = HOOK_OUTPUT[point].shape as Record<string, z.ZodType>;
        for (const [key, value] of Object.entries(raw)) {
          const parsed = shape[key]?.safeParse(value);
          if (parsed?.success) good[key] = parsed.data;
          else invalid.push(`field ${key} is wrong`);
        }
      }

      // 이어 붙인 글이 한도를 넘으면 넘게 한 이 hook의 글만 버린다.
      const joined = (
        field: "system" | "append",
        name: string,
        text: string,
      ) => {
        if (text === "") return;
        const next = acc[field] === "" ? text : `${acc[field]}\n${text}`;
        if (bytes(next) > HOOK_TEXT_MAX_BYTES) {
          invalid.push(`${name} would pass ${HOOK_TEXT_MAX_BYTES} bytes`);
          return;
        }
        acc[field] = next;
        changed.push(name);
      };

      if (point === "session.opening") {
        const env = good.env as Record<string, string> | undefined;
        if (env !== undefined) {
          const names = Object.keys(env);
          const locked = names.filter(isLockedEnv);
          if (locked.length > 0) {
            invalid.push(`env ${locked.join(", ")} cannot be changed`);
          }
          const kept = names.filter((name) => !isLockedEnv(name));
          if (kept.length > 0) {
            acc.env = {
              ...acc.env,
              ...Object.fromEntries(kept.map((name) => [name, env[name]!])),
            };
            const keys = current.env_keys as string[];
            current = {
              ...current,
              env_keys: [
                ...keys,
                ...kept.filter((name) => !keys.includes(name)),
              ],
            };
            changed.push("env");
          }
        }
        let args = good.args as string[] | undefined;
        if (options.typed === true && args !== undefined) {
          const loose = args.filter((arg) => !isTypableArg(arg));
          if (loose.length > 0) {
            invalid.push(
              `args ${loose.join(", ")} cannot be typed into a terminal`,
            );
            args = args.filter(isTypableArg);
          }
        }
        if (args !== undefined && args.length > 0) {
          acc.args = [...acc.args, ...args];
          current = {
            ...current,
            args: [...(current.args as string[]), ...args],
          };
          changed.push("args");
        }
        joined("system", "system_append", (good.system_append as string) ?? "");
      } else if (point === "turn.starting") {
        // 어느 plugin의 글인지 첫 줄에 밝힌다. 한 notice에 여럿이 이어 붙는다.
        const text = (good.append as string | undefined) ?? "";
        joined(
          "append",
          "append",
          text === "" ? "" : `plugin ${plugin}\n${text}`,
        );
      } else if ("input" in good) {
        const parsed = options.toolInput?.safeParse(good.input);
        if (parsed?.success) {
          // schema는 맞는지 보는 데만 쓴다. 실제 입력 검사는 실행기가 그 tool의 schema로 다시 한다.
          acc.input = good.input;
          current = { ...current, input: good.input };
          changed.push("input");
        } else {
          invalid.push("input does not match the tool's input schema");
        }
      }

      if (invalid.length > 0) {
        await fail(
          plugin,
          hook.id,
          "result_invalid",
          `hook ${hook.id}: ${invalid.join("; ")}`,
        );
      }
      if (typeof good.deny === "string") {
        acc.deny = `plugin ${plugin}가 막았다: ${good.deny.slice(0, REASON_MAX)}`;
        applied.push({ plugin, hook: hook.id, action: "deny" });
        await log(plugin, `hook ${hook.id} ${point}: denied`);
        break;
      }
      if (changed.length > 0) {
        applied.push({ plugin, hook: hook.id, action: "change" });
        await log(
          plugin,
          `hook ${hook.id} ${point}: changed ${changed.join(", ")}`,
        );
      } else {
        applied.push({ plugin, hook: hook.id, action: "pass" });
      }
    }

    const output = {
      ...(acc.deny === undefined ? {} : { deny: acc.deny }),
      ...(point === "session.opening"
        ? {
            ...(acc.env === undefined ? {} : { env: acc.env }),
            ...(acc.args.length === 0 ? {} : { args: acc.args }),
            ...(acc.system === "" ? {} : { system_append: acc.system }),
          }
        : point === "turn.starting"
          ? acc.append === ""
            ? {}
            : { append: acc.append }
          : "input" in acc
            ? { input: acc.input }
            : {}),
    };
    return { output: output as Output<P>, applied };
  };
}
