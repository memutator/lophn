import assert from "node:assert/strict";
import { test } from "node:test";
import { err, ok } from "../../base/mod.ts";
import type { Id } from "../../protocol/base/ids.ts";
import type { AgentAtWorkspace } from "../../protocol/lophn-agent/mod.ts";
import { parseDeclaration } from "../workflows/declaration.ts";
import {
  type CoordinatorDefinition,
  createCoordinatorService,
} from "./service.ts";

const PROJECT = "prj_01hzzzzzzzzzzzzzzzzzzzzzz1" as Id<"prj">;
const AGENT = {
  agent: "agt_1",
  workspace: { kind: "project", id: PROJECT },
} as unknown as AgentAtWorkspace;

function setup(definition: Partial<CoordinatorDefinition>) {
  const done: string[] = [];
  let sent = "";
  let n = 0;
  const service = createCoordinatorService(
    {
      project: async () => ok({ id: PROJECT, name: "docs" }),
      parse: parseDeclaration,
      definition: async () =>
        ok({
          name: "translate",
          id: "wfl_01hzzzzzzzzzzzzzzzzzzzzzz1",
          folder: "/data/workflows/translate",
          declaration:
            "coordinator: claude\ninputs:\n  locale:\n    type: text\n    label: Locale\n    required: true\n",
          doc: "Translate every catalog.",
          ...definition,
        }),
      agent: async (_project, handle) =>
        handle === "claude"
          ? ok(AGENT)
          : err({ code: "not_found", message: "agent not found" }),
      open: async () => {
        done.push("open");
        return ok(undefined);
      },
      showTab: (_agent, _session, workflow) => done.push(`tab:${workflow}`),
      send: async (_session, _message, text) => {
        done.push("send");
        sent = text;
        return ok(undefined);
      },
      record: async (run) => {
        done.push("record");
        return ok({ ...run, started_at: "2026-12-08T00:00:00.000Z" });
      },
    },
    {
      newId: (prefix: string) => `${prefix}_${String(++n).padStart(26, "0")}`,
    } as never,
  );
  return { service, done, sent: () => sent };
}

// run이 잘못 열리면 사람의 대화와 token이 든다: coordinator가 없는 정의, 지침이 없는 정의, 틀린 입력은 session을 열기 전에 막는다.
test("a coordinator run opens one session with the playbook and inputs, and nothing opens for a definition that is not startable", async () => {
  const good = setup({});
  const started = await good.service.start({
    workflow: "docs/translate",
    inputs: { locale: "ko" },
    text: "",
  });
  assert.ok(started.ok, JSON.stringify(started));
  // 탭은 그 workflow의 desk(정의 id)로 요청한다.
  assert.deepStrictEqual(good.done, [
    "open",
    "record",
    "send",
    "tab:wfl_01hzzzzzzzzzzzzzzzzzzzzzz1",
  ]);
  assert.deepStrictEqual(started.value.inputs, { locale: "ko" });
  assert.match(good.sent(), /Translate every catalog\./);
  assert.match(good.sent(), /"locale": "ko"/);
  assert.match(good.sent(), /\/data\/workflows\/translate/);

  for (const [definition, inputs, code] of [
    [{ declaration: "steps: {}\n" }, { locale: "ko" }, "conflict"],
    [{ doc: null }, { locale: "ko" }, "conflict"],
    [{}, {}, "invalid_input"],
    [{ declaration: "coordinator: nobody\n" }, {}, "not_found"],
  ] as const) {
    const bad = setup(definition);
    const refused = await bad.service.start({
      workflow: "docs/translate",
      inputs,
      text: "",
    });
    assert.ok(
      !refused.ok && refused.error.code === code,
      JSON.stringify(refused),
    );
    assert.deepStrictEqual(bad.done, []);
  }
});
