import assert from "node:assert/strict";
import { test } from "node:test";

import { DEFAULT_HARNESS_CHOICE } from "../../../../../protocol/lophn-agent/agent-values.ts";
import type { AgentDraft } from "../source.ts";
import { copyDefinition, copyHandle } from "./duplicate.ts";
import {
  addRuntimeChoice,
  changeChoiceHarness,
  removeRuntimeChoice,
  renameChoiceKey,
  setDefaultRuntimeChoice,
} from "./runtime-choices.ts";

// 겹치는 handle로 만들면 core가 거절한다. 복제는 겹치지 않는 handle을 먼저 지어야 사람이 고치지 않고 만든다.
test("복제 handle은 쓰인 handle과 겹치지 않고 40자를 넘지 않는다", () => {
  assert.equal(copyHandle("eval", ["lophn"]), "eval-copy");
  assert.equal(copyHandle("Eval", ["eval-copy", "EVAL-COPY-2"]), "eval-copy-3");
  const long = copyHandle("a".repeat(40), []);
  assert.equal(long.length, 40);
  assert.ok(long.endsWith("-copy"));
});

// 다른 agent의 secret 이름을 가리키는 server가 생기면 두 agent가 한 credential을 나눠 쓴다. 올린 이미지 avatar는 그대로 유지해 저장 때 복사한다.
test("복제는 올린 이미지 avatar를 보존하고 agent 층 server의 secret 이름을 새 id로 바꾼다", () => {
  const { definition, imageDropped } = copyDefinition(
    {
      id: "agt_old",
      scope: null,
      runtime: undefined,
      definition: {
        handle: "notes",
        name: "Notes",
        avatar: { kind: "image", image: "avatar.png" },
        body: "Read notes.",
        mcp_servers: [
          {
            name: "docs",
            enabled: true,
            call_timeout_ms: 60_000,
            transport: "http",
            http: {
              url: "https://docs.example.com/mcp",
              headers: {},
              auth: {
                kind: "bearer",
                credential: { secret: "mcp.agt_old.docs" },
              },
            },
          },
        ],
      },
    },
    { name: "Notes copy", handle: "notes-copy", id: "agt_new" },
  );
  assert.equal(imageDropped, false);
  assert.deepStrictEqual(definition.avatar, {
    kind: "image",
    image: "avatar.png",
  });
  assert.equal(definition.body, "Read notes.");
  assert.match(JSON.stringify(definition.mcp_servers), /mcp\.agt_new\.docs/);
  assert.doesNotMatch(JSON.stringify(definition.mcp_servers), /agt_old/);
});

test("복제는 harness runtime의 harness_config·harness_account·harness_choices를 깊은 복사로 보존한다", () => {
  const original = {
    handle: "codex-high",
    name: "Codex High",
    runtime: "codex" as const,
    harness_config: {
      model: "gpt-5.3-codex",
      options: { effort: "high" },
    },
    harness_account: "hac_01h455vb4pex5v6nkc6gd5fd01",
    harness_choices: {
      fast: { harness: "codex", config: { model: "gpt-5.2-codex" } },
    },
    default_harness_choice: "fast",
    open: "tab" as const,
    body: "",
  };
  const { definition } = copyDefinition(
    {
      id: "agt_old",
      scope: null,
      runtime: "codex",
      definition: original,
    },
    { name: "Codex High copy", handle: "codex-high-copy", id: "agt_new" },
  );
  assert.equal(definition.runtime, "codex");
  assert.deepStrictEqual(definition.harness_config, {
    model: "gpt-5.3-codex",
    options: { effort: "high" },
  });
  assert.equal(definition.harness_account, "hac_01h455vb4pex5v6nkc6gd5fd01");
  assert.equal(definition.open, "tab");
  assert.deepStrictEqual(definition.harness_choices, {
    fast: { harness: "codex", config: { model: "gpt-5.2-codex" } },
  });
  assert.equal(definition.default_harness_choice, "fast");
  assert.notEqual(definition.harness_choices, original.harness_choices);
  assert.notEqual(
    definition.harness_config?.options,
    original.harness_config.options,
  );
});

