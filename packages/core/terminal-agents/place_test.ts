import assert from "node:assert/strict";
import { test } from "node:test";
import { ok } from "../../base/mod.ts";
import { createPlaces } from "./place.ts";

// harness가 부른 `lophn`이 agent인지 사람인지는 자리가 가른다. 깨지면 사람의 호출이 agent 범위로 좁아지거나, turn이 끝난 뒤에도
// 그 기록의 agent로 불린다.
function setup() {
  const bound = new Map<string, string>();
  const listeners: ((event: { terminal: string; session: string }) => void)[] =
    [];
  const running = new Map<string, string>();
  let turns = 0;
  const gui = new Set<string>();
  const places = createPlaces({
    members: () => ({
      personTurn(session) {
        const turn = `trn_${++turns}`;
        running.set(session, turn);
        return turn;
      },
      agent: async (session) =>
        ok(running.has(session) ? `tok_${session}` : null),
      end(turn) {
        for (const [session, one] of running) {
          if (one === turn) running.delete(session);
        }
      },
    }),
    records: {
      recordOf: (terminal) => bound.get(terminal) ?? null,
      onBound: (listener) => {
        listeners.push(listener);
        return () => {};
      },
    },
    guiOwns: (terminal) => gui.has(terminal),
  });
  const bind = (terminal: string, session: string) => {
    bound.set(terminal, session);
    for (const listener of listeners) listener({ terminal, session });
  };
  const token = async (place: string) => {
    const found = await places.token(place);
    assert.ok(found.ok);
    return found.value;
  };
  return { places, bind, token, running, gui };
}

test("a tab bound to a record is the agent of that record only while a TUI turn runs", async () => {
  const kit = setup();
  kit.bind("trm_a", "ses_1");
  assert.equal(await kit.token("trm_a"), null);
  kit.places.started("trm_a");
  assert.equal(await kit.token("trm_a"), "tok_ses_1");
  kit.places.ended("trm_a");
  assert.equal(await kit.token("trm_a"), null);
});

test("a turn that starts before the record is bound opens when it binds, and a rebind moves it to the new record", async () => {
  const kit = setup();
  kit.places.started("trm_a");
  assert.equal(await kit.token("trm_a"), null);
  kit.bind("trm_a", "ses_1");
  assert.equal(await kit.token("trm_a"), "tok_ses_1");
  kit.bind("trm_a", "ses_2");
  assert.equal(kit.running.has("ses_1"), false);
  assert.equal(await kit.token("trm_a"), "tok_ses_2");
});

test("a GUI-owned tab is not turned by TUI hooks, and a place that is no tab or record is a person", async () => {
  const kit = setup();
  kit.bind("trm_a", "ses_1");
  kit.gui.add("trm_a");
  kit.places.started("trm_a");
  assert.equal(await kit.token("trm_a"), null);
  // 기록 자리(background 실행)는 그 기록의 turn 상태를 따른다.
  kit.running.set("ses_2", "trn_x");
  assert.equal(await kit.token("ses_2"), "tok_ses_2");
  assert.equal(await kit.token("ses_3"), null);
  assert.equal(await kit.token("trm_unknown"), null);
  assert.equal(await kit.token("nonsense"), null);
});
