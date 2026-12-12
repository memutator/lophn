// Inbox 합침·중복 접기·기계 전파 순수 모델. React hook(`inbox.ts`)과 분리해 Node 단위 test에서 직접 부른다.
import { t } from "@lophn/i18n";

import type { Notice } from "../../../../../protocol/apps/notice.ts";
import type { FollowUpItem } from "../../../../../protocol/base/follow-ups.ts";
import type { OnMachine } from "../../machines/data.ts";
import type { MachineRef } from "../../machines/scope.tsx";
import type { CoreSource } from "../connection.ts";
import type { EventClient } from "../events/client.ts";
import type { SessionEntry } from "../events/sessions-store.ts";
import {
  inboxKey,
  type WaitingEntry,
  type WaitingState,
} from "../events/waiting-store.ts";
import { decideFollowUp, dismissNotice } from "./decide.ts";
import { compareHistoryNotice, type HistoryNotice } from "./history-model.ts";

/** 합쳐진 줄이 품은 기계별 원본 항목. 지우기·읽음·결정을 모든 기계에 전파할 때 쓴다. */
export interface CoalescedTarget {
  readonly machine: MachineRef;
  readonly id: string;
}

/** 한 기계의 Inbox 재료. `name`은 이 컴퓨터가 아닌 기계의 꼬리표이고, `live`가 아니면 마지막으로 본 값이다. */
export interface InboxSource {
  readonly machine: MachineRef;
  readonly name: string | undefined;
  /** 이 컴퓨터(`machine === null`)가 다른 기계와 한 줄로 묶일 때 쓸 표시 이름. */
  readonly selfName?: string | undefined;
  readonly live: boolean;
  readonly waiting: WaitingState;
  readonly sessions: readonly SessionEntry[];
  readonly client: EventClient;
  readonly core: CoreSource;
  /** 못 본 끝을 그 기계에서 지운다. */
  readonly dismiss: (session: string) => void;
}

interface Tag {
  readonly key: string;
  readonly machineName: string | undefined;
}

export type InboxEntry = OnMachine<WaitingEntry> &
  Tag & {
    /** 꺼진 기계의 항목은 마지막으로 본 채 남고 결정 단추가 없다. */
    readonly offline: boolean;
  };
export type InboxNotice = OnMachine<Notice> &
  Tag & {
    readonly targets: readonly CoalescedTarget[];
  };
export type InboxFollowUp = OnMachine<FollowUpItem> &
  Tag & {
    readonly targets: readonly CoalescedTarget[];
  };

export interface Inbox {
  readonly sources: readonly InboxSource[];
  readonly entries: readonly InboxEntry[];
  /** 휘발 알림. */
  readonly notices: readonly InboxNotice[];
  /** 안 읽은 영구 알림 목록(기계 간 중복 합침 뒤, 최근 순). Needs you 탭의 알림 섹션에 함께 보인다. */
  readonly unreadHistory: readonly InboxNotice[];
  /** 열린 follow-up item(`[Delete only]`·업데이트 backlog). */
  readonly followUps: readonly InboxFollowUp[];
  /** 안 읽은 영구 기록 수. History 탭이 보이는 이 컴퓨터와 연결된 다른 컴퓨터의 합(중복 합침 뒤)이다. */
  readonly historyUnread: number;
  /** 끝난 탭은 왼쪽 sidebar와 탭 점에서 바로 보이므로 Inbox 배지에 더하지 않는다. */
  readonly finishedCount: number;
  coreOf(machine: MachineRef): CoreSource;
  sourceOf(machine: MachineRef): InboxSource | undefined;
}

export function sourceMachineLabel(
  source: Pick<InboxSource, "machine" | "name" | "selfName">,
): string {
  if (source.name !== undefined && source.name !== "") return source.name;
  if (source.selfName !== undefined && source.selfName !== "") {
    return source.selfName;
  }
  return t("waiting.label.this-computer");
}

export function systemNoticeSignature(
  notice: Pick<Notice, "source" | "kind" | "app" | "title">,
): string | null {
  if (notice.source !== "program") return null;
  return `program:${notice.kind}:${notice.app ?? ""}:${notice.title}`;
}

