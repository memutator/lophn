// tab을 끄는 pointer drag. tab 줄의 칸(group 칸이면 그 안의 tab 하나나 칸 통째)과 group 칸의 머리 줄이 start로 시작하고, 끄는 동안 이 provider가 놓을 자리를 좌표로
// 찾는다(요소 위의 event가 아니라 칸·줄의 사각형으로 찾아서 <webview> 위에서도 같다). 모양은 셋이다: 커서를 따라가는 알약,
// 칸 위의 놓을 구역 미리보기, 줄이 쓰는 자리 비우기(TabStrip이 drag 값으로 그린다). 알약과 미리보기는 portal이라 webview
// 그릇보다 위에 선다. 어디에 놓으면 무엇이 되는지는 provider 밖(desk model의 tabDropState·applyTabDrop)이 정한다. sidebar의
// workspace 줄(`data-drop-workspace`)에 놓으면 탭을 그 workspace로 옮기고, session 줄과 주인 chip(`data-drop-session`)에 놓으면
// 탭을 그 session에 넘기며, desk 머리 줄(`data-drop-desk`)에 놓으면 그 desk로 옮기고, 떠 있는 패널(`data-float-key`)에 놓으면 그 패널의
// 탭으로 넣는다.
import {
  createContext,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { t } from "@lophn/i18n";

import type {
  PaneZone,
  TabDragItem,
  TabDropHit,
  TabDropState,
} from "./desk-model.ts";
import styles from "./tab-drag.module.css";

/** 이만큼 움직여야 drag가 시작된다. 그 전에는 click이다. */
const THRESHOLD = 4;
/** 칸의 가장자리 구역 폭(칸 크기의 몫). 안쪽은 가운데(group 칸이면 쌓기, 아니면 swap)다. */
const EDGE = 0.28;
/** 놓은 알약이 자리에 앉는 시간. motion token의 short와 맞춘다. */
const SETTLE_MS = 140;
/** 알약이 커서에서 떨어진 거리. */
const PILL_OFFSET = 14;
/** tab 줄 group 칸의 양 끝 이만큼(px)은 칸 안이 아니라 칸 앞뒤(줄 순서)다. */
const GROUP_EDGE = 12;

export interface Rect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** 놓을 자리. desk model의 자리에 더해 session(값은 session id)이 있다: 놓으면 탭을 그 session에 넘긴다. */
export type DragHit =
  | TabDropHit
  | { readonly kind: "session"; readonly target: string }
  /**
   * 떠 있는 패널(target은 그 패널에 보이는 float의 key). 탭을 그 패널의 탭으로 넣는다. 패널의 탭 줄 위면 `before`가 넣을 자리(그
   * 탭 앞, null이면 끝)이고 이미 그 패널의 탭이면 순서를 바꾼다. 패널 본문 위면 `before`가 없고 끝에 넣는다.
   */
  | {
      readonly kind: "float";
      readonly target: string;
      readonly before?: string | null;
    }
  /** sidebar의 desk 머리 줄. 탭을 그 workspace(`workspaceKey`)의 그 desk로 옮긴다. */
  | {
      readonly kind: "desk";
      readonly workspace: string;
      readonly desk: string;
    };

export interface TabDragSpec {
  /** 알약에 보일 이름과 아이콘. */
  describe: (key: string) => { title: string; icon: ReactNode } | undefined;
  state: (item: TabDragItem, hit: DragHit) => TabDropState;
  onDrop: (item: TabDragItem, hit: DragHit) => void;
}

export interface ActiveDrag {
  readonly item: TabDragItem;
  /** strip은 줄의 칸 하나를 통째로 끌어 그 칸이 자리 표시로 남는다. leaf는 group의 tab 하나(칸 머리나 줄의 group 칸에서)다. */
  readonly origin: "strip" | "leaf";
  readonly x: number;
  readonly y: number;
  readonly hit: DragHit | null;
  readonly state: TabDropState;
  /** 칸 위의 미리보기 사각형(viewport 좌표). */
  readonly preview: Rect | null;
  /** 끌기 시작 때 잰 tab 줄 칸들의 사각형. 줄이 자리를 비우는 계산에 쓴다. */
  readonly strip: readonly (Rect & { readonly key: string })[];
  /** 놓았고 알약이 앉는 중이다. */
  readonly settling: boolean;
}

interface Drag {
  active: ActiveDrag | null;
  start: (
    event: ReactPointerEvent<HTMLElement>,
    item: TabDragItem,
    origin: "strip" | "leaf",
  ) => void;
}

const NONE: Drag = { active: null, start: () => {} };
const DragContext = createContext<Drag>(NONE);

/** provider 밖이면 끌 수 없다(Settings 같은 곳). */
export function useTabDrag(): Drag {
  return useContext(DragContext);
}

const rectOf = (element: Element): Rect => {
  const box = element.getBoundingClientRect();
  return {
    left: box.left,
    top: box.top,
    width: box.width,
    height: box.height,
  };
};

const inside = (box: Rect, x: number, y: number) =>
  x >= box.left &&
  x <= box.left + box.width &&
  y >= box.top &&
  y <= box.top + box.height;

/** 칸 안의 좌표가 놓는 구역. 가장자리 중 가장 가까운 쪽이 EDGE 안이면 그 쪽, 아니면 가운데다. */
export function zoneAt(box: Rect, x: number, y: number): PaneZone {
  const fx = (x - box.left) / box.width;
  const fy = (y - box.top) / box.height;
  const near: [PaneZone, number][] = [
    ["left", fx],
    ["right", 1 - fx],
    ["top", fy],
    ["bottom", 1 - fy],
  ];
  near.sort((a, b) => a[1] - b[1]);
  return near[0]![1] < EDGE ? near[0]![0] : "center";
}

/** 구역이 덮는 칸의 부분. 가장자리는 그쪽 절반이다(나누면 몫이 반반이다). */
export function previewOf(box: Rect, zone: PaneZone): Rect {
  const w = box.width / 2;
  const h = box.height / 2;
  switch (zone) {
    case "left":
      return { ...box, width: w };
    case "right":
      return { ...box, left: box.left + w, width: w };
    case "top":
      return { ...box, height: h };
    case "bottom":
      return { ...box, top: box.top + h, height: h };
    default:
      return box;
  }
}

interface StripEntryBox extends Rect {
  readonly key: string;
  readonly collapsed: boolean;
  readonly stackCount: number;
}

function stripEntries(): StripEntryBox[] {
  return [
    ...document.querySelectorAll<HTMLElement>(
      "[data-tab-strip] [data-entry-key]",
    ),
  ].map((element) => ({
    key: element.dataset.entryKey!,
    collapsed: element.dataset.collapsed !== undefined,
    stackCount: Number(element.dataset.stackCount ?? "1"),
    ...rectOf(element),
  }));
}

/** tab 줄 group 칸 안의 tab들. pane은 그 tab이 든 칸에 보이는 tab, index는 칸 stack 안의 자리다. */
interface StripItem extends Rect {
  readonly entry: string;
  readonly pane: string;
  readonly index: number;
}

function stripItems(): StripItem[] {
  return [
    ...document.querySelectorAll<HTMLElement>(
      "[data-tab-strip] [data-pane-key]",
    ),
  ].map((element) => ({
    entry:
      element.closest<HTMLElement>("[data-entry-key]")?.dataset.entryKey ?? "",
    pane: element.dataset.paneKey!,
    index: Number(element.dataset.paneIndex),
    ...rectOf(element),
  }));
}

export function TabDragProvider({
  describe,
  state,
  onDrop,
  children,
}: TabDragSpec & { children: ReactNode }) {
  const [active, setActive] = useState<ActiveDrag | null>(null);
  const spec = useRef<TabDragSpec>({ describe, state, onDrop });
  spec.current = { describe, state, onDrop };
  // 끌기 하나가 도는 동안의 정리. 새 끌기는 앞의 것을 끝낸다.
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);

  const start = useCallback<Drag["start"]>((event, item, origin) => {
    if (event.button !== 0) return;
    stop.current?.();
    const from = { x: event.clientX, y: event.clientY };
    const source = event.currentTarget;
    const doc = source.ownerDocument;
    let strip: StripEntryBox[] = [];
    let items: StripItem[] = [];
    let live: ActiveDrag | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;

    // 놓을 자리로 표시한 sidebar의 workspace 줄과 session 줄, 주인 chip. 끌기 중 pointer를 잡아 :hover가 따라오지 않아 직접 표시한다.
    let marked: HTMLElement | null = null;
    const mark = (element: HTMLElement | null) => {
      if (marked === element) return;
      if (marked !== null) delete marked.dataset.dropOver;
      if (element !== null) element.dataset.dropOver = "";
      marked = element;
    };
    const resolve = (x: number, y: number) => {
      // session 줄이나 주인 chip이면 탭을 그 session에 넘긴다.
      const owner = doc
        .elementFromPoint(x, y)
        ?.closest<HTMLElement>("[data-drop-session]");
      if (owner != null) {
        return {
          hit: {
            kind: "session",
            target: owner.dataset.dropSession!,
          } as const,
          row: owner,
        };
      }
      // 떠 있는 desk 패널 위면 그 패널의 탭으로 넣는다(패널이 sidebar와 탭 줄 밖 몸통 어디든 덮을 수 있어 먼저 본다).
      const panel = doc
        .elementFromPoint(x, y)
        ?.closest<HTMLElement>("[data-float-key]");
      if (panel != null) {
        const box = panel.querySelector("[data-float-panel]");
        // 패널 bar의 탭 줄 위면 넣을 자리(가장 가까운 탭 앞뒤)를 고른다. 탭 줄과 같다.
        const strip = doc
          .elementFromPoint(x, y)
          ?.closest<HTMLElement>("[data-float-strip]");
        const before =
          strip == null
            ? undefined
            : ([...strip.querySelectorAll<HTMLElement>("[data-entry-key]")]
                .filter((entry) => entry.dataset.entryKey !== item.key)
                .find((entry) => {
                  const r = rectOf(entry);
                  return x < r.left + r.width / 2;
                })?.dataset.entryKey ?? null);
        return {
          hit: {
            kind: "float",
            target: panel.dataset.floatKey!,
            ...(before === undefined ? {} : { before }),
          } as const,
          ...(box == null || before !== undefined ? {} : { box: rectOf(box) }),
        };
      }
      // 왼쪽 sidebar의 desk 머리 줄이면 탭을 그 desk로 옮긴다.
      const deskRow = doc
        .elementFromPoint(x, y)
        ?.closest<HTMLElement>("[data-drop-desk]");
      if (deskRow != null) {
        return {
          hit: {
            kind: "desk",
            workspace: deskRow.dataset.dropDeskWorkspace!,
            desk: deskRow.dataset.dropDesk!,
          } as const,
          row: deskRow,
        };
      }
      // 왼쪽 sidebar의 workspace 줄이면 탭을 그 workspace로 옮긴다.
      const row = doc
        .elementFromPoint(x, y)
        ?.closest<HTMLElement>("[data-drop-workspace]");
      if (row != null) {
        return {
          hit: {
            kind: "workspace",
            target: row.dataset.dropWorkspace!,
          } as const,
          row,
        };
      }
      // title bar의 tab 구역 전체(줄 위의 빈 곳도)가 줄이다.
      const bar = doc.querySelector("[data-tab-strip]")?.parentElement;
      if (bar && inside(rectOf(bar), x, y)) {
        // group 칸의 안쪽이면 가장 가까운 tab의 앞이나 뒤, 그 칸 stack의 자리다.
        const group = item.whole
          ? undefined
          : strip.find(
              (entry) =>
                x > entry.left + GROUP_EDGE &&
                x < entry.left + entry.width - GROUP_EDGE &&
                items.some((one) => one.entry === entry.key),
            );
        if (group !== undefined) {
          const near = items
            .filter((one) => one.entry === group.key)
            .reduce((best, one) =>
              Math.abs(x - (one.left + one.width / 2)) <
              Math.abs(x - (best.left + best.width / 2))
                ? one
                : best,
            );
          const after = x > near.left + near.width / 2;
          return {
            hit: {
              kind: "stack",
              target: near.pane,
              index: near.index + (after ? 1 : 0),
            } as const,
          };
        }
        // 접힌 bundle이나 다른 plain tab의 가운데에 놓으면 그 칸에 쌓아 bundle로 묶는다(`stackTab`).
        const centerTarget = item.whole
          ? undefined
          : strip.find((entry) => {
              if (entry.key === item.key) return false;
              if (items.some((one) => one.entry === entry.key)) return false;
              const margin = entry.collapsed
                ? Math.min(GROUP_EDGE, entry.width * 0.25)
                : Math.max(GROUP_EDGE, entry.width * 0.25);
              return (
                x > entry.left + margin && x < entry.left + entry.width - margin
              );
            });
        if (centerTarget !== undefined) {
          return {
            hit: {
              kind: "stack",
              target: centerTarget.key,
              index: centerTarget.stackCount,
            } as const,
          };
        }
        const others = strip.filter(
          (entry) => !(origin === "strip" && entry.key === item.key),
        );
        const next = others.find((entry) => x < entry.left + entry.width / 2);
        return { hit: { kind: "strip", before: next?.key ?? null } as const };
      }
      // 빈 desk(칸이 없다)에 놓으면 탭 줄 끝이다. sidebar 줄을 끌어 올 때만 생긴다.
      if (doc.elementFromPoint(x, y)?.closest("[data-drop-empty]")) {
        return { hit: { kind: "strip", before: null } as const };
      }
      for (const pane of doc.querySelectorAll<HTMLElement>("[data-pane]")) {
        const box = rectOf(pane);
        if (!inside(box, x, y)) continue;
        const zone = zoneAt(box, x, y);
        return {
          hit: { kind: "pane", target: pane.dataset.pane!, zone } as const,
          box,
        };
      }
      return { hit: null };
    };

    const measure = (x: number, y: number) => {
      const { hit, box, row } = resolve(x, y) as {
        hit: DragHit | null;
        box?: Rect;
        row?: HTMLElement;
      };
      const verdict = hit === null ? "none" : spec.current.state(item, hit);
      mark(verdict === "ok" ? (row ?? null) : null);
      const preview =
        box === undefined || verdict === "none"
          ? null
          : hit?.kind === "pane"
            ? verdict === "full"
              ? box
              : previewOf(box, hit.zone)
            : hit?.kind === "float"
              ? box
              : null;
      live = {
        item,
        origin,
        x,
        y,
        hit,
        state: verdict,
        preview,
        strip,
        settling: false,
      };
      setActive(live);
    };

    const finish = () => {
      clearTimeout(timer);
      mark(null);
      doc.removeEventListener("pointermove", move);
      doc.removeEventListener("pointerup", up);
      doc.removeEventListener("pointercancel", cancel);
      doc.removeEventListener("keydown", escape, true);
      try {
        source.releasePointerCapture(event.pointerId);
      } catch {
        // 잡은 적이 없으면 던진다.
      }
      delete doc.documentElement.dataset.tabDragging;
      stop.current = null;
      setActive(null);
    };
    const cancel = () => finish();
    const escape = (key: KeyboardEvent) => {
      if (key.key !== "Escape") return;
      key.preventDefault();
      key.stopPropagation();
      finish();
    };
    const move = (next: PointerEvent) => {
      if (live === null) {
        if (
          Math.hypot(next.clientX - from.x, next.clientY - from.y) < THRESHOLD
        ) {
          return;
        }
        // 끌기가 시작됐다. 놓은 뒤의 click이 tab을 고르지 않게 한 번 삼킨다.
        strip = stripEntries();
        items = stripItems();
        doc.documentElement.dataset.tabDragging = "";
        try {
          source.setPointerCapture(event.pointerId);
        } catch {
          // 합성 event처럼 활성 pointer가 없으면 doc의 listener로 충분하다.
        }
      }
      measure(next.clientX, next.clientY);
    };
    const up = () => {
      if (live === null) {
        finish();
        return;
      }
      const { hit, state } = live;
      doc.removeEventListener("pointermove", move);
      const swallow = (click: MouseEvent) => click.stopPropagation();
      doc.addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(() => doc.removeEventListener("click", swallow, true), 0);
      if (hit === null || state !== "ok") {
        finish();
        return;
      }
      const done = () => {
        finish();
        spec.current.onDrop(item, hit);
      };
      // 줄에 놓으면 알약이 비워 둔 자리로 앉은 뒤 순서가 바뀐다.
      const slot =
        origin === "strip" && hit.kind === "strip"
          ? doc.querySelector<HTMLElement>(
              `[data-tab-strip] [data-entry-key="${CSS.escape(item.key)}"]`,
            )
          : null;
      if (slot === null) {
        done();
        return;
      }
      const box = rectOf(slot);
      live = {
        ...live,
        x: box.left - PILL_OFFSET,
        y: box.top - PILL_OFFSET,
        settling: true,
      };
      setActive(live);
      timer = setTimeout(done, SETTLE_MS);
    };
    doc.addEventListener("pointermove", move);
    doc.addEventListener("pointerup", up);
    doc.addEventListener("pointercancel", cancel);
    doc.addEventListener("keydown", escape, true);
    stop.current = finish;
  }, []);

  const value = useMemo(() => ({ active, start }), [active, start]);
  return (
    <DragContext.Provider value={value}>
      {children}
      {active === null ? null : (
        <DragLayer active={active} describe={describe} />
      )}
    </DragContext.Provider>
  );
}

function DragLayer({
  active,
  describe,
}: {
  active: ActiveDrag;
  describe: TabDragSpec["describe"];
}) {
  const info = describe(active.item.key);
  const { preview } = active;
  return createPortal(
    <>
      {preview === null ? null : (
        <div
          className={styles.preview}
          data-state={active.state}
          data-drop-preview={active.hit?.kind === "pane" ? active.hit.zone : ""}
          style={{
            left: preview.left,
            top: preview.top,
            width: preview.width,
            height: preview.height,
          }}
        >
          {active.state === "full" ? (
            <span className={styles.full}>{t("shell.label.drop-full")}</span>
          ) : null}
        </div>
      )}
      <div
        className={styles.pillPosition}
        data-settling={active.settling || undefined}
        data-drag-pill=""
        style={{
          transform: `translate(${active.x + PILL_OFFSET}px, ${active.y + PILL_OFFSET}px)`,
        }}
      >
        <div className={styles.pill}>
          {info?.icon === undefined ? null : (
            <span className={styles.pillIcon}>{info.icon}</span>
          )}
          <span className={styles.pillTitle}>
            {info?.title ?? active.item.row?.title ?? active.item.key}
          </span>
        </div>
      </div>
    </>,
    document.body,
  );
}
