import assert from "node:assert/strict";
import { test } from "node:test";
import type { PluginEntry } from "../../../protocol/plugins/mod.ts";
import {
  type DeliveredEvent,
  deliverable,
  pluginSubscriptions,
} from "./deliver.ts";

function event(over: Partial<DeliveredEvent>): DeliveredEvent {
  return {
    publisher: "lophn",
    source: "lophn",
    event: "turn.ended",
    payload: { workspace: null },
    ...over,
  };
}

test("a machine plugin does not get app-only, other-machine or app-published events", () => {
  const cases: [string, DeliveredEvent, boolean][] = [
    ["home turn.ended", event({}), true],
    [
      "session.started in a project",
      event({
        event: "session.started",
        payload: {
          workspace: { kind: "project", id: "prj_bbbbbbbbbbbbbbbbbbbbbbbb" },
        },
      }),
      true,
    ],
    ["app-only name", event({ event: "call.settled", payload: {} }), false],
    [
      "other machine",
      event({ machine: "mch_aaaaaaaaaaaaaaaaaaaaaaaa" as never }),
      false,
    ],
    [
      "published by an app",
      event({
        publisher: "app_aaaaaaaaaaaaaaaaaaaaaaaa" as never,
        source: "notes",
      }),
      false,
    ],
  ];
  for (const [name, one, expected] of cases) {
    assert.equal(deliverable(one), expected, name);
  }
});

test("a subscription to an unlistenable name is set aside and the plugin's other subscription stays", () => {
  const entry = {
    id: "notes",
    state: "on",
    sha256: "abc",
    contributes: [
      { kind: "subscription", id: "bad", event: "call.settled" },
      { kind: "subscription", id: "unknown", event: "nope.nothing" },
      { kind: "subscription", id: "good", event: "turn.ended" },
    ],
  } as unknown as PluginEntry;
  const { table, invalid } = pluginSubscriptions([entry]);
  assert.deepEqual(
    table.map((line) => line.contribution),
    ["good"],
  );
  assert.deepEqual(
    invalid.map((line) => line.contribution),
    ["bad", "unknown"],
  );
});
