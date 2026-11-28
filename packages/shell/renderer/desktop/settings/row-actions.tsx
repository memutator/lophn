// 설정 줄 오른쪽 끝의 조용한 행동. 하나나 둘이면 아이콘 단추(tooltip이 이름), 셋 이상이면 … menu 하나다.
// 줄마다 테두리 단추를 늘어놓지 않으려고 둔다.
import { Menu, type MenuItem, Tooltip } from "@lophn/ui/overlay";
import { IconButton, type IconButtonProps } from "@lophn/ui/primitives";

import { shellIcons } from "../../icons/mod.ts";
import styles from "./settings.module.css";

type DataProps = { readonly [key: `data-${string}`]: string | undefined };

export function RowActions({ children }: { children: React.ReactNode }) {
  return <div className={styles.rowActions}>{children}</div>;
}

export function RowAction({
  icon,
  label,
  disabled,
  onClick,
  ...data
}: Pick<IconButtonProps, "icon" | "label" | "disabled" | "onClick"> &
  DataProps) {
  return (
    <Tooltip content={label}>
      <IconButton
        size="sm"
        icon={icon}
        label={label}
        disabled={disabled}
        onClick={onClick}
        {...data}
      />
    </Tooltip>
  );
}

export function RowMenu({
  label,
  items,
  onSelect,
  ...data
}: {
  /** menu 단추의 이름(무엇의 행동인지). */
  readonly label: string;
  readonly items: readonly MenuItem[];
  readonly onSelect: (id: string) => void;
} & DataProps) {
  return (
    <Menu
      // Tooltip으로 감싸면 Menu trigger의 pointer 처리가 IconButton에 닿지 않아 menu가 열리지 않는다. label이 이름이다.
      trigger={
        <IconButton size="sm" icon={shellIcons.more} label={label} {...data} />
      }
      items={items}
      onSelect={onSelect}
    />
  );
}
