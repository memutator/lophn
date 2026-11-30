import { Popover, PopoverRow, Tooltip } from "@lophn/ui/overlay";
import { Fragment, type ReactElement, type ReactNode } from "react";

import { type HoverSection, sectionHeading } from "./agent-sections.tsx";
import styles from "./hover-list.module.css";

/** pointer를 올리면 묶음 목록이 뜨는 단추. 누르기는 단추 자기 일이다. 빈 묶음은 그리지 않는다. */
export function HoverList({
  trigger,
  sections,
  headContent,
  extraContent,
  tip,
}: {
  trigger: ReactElement;
  sections: readonly HoverSection[];
  /** 묶음 앞에 놓는 머리(예: 새 세션을 열 worktree 고르기). */
  headContent?: ReactNode;
  /** 묶음 뒤에 이어 붙이는 공용 목록(예: Project commands). */
  extraContent?: ReactNode;
  /** 목록이 없을 때 trigger의 tooltip. */
  tip?: ReactNode;
}) {
  const shown = sections.filter((section) => section.items.length > 0);
  if (shown.length === 0 && extraContent == null) {
    return tip == null ? trigger : <Tooltip content={tip}>{trigger}</Tooltip>;
  }
  return (
    <Popover hover trigger={trigger}>
      {headContent}
      {shown.map((section, index) => (
        <Fragment key={section.id}>
          {index === 0 ? null : <div className={styles.hoverDivider} />}
          <div className={styles.hoverHead}>{sectionHeading(section)}</div>
          {section.items.map((item) => (
            <PopoverRow key={item.id} onSelect={item.onSelect}>
              <span className={styles.hoverIcon}>{item.leading}</span>
              <span className={styles.hoverLabel}>{item.label}</span>
            </PopoverRow>
          ))}
        </Fragment>
      ))}
      {extraContent == null ? null : (
        <>
          {shown.length === 0 ? null : <div className={styles.hoverDivider} />}
          {extraContent}
        </>
      )}
    </Popover>
  );
}
