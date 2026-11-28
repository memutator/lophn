// 폭을 차지하지 않는 세로 scroll 칸. native scrollbar는 줄 폭을 밀어 줄 끝 단추와 점의 자리를 흔들므로 숨기고,
// 줄 위에 얇은 thumb을 띄운다. thumb은 칸에 마우스를 올리거나 scroll하는 동안만 보이고 끌어서 옮길 수 있다.
import {
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  useEffect,
  useRef,
} from "react";
import styles from "./overlay-scroll.module.css";

// thumb이 잡히지 않을 만큼 짧아지지 않게 하는 최소 길이(px).
const MIN_THUMB = 24;

export function OverlayScroll({
  className,
  children,
  ...data
}: {
  /** scroll하는 칸에 붙는다(안쪽 배치: flex, gap). */
  className?: string;
  children: ReactNode;
  [key: `data-${string}`]: string | undefined;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const thumb = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const box = scroller.current;
    const bar = thumb.current;
    if (box === null || bar === null) return;
    const place = () => {
      const { scrollTop, scrollHeight, clientHeight } = box;
      const overflow = scrollHeight - clientHeight;
      bar.hidden = overflow <= 1;
      if (bar.hidden) return;
      const size = Math.max(MIN_THUMB, clientHeight ** 2 / scrollHeight);
      bar.style.height = `${size}px`;
      bar.style.transform = `translateY(${(scrollTop / overflow) * (clientHeight - size)}px)`;
    };
    const onScroll = () => {
      place();
      bar.dataset.scrolling = "";
    };
    const onScrollEnd = () => {
      delete bar.dataset.scrolling;
    };
    place();
    box.addEventListener("scroll", onScroll, { passive: true });
    box.addEventListener("scrollend", onScrollEnd);
    // 칸 크기와 안쪽 줄 수가 바뀌면 길이를 다시 잰다.
    const sizes = new ResizeObserver(place);
    sizes.observe(box);
    const rows = new MutationObserver(place);
    rows.observe(box, { childList: true, subtree: true });
    return () => {
      box.removeEventListener("scroll", onScroll);
      box.removeEventListener("scrollend", onScrollEnd);
      sizes.disconnect();
      rows.disconnect();
    };
  }, []);

  const drag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const box = scroller.current;
    if (box === null) return;
    event.preventDefault();
    const bar = event.currentTarget;
    const fromY = event.clientY;
    const fromTop = box.scrollTop;
    const travel = box.clientHeight - bar.offsetHeight;
    const ratio =
      travel <= 0 ? 0 : (box.scrollHeight - box.clientHeight) / travel;
    bar.setPointerCapture(event.pointerId);
    const move = (moved: PointerEvent) => {
      box.scrollTop = fromTop + (moved.clientY - fromY) * ratio;
    };
    const end = () => {
      bar.removeEventListener("pointermove", move);
      bar.removeEventListener("pointerup", end);
      bar.removeEventListener("pointercancel", end);
    };
    bar.addEventListener("pointermove", move);
    bar.addEventListener("pointerup", end);
    bar.addEventListener("pointercancel", end);
  };

  return (
    <div className={styles.frame}>
      <div
        ref={scroller}
        className={
          className === undefined
            ? styles.scroller
            : `${styles.scroller} ${className}`
        }
        {...data}
      >
        {children}
      </div>
      <div
        ref={thumb}
        className={styles.thumb}
        aria-hidden="true"
        hidden
        onPointerDown={drag}
      />
    </div>
  );
}
