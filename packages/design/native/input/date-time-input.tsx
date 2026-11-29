import { formatDate, t } from "@lophn/i18n";
import {
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
} from "lucide-react-native";
import { useRef, useState } from "react";
import {
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  View,
} from "react-native";
import {
  dateOf,
  monthOf,
  monthWeeks,
  shiftDayByMonth,
} from "../../components/input/calendar/month.ts";
import { parseDay, toDay } from "../../components/input/filter/range.ts";
import { Sheet } from "../overlay/sheet.tsx";
import { Icon } from "../primitives/icon.tsx";
import { IconButton } from "../primitives/icon-button.tsx";
import { Text } from "../primitives/text.tsx";
import { useTheme } from "../theme.tsx";
import { useFieldLabel } from "./input.tsx";

export interface DateTimeInputProps {
  /** "YYYY-MM-DD" (date), "HH:mm" (time) or "YYYY-MM-DDTHH:mm" (datetime), 24 hours, no time zone. An empty text is not picked yet. */
  value: string;
  mode: "date" | "time" | "datetime";
  /** Marks today and picks the month and the time the list opens on. Read from the app's clock, not here. */
  now: Date;
  /** The first and the last value that can be picked, in the same form as `value`. */
  min?: string;
  max?: string;
  locale?: string;
  /** Minutes between two times of the list. */
  step?: number;
  disabled?: boolean;
  onValueChange: (value: string) => void;
}

const DAY_MINUTES = 24 * 60;
const ROW = 44;

function minutesOf(time: string): number | undefined {
  const match = /^(\d{2}):(\d{2})$/.exec(time);
  if (match === null) return undefined;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  return hours > 23 || minutes > 59 ? undefined : hours * 60 + minutes;
}

function timeOf(minutes: number): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}

// A time of day or a day with a time, read in the device's own clock: no time zone is part of the value.
function wall(day: string, time: string): Date {
  const date = parseDay(day) ?? new Date(2000, 0, 1);
  const minutes = minutesOf(time) ?? 0;
  date.setHours(Math.floor(minutes / 60), minutes % 60);
  return date;
}

// The list's times: every `step` minutes, with a value the app set between them kept so the mark shows.
function timeOptions(step: number, picked: number | undefined): number[] {
  const gap = Math.max(1, Math.round(step));
  const options: number[] = [];
  for (let at = 0; at < DAY_MINUTES; at += gap) options.push(at);
  if (picked !== undefined && !options.includes(picked)) {
    options.push(picked);
    options.sort((a, b) => a - b);
  }
  return options;
}

