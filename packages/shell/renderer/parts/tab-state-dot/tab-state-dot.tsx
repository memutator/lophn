// 탭의 상태 점. 탭 줄, 띄운 패널, 접힌 chip, 떼어 낸 창이 같은 점을 그린다.
import { t } from "@lophn/i18n";
import type { SessionDot } from "../agent-session/activity.ts";
import styles from "./tab-state-dot.module.css";

// finished는 터미널 안 agent의 turn이 끝났는데 아직 안 본 탭이라 "Session ended"와 뜻이 다르다.
export function dotLabel(dot: SessionDot) {
  if (dot === "finished") return t("project-workspace.label.tab-finished");
  if (dot === "failed") return t("run-list.label.failed");
  return t(`common.label.tab-${dot}`);
}

export function TabStateDot({
  dot,
  className,
}: {
  dot: SessionDot;
  className?: string;
}) {
  return (
    <span
      className={
        className === undefined ? styles.dot : `${styles.dot} ${className}`
      }
      data-state={dot}
      role="img"
      aria-label={dotLabel(dot)}
    />
  );
}
