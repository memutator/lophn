// Settings 왼쪽 목록에서 고른 항목 줄 바로 아래에 붙는 구역 목차(outline).
// 활성 항목 본문 안의 `h2` 제목을 DOM에서 자동으로 모아(비동기 로드는 MutationObserver로 따라간다)
// 스크롤에 맞춰 지금 보이는 구역을 표시하고 누르면 그 구역으로 부드럽게 옮긴다. 구역이 둘 이상일 때만 그린다.
import { t } from "@lophn/i18n";
import { type RefObject, useCallback, useEffect, useState } from "react";

import type { SettingsPane } from "./model.ts";
import styles from "./settings-tab-view.module.css";

export interface OutlineEntry {
  readonly key: string;
  readonly label: string;
  readonly element: HTMLHeadingElement;
}

export interface SettingsOutlineState {
  readonly pane: SettingsPane | null;
  readonly items: readonly OutlineEntry[];
  readonly activeKey: string | null;
  readonly scrollTo: (entry: OutlineEntry) => void;
}

const noop = () => {};

export const EMPTY_OUTLINE: SettingsOutlineState = {
  pane: null,
  items: [],
  activeKey: null,
  scrollTo: noop,
};

// scroll 컨테이너 위쪽 여백(var(--space-8) = 24px)에 맞춰 제목을 세우고, 그보다 조금 아래를 활성 기준선으로 쓴다.
const SCROLL_TOP_OFFSET = 24;
const ACTIVE_THRESHOLD = 48;
const BOTTOM_EPSILON = 4;

function collectHeadings(column: HTMLElement): OutlineEntry[] {
  const seen = new Map<string, number>();
  const entries: OutlineEntry[] = [];
  for (const heading of column.querySelectorAll("h2")) {
    if (
      heading.closest("[hidden]") !== null ||
      heading.closest('[role="dialog"]') !== null
    ) {
      continue;
    }
    const label = heading.textContent?.trim() ?? "";
    if (label === "") continue;
    const count = (seen.get(label) ?? 0) + 1;
    seen.set(label, count);
    entries.push({
      key: count === 1 ? label : `${label}:${count}`,
      label,
      element: heading,
    });
  }
  return entries;
}

function sameEntries(
  a: readonly OutlineEntry[],
  b: readonly OutlineEntry[],
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (
      a[i]!.key !== b[i]!.key ||
      a[i]!.label !== b[i]!.label ||
      a[i]!.element !== b[i]!.element
    ) {
      return false;
    }
  }
  return true;
}

function activeEntryKey(
  scroll: HTMLElement,
  entries: readonly OutlineEntry[],
): string | null {
  if (entries.length < 2) return null;
  if (
    scroll.scrollTop > 0 &&
    scroll.scrollTop + scroll.clientHeight >=
      scroll.scrollHeight - BOTTOM_EPSILON
  ) {
    return entries[entries.length - 1]!.key;
  }
  const threshold = scroll.getBoundingClientRect().top + ACTIVE_THRESHOLD;
  let active = entries[0]!.key;
  for (const entry of entries) {
    if (entry.element.getBoundingClientRect().top <= threshold) {
      active = entry.key;
    } else {
      break;
    }
  }
  return active;
}

export function useSettingsOutline(
  scrollRef: RefObject<HTMLElement | null>,
  columnRef: RefObject<HTMLDivElement | null>,
  pane: SettingsPane,
): SettingsOutlineState {
  const [collected, setCollected] = useState<{
    readonly pane: SettingsPane;
    readonly items: readonly OutlineEntry[];
  }>({ pane, items: [] });
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const items = collected.pane === pane ? collected.items : [];

  // 항목을 바꾸면 맨 위로 돌아간다.
  useEffect(() => {
    const scroll = scrollRef.current;
    if (scroll !== null) scroll.scrollTop = 0;
  }, [pane, scrollRef]);

  useEffect(() => {
    const column = columnRef.current;
    if (column === null) return;
    const sync = () => {
      const next = collectHeadings(column);
      setCollected((prev) =>
        prev.pane === pane && sameEntries(prev.items, next)
          ? prev
          : { pane, items: next },
      );
    };
    sync();
    if (typeof MutationObserver === "undefined") return;
    const observer = new MutationObserver(sync);
    observer.observe(column, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["hidden"],
    });
    return () => observer.disconnect();
  }, [columnRef, pane]);

  useEffect(() => {
    const scroll = scrollRef.current;
    if (scroll === null || items.length < 2) {
      setActiveKey(null);
      return;
    }
    let frame = 0;
    const update = () => {
      frame = 0;
      const next = activeEntryKey(scroll, items);
      setActiveKey((prev) => (prev === next ? prev : next));
    };
    const onScroll = () => {
      if (frame === 0) frame = requestAnimationFrame(update);
    };
    update();
    scroll.addEventListener("scroll", onScroll, { passive: true });
    let resize: ResizeObserver | undefined;
    if (typeof ResizeObserver !== "undefined" && columnRef.current !== null) {
      resize = new ResizeObserver(onScroll);
      resize.observe(columnRef.current);
    }
    return () => {
      scroll.removeEventListener("scroll", onScroll);
      resize?.disconnect();
      if (frame !== 0) cancelAnimationFrame(frame);
    };
  }, [scrollRef, columnRef, items]);

  const scrollTo = useCallback(
    (entry: OutlineEntry) => {
      const scroll = scrollRef.current;
      if (scroll === null) return;
      const top = Math.max(
        0,
        entry.element.getBoundingClientRect().top -
          scroll.getBoundingClientRect().top +
          scroll.scrollTop -
          SCROLL_TOP_OFFSET,
      );
      scroll.scrollTo({ top, behavior: "smooth" });
      setActiveKey(entry.key);
    },
    [scrollRef],
  );

  return { pane, items, activeKey, scrollTo };
}

export function SettingsOutline({
  items,
  activeKey,
  onSelect,
}: {
  readonly items: readonly OutlineEntry[];
  readonly activeKey: string | null;
  readonly onSelect: (entry: OutlineEntry) => void;
}) {
  if (items.length < 2) return null;
  const label = t("settings.label.outline");
  return (
    <div className={styles.outlineSub} data-settings-outline="">
      <ul className={styles.outlineList} aria-label={label}>
        {items.map((item) => (
          <li key={item.key}>
            <button
              type="button"
              className={styles.outlineItem}
              aria-current={item.key === activeKey ? "location" : undefined}
              onClick={() => onSelect(item)}
            >
              {item.label}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