function MonthGrid({
  month,
  picked,
  today,
  inside,
  locale,
  onPick,
}: {
  month: string;
  picked: string;
  today: string;
  inside: (day: string) => boolean;
  locale: string;
  onPick: (day: string) => void;
}) {
  const theme = useTheme();
  const weeks = monthWeeks(month);
  return (
    <View style={{ paddingHorizontal: 12 }}>
      <View style={{ flexDirection: "row" }}>
        {weeks[0]?.map((day) => (
          <View key={day} style={{ flex: 1, alignItems: "center", height: 32 }}>
            <Text variant="caption" tone="muted">
              {formatDate(dateOf(day), locale, { weekday: "short" })}
            </Text>
          </View>
        ))}
      </View>
      {weeks.map((week) => (
        <View key={week[0]} style={{ flexDirection: "row" }}>
          {week.map((day) => {
            const selected = day === picked;
            const allowed = inside(day);
            return (
              <Pressable
                key={day}
                accessibilityRole="button"
                accessibilityLabel={formatDate(dateOf(day), locale, {
                  weekday: "long",
                  month: "long",
                  day: "numeric",
                  year: "numeric",
                })}
                accessibilityState={{ selected, disabled: !allowed }}
                disabled={!allowed}
                onPress={() => onPick(day)}
                style={{
                  flex: 1,
                  height: ROW,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <View
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: 999,
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: selected
                      ? theme.color.ink.background
                      : "transparent",
                    borderWidth: day === today && !selected ? 1 : 0,
                    borderColor: theme.color.border.strong,
                  }}
                >
                  <Text
                    variant="detail"
                    weight={selected ? "medium" : "regular"}
                    tone={
                      selected
                        ? "inverse"
                        : !allowed
                          ? "disabled"
                          : monthOf(day) === month
                            ? "primary"
                            : "muted"
                    }
                  >
                    {String(Number(day.slice(8)))}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

function TimeList({
  options,
  picked,
  now,
  inside,
  locale,
  onPick,
}: {
  options: readonly number[];
  picked: number | undefined;
  now: Date;
  inside: (time: string) => boolean;
  locale: string;
  onPick: (time: string) => void;
}) {
  // Opens with the picked time (else the next one from now) near the middle.
  const current = now.getHours() * 60 + now.getMinutes();
  const focus =
    picked !== undefined && options.includes(picked)
      ? picked
      : options.find((at) => at >= current);
  const index = focus === undefined ? 0 : options.indexOf(focus);
  const box = useRef<ScrollViewInstance>(null);
  const placed = useRef(false);
  return (
    <ScrollView
      ref={box}
      nestedScrollEnabled
      style={{ maxHeight: ROW * 6 }}
      onLayout={() => {
        if (placed.current) return;
        placed.current = true;
        box.current?.scrollTo({
          y: Math.max(0, (index - 2) * ROW),
          animated: false,
        });
      }}
    >
      {options.map((at) => {
        const time = timeOf(at);
        const selected = at === picked;
        const allowed = inside(time);
        return (
          <Pressable
            key={at}
            accessibilityRole="button"
            accessibilityState={{ selected, disabled: !allowed }}
            disabled={!allowed}
            onPress={() => onPick(time)}
            style={{
              minHeight: ROW,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              paddingHorizontal: 20,
              opacity: allowed ? 1 : 0.45,
            }}
          >
            <Text weight={selected ? "medium" : "regular"}>
              {formatDate(wall("", time), locale, {
                hour: "numeric",
                minute: "2-digit",
              })}
            </Text>
            {selected && <Icon icon={Check} />}
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

// Take a date, a time or both. The pressable box opens a sheet with one month and one list of times; no native picker is used.
export function DateTimeInput({
  value,
  mode,
  now,
  min,
  max,
  locale = "en",
  step = 15,
  disabled,
  onValueChange,
}: DateTimeInputProps) {
  const theme = useTheme();
  const fieldLabel = useFieldLabel();
  const [open, setOpen] = useState(false);
  const withDay = mode !== "time";
  const withTime = mode !== "date";
  const today = toDay(now);
  const valueDay = withDay ? value.slice(0, 10) : "";
  const valueTime = withTime ? (mode === "time" ? value : value.slice(11)) : "";
  const [day, setDay] = useState("");
  const [time, setTime] = useState("");
  const [month, setMonth] = useState(monthOf(today));

  const shown =
    withDay && parseDay(valueDay) === undefined
      ? undefined
      : withTime && minutesOf(valueTime) === undefined
        ? undefined
        : formatDate(
            wall(valueDay, valueTime),
            locale,
            mode === "time"
              ? { hour: "numeric", minute: "2-digit" }
              : mode === "date"
                ? { month: "short", day: "numeric", year: "numeric" }
                : {
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                    hour: "numeric",
                    minute: "2-digit",
                  },
          );
  const placeholder = t(
    mode === "time" ? "common.label.pick-time" : "common.label.pick-date",
  );

  const show = () => {
    const pickedDay = parseDay(valueDay) === undefined ? "" : valueDay;
    setDay(pickedDay);
    setTime(minutesOf(valueTime) === undefined ? "" : valueTime);
    setMonth(monthOf(pickedDay === "" ? today : pickedDay));
    setOpen(true);
  };
  // Sets what was picked; the sheet closes once the value is whole.
  const pick = (nextDay: string, nextTime: string) => {
    setDay(nextDay);
    setTime(nextTime);
    if ((withDay && nextDay === "") || (withTime && nextTime === "")) return;
    onValueChange(
      mode === "date"
        ? nextDay
        : mode === "time"
          ? nextTime
          : `${nextDay}T${nextTime}`,
    );
    setOpen(false);
  };

  const dayInside = (candidate: string) =>
    (min === undefined || candidate >= min.slice(0, 10)) &&
    (max === undefined || candidate <= max.slice(0, 10));
  const timeInside = (candidate: string) => {
    const whole =
      mode === "time" ? candidate : day === "" ? "" : `${day}T${candidate}`;
    return (
      whole === "" ||
      ((min === undefined || whole >= min) &&
        (max === undefined || whole <= max))
    );
  };

  const pickedMinutes = minutesOf(time);
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          fieldLabel === undefined || shown === undefined
            ? (fieldLabel ?? shown ?? placeholder)
            : `${fieldLabel}, ${shown}`
        }
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={show}
        style={{
          minHeight: 50,
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          paddingHorizontal: 14,
          borderWidth: 1,
          borderColor: theme.color.border.base,
          borderRadius: 12,
          backgroundColor: theme.color.surface.base,
          opacity: disabled ? 0.45 : 1,
        }}
      >
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text
            tone={shown === undefined ? "muted" : "primary"}
            numberOfLines={1}
          >
            {shown ?? placeholder}
          </Text>
        </View>
        <Icon
          icon={mode === "time" ? Clock : CalendarDays}
          size={18}
          tone="muted"
        />
      </Pressable>
      <Sheet open={open} onClose={() => setOpen(false)} title={fieldLabel}>
        {withDay && (
          <View style={{ paddingBottom: 8 }}>
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                paddingHorizontal: 8,
              }}
            >
              <IconButton
                icon={ChevronLeft}
                label={t("common.button.previous-month")}
                onPress={() =>
                  setMonth(monthOf(shiftDayByMonth(`${month}-01`, -1)))
                }
              />
              <Text weight="medium">
                {formatDate(dateOf(`${month}-01`), locale, {
                  month: "long",
                  year: "numeric",
                })}
              </Text>
              <IconButton
                icon={ChevronRight}
                label={t("common.button.next-month")}
                onPress={() =>
                  setMonth(monthOf(shiftDayByMonth(`${month}-01`, 1)))
                }
              />
            </View>
            <MonthGrid
              month={month}
              picked={day}
              today={today}
              inside={dayInside}
              locale={locale}
              onPick={(next) => pick(next, time)}
            />
          </View>
        )}
        {withTime && (
          <TimeList
            options={timeOptions(step, pickedMinutes)}
            picked={pickedMinutes}
            now={now}
            inside={timeInside}
            locale={locale}
            onPick={(next) => pick(day, next)}
          />
        )}
      </Sheet>
    </>
  );
}