export function followUpSignature(
  item: Pick<FollowUpItem, "origin" | "workspace" | "source_ref" | "title">,
): string {
  const ws =
    item.workspace === null
      ? "home"
      : `${item.workspace.kind}:${item.workspace.id}`;
  const target =
    item.source_ref !== null ? `ref:${item.source_ref}` : `title:${item.title}`;
  return `${item.origin}|${ws}|${target}`;
}

function coalesceAcrossMachines<
  S extends Pick<InboxSource, "machine" | "name" | "selfName" | "live">,
  T extends { readonly id: string },
>(
  pairs: readonly { readonly source: S; readonly item: T }[],
  signatureOf: (item: T) => string | null,
): {
  readonly primary: { readonly source: S; readonly item: T };
  readonly machineName: string | undefined;
  readonly targets: readonly CoalescedTarget[];
}[] {
  type Bucket = {
    readonly machines: Set<string>;
    readonly items: { readonly source: S; readonly item: T }[];
  };
  const bySignature = new Map<string, Bucket[]>();
  const ordered: Bucket[] = [];

  for (const pair of pairs) {
    const sig = signatureOf(pair.item);
    const machineKey = pair.source.machine ?? "__here__";
    if (sig === null) {
      ordered.push({ machines: new Set([machineKey]), items: [pair] });
      continue;
    }
    let buckets = bySignature.get(sig);
    if (buckets === undefined) {
      buckets = [];
      bySignature.set(sig, buckets);
    }
    const open = buckets.find((bucket) => !bucket.machines.has(machineKey));
    if (open !== undefined) {
      open.machines.add(machineKey);
      open.items.push(pair);
    } else {
      const created: Bucket = {
        machines: new Set([machineKey]),
        items: [pair],
      };
      buckets.push(created);
      ordered.push(created);
    }
  }

  return ordered.map((bucket) => {
    const primary =
      bucket.items.find((entry) => entry.source.live) ?? bucket.items[0]!;
    const machineName =
      bucket.items.length === 1
        ? primary.source.name
        : [
            ...new Set(bucket.items.map((e) => sourceMachineLabel(e.source))),
          ].join(", ");
    const targets: CoalescedTarget[] = bucket.items.map((entry) => ({
      machine: entry.source.machine,
      id: entry.item.id,
    }));
    return { primary, machineName, targets };
  });
}

export function buildInbox(sources: readonly InboxSource[]): Inbox {
  const entries = sources.flatMap((source) =>
    source.waiting.entries.map(
      (entry): InboxEntry => ({
        ...entry,
        machine: source.machine,
        key: inboxKey(source.machine, entry.id),
        machineName: source.name,
        offline: !source.live,
      }),
    ),
  );
  const notices = coalesceAcrossMachines(
    sources.flatMap((source) =>
      source.waiting.notices.map((item) => ({ source, item })),
    ),
    systemNoticeSignature,
  ).map(
    ({ primary, machineName, targets }): InboxNotice => ({
      ...primary.item,
      machine: primary.source.machine,
      key: inboxKey(primary.source.machine, primary.item.id),
      machineName,
      targets,
    }),
  );
  const followUps = coalesceAcrossMachines(
    sources.flatMap((source) =>
      source.waiting.followUps.map((item) => ({ source, item })),
    ),
    followUpSignature,
  ).map(
    ({ primary, machineName, targets }): InboxFollowUp => ({
      ...primary.item,
      machine: primary.source.machine,
      key: inboxKey(primary.source.machine, primary.item.id),
      machineName,
      targets,
    }),
  );
  const unreadHistoryPairs = sources
    .filter(
      (source) => source.live && source.waiting.unreadHistory !== undefined,
    )
    .flatMap((source) =>
      source.waiting.unreadHistory!.map((item) => ({ source, item })),
    );
  const unreadHistory = coalesceAcrossMachines(
    unreadHistoryPairs,
    systemNoticeSignature,
  )
    .map(
      ({ primary, machineName, targets }): InboxNotice => ({
        ...primary.item,
        machine: primary.source.machine,
        key: inboxKey(primary.source.machine, primary.item.id),
        machineName,
        targets,
      }),
    )
    .sort(compareHistoryNotice);
  const fallbackHistoryUnread = sources.reduce(
    (sum, source) =>
      sum +
      (source.live && source.waiting.unreadHistory === undefined
        ? source.waiting.historyUnread
        : 0),
    0,
  );
  const historyUnread = unreadHistory.length + fallbackHistoryUnread;
  const sourceOf = (machine: MachineRef) =>
    sources.find((source) => source.machine === machine);
  return {
    sources,
    entries,
    notices,
    unreadHistory,
    followUps,
    historyUnread,
    finishedCount: 0,
    coreOf: (machine) => (sourceOf(machine) ?? sources[0]!).core,
    sourceOf,
  };
}

