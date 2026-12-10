import * as Radix from "@radix-ui/react-select";
import { Check, ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import { useField } from "../field/field-context.ts";
import { Icon } from "../../primitives/icon/icon.tsx";
import {
  componentMark,
  controlIconPixels,
  type ControlSize,
  cx,
  iconPixels,
  pixels,
} from "../../_shared/shared.ts";
import { tokens } from "../../../tokens.ts";
import styles from "./select.module.css";

export interface SelectOption {
  value: string;
  label: string;
  leading?: ReactNode;
  disabled?: boolean;
}

export interface SelectProps {
  options: readonly SelectOption[];
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  placeholder?: string;
  size?: ControlSize;
  disabled?: boolean;
}

// 열고 닫기·키보드 선택·focus 복귀는 Radix Select가 맡는다.
export function Select({
  options,
  placeholder,
  size = "md",
  ...state
}: SelectProps) {
  const field = useField("Select");
  return (
    <Radix.Root {...state}>
      <Radix.Trigger
        id={field.id}
        data-size={size}
        data-invalid={field.invalid || undefined}
        className={cx(styles.trigger, styles[size])}
        {...componentMark("Select")}
      >
        <Radix.Value placeholder={placeholder} />
        <Radix.Icon className={styles.chevron}>
          <Icon icon={ChevronDown} pixels={controlIconPixels(size)} />
        </Radix.Icon>
      </Radix.Trigger>
      <Radix.Portal>
        <Radix.Content
          className={styles.content}
          position="popper"
          side="bottom"
          align="start"
          collisionPadding={pixels(tokens.space[2])}
          {...componentMark("Select")}
        >
          <Radix.Viewport className={styles.viewport}>
            {options.map((option) => (
              <Radix.Item
                key={option.value}
                value={option.value}
                textValue={option.label}
                disabled={option.disabled}
                className={styles.item}
              >
                <Radix.ItemText>
                  {option.leading === undefined ? (
                    option.label
                  ) : (
                    <span className={styles.optionLabel}>
                      <span aria-hidden="true" className={styles.leading}>
                        {option.leading}
                      </span>
                      {option.label}
                    </span>
                  )}
                </Radix.ItemText>
                <Radix.ItemIndicator className={styles.indicator}>
                  <Icon icon={Check} pixels={iconPixels("base")} />
                </Radix.ItemIndicator>
              </Radix.Item>
            ))}
          </Radix.Viewport>
        </Radix.Content>
      </Radix.Portal>
    </Radix.Root>
  );
}
