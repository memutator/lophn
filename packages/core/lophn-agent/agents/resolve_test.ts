import assert from "node:assert/strict";
import { test } from "node:test";
import {
  LOPHN_AGENT_NAME,
  LOPHN_HOME_ID,
} from "../../../protocol/lophn-agent/mod.ts";
import type { AgentFileDefinition } from "./definition-file.ts";
import { resolveAgent } from "./resolve.ts";

const TOOLS = ["file.read", "ticket.list"];
const PROJECT = "prj_00000000000000000000000001";
const AGENT = "agt_00000000000000000000000001";
const MODEL = {
  provider: "pvd_00000000000000000000000001",
  model_name: "m",
  option_values: {},
} as const;

const resolve = (definition: AgentFileDefinition) =>
  resolveAgent({
    agent: AGENT,
    workspace: { kind: "project", id: PROJECT },
    called_from: null,
    definition,
    name: { value: definition.name, source: "agent" },
    global_model: MODEL,
    session_model: null,
    environment: { skills: [{ name: "s", can_disable: true }], mcp: [] },
    tools: TOOLS,
  });

test("custom은 고른 tool 이름을 picks로, 고른 skill만 skills로 갖는다. workspace 종류 tool 목록은 그대로다", async () => {
  const custom = await resolve({
    handle: "reviewer",
    name: "reviewer",
    body: "review",
    runtime: "custom",
    tools: ["file.read", "file.write", "mcp__x__y"],
  });
  assert.ok(custom.ok);
  assert.equal(custom.value.runtime, "custom");
  assert.deepEqual(custom.value.picks, [
    "file.read",
    "file.write",
    "mcp__x__y",
  ]);
  assert.deepEqual(custom.value.skills, []);
  assert.deepEqual(custom.value.tools, TOOLS);

  const withSkill = await resolve({
    handle: "reviewer",
    name: "reviewer",
    body: "review",
    runtime: "custom",
    tools: ["file.read"],
    skills: ["s", "missing"],
  });
  assert.ok(withSkill.ok);
  assert.deepEqual(withSkill.value.skills, ["s"]);
  assert.deepEqual(withSkill.value.picks, ["file.read", "skill.read"]);

  const plain = await resolve({
    handle: "reviewer",
    name: "reviewer",
    body: "review",
  });
  assert.ok(plain.ok);
  assert.equal(plain.value.runtime, "lophn");
  assert.deepEqual(plain.value.picks, []);
  assert.deepEqual(plain.value.skills, ["s"]);

  const lophn = await resolveAgent({
    agent: LOPHN_HOME_ID,
    workspace: null,
    called_from: null,
    definition: null,
    name: { value: LOPHN_AGENT_NAME, source: "global" },
    global_model: MODEL,
    session_model: null,
    environment: { skills: [], mcp: [] },
    tools: TOOLS,
  });
  assert.ok(lophn.ok);
  assert.equal(lophn.value.runtime, "lophn");
});
