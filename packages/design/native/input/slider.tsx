import { useRef, useState } from "react";
import { PanResponder, View } from "react-native";
import { Text } from "../primitives/text.tsx";
import { useTheme } from "../theme.tsx";
import { useFieldLabel } from "./input.tsx";

export interface SliderProps {
  value: number;
  min: number;
  max: number;
  /** The gap between two positions. Any value in the range when omitted. */
  step?: number;
  disabled?: boolean;
  onValueChange: (value: number) => void;
}

const THUMB = 28;

// Clamps to the range and snaps to the nearest step from `min`.
function settle(raw: number, min: number, max: number, step?: number): number {
  const clamped = Math.min(max, Math.max(min, raw));
  if (step === undefined || step <= 0) return clamped;
  const snapped = min + Math.round((clamped - min) / step) * step;
  // 0.1 + 0.2 style leftovers would show up in the text and in the value sent back.
  return Math.min(max, Number(snapped.toPrecision(12)));
}

// Pick a number in a range by dragging the handle or touching the line; the value is written beside it.
export function Slider({
  value,
  min,
  max,
  step,
  disabled,
  onValueChange,
}: SliderProps) {
  const theme = useTheme();
  const label = useFieldLabel();
  const [width, setWidth] = useState(0);
  const live = useRef({
    value,
    min,
    max,
    step,
    disabled,
    width,
    onValueChange,
  });
  live.current = { value, min, max, step, disabled, width, onValueChange };
  const from = useRef(0);

  // The responder is the track itself and its children let touches through, so `locationX` is measured on the track.
  // The handle's center runs from THUMB / 2 to width - THUMB / 2.
  const move = (fraction: number) => {
    const { min, max, step, width, onValueChange, value } = live.current;
    if (width <= THUMB) return;
    const next = settle(
      min + Math.min(1, Math.max(0, fraction)) * (max - min),
      min,
      max,
      step,
    );
    if (next !== value) onValueChange(next);
  };
  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => live.current.disabled !== true,
      onMoveShouldSetPanResponder: () => live.current.disabled !== true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (event) => {
        from.current =
          (event.nativeEvent.locationX - THUMB / 2) /
          Math.max(1, live.current.width - THUMB);
        move(from.current);
      },
      onPanResponderMove: (_event, gesture) =>
        move(
          from.current + gesture.dx / Math.max(1, live.current.width - THUMB),
        ),
    }),
  ).current;

  const span = max - min;
  const fraction =
    span <= 0 ? 0 : Math.min(1, Math.max(0, (value - min) / span));
  const nudge = (direction: 1 | -1) =>
    onValueChange(
      settle(value + direction * (step ?? span / 10), min, max, step),
    );
  const shown = Number(value.toPrecision(12));
  return (
    <View
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ min, max, now: value }}
      accessibilityState={{ disabled }}
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      onAccessibilityAction={(event) => {
        if (disabled) return;
        nudge(event.nativeEvent.actionName === "increment" ? 1 : -1);
      }}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        opacity: disabled ? 0.45 : 1,
      }}
    >
      <View
        {...pan.panHandlers}
        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
        style={{ flex: 1, height: 44, justifyContent: "center" }}
      >
        <View
          pointerEvents="none"
          style={{
            height: 4,
            borderRadius: 999,
            backgroundColor: theme.color.border.base,
          }}
        >
          <View
            style={{
              width: THUMB / 2 + fraction * Math.max(0, width - THUMB),
              height: 4,
              borderRadius: 999,
              backgroundColor: theme.color.ink.background,
            }}
          />
        </View>
        <View
          pointerEvents="none"
          style={{
            position: "absolute",
            left: fraction * Math.max(0, width - THUMB),
            width: THUMB,
            height: THUMB,
            borderRadius: 999,
            backgroundColor: theme.color.ink.background,
            borderWidth: 3,
            borderColor: theme.color.surface.base,
            boxShadow: theme.shadow.lift,
          }}
        />
      </View>
      <Text
        variant="detail"
        weight="medium"
        align="right"
        style={{ minWidth: 36 }}
      >
        {String(shown)}
      </Text>
    </View>
  );
}
