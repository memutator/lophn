import assert from "node:assert/strict";
import { test } from "node:test";
import { err, ok } from "../../base/mod.ts";
import { createPlaces } from "./place.ts";

// harness가 부른 `lophn`이 agent인지 사람인지는 자리가 가른다: 자리의 기록이 harness session이면 agent, 아니면 사람이다. 자리는 turn을 보지 않는다.
// 깨지면 사람의 호출이 agent가 되거나, 자리가 풀린 뒤에도 그 session의 agent 자격이 남는다.
function setup() {
  const bound = new Map<string, string>();
  const bindListeners: ((event: {
    terminal: string;
    session: string;
  }) => void)[] = [];
  const releaseListeners: ((event: {
    terminal: string;
    session: string;
  }) => void)[] = [];
  const gui = new Set<string>();
  const ended: string[] = [];
  let failing: string | null = null;
  const places = createPlaces({
    members: () => ({
      personTurn: () => "trn_1",
      agent: async (session) =>
        failing === null
          ? ok(`tok_${session}`)
          : err({ code: "unavailable", message: failing }),
      end() {},
      endSession: (session) => void ended.push(session),
    }),
    records: {
      recordOf: (terminal) => bound.get(terminal) ?? null,
      onBound: (listener) => {
        bindListeners.push(listener);
        return () => {};
      },
      onReleased: (listener) => {
        releaseListeners.push(listener);
        return () => {};
      },
    },
    guiOwns: (terminal) => gui.has(terminal),
  });
  return {
    places,
    bind(terminal: string, session: string) {
      bound.set(terminal, session);
      for (const listener of bindListeners) listener({ terminal, session });
    },
    release(terminal: string, session: string) {
      bound.delete(terminal);
      for (const listener of releaseListeners) listener({ terminal, session });
    },
    gui,
    ended,
    fail(message: string | null) {
      failing = message;
    },
  };
}

test("a tab bound to a harness session is that session's agent, whether or not a turn runs", async () => {
  const kit = setup();
  kit.bind("trm_1", "ses_1");
  assert.deepEqual(await kit.places.token("trm_1"), ok("tok_ses_1"));
  kit.places.started("trm_1");
  assert.deepEqual(await kit.places.token("trm_1"), ok("tok_ses_1"));
  kit.places.ended("trm_1");
  assert.deepEqual(await kit.places.token("trm_1"), ok("tok_ses_1"));
});

test("a place with no record is the person's, and a ses_ place is its session's agent", async () => {
  const kit = setup();
  assert.deepEqual(await kit.places.token("trm_unbound"), ok(null));
  assert.deepEqual(await kit.places.token("nonsense"), ok(null));
  assert.deepEqual(
    await kit.places.token("ses_background"),
    ok("tok_ses_background"),
  );
});

test("a background run and a GUI tab member are agents by their place alone", async () => {
  const kit = setup();
  kit.gui.add("trm_gui");
  kit.bind("trm_gui", "ses_gui");
  assert.deepEqual(await kit.places.token("trm_gui"), ok("tok_ses_gui"));
});

test("a credential that cannot be issued fails the call with its code and the place, and never falls back to the person", async () => {
  const kit = setup();
  kit.bind("trm_1", "ses_9");
  kit.fail("the harness agent is down");
  const failed = await kit.places.token("trm_1");
  assert.equal(failed.ok, false);
  assert.equal(!failed.ok && failed.error.code, "unavailable");
  assert.match(
    !failed.ok ? failed.error.message : "",
    /trm_1.*ses_9.*the harness agent is down/,
  );
});

test("when a tab lets go of its session, that session's agent credential ends", () => {
  const kit = setup();
  kit.bind("trm_1", "ses_1");
  kit.release("trm_1", "ses_1");
  assert.deepEqual(kit.ended, ["ses_1"]);
});
