// host(desktop, 폰)가 보고한 지금의 모습. 메모리뿐이고 ledger 표가 없다.
import type { Clock } from "../../base/mod.ts";

// desktop은 30초마다 다시 보고한다. 이 시간이 지난 보고는 없는 것이다: 죽은 desktop이 push를 영원히 막지 않게 하는 안전망이다.
export const PRESENCE_TTL_MS = 90_000;
export const DESKTOP_IDLE_LIMIT_MS = 120_000;
// core가 뜬 뒤 이 시간 동안은 앞에 있는지 보지 않는다. 다시 뜬 core에 shell과 폰이 다시 보고하는 때(desktop 보고 주기 30초보다 길다)
// presence.back이 나지 않게 한다.
export const PRESENCE_SETTLE_MS = 35_000;

export type PresenceReport = {
  at: number;
  // 보고한 쪽이 kind phone인 기기다. 기기의 kind는 바뀌지 않으므로 보고를 받을 때 한 번 정한다.
  phone: boolean;
  focused: boolean;
  idle_ms: number | null;
  looking: readonly string[];
};
export type PresenceTable = ReadonlyMap<string, PresenceReport>;

// 앞에 있다: 폰은 앞에 보이는 것(focused), desktop은 focused이고 idle이 한도 아래다(idle을 모르면 아래로 본다).
export function isPresent(report: PresenceReport, now: number): boolean {
  if (now - report.at >= PRESENCE_TTL_MS) return false;
  if (!report.focused) return false;
  return (
    report.phone ||
    report.idle_ms === null ||
    report.idle_ms < DESKTOP_IDLE_LIMIT_MS
  );
}

export function anyDesktopPresent(table: PresenceTable, now: number): boolean {
  for (const report of table.values()) {
    if (!report.phone && isPresent(report, now)) return true;
  }
  return false;
}

export function anyPresent(table: PresenceTable, now: number): boolean {
  for (const report of table.values()) {
    if (isPresent(report, now)) return true;
  }
  return false;
}

export function anyLooking(
  table: PresenceTable,
  session: string,
  now: number,
): boolean {
  for (const report of table.values()) {
    if (isPresent(report, now) && report.looking.includes(session)) return true;
  }
  return false;
}

// 앞에 있는 host가 없어지거나 생겼다. 생긴 host는 지금 앞에 있는 보고의 기기 kind다(사람 자격의 shell main은 desktop).
export type PresenceChange =
  | { present: false }
  | { present: true; host: "desktop" | "phone" | "computer" };

export function createPresence(
  clock: Clock,
  deviceKind: (reporter: string) => "phone" | "computer" | null,
  changed?: (change: PresenceChange) => void,
) {
  const table = new Map<string, PresenceReport>();
  const startedAt = clock.nowMs();
  // null은 아직 기준이 없다. 첫 판정은 기준으로만 두고 내지 않는다: 다시 뜬 core는 사람이 떠났다 왔는지 모른다.
  let last: boolean | null = null;

  // 보고가 오거나 잊을 때와 wiring의 tick이 부른다(시간만 지나 앞에 없게 되는 것은 보고가 없어 tick만 안다).
  function check(): void {
    const now = clock.nowMs();
    if (now - startedAt < PRESENCE_SETTLE_MS) return;
    const present = anyPresent(table, now);
    if (last === null) {
      last = present;
      return;
    }
    if (present === last) return;
    last = present;
    if (!present) return changed?.({ present: false });
    // 없던 host가 생기는 것은 보고가 올 때뿐이라 앞에 있는 보고가 그 reporter 하나다.
    for (const [reporter, report] of table) {
      if (!isPresent(report, now)) continue;
      const kind = deviceKind(reporter);
      return changed?.({
        present: true,
        host: kind === null ? "desktop" : kind,
      });
    }
  }

  return {
    check,
    table: table as PresenceTable,
    report(
      reporter: string,
      report: {
        focused: boolean;
        idle_ms?: number;
        looking: readonly string[];
      },
    ): void {
      table.set(reporter, {
        at: clock.nowMs(),
        phone: deviceKind(reporter) === "phone",
        focused: report.focused,
        idle_ms: report.idle_ms ?? null,
        looking: report.looking,
      });
      check();
    },
    forget(reporter: string): void {
      table.delete(reporter);
      check();
    },
    present(reporter: string): boolean {
      const report = table.get(reporter);
      return report !== undefined && isPresent(report, clock.nowMs());
    },
  };
}
