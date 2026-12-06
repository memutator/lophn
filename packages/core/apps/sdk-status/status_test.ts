import assert from "node:assert/strict";
import { test } from "node:test";
import type { AppSdkStatus } from "../../../protocol/apps/sdk-status.ts";
import { countSdkUpdates } from "./detect.ts";
import {
  elsewhereOf,
  refuseReleasedElsewhere,
  type SdkPeer,
  sdkEntry,
} from "./status.ts";

// 필수/가능을 가르는 경계다. 틀리면 못 뜨는 앱을 알리지 않거나 멀쩡한 앱에 필수를 띄운다.
test("a pin below the support floor is required, above it but old is available, and notes cover pinned to current", () => {
  const installed = { current: "4.0.0", supportedFrom: "3.0.0" };
  const notes = ["2.0.0", "2.1.0", "3.0.0", "4.0.0", "5.0.0"];
  const at = (version: string) =>
    sdkEntry(
      { name: "@lophn/declaration", version },
      installed,
      notes,
      "declaration",
    );
  assert.deepStrictEqual(
    [at("2.1.0").level, at("3.0.0").level, at("4.0.0").level],
    ["required", "available", "current"],
  );
  assert.deepStrictEqual(at("2.1.0").notes, [
    "declaration-3.0.0.md",
    "declaration-4.0.0.md",
  ]);
  assert.deepStrictEqual(at("4.0.0").notes, []);
  // 결정이 없으면 unreviewed는 notes와 같고, 마지막 결정의 through 다음부터만 남는다. through가 고정 판보다 낮으면 고정 판이 이긴다.
  assert.deepStrictEqual(at("2.1.0").unreviewed, at("2.1.0").notes);
  const reviewed = (version: string, through: string) =>
    sdkEntry(
      { name: "@lophn/declaration", version },
      installed,
      notes,
      "declaration",
      through,
    );
  assert.deepStrictEqual(reviewed("2.1.0", "3.0.0").unreviewed, [
    "declaration-4.0.0.md",
  ]);
  assert.deepStrictEqual(reviewed("3.0.0", "2.0.0").unreviewed, [
    "declaration-4.0.0.md",
  ]);
  assert.deepStrictEqual(reviewed("2.1.0", "4.0.0").unreviewed, []);
});

// 같은 앱을 다른 컴퓨터가 이미 올렸으면 이 컴퓨터는 세지도 맡기지도 않는다. 틀리면 두 컴퓨터가 같은 migration을 따로 해 release가
// 갈라지고 따라가기가 멈춘다.
test("an app another computer already moved is not this computer's work, and its update is refused", () => {
  const pins = [{ name: "@lophn/app-ui", version: "2.5.0" }];
  const peer = (over: Partial<SdkPeer>): SdkPeer => ({
    machine: "mch_a",
    name: "Desk",
    sdk: { "@lophn/app-ui": "2.5.0" },
    review: null,
    ...over,
  });
  assert.equal(elsewhereOf(pins, [peer({})]), null);
  assert.equal(
    elsewhereOf(pins, [peer({ sdk: { "@lophn/app-ui": "2.13.0" } })])?.state,
    "released",
  );
  const deciding = peer({
    review: {
      decision: "update",
      through: { "@lophn/app-ui": "2.13.0" },
      at: "2026-12-01T00:00:00.000Z",
    },
  });
  assert.equal(elsewhereOf(pins, [deciding])?.state, "updating");
  // 그대로 두기로 한 결정은 일을 맡은 것이 아니다.
  assert.equal(
    elsewhereOf(pins, [
      peer({ review: { ...deciding.review!, decision: "leave" } }),
    ]),
    null,
  );

  const status = (
    name: string,
    elsewhere: AppSdkStatus["elsewhere"],
  ): AppSdkStatus => ({
    app: `app_${name}` as AppSdkStatus["app"],
    name,
    release: "rel_1" as AppSdkStatus["release"],
    sdks: [
      {
        sdk: "@lophn/app-ui",
        pinned: "2.5.0",
        current: "2.13.0",
        supported_from: "2.6.0",
        level: "required",
        notes: [],
        unreviewed: [],
      },
    ],
    review: null,
    elsewhere,
  });
  const moved = elsewhereOf(pins, [
    peer({ sdk: { "@lophn/app-ui": "2.13.0" } }),
  ]);
  assert.deepStrictEqual(
    countSdkUpdates([status("Here", null), status("There", moved)]),
    { required: 1, available: 0 },
  );
  assert.equal(refuseReleasedElsewhere(status("Here", null)).ok, true);
  const refused = refuseReleasedElsewhere(status("There", moved));
  assert.equal(!refused.ok && refused.error.code, "conflict");
  // 아직 release가 없는 updating은 사람이 이 컴퓨터에서 맡기로 할 수 있어 막지 않는다.
  assert.equal(
    refuseReleasedElsewhere(status("There", elsewhereOf(pins, [deciding]))).ok,
    true,
  );
});
