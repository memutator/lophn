import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import type {
  SlotName,
  SlotRegistration,
} from "../../../protocol/plugins/mod.ts";
import { checkProps } from "../plugins/call.ts";
import {
  PluginSessionScope,
  PluginSlotMetadataBoundary,
  pluginSessionScopeOf,
  useSlotSessionMetadata,
} from "../plugins/session-metadata.ts";
import {
  pickAgentOrHarnessRegistration,
  slotSessionOf,
  slotWorkspaceOfKey,
} from "./slot-session.ts";

const FRAME_SLOTS: readonly SlotName[] = [
  "conversation.header_button",
  "conversation.dock_card",
  "conversation.composer_pill",
  "conversation.status_item",
];

// 이 값이 한 칸이라도 틀리면 틀 slot의 모든 plugin 항목이 말없이 `props_invalid`로 빠진다.
test("대화 화면이 plugin에 주는 session 값은 틀 slot 넷의 받는 값 schema를 지난다", () => {
  const workspaces = [
    "home",
    "prj_01h455vb4pex5v6nkc6gd5f016",
    "app_01h455vb4pex5v6nkc6gd5f016",
    null,
  ];
  for (const harness of [null, "claude"]) {
    for (const key of workspaces) {
      for (const machine of [null, "mch_laptop"]) {
        const session = slotSessionOf({
          session: "ses_01h455vb4pex5v6nkc6gd5f016",
          harness,
          workspace: slotWorkspaceOfKey(key),
          machine,
        });
        assert.notEqual(session, null);
        for (const slot of FRAME_SLOTS) {
          assert.equal(
            checkProps(slot, { session, settings: {} }),
            null,
            `${slot} ${harness} ${key} ${machine}`,
          );
        }
      }
    }
  }
  assert.deepEqual(slotWorkspaceOfKey("home"), { kind: "home", id: "home" });
  assert.equal(
    slotSessionOf({
      session: null,
      harness: null,
      workspace: null,
      machine: null,
    }),
    null,
  );
});

test("conversation.background는 새 대화(session null)와 열린 세션 모두 props schema를 지나고 agent > harness > 기본 순으로 고른다", () => {
  for (const harness of [null, "claude"]) {
    for (const sessionId of [null, "ses_01h455vb4pex5v6nkc6gd5f016"]) {
      const workspace = slotWorkspaceOfKey("prj_01h455vb4pex5v6nkc6gd5f016");
      const session = slotSessionOf({
        session: sessionId,
        harness,
        workspace,
        machine: null,
      });
      assert.equal(
        checkProps("conversation.background", {
          session,
          harness,
          agent: { id: "coding_claude", name: "Claude" },
          workspace,
          machine: null,
          settings: {},
        }),
        null,
        `${harness} ${sessionId}`,
      );
    }
  }

  const reg = (id: string, key?: string): SlotRegistration => ({
    slot: "conversation.background",
    owner: { kind: "plugin", plugin: "demo", sha256: "a".repeat(64) },
    contribution: id,
    priority: 100,
    ...(key === undefined ? {} : { key }),
    render: () => null,
  });

  const claudeOnly = [reg("claude", "harness:claude")];
  assert.equal(
    pickAgentOrHarnessRegistration(claudeOnly, {
      agent: "coding_claude",
      harness: "claude",
    })?.contribution,
    "claude",
  );
  assert.equal(
    pickAgentOrHarnessRegistration(claudeOnly, {
      agent: "coding_codex",
      harness: "codex",
    }),
    undefined,
  );
  assert.equal(
    pickAgentOrHarnessRegistration(claudeOnly, {
      agent: "lophn",
      harness: null,
    }),
    undefined,
  );

  const tiered = [
    reg("fallback"),
    reg("claude", "harness:claude"),
    reg("agent", "agent:coding_claude"),
  ];
  assert.equal(
    pickAgentOrHarnessRegistration(tiered, {
      agent: "coding_claude",
      harness: "claude",
    })?.contribution,
    "agent",
  );
  assert.equal(
    pickAgentOrHarnessRegistration(tiered, {
      agent: "other",
      harness: "claude",
    })?.contribution,
    "claude",
  );
  assert.equal(
    pickAgentOrHarnessRegistration(tiered, {
      agent: "lophn",
      harness: null,
    })?.contribution,
    "fallback",
  );
});

test("slot metadata is confined to the machine plugin's actual session", () => {
  const local = slotSessionOf({
    session: "ses_current",
    harness: null,
    workspace: { kind: "home", id: "home" },
    machine: null,
  });
  const remote = slotSessionOf({
    session: "ses_current",
    harness: "codex",
    workspace: { kind: "project", id: "other" },
    machine: "mch_remote",
  });
  assert.ok(local && remote);
  const seen: ReturnType<typeof useSlotSessionMetadata>[] = [];
  const Read = () => {
    seen.push(useSlotSessionMetadata());
    return null;
  };
  const read = createElement(Read);
  const scoped = (
    owner: SlotRegistration["owner"]["kind"],
    session: unknown,
    children: ReactNode = read,
  ) => createElement(PluginSlotMetadataBoundary, { owner, session, children });
  const show = (
    scope: ReturnType<typeof pluginSessionScopeOf>,
    children: ReturnType<typeof scoped>,
  ) =>
    renderToStaticMarkup(
      createElement(PluginSessionScope.Provider, { value: scope }, children),
    );

  show(pluginSessionScopeOf(local, "First"), scoped("plugin", local));
  show(pluginSessionScopeOf(local, "Renamed"), scoped("plugin", local));
  show(pluginSessionScopeOf(remote, null), scoped("plugin", remote));
  show(pluginSessionScopeOf(remote, "Remote"), scoped("plugin", local));
  show(pluginSessionScopeOf(remote, "Remote"), scoped("plugin", { ...remote }));
  show(pluginSessionScopeOf(remote, "Remote"), scoped("plugin", undefined));
  show(pluginSessionScopeOf(remote, "Remote"), scoped("app", remote));
  show(
    pluginSessionScopeOf(remote, "Remote"),
    scoped("plugin", remote, scoped("app", remote)),
  );
  show(
    pluginSessionScopeOf(local, "Receiving thread"),
    scoped(
      "plugin",
      local,
      createElement(
        PluginSessionScope.Provider,
        { value: pluginSessionScopeOf(remote, "Sending thread") },
        scoped("plugin", remote),
      ),
    ),
  );
  show(null, scoped("plugin", remote));
  renderToStaticMarkup(read);

  assert.deepEqual(seen, [
    { title: "First", kind: "lophn", harness: null },
    { title: "Renamed", kind: "lophn", harness: null },
    { title: null, kind: "coding", harness: "codex" },
    null,
    null,
    null,
    null,
    null,
    { title: "Sending thread", kind: "coding", harness: "codex" },
    null,
    null,
  ]);
  assert.ok(Object.isFrozen(seen[0]));
});
