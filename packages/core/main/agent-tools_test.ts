import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";
import { ok } from "../../base/mod.ts";
import { appConnectSource, appCreate } from "../../protocol/apps/apps.ts";
import { packagePublish } from "../../protocol/apps/package-routes.ts";
import { previewsStart } from "../../protocol/apps/previews.ts";
import {
  releaseActivate,
  releasePrepare,
} from "../../protocol/apps/releases.ts";
import { jobCreate } from "../../protocol/jobs/mod.ts";
import { workspaceToolNames } from "../../protocol/lophn-agent/tool-lists.ts";
import { WORKSPACE_KINDS } from "../../protocol/lophn-agent/workspaces.ts";
import { runStart } from "../../protocol/runs/mod.ts";
import {
  agentConditions,
  workspaceOperations,
} from "../agent-workspaces/credentials.ts";
import { FILE_HOOKS } from "../agent-workspaces/hooks.ts";
import { resolveAgent } from "../lophn-agent/agents/resolve.ts";
import {
  runnableTools,
  visibleTools,
} from "../lophn-agent/run-loop/prepare.ts";
import { dispatchTarget } from "../lophn-agent/tools/dispatch.ts";
import { commandTools } from "../lophn-agent/tools/lophn/command-tool.ts";
import {
  definitionHash,
  selectTools,
  type ToolContext,
} from "../lophn-agent/tools/mod.ts";
import { buildWireTable } from "../lophn-agent/tools/wire.ts";
import { executeToolCall } from "../lophn-agent/tools/work.ts";
import { parseLimitedJson } from "../server/request.ts";
import { agentTools } from "./agent-tools.ts";

// agent credential 상한은 core가 대조하는 route 이름이어야 한다. tool 이름이면 command가 forbidden이다.
test("release·publish·preview·소스 연결 route는 app 종류의 credential 상한에만 있고, app workspace session의 credential은 그 앱 하나에 묶인다", () => {
  const definitions = agentTools({ file: FILE_HOOKS });
  const app = workspaceOperations("app", definitions);
  const project = workspaceOperations("project", definitions);
  const home = workspaceOperations("home", definitions);
  for (const route of [
    appConnectSource,
    packagePublish,
    releasePrepare,
    releaseActivate,
    previewsStart,
  ]) {
    assert.ok(app.includes(route.name), route.name);
    assert.ok(!project.includes(route.name), route.name);
    assert.ok(!home.includes(route.name), route.name);
  }
  assert.deepStrictEqual(appConnectSource.name, "app.connect_source");
  assert.ok(!app.includes("app.link_source"));
  const ids = { session: "s", turn: "t", process: "p" };
  const inApp = agentConditions({
    ...ids,
    workspace: { kind: "app", id: "app_1" },
  });
  assert.deepStrictEqual(inApp.app, "app_1");
  assert.ok(!("project" in inApp));
  const inProject = agentConditions({
    ...ids,
    workspace: { kind: "project", id: "prj_1" },
  });
  assert.deepStrictEqual(inProject.project, "prj_1");
  assert.ok(!("app" in inProject));
  const atHome = agentConditions({ ...ids, workspace: null });
  assert.ok(!("app" in atHome));
  assert.ok(!("project" in atHome));
});

// selectTools는 정의 없는 이름을 조용히 건너뛴다. 어긋나면 agent가 그 tool을 말없이 못 본다.
test("workspace 종류 목록의 모든 이름에 정의가 있고 모든 정의가 어느 목록에 있다", () => {
  const defined = new Set(
    agentTools({ file: FILE_HOOKS }).map((tool) => tool.name),
  );
  const listed = new Set(
    WORKSPACE_KINDS.flatMap((kind) => workspaceToolNames(kind)),
  );
  assert.deepStrictEqual(
    [...listed].filter((name) => !defined.has(name)),
    [],
  );
  assert.deepStrictEqual(
    [...defined].filter((name) => !listed.has(name)),
    [],
  );
});