const RUNTIME_BASE: AgentDraft = {
  handle: "builder",
  name: "Builder",
  runtime: "codex",
  harness_config: { model: "gpt-5.4", options: { effort: "high" } },
  harness_account: "hac_work",
  body: "",
};

test("addRuntimeChoice picks the first unused harness and auto-syncs key when its harness changes", () => {
  const first = addRuntimeChoice(RUNTIME_BASE, "codex", [
    "codex",
    "claude-code",
    "antigravity",
  ]);
  assert.equal(first.key, "claude-code");
  assert.deepStrictEqual(first.definition.harness_choices, {
    "claude-code": { harness: "claude-code" },
  });

  const asDefault = setDefaultRuntimeChoice(first.definition, "claude-code");
  const changed = changeChoiceHarness(asDefault, "claude-code", "antigravity");
  assert.equal(changed.key, "antigravity");
  assert.deepStrictEqual(changed.definition.harness_choices, {
    antigravity: { harness: "antigravity" },
  });
  assert.equal(changed.definition.default_harness_choice, "antigravity");

  const second = addRuntimeChoice(changed.definition, "codex", [
    "codex",
    "antigravity",
  ]);
  assert.equal(second.key, "codex");
  const third = addRuntimeChoice(second.definition, "codex", [
    "codex",
    "antigravity",
  ]);
  assert.equal(third.key, "codex-2");
});

test("renameChoiceKey keeps order, updates default_harness_choice, and preserves custom key on harness change", () => {
  const start: AgentDraft = {
    ...RUNTIME_BASE,
    harness_choices: {
      "claude-code": { harness: "claude-code", config: { model: "opus" } },
      antigravity: { harness: "antigravity" },
    },
    default_harness_choice: "claude-code",
  };
  assert.deepStrictEqual(renameChoiceKey(start, "claude-code", "default"), {
    ok: false,
    reason: "invalid",
  });
  assert.deepStrictEqual(renameChoiceKey(start, "claude-code", "antigravity"), {
    ok: false,
    reason: "duplicate",
  });

  const renamed = renameChoiceKey(start, "claude-code", "fast");
  assert.equal(renamed.ok, true);
  assert.deepStrictEqual(
    Object.keys(renamed.definition.harness_choices ?? {}),
    ["fast", "antigravity"],
  );
  assert.equal(renamed.definition.default_harness_choice, "fast");

  const switched = changeChoiceHarness(renamed.definition, "fast", "codex");
  assert.equal(switched.key, "fast");
  assert.equal(switched.definition.harness_choices?.fast?.harness, "codex");
  assert.equal(switched.definition.harness_choices?.fast?.config, undefined);
});

test("removeRuntimeChoice promotes the next runtime when removing primary and preserves unaffected default", () => {
  const three: AgentDraft = {
    ...RUNTIME_BASE,
    harness_choices: {
      "claude-code": { harness: "claude-code", config: { model: "opus" } },
      antigravity: { harness: "antigravity" },
    },
    default_harness_choice: "antigravity",
  };
  const afterPrimaryRemoved = removeRuntimeChoice(
    three,
    DEFAULT_HARNESS_CHOICE,
  );
  assert.equal(afterPrimaryRemoved.runtime, "claude-code");
  assert.deepStrictEqual(afterPrimaryRemoved.harness_config, { model: "opus" });
  assert.equal(afterPrimaryRemoved.harness_account, undefined);
  assert.deepStrictEqual(afterPrimaryRemoved.harness_choices, {
    antigravity: { harness: "antigravity" },
  });
  assert.equal(afterPrimaryRemoved.default_harness_choice, "antigravity");

  const lastOne = removeRuntimeChoice(
    afterPrimaryRemoved,
    DEFAULT_HARNESS_CHOICE,
  );
  assert.equal(lastOne.runtime, "antigravity");
  assert.equal(lastOne.harness_choices, undefined);
  assert.equal(lastOne.default_harness_choice, undefined);

  assert.strictEqual(
    removeRuntimeChoice(lastOne, DEFAULT_HARNESS_CHOICE),
    lastOne,
  );
});
