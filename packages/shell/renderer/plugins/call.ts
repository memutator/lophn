// 경계의 값을 두 방향 다 검사한다: lophn이 plugin에 주는 값(받는 값)과 plugin이 돌려주는 값(결과).
// 갈래는 잡은 자리가 정한다(`protocol/plugins/failures.ts`): 받는 값이 틀리면 `host`/`props_invalid`,
// plugin이 던지면 `plugin`/`handler_threw`, 결과가 틀리면 `contract`/`result_invalid`다.
import type { z } from "zod";

import { err, ok, type Result } from "../../../base/mod.ts";
import {
  SLOTS,
  type SlotName,
  type SlotRegistration,
} from "../../../protocol/plugins/mod.ts";
import type { PluginRender } from "./converters.ts";
import type { RegistryFailure, SlotRegistry } from "./registry.ts";

// issue 몇 줄이면 어디가 틀렸는지 알 수 있다.
function messageOf(prefix: string, error: z.ZodError): string {
  return `${prefix}: ${error.issues
    .slice(0, 5)
    .map((issue) => `${issue.path.join(".") || "(root)"} ${issue.message}`)
    .join("; ")}`;
}

/** 받는 값 schema가 `settings`를 받는 slot이면 true다. 받지 않는 slot에 더하면 strict schema가 거절한다. */
export function takesSettings(slot: SlotName): boolean {
  const schema = SLOTS[slot].props as { shape?: Record<string, unknown> };
  return schema.shape !== undefined && "settings" in schema.shape;
}

/** `SLOTS[slot]`의 받는 값 schema로 본다. 틀리면 `host`/`props_invalid`다. */
export function checkProps(
  slot: SlotName,
  props: unknown,
): RegistryFailure | null {
  const parsed = SLOTS[slot].props.safeParse(props);
  return parsed.success
    ? null
    : {
        code: "props_invalid",
        message: messageOf(`${slot} props`, parsed.error),
      };
}

const stackOf = (thrown: unknown): string | null =>
  thrown instanceof Error ? (thrown.stack ?? null) : null;

const isThenable = (value: unknown): value is PromiseLike<unknown> =>
  typeof (value as { then?: unknown } | null)?.then === "function";

/**
 * plugin 등록이 낸 함수(command handler, `sidebar_view`)를 부른다. 동기로 끝난다.
 * 입력이 틀리면 plugin을 부르지 않고, 던지면, 결과가 틀리면 `registry.fail`을 거쳐 오류로 돌려준다.
 * `resultSchema`가 없으면 결과를 보지 않는다: handler가 Promise를 돌려주면 reject만 `handler_threw`로 올린다.
 */
export function runPluginFunction(options: {
  registry: SlotRegistry;
  registration: SlotRegistration;
  input: unknown;
  inputSchema: z.ZodType;
  resultSchema?: z.ZodType;
}): Result<unknown> {
  const { registry, registration, resultSchema } = options;
  const fail = (
    failure: RegistryFailure,
    code: "invalid_input" | "internal",
  ) => {
    registry.fail(registration, failure);
    return err({ code, message: failure.message });
  };
  const input = options.inputSchema.safeParse(options.input);
  if (!input.success) {
    return fail(
      {
        code: "props_invalid",
        message: messageOf(`${registration.contribution} input`, input.error),
      },
      "invalid_input",
    );
  }
  const run = (registration.render as PluginRender).value;
  let value: unknown;
  try {
    value = (run as (input: unknown) => unknown)(options.input);
  } catch (thrown) {
    return fail(
      {
        code: "handler_threw",
        message: thrown instanceof Error ? thrown.message : String(thrown),
        trace: stackOf(thrown),
      },
      "internal",
    );
  }
  if (resultSchema === undefined) {
    if (isThenable(value)) {
      value.then(undefined, (thrown) =>
        registry.fail(registration, {
          code: "handler_threw",
          message: thrown instanceof Error ? thrown.message : String(thrown),
          trace: stackOf(thrown),
        }),
      );
    }
    return ok(value);
  }
  // Promise를 돌려주면 schema가 거절한다. 나중의 reject가 처리되지 않은 채 남지 않게 한다.
  if (isThenable(value)) value.then(undefined, () => {});
  const result = resultSchema.safeParse(value);
  return result.success
    ? ok(result.data)
    : fail(
        {
          code: "result_invalid",
          message: messageOf(
            `${registration.contribution} result`,
            result.error,
          ),
        },
        "internal",
      );
}
