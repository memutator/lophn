import type { PointerEvent as ReactPointerEvent } from "react";

import type { DragOutcome } from "./model.ts";

interface PointerDrag {
  /** 누른 자리에서 움직인 거리. 미리보기만 바꾼다. */
  move: (dx: number, dy: number) => void;
  /** drag-end면 마지막 값을 적용하고 drag-cancel이면 시작 값으로 돌린다. */
  finish: (outcome: DragOutcome) => void;
}

/**
 * sidebar 폭·칸 경계·floated 패널 drag. 놓으면 drag-end, Esc나 pointercancel이면 drag-cancel을
 * 낸다. overlay pointer DTO와 같은 두 끝이다.
 */
export function startPointerDrag(
  event: ReactPointerEvent<HTMLElement>,
  drag: PointerDrag,
): void {
  if (event.button !== 0) return;
  event.preventDefault();
  const startX = event.clientX;
  const startY = event.clientY;
  let lastX = startX;
  let lastY = startY;
  const target = event.currentTarget;
  const pointerId = event.pointerId;
  // native view·<webview> 위로 빠르게 지나가도 pointermove·pointerup이 끊기지 않게 capture한다.
  try {
    target.setPointerCapture?.(pointerId);
  } catch {
    // 합성 pointer event(테스트)에는 active pointer가 없다.
  }
  // 창 밖으로 나가도 놓침이 없도록 문서 전체에서 듣는다.
  const root = target.ownerDocument;
  target.setAttribute("data-dragging", "");
  const move = (next: PointerEvent) => {
    lastX = next.clientX;
    lastY = next.clientY;
    drag.move(lastX - startX, lastY - startY);
  };
  const stop = (outcome: DragOutcome) => {
    root.removeEventListener("pointermove", move);
    root.removeEventListener("pointerup", up);
    root.removeEventListener("pointercancel", cancel);
    root.removeEventListener("keydown", escape, true);
    target.removeAttribute("data-dragging");
    if (target.hasPointerCapture?.(pointerId)) {
      target.releasePointerCapture(pointerId);
    }
    drag.finish(outcome);
  };
  const up = () => stop({ type: "drag-end", x: lastX, y: lastY });
  const cancel = () => stop({ type: "drag-cancel" });
  const escape = (key: KeyboardEvent) => {
    if (key.key !== "Escape") return;
    key.preventDefault();
    cancel();
  };
  root.addEventListener("pointermove", move);
  root.addEventListener("pointerup", up);
  root.addEventListener("pointercancel", cancel);
  root.addEventListener("keydown", escape, true);
}