/** 합쳐진 알림 줄을 지우거나 읽음으로 바꿀 때 묶인 모든 기계의 원본 줄에 전파한다. */
export async function dismissInboxNotice(
  inbox: Pick<Inbox, "coreOf" | "sourceOf">,
  notice: Pick<InboxNotice, "id" | "machine"> & {
    readonly targets?: readonly CoalescedTarget[];
  },
): Promise<boolean> {
  const all = notice.targets ?? [{ machine: notice.machine, id: notice.id }];
  const liveTargets = all.filter(
    (target) => inbox.sourceOf(target.machine)?.live !== false,
  );
  const targets = liveTargets.length > 0 ? liveTargets : all;
  const results = await Promise.all(
    targets.map((target) =>
      dismissNotice(inbox.coreOf(target.machine), target.id),
    ),
  );
  return results.some((result) => result.ok);
}

/** 합쳐진 follow-up 줄을 완료·건너뛰기로 정할 때 묶인 모든 기계의 원본 줄에 전파한다. */
export async function decideInboxFollowUp(
  inbox: Pick<Inbox, "coreOf" | "sourceOf">,
  item: Pick<InboxFollowUp, "id" | "machine"> & {
    readonly targets?: readonly CoalescedTarget[];
  },
  state: "done" | "skipped",
): Promise<boolean> {
  const all = item.targets ?? [{ machine: item.machine, id: item.id }];
  const liveTargets = all.filter(
    (target) => inbox.sourceOf(target.machine)?.live !== false,
  );
  const targets = liveTargets.length > 0 ? liveTargets : all;
  const results = await Promise.all(
    targets.map((target) =>
      decideFollowUp(inbox.coreOf(target.machine), target.id, state),
    ),
  );
  return results.some(Boolean);
}

export type CoalescedHistoryNotice = HistoryNotice & {
  readonly targets: readonly {
    readonly machine: MachineRef;
    readonly id: string;
    readonly read_at: string | null;
  }[];
};

/** History의 여러 기계 줄 가운데 같은 program 기록(`kind + app + title`)을 한 줄로 합친다. */
export function coalesceHistoryNotices(
  rows: readonly HistoryNotice[],
  selfName?: string,
): CoalescedHistoryNotice[] {
  type Bucket = {
    readonly machines: Set<string>;
    readonly rows: HistoryNotice[];
  };
  const bySignature = new Map<string, Bucket[]>();
  const ordered: Bucket[] = [];

  for (const row of rows) {
    const sig = systemNoticeSignature(row);
    const machineKey = row.machine ?? "__here__";
    if (sig === null) {
      ordered.push({ machines: new Set([machineKey]), rows: [row] });
      continue;
    }
    let buckets = bySignature.get(sig);
    if (buckets === undefined) {
      buckets = [];
      bySignature.set(sig, buckets);
    }
    const open = buckets.find((bucket) => !bucket.machines.has(machineKey));
    if (open !== undefined) {
      open.machines.add(machineKey);
      open.rows.push(row);
    } else {
      const created: Bucket = {
        machines: new Set([machineKey]),
        rows: [row],
      };
      buckets.push(created);
      ordered.push(created);
    }
  }

  return ordered.map((bucket) => {
    const primary = bucket.rows[0]!;
    const machineName =
      bucket.rows.length === 1
        ? primary.machineName
        : [
            ...new Set(
              bucket.rows.map((one) =>
                sourceMachineLabel({
                  machine: one.machine,
                  name: one.machineName,
                  selfName,
                }),
              ),
            ),
          ].join(", ");
    const anyUnread = bucket.rows.some((one) => one.read_at === null);
    return {
      ...primary,
      machineName,
      read_at: anyUnread ? null : primary.read_at,
      targets: bucket.rows.map((one) => ({
        machine: one.machine,
        id: one.id,
        read_at: one.read_at,
      })),
    };
  });
}
