import { t } from "@lophn/i18n";
import {
  Checkbox,
  DateTimeInput,
  Field,
  FilterChips,
  Input,
  Radio,
  Slider,
  Text,
} from "@lophn/ui-native";
import { Search } from "lucide-react-native";
import { type ReactNode, useState } from "react";
import { Pressable, View } from "react-native";
import {
  dateTimeFormOf,
  type KitProps,
  runChecks,
  type SurfaceNode,
} from "../../../protocol/a2ui/mod.ts";
import { type DrawContext, scopeOf, textOf, useBinding } from "./context.ts";

// An input of a surface that is already answered (or whose conversation moved on) cannot be touched, only scrolled past.
function Locked({ ctx, children }: { ctx: DrawContext; children: ReactNode }) {
  return ctx.locked ? (
    <View pointerEvents="none" style={{ opacity: 0.45 }}>
      {children}
    </View>
  ) : (
    <>{children}</>
  );
}

// The label and the failed `@checks` messages around one input. Without a label the input has no name of its own.
function Labelled({
  label,
  node,
  ctx,
  children,
}: {
  label: string;
  node: SurfaceNode;
  ctx: DrawContext;
  children: ReactNode;
}) {
  const problems = runChecks(node.component, scopeOf(node, ctx));
  const hint = problems.length === 0 ? undefined : problems.join(" ");
  return (
    <Locked ctx={ctx}>
      {label === "" ? (
        children
      ) : (
        <Field label={label} hint={hint}>
          {children}
        </Field>
      )}
    </Locked>
  );
}

export function TextFieldNode({
  node,
  props,
  ctx,
}: {
  node: SurfaceNode;
  props: KitProps<"TextField">;
  ctx: DrawContext;
}) {
  const [value, set] = useBinding(props.value, node, ctx);
  const number = props.variant === "number";
  const [typed, setTyped] = useState("");
  const parse = (text: string) => {
    const parsed = text.trim() === "" ? Number.NaN : Number(text);
    return Number.isFinite(parsed) ? parsed : null;
  };
  // A number field holds a JSON number (null when empty or not a number). The box keeps what was typed while it still
  // reads as the stored number, so "1." and "-" are not erased on the way.
  const shown =
    number && parse(typed) === value
      ? typed
      : value === null
        ? ""
        : String(value);
  return (
    <Labelled label={textOf(props.label, node, ctx)} node={node} ctx={ctx}>
      <Input
        value={shown}
        onChangeText={(text) => {
          setTyped(text);
          set(number ? parse(text) : text);
        }}
        placeholder={
          props.placeholder === undefined
            ? undefined
            : textOf(props.placeholder, node, ctx)
        }
        multiline={props.variant === "longText"}
        keyboardType={number ? "numeric" : undefined}
      />
    </Labelled>
  );
}

export function CheckBoxNode({
  node,
  props,
  ctx,
}: {
  node: SurfaceNode;
  props: KitProps<"CheckBox">;
  ctx: DrawContext;
}) {
  const [value, set] = useBinding(props.value, node, ctx);
  const on = value === true;
  const problems = runChecks(node.component, scopeOf(node, ctx));
  const label = textOf(props.label, node, ctx);
  return (
    <Locked ctx={ctx}>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityLabel={label}
        accessibilityState={{ checked: on }}
        onPress={() => set(!on)}
        style={{
          minHeight: 44,
          flexDirection: "row",
          alignItems: "center",
          gap: 12,
        }}
      >
        <Checkbox on={on} />
        <Text grow>{label}</Text>
      </Pressable>
      {problems.length > 0 && (
        <Text variant="note" tone="critical">
          {problems.join(" ")}
        </Text>
      )}
    </Locked>
  );
}

export function ChoicePickerNode({
  node,
  props,
  ctx,
}: {
  node: SurfaceNode;
  props: KitProps<"ChoicePicker">;
  ctx: DrawContext;
}) {
  const [value, set] = useBinding(props.value, node, ctx);
  const [filter, setFilter] = useState("");
  const chosen = Array.isArray(value)
    ? value.filter((one): one is string => typeof one === "string")
    : [];
  const single = props.variant === "mutuallyExclusive";
  const options = props.options.map((option) => ({
    label: textOf(option.label, node, ctx),
    value: option.value,
  }));
  const shown = options.filter((option) =>
    option.label.toLowerCase().includes(filter.trim().toLowerCase()),
  );
  const toggle = (picked: string) =>
    set(
      single
        ? [picked]
        : chosen.includes(picked)
          ? chosen.filter((one) => one !== picked)
          : [...chosen, picked],
    );
  const chips = single && props.displayStyle === "chips";
  return (
    <Labelled
      label={props.label === undefined ? "" : textOf(props.label, node, ctx)}
      node={node}
      ctx={ctx}
    >
      <View style={{ gap: 4 }}>
        {props.filterable === true && (
          <Input
            compact
            soft
            icon={Search}
            value={filter}
            onChangeText={setFilter}
            placeholder={t("common.label.search")}
          />
        )}
        {chips ? (
          <FilterChips
            items={shown.map((option) => option.label)}
            on={shown.findIndex((option) => chosen.includes(option.value))}
            onChange={(at) => {
              const picked = shown[at];
              if (picked !== undefined) toggle(picked.value);
            }}
          />
        ) : (
          shown.map((option) => {
            const on = chosen.includes(option.value);
            return (
              <Pressable
                key={option.value}
                accessibilityRole={single ? "radio" : "checkbox"}
                accessibilityLabel={option.label}
                accessibilityState={single ? { selected: on } : { checked: on }}
                onPress={() => toggle(option.value)}
                style={{
                  minHeight: 44,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 12,
                }}
              >
                {single ? <Radio on={on} /> : <Checkbox on={on} />}
                <Text grow>{option.label}</Text>
              </Pressable>
            );
          })
        )}
      </View>
    </Labelled>
  );
}

export function SliderNode({
  node,
  props,
  ctx,
}: {
  node: SurfaceNode;
  props: KitProps<"Slider">;
  ctx: DrawContext;
}) {
  const [value, set] = useBinding(props.value, node, ctx);
  const min = props.min ?? 0;
  const current = typeof value === "number" ? value : min;
  return (
    <Labelled
      label={props.label === undefined ? "" : textOf(props.label, node, ctx)}
      node={node}
      ctx={ctx}
    >
      <Slider
        value={current}
        min={min}
        max={props.max}
        step={
          props.steps === undefined ? undefined : (props.max - min) / props.steps
        }
        onValueChange={set}
      />
    </Labelled>
  );
}

export function DateTimeInputNode({
  node,
  props,
  ctx,
}: {
  node: SurfaceNode;
  props: KitProps<"DateTimeInput">;
  ctx: DrawContext;
}) {
  const [value, set] = useBinding(props.value, node, ctx);
  const bound = (one: typeof props.min) =>
    one === undefined ? undefined : textOf(one, node, ctx);
  return (
    <Labelled
      label={props.label === undefined ? "" : textOf(props.label, node, ctx)}
      node={node}
      ctx={ctx}
    >
      <DateTimeInput
        value={typeof value === "string" ? value : ""}
        mode={dateTimeFormOf(props)}
        now={new Date(ctx.now())}
        min={bound(props.min)}
        max={bound(props.max)}
        locale={ctx.locale}
        onValueChange={set}
      />
    </Labelled>
  );
}
