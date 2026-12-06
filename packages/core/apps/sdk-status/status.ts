// 앱이 고정한 SDK 판과 설치 사본(`<data>/sdk/<part>/<version>`)의 지금 판을 견준다. 고정 판은 앱의 켜진 release에 봉인된
// 선언의 sdk_dependencies(정확한 판)다. 보관한 앱은 앞에서 거른다(agent에게 없는 앱이고 감지에서도 뺀다).
import { readdir, readFile } from "node:fs/promises";
import { err, errorCode, ok, type Result } from "../../../base/mod.ts";
import type {
  AppSdkStatus,
  SdkDecision,
  SdkLevel,
  SdkStatusEntry,
} from "../../../protocol/apps/sdk-status.ts";
import { loadLastReview } from "./review-store.ts";
import type { Sql } from "../../../protocol/server/mod.ts";
import { loadActiveDeclaration } from "../releases/store.ts";
import { loadApps } from "../registration/store.ts";

const NOTE_FILE = /^(.+)-(\d+\.\d+\.\d+)\.md$/;
const SDK_PREFIX = "@lophn/";

export function compareVersion(a: string, b: string): number {
  const left = a.split(/[.+-]/).map(Number);
  const right = b.split(/[.+-]/).map(Number);
  for (let at = 0; at < 3; at += 1) {
    const diff = (left[at] ?? 0) - (right[at] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

export type Installed = { current: string; supportedFrom: string | null };

async function dirNames(path: string): Promise<string[]> {
  try {
    return (await readdir(path, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
  } catch (cause) {
    if (errorCode(cause) === "ENOENT") return [];
    throw cause;
  }
}

// part마다 설치된 가장 높은 판과 그 판의 지원 하한이다.
async function readInstalled(
  dataRoot: string,
): Promise<Map<string, Installed>> {
  const installed = new Map<string, Installed>();
  for (const part of await dirNames(`${dataRoot}/sdk`)) {
    if (part.startsWith("@")) continue;
    const newest = (await dirNames(`${dataRoot}/sdk/${part}`))
      .sort(compareVersion)
      .at(-1);
    if (newest === undefined) continue;
    let supportedFrom: string | null = null;
    try {
      const manifest = JSON.parse(
        await readFile(
          `${dataRoot}/sdk/${part}/${newest}/package.json`,
          "utf8",
        ),
      );
      const floor = manifest?.lophn?.supported_from;
      if (typeof floor === "string") supportedFrom = floor;
    } catch (cause) {
      if (errorCode(cause) !== "ENOENT" && !(cause instanceof SyntaxError))
        throw cause;
    }
    installed.set(part, { current: newest, supportedFrom });
  }
  return installed;
}

// 설치된 SDK의 part → 가장 높은 판. 판이 바뀐 기동을 알아채는 데 쓴다(`notices.observe_version`).
export async function readInstalledVersions(
  dataRoot: string,
): Promise<Record<string, string>> {
  const versions: Record<string, string> = {};
  for (const [part, installed] of await readInstalled(dataRoot))
    versions[part] = installed.current;
  return versions;
}

// `<part>-<version>.md` 메모의 part별 판 목록이다.
async function readNotes(notesRoot: string): Promise<Map<string, string[]>> {
  const notes = new Map<string, string[]>();
  for (const file of await readdir(notesRoot)) {
    const found = NOTE_FILE.exec(file);
    if (found === null) continue;
    notes.set(found[1], [...(notes.get(found[1]) ?? []), found[2]]);
  }
  return notes;
}

// 고정 판 하나의 단계와 읽을 메모다. 지원 하한보다 옛 판은 required, 그 위에서 지금 판보다 옛 판은 available이다.
// unreviewed는 마지막 결정의 through와 고정 판 가운데 높은 쪽 다음부터다(결정이 없으면 고정 판 다음부터라 notes와 같다).
export function sdkEntry(
  pin: { name: string; version: string },
  installed: Installed,
  noteVersions: readonly string[],
  part: string,
  reviewedThrough?: string,
): SdkStatusEntry {
  const after =
    reviewedThrough !== undefined &&
    compareVersion(reviewedThrough, pin.version) > 0
      ? reviewedThrough
      : pin.version;
  const notesAfter = (floor: string) =>
    noteVersions
      .filter(
        (version) =>
          compareVersion(version, floor) > 0 &&
          compareVersion(version, installed.current) <= 0,
      )
      .sort(compareVersion)
      .map((version) => `${part}-${version}.md`);
  const level: SdkLevel =
    installed.supportedFrom !== null &&
    compareVersion(pin.version, installed.supportedFrom) < 0
      ? "required"
      : compareVersion(pin.version, installed.current) < 0
        ? "available"
        : "current";
  return {
    sdk: pin.name,
    pinned: pin.version,
    current: installed.current,
    supported_from: installed.supportedFrom,
    level,
    notes: level === "current" ? [] : notesAfter(pin.version),
    unreviewed: level === "current" ? [] : notesAfter(after),
  };
}

// 같은 앱을 들인 다른 컴퓨터가 앱 기록으로 알린 것: 켜진 release의 SDK 판과 그 컴퓨터 home의 마지막 결정.
export type SdkPeer = {
  machine: string;
  name: string;
  // 옛 lophn의 기록에는 없다.
  sdk: Record<string, string> | null;
  review: {
    decision: SdkDecision;
    through: Record<string, string>;
    at: string;
  } | null;
};

export type SdkStatusDeps = {
  dataRoot: string;
  // `migrate-sdk` skill 폴더(메모 file이 있는 곳).
  notesRoot: string;
  sql: Pick<Sql, "get" | "all">;
  peers(app: string): readonly SdkPeer[];
};

const higher = (a: string | undefined, b: string | undefined) =>
  a === undefined ? b : b === undefined || compareVersion(a, b) >= 0 ? a : b;

// 다른 컴퓨터가 이 앱을 이 컴퓨터의 pin보다 높게 맡았는가. 켜진 release가 더 높은 판을 고정했으면 released(이 컴퓨터는 그 release를
// 따라가기로 받는다), home이 판 올리기를 정했는데 아직 release로 오지 않았으면 updating이다. 이 컴퓨터가 또 옮기면 code가 갈라진다.
export function elsewhereOf(
  pins: readonly { name: string; version: string }[],
  peers: readonly SdkPeer[],
): AppSdkStatus["elsewhere"] {
  const above = (versions: Record<string, string> | null | undefined) =>
    versions != null &&
    pins.some(
      (pin) =>
        versions[pin.name] !== undefined &&
        compareVersion(versions[pin.name]!, pin.version) > 0,
    );
  const ordered = [...peers].sort((a, b) => (a.machine < b.machine ? -1 : 1));
  const released = ordered.find((peer) => above(peer.sdk));
  if (released !== undefined) {
    return {
      machine: released.machine,
      name: released.name,
      state: "released",
      sdk: released.sdk ?? {},
    };
  }
  const updating = ordered.find(
    (peer) => peer.review?.decision === "update" && above(peer.review.through),
  );
  if (updating !== undefined) {
    return {
      machine: updating.machine,
      name: updating.name,
      state: "updating",
      sdk: updating.review!.through,
    };
  }
  return null;
}

// allow가 false를 내는 앱은 뺀다(agent가 자기 범위 밖 앱을 못 보게).
export async function readSdkStatus(
  deps: SdkStatusDeps,
  filter: { app?: string; allow?: (app: string) => boolean } = {},
): Promise<Result<AppSdkStatus[]>> {
  const apps = loadApps(deps.sql, "active");
  if (!apps.ok) return apps;
  const installed = await readInstalled(deps.dataRoot);
  const notes = await readNotes(deps.notesRoot);
  const statuses: AppSdkStatus[] = [];
  for (const app of apps.value) {
    if (filter.app !== undefined && app.id !== filter.app) continue;
    if (filter.allow !== undefined && !filter.allow(app.id)) continue;
    const active = loadActiveDeclaration(deps.sql, app.id);
    if (!active.ok) return active;
    if (active.value === null) continue;
    const review = loadLastReview(deps.sql, app.id);
    const peers = deps.peers(app.id);
    // 다른 컴퓨터의 home이 본 판까지는 이 컴퓨터도 본 것이다: 같은 사람의 같은 앱이다.
    const reviewedThrough = (sdk: string) =>
      peers.reduce<string | undefined>(
        (seen, peer) => higher(seen, peer.review?.through[sdk]),
        review?.through[sdk],
      );
    const pins = active.value.declaration.sdk_dependencies.filter((pin) =>
      pin.name.startsWith(SDK_PREFIX),
    );
    const sdks: SdkStatusEntry[] = [];
    for (const pin of pins) {
      const part = pin.name.slice(SDK_PREFIX.length);
      const now = installed.get(part);
      if (now === undefined) continue;
      sdks.push(
        sdkEntry(
          pin,
          now,
          notes.get(part) ?? [],
          part,
          reviewedThrough(pin.name),
        ),
      );
    }
    sdks.sort((a, b) => (a.sdk < b.sdk ? -1 : 1));
    statuses.push({
      app: app.id,
      name: app.name,
      release: active.value.release.id,
      sdks,
      elsewhere: elsewhereOf(pins, peers),
      review:
        review === null
          ? null
          : {
              id: review.id as never,
              decision: review.decision,
              at: review.at,
              through: review.through,
              // update의 판 올리기는 저장하지 않고 지금 pin이 through에 닿았는지로 계산한다.
              migrated:
                review.decision === "leave"
                  ? null
                  : sdks.every(
                      (sdk) =>
                        review.through[sdk.sdk] === undefined ||
                        compareVersion(sdk.pinned, review.through[sdk.sdk]!) >=
                          0,
                    ),
              features: review.features.map((feature) => ({
                id: feature.id as never,
                title: feature.title,
                state: feature.state,
                outcome: feature.outcome,
                state_at: feature.state_at,
              })),
            },
    });
  }
  return ok(statuses);
}

// 다른 컴퓨터의 켜진 release가 이미 더 높은 판을 고정했으면 이 컴퓨터에서 판 올리기를 맡기지 않는다. 맡기면 두 컴퓨터의 release가
// 갈라져 따라가기가 멈추고 앱 agent가 합쳐야 한다. 그 release는 따라가기로 온다.
export function refuseReleasedElsewhere(status: AppSdkStatus): Result<void> {
  if (status.elsewhere?.state !== "released") return ok(undefined);
  return err({
    code: "conflict",
    message: `${status.name} already runs newer SDK versions on ${status.elsewhere.name}: this computer gets that release by following it, so do not update it here`,
    details: {
      reason: "released_elsewhere",
      machine: status.elsewhere.machine,
    },
  });
}
