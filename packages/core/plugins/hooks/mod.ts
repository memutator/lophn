import { z } from "zod";
import { err, ok } from "../../../base/mod.ts";
import { AGENT_RUNTIME_PRINCIPAL } from "../../../protocol/lophn-agent/turn-blobs.ts";
import { HOOK_INPUT, pluginsHook } from "../../../protocol/plugins/mod.ts";
import type { MemoryHandler } from "../../server/mod.ts";
import { type HookDeps, type HookRun, runHooks } from "./run.ts";

export type { HookApplied, HookDeps, HookRun } from "./run.ts";
export { isTypableArg, runHooks } from "./run.ts";

type SessionOpeningInput = z.infer<(typeof HOOK_INPUT)["session.opening"]>;
type TurnStartingInput = z.infer<(typeof HOOK_INPUT)["turn.starting"]>;
type ToolBeforeInput = z.infer<(typeof HOOK_INPUT)["tool.before"]>;

// 세 지점을 부르는 쪽(lophn agent의 loop, harness 탭·background)이 쓰는 port다. 실패는 안에서 hook마다 `on_error`로 정해
// 늘 답이 있다. `deny`가 있으면 부른 쪽이 그 일을 하지 않고 그 글을 까닭으로 보인다.
export type PluginHooks = {
  // session마다 한 번 묻고 그 session의 값으로 둔다(core 메모리, core가 다시 뜨면 한 번 더 묻는다). `typed`는 인자가 터미널에 치는 줄에
  // 붙는 때다(글자 규칙을 지난 인자만 남긴다).
  sessionOpening(
    input: SessionOpeningInput,
    options?: { typed?: boolean },
  ): Promise<HookRun<"session.opening">>;
  turnStarting(input: TurnStartingInput): Promise<HookRun<"turn.starting">>;
  // `toolInput`은 그 tool의 입력 schema다. 이 schema에 맞지 않는 고침은 버린다.
  toolBefore(
    input: ToolBeforeInput,
    toolInput?: z.ZodType,
  ): Promise<HookRun<"tool.before">>;
};

export function createPluginHooks(deps: HookDeps): PluginHooks {
  const run = runHooks(deps);
  const opened = new Map<string, Promise<HookRun<"session.opening">>>();
  return {
    sessionOpening(input, options) {
      const held = opened.get(input.session);
      if (held !== undefined) return held;
      const asked = run("session.opening", input, options);
      opened.set(input.session, asked);
      return asked;
    },
    turnStarting: (input) => run("turn.starting", input),
    toolBefore: (input, toolInput) =>
      run("tool.before", input, toolInput === undefined ? {} : { toolInput }),
  };
}

// `plugins/hook`: lophn agent의 loop는 agent runtime 자식 process에서 돌아 core 안의 hook runner를 직접 부르지 못한다.
// agent runtime의 machine 자격만 부른다.
export function createHookHandler(hooks: PluginHooks): MemoryHandler {
  return async (who, raw) => {
    if (who.actor !== "machine" || who.principal !== AGENT_RUNTIME_PRINCIPAL) {
      return err({
        code: "forbidden",
        message: "only the agent runtime may ask hooks",
      });
    }
    const parsed = pluginsHook.input.safeParse(raw);
    if (!parsed.success) {
      return err({ code: "invalid_input", message: "not a hook request" });
    }
    const request = parsed.data;
    switch (request.point) {
      case "session.opening":
        return ok(await hooks.sessionOpening(request.input));
      case "turn.starting":
        return ok(await hooks.turnStarting(request.input));
      case "tool.before": {
        let schema: z.ZodType | undefined;
        if (request.tool_input_schema !== undefined) {
          try {
            schema = z.fromJSONSchema(request.tool_input_schema as never);
          } catch {
            return err({
              code: "invalid_input",
              message: "tool_input_schema is not a JSON Schema",
            });
          }
        }
        return ok(await hooks.toolBefore(request.input, schema));
      }
    }
  };
}
