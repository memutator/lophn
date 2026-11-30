import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";
import { err, ok, type Result } from "../../../base/mod.ts";
import type { AskMessage } from "../backends.ts";
import { runHooks } from "./run.ts";

type Answer = Result<unknown>;
type Declared = {
  plugin: string;
  hook: string;
  point?: string;
  order?: number;
  on_error?: "pass" | "deny";
  // 물을 때마다 하나씩 꺼낸다. 함수면 받은 입력을 보고 답한다.
  answers: Answer[] | ((message: AskMessage) => Answer);
};

const unavailable = (reason: string): Answer =>
  err({
    code: "unavailable",
    message: reason,
    details: { reason },
  });

// `PluginBackends`는 가짜다. 누구에게 어떤 입력으로 물었는지 `asked`에 남는다.
function setup(declared: Declared[]) {
  const asked: { plugin: string; hook: string; input: unknown }[] = [];
  const failures: { plugin: string | null; code: string }[] = [];
  const logs: { plugin: string; text: string }[] = [];
  const run = runHooks({
    host: {
      list: () =>
        [...new Set(declared.map((one) => one.plugin))].map((plugin) => ({
          id: plugin,
          contributes: declared
            .filter((one) => one.plugin === plugin)
            .map((one) => ({
              kind: "hook",
              id: one.hook,
              point: one.point ?? "session.opening",
              timeout_ms: 2000,
              on_error: one.on_error ?? "pass",
              order: one.order ?? 100,
            })),
        })) as never,
    },
    backends: {
      ask(plugin, message) {
        if (message.type !== "hook") throw new Error("hook only");
        const one = declared.find(
          (d) => d.plugin === plugin && d.hook === message.hook,
        )!;
        asked.push({ plugin, hook: message.hook, input: message.input });
        return Promise.resolve(
          typeof one.answers === "function"
            ? one.answers(message)
            : (one.answers.shift() ?? ok({})),
        );
      },
    },
    failures: {
      record(input) {
        failures.push({ plugin: input.plugin, code: input.code });
        return Promise.resolve({} as never);
      },
    },
    logs: {
      append(plugin, line) {
        logs.push({ plugin, text: line.text });
        return Promise.resolve();
      },
    },
  });
  return { run, asked, failures, logs };
}

const opening = {
  session: "ses_1",
  runtime: "lophn" as const,
  harness: null,
  agent: "agt_1",
  workspace: null,
  cwd: null,
  args: [] as string[],
  env_keys: [] as string[],
};

test("a hook that times out or whose backend is gone blocks only when it chose on_error deny, and no hook after a deny is asked", async () => {
  // pass를 고른 hook은 건너뛰고 뒤 hook을 묻는다. 던진 hook은 이미 backend가 적어서 다시 적지 않는다.
  const skipped = setup([
    { plugin: "a", hook: "h1", order: 1, answers: [unavailable("timeout")] },
    {
      plugin: "b",
      hook: "h2",
      order: 2,
      answers: [unavailable("not_running")],
    },
    { plugin: "c", hook: "h3", order: 3, answers: [unavailable("exited")] },
    {
      plugin: "d",
      hook: "h4",
      order: 4,
      answers: [unavailable("handler_threw")],
    },
    { plugin: "e", hook: "h5", order: 5, answers: [ok({})] },
  ]);
  const passed = await skipped.run("session.opening", opening);
  assert.equal(passed.output.deny, undefined);
  assert.deepEqual(
    passed.applied.map((one) => one.action),
    ["pass", "pass", "pass", "pass", "pass"],
  );
  assert.equal(skipped.asked.length, 5);
  assert.deepEqual(skipped.failures, [
    { plugin: "a", code: "timeout" },
    { plugin: "b", code: "process_exited" },
    { plugin: "c", code: "process_exited" },
  ]);

  // deny를 고른 hook이 막고, 그 뒤 hook(order가 더 큰 것)은 묻지 않는다.
  const blocked = setup([
    {
      plugin: "a",
      hook: "h1",
      order: 1,
      on_error: "deny",
      answers: [unavailable("timeout")],
    },
    { plugin: "b", hook: "h2", order: 2, answers: [ok({})] },
  ]);
  const denied = await blocked.run("session.opening", opening);
  assert.match(denied.output.deny ?? "", /plugin a/);
  assert.deepEqual(
    blocked.asked.map((one) => one.plugin),
    ["a"],
  );

  // 답으로 막은 hook도 같다. order가 같으면 plugin id 순이다.
  const answered = setup([
    { plugin: "b", hook: "h2", answers: [ok({})] },
    { plugin: "a", hook: "h1", answers: [ok({ deny: "no" })] },
  ]);
  const said = await answered.run("session.opening", opening);
  assert.equal(said.output.deny, "plugin a가 막았다: no");
  assert.deepEqual(
    answered.asked.map((one) => one.plugin),
    ["a"],
  );
});

test("a session opening hook cannot change locked env names and the other names pass", async () => {
  const { run, failures } = setup([
    {
      plugin: "a",
      hook: "h1",
      answers: [
        ok({
          env: {
            LOPHN_X: "1",
            LPN_X: "1",
            ELECTRON_RUN_AS_NODE: "1",
            NODE_CHANNEL_FD: "3",
            CLAUDE_CONFIG_DIR: "/tmp/other-account",
            CODEX_HOME: "/tmp/other-account",
            MY_FLAG: "yes",
          },
        }),
      ],
    },
  ]);
  const result = await run("session.opening", opening);
  assert.deepEqual(result.output.env, { MY_FLAG: "yes" });
  assert.deepEqual(failures, [{ plugin: "a", code: "result_invalid" }]);
  assert.equal(result.applied[0]?.action, "change");
});

test("a tool.before input that does not match the tool schema is dropped and a matching one reaches the next hook", async () => {
  const toolInput = z.strictObject({ path: z.string() });
  const base = {
    session: "ses_1",
    turn: "trn_1",
    tool_call: "tcl_1",
    tool: "file.read",
    input: { path: "a" },
  };
  const { run, asked, failures } = setup([
    {
      plugin: "a",
      hook: "h1",
      point: "tool.before",
      order: 1,
      answers: [ok({ input: { path: 1 } })],
    },
    {
      plugin: "b",
      hook: "h2",
      point: "tool.before",
      order: 2,
      answers: [ok({ input: { path: "b" } })],
    },
    { plugin: "c", hook: "h3", point: "tool.before", order: 3, answers: [] },
  ]);
  const result = await run("tool.before", base, { toolInput });
  assert.deepEqual(result.output.input, { path: "b" });
  assert.deepEqual(
    asked.map((one) => (one.input as { input: unknown }).input),
    [{ path: "a" }, { path: "a" }, { path: "b" }],
  );
  assert.deepEqual(failures, [{ plugin: "a", code: "result_invalid" }]);
  assert.deepEqual(
    result.applied.map((one) => one.action),
    ["pass", "change", "pass"],
  );

  // schema를 모르면 고침은 버려진다.
  const none = setup([
    {
      plugin: "a",
      hook: "h1",
      point: "tool.before",
      answers: [ok({ input: { path: "b" } })],
    },
  ]);
  assert.equal((await none.run("tool.before", base)).output.input, undefined);
});