// Model에 보이는 tool과 실행 시에만 드러나는 CLI 명령 모두 호출을 기록할 수 있어야 한다.
test("내장 tool과 CLI 명령의 입력이 JSON Schema로 바뀌고 호출 판을 계산한다", async () => {
  const failed: string[] = [];
  const tools = [
    ...agentTools({ file: FILE_HOOKS }),
    ...WORKSPACE_KINDS.flatMap((kind) => commandTools(kind)),
  ];
  for (const tool of new Map(tools.map((tool) => [tool.name, tool])).values()) {
    try {
      await definitionHash(tool);
    } catch {
      failed.push(tool.name);
    }
  }
  assert.deepStrictEqual(failed, []);
});

test("UI 명령의 plugin hook은 유효한 입력을 받고 A2UI 구조가 틀린 입력을 거절한다", () => {
  const tools = commandTools("home");
  const valid = { surfaceId: "pick", dataModel: { choice: "a" } };
  const invalid = { ...valid, dataModel: 42 };
  const show = (createSurface: unknown) => ({
    messages: [{ version: "1.0", createSurface }],
  });
  const cases = [
    {
      name: "ui.show",
      valid: show(valid),
      invalid: show(invalid),
    },
    {
      name: "ui.update",
      valid: {
        surface_id: "pick",
        components: [
          {
            id: "root",
            component: "Text",
            "@accessibility": {
              label: {
                "@call": "formatString",
                args: { values: [{ "@path": "/choice" }] },
              },
            },
          },
        ],
      },
      invalid: { surface_id: "pick", components: [42] },
    },
  ];
  for (const entry of cases) {
    const command = tools.find((tool) => tool.name === entry.name);
    assert.ok(command?.inputSchema, entry.name);
    const request = parseLimitedJson(
      new TextEncoder().encode(
        JSON.stringify({
          point: "tool.before",
          input: { tool: entry.name, input: entry.valid },
          tool_input_schema: command.inputSchema,
        }),
      ),
    );
    assert.ok(request.ok, entry.name);
    const checker = z.fromJSONSchema(command.inputSchema as never);
    assert.ok(checker.safeParse(entry.valid).success, entry.name);
    assert.ok(!checker.safeParse(entry.invalid).success, entry.name);
  }
});

// `lophn` tool은 그 session의 workspace 종류가 부를 수 없는 명령을 실행하지 않고, agent credential 상한에도 그 route가 없어야 한다.
// 명령 표의 workspace 종류 칸 하나가 두 곳(실행 목록, credential 상한)을 정한다.
test("lophn tool은 workspace 종류에 허락되지 않은 명령을 실행하지 않고 credential 상한에도 그 route가 없다", async () => {
  const definitions = agentTools({ file: FILE_HOOKS });
  for (const kind of WORKSPACE_KINDS) {
    const calls: unknown[] = [];
    const ctx = {
      kind,
      tool_call: "tcl_1",
      listed: commandTools(kind),
      core: (path: string, body: unknown) => {
        calls.push({ path, body });
        return Promise.resolve(ok({}));
      },
    } as unknown as ToolContext;
    // agent.run은 binary 전용(workspace 종류가 비어 있다)이다.
    const target = dispatchTarget("lophn", {
      args: ["agent", "run", "hello"],
    });
    assert.deepStrictEqual(target.name, "agent_run");
    const denied = await executeToolCall(ctx, target.name, target.input);
    assert.deepStrictEqual(
      [denied.executed, denied.outcome.code],
      [false, "not_found"],
    );
    assert.deepStrictEqual(calls, []);
    const operations = workspaceOperations(kind, definitions);
    assert.ok(!operations.includes(runStart.name), kind);
    assert.ok(operations.includes(jobCreate.name), kind);
  }
});

// 같은 tool call을 다시 보내면 같은 idempotency key로 가야 job이 두 번 생기지 않는다.
test("lophn tool의 write 명령은 tool call id를 idempotency key로 보낸다", async () => {
  const keys: unknown[] = [];
  const ctx = {
    kind: "home",
    tool_call: "tcl_same",
    scope: { read: [] },
    listed: commandTools("home"),
    core: (_path: string, body: { idempotency_key?: unknown }) => {
      keys.push(body.idempotency_key);
      return Promise.resolve(ok({}));
    },
  } as unknown as ToolContext;
  const target = dispatchTarget("lophn", {
    args: [
      "job",
      "create",
      "daily",
      "--every",
      "1d",
      "--missed-policy",
      "run",
      "--action",
      '{"kind":"workflow_start","workflow":"p/w","text":"go"}',
    ],
  });
  assert.deepStrictEqual(target.name, "job_create");
  await executeToolCall(ctx, target.name, target.input);
  await executeToolCall(ctx, target.name, target.input);
  assert.deepStrictEqual(keys, ["tcl_same", "tcl_same"]);
});

// 정의 `memory_write`가 false인 agent는 `lophn` tool로 memory를 쓰지 못한다: 설명에도 실행 목록에도 없고 호출은 실행되지 않는다.
// 이것이 깨지면 사람이 끈 memory 쓰기를 agent가 계속 쓴다.
test("memory_write가 false인 agent의 lophn tool은 memory 쓰기 명령을 싣지도 실행하지도 않는다", async () => {
  const definitions = agentTools({ file: FILE_HOOKS });
  const calls: unknown[] = [];
  const check = async (memoryWrite: boolean) => {
    const visible = visibleTools({
      kind: "project",
      agent: { runtime: "custom", picks: [], memory_write: memoryWrite },
      names: workspaceToolNames("project"),
      definitions,
      inputMedia: [],
      external: [],
    });
    const listed = runnableTools({
      fixed: visible,
      kind: "project",
      current: new Set(visible.map((tool) => tool.name)),
      memoryWrite,
    });
    const ctx = {
      kind: "project",
      tool_call: "tcl_1",
      scope: { read: [] },
      listed,
      core: (path: string, body: unknown) => {
        calls.push({ path, body });
        return Promise.resolve(ok({}));
      },
    } as unknown as ToolContext;
    const target = dispatchTarget("lophn", {
      args: ["agent", "memory", "add", "a note"],
    });
    const ran = await executeToolCall(ctx, target.name, target.input);
    const description = visible.find(
      (tool) => tool.name === "lophn",
    )!.description;
    return { ran, description };
  };

  const off = await check(false);
  assert.deepStrictEqual(off.ran.executed, false);
  assert.deepStrictEqual(calls, []);
  assert.ok(!off.description.includes("agent memory add - "));
  assert.ok(off.description.includes("agent memory - "));
  const on = await check(true);
  assert.deepStrictEqual(on.ran.executed, true);
  assert.ok(on.description.includes("agent memory add - "));
});

// wire 이름이 하나라도 겹치면 그 session의 tool 표 전체가 만들어지지 않아 모든 tool이 "not available"이 된다.
// 내장 tool을 명령으로 옮기고 옛 tool 정의를 지우지 않으면 이렇게 된다.
test("workspace 종류의 tool 목록과 명령 정의의 wire 이름이 겹치지 않는다", () => {
  for (const kind of WORKSPACE_KINDS) {
    const table = buildWireTable([
      ...selectTools(
        workspaceToolNames(kind),
        { input_media: ["image"] },
        agentTools({ file: FILE_HOOKS }),
      ),
      ...commandTools(kind),
    ]);
    assert.ok(table.ok, kind);
  }
});

// custom은 `lophn` tool(그 workspace 종류의 명령 전부)을 늘 받고 내장 tool은 고른 것만 받는다. 목록 밖 이름(notes.add), 고르지 않은
// 내장 tool(shell.run), 고르지 않은 MCP, 목록 밖 명령(project의 app.create)은 tools[]에도 실행 목록에도 없고, credential 상한은 workspace 종류 그대로다.
test("custom은 lophn tool과 고른 내장 tool만 보고 workspace 종류 목록 밖은 보지도 부르지도 못한다", async () => {
  const definitions = agentTools({ file: FILE_HOOKS });
  const picks = ["file.read", "file.write", "notes.add"];
  const calls: unknown[] = [];
  for (const kind of ["home", "project"] as const) {
    const visible = visibleTools({
      kind,
      agent: { runtime: "custom", picks, memory_write: true },
      names: workspaceToolNames(kind),
      definitions,
      inputMedia: ["image"],
      external: [],
    });
    const names = visible.map((tool) => tool.name);
    // home과 project 모두 file.write가 목록 안이라 보인다. 목록 밖 notes.add와 고르지 않은 shell.run·web.fetch는 없다.
    assert.deepStrictEqual(
      [...names].sort(),
      ["file.read", "file.write", "lophn"],
      kind,
    );
    // 설명이 싣는 명령은 lophn runtime이 보는 것과 같다.
    const lophn = visible.find((tool) => tool.name === "lophn")!;
    const same = visibleTools({
      kind,
      agent: { runtime: "lophn", picks: [], memory_write: true },
      names: workspaceToolNames(kind),
      definitions,
      inputMedia: ["image"],
      external: [],
    }).find((tool) => tool.name === "lophn")!;
    assert.deepStrictEqual(lophn.description, same.description, kind);
    assert.ok(lophn.description.includes("tab open - "), kind);
    assert.ok(lophn.description.includes("ask answer"), kind);
    assert.deepStrictEqual(
      lophn.description.includes("app create - "),
      kind === "home",
      kind,
    );

    const listed = runnableTools({
      fixed: visible,
      kind,
      current: new Set(names),
      memoryWrite: true,
    });
    const ctx = {
      kind,
      tool_call: "tcl_1",
      listed,
      core: (path: string, body: unknown) => {
        calls.push({ path, body });
        return Promise.resolve(ok({}));
      },
    } as unknown as ToolContext;
    const tries: [string, unknown][] = [];
    if (kind === "project") {
      tries.push(["lophn", { args: ["app", "create", "x", "y"] }]);
    } else {
      tries.push(["shell_run", { command: "echo hi" }]);
    }
    for (const [name, input] of tries) {
      const target = dispatchTarget(name, input);
      const denied = await executeToolCall(ctx, target.name, target.input);
      assert.deepStrictEqual(denied.executed, false, `${kind} ${name}`);
    }
    assert.deepStrictEqual(calls, []);
    // 고르지 않은 명령도 돈다.
    for (const name of ["ask.answer", "tab.open"]) {
      assert.ok(
        listed.some((tool) => tool.name === name),
        `${kind} ${name}`,
      );
    }

    // credential 상한은 workspace 종류의 것이다: 목록 밖 명령의 route는 없다.
    const operations = workspaceOperations(kind, definitions);
    assert.ok(operations.includes(jobCreate.name), kind);
    assert.deepStrictEqual(
      operations.includes(appCreate.name),
      kind === "home",
    );
  }

  // 고르지 않은 MCP tool은 resolved agent에 닿지 않는다.
  const resolved = await resolveAgent({
    agent: "agt_00000000000000000000000001",
    workspace: null,
    called_from: null,
    definition: {
      handle: "reviewer",
      name: "reviewer",
      body: "review",
      runtime: "custom",
      tools: ["mcp__s__a"],
    },
    global_model: {
      provider: "pvd_00000000000000000000000001",
      model_name: "m",
      option_values: {},
    },
    session_model: null,
    environment: {
      skills: [],
      mcp: [
        { server_name: "s", original_tool: "a" },
        { server_name: "s", original_tool: "b" },
        { server_name: "t", original_tool: "a" },
      ],
    },
    tools: [],
  });
  assert.ok(resolved.ok);
  assert.deepStrictEqual(resolved.value.mcp, [
    { server_name: "s", original_tool: "a" },
  ]);
});
