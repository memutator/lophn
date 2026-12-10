import { formatDate, formatNumber, t } from "@lophn/i18n";
import {
  BarChart,
  Button,
  Card,
  DiffLine,
  Divider,
  Icon,
  Image,
  LineChart,
  Sheet,
  StatusMark,
  Table,
  Tabs,
  Text,
  useTheme,
} from "@lophn/ui-native";
import { ChevronDown, ChevronRight } from "lucide-react-native";
import { Fragment, type ReactNode, useState } from "react";
import { Pressable, ScrollView, View, type ViewStyle } from "react-native";
import { Path, Svg } from "react-native-svg";
import {
  actionLine,
  imageSourceOf,
  type KitComponentName,
  type KitProps,
  resolveAction,
  runChecks,
  type SurfaceNode,
} from "../../../protocol/a2ui/mod.ts";
import type { JsonValue } from "../../../protocol/base/json-values.ts";
import { compareLines } from "../../../shell/renderer/line-diff.ts";
import {
  type DrawContext,
  scopeOf,
  textOf,
  valueOf,
} from "./context.ts";
import { SURFACE_ICONS } from "./icons.ts";
import {
  CheckBoxNode,
  ChoicePickerNode,
  DateTimeInputNode,
  SliderNode,
  TextFieldNode,
} from "./inputs.tsx";

type Align = "start" | "center" | "end" | "stretch";
const FLEX_ALIGN: Record<Align, ViewStyle["alignItems"]> = {
  start: "flex-start",
  center: "center",
  end: "flex-end",
  stretch: "stretch",
};
const FLEX_JUSTIFY: Record<
  NonNullable<KitProps<"Row">["justify"]>,
  ViewStyle["justifyContent"]
> = {
  start: "flex-start",
  center: "center",
  end: "flex-end",
  spaceBetween: "space-between",
  spaceAround: "space-around",
  spaceEvenly: "space-evenly",
  // The children take the free room themselves (see `Child`).
  stretch: "flex-start",
};
const GAP = 8;

// A child in a Row or a Column: `weight` is its share of the free room, and `justify: stretch` gives every child an equal one.
function Child({
  node,
  stretch,
  ctx,
}: {
  node: SurfaceNode;
  stretch: boolean;
  ctx: DrawContext;
}) {
  const weight = node.component.weight ?? (stretch ? 1 : undefined);
  const body = ctx.draw(node);
  return weight === undefined ? (
    body
  ) : (
    <View style={{ flexGrow: weight, flexShrink: 1, flexBasis: 0 }}>
      {body}
    </View>
  );
}

function Stack({
  node,
  props,
  ctx,
  row,
}: {
  node: SurfaceNode;
  props: KitProps<"Row">;
  ctx: DrawContext;
  row: boolean;
}) {
  return (
    <View
      style={{
        flexDirection: row ? "row" : "column",
        // A row folds onto the next line when its children do not fit the width.
        flexWrap: row ? "wrap" : "nowrap",
        gap: GAP,
        justifyContent: FLEX_JUSTIFY[props.justify ?? "start"],
        alignItems: FLEX_ALIGN[props.align ?? "stretch"],
      }}
    >
      {node.children.map((child) => (
        <Fragment key={child.key}>
          <Child node={child} stretch={props.justify === "stretch"} ctx={ctx} />
        </Fragment>
      ))}
    </View>
  );
}

function ListNode({
  node,
  props,
  ctx,
}: {
  node: SurfaceNode;
  props: KitProps<"List">;
  ctx: DrawContext;
}) {
  const children = node.children.map((child) => (
    <Fragment key={child.key}>{ctx.draw(child)}</Fragment>
  ));
  return props.direction === "horizontal" ? (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={{
        gap: GAP,
        alignItems: FLEX_ALIGN[props.align ?? "stretch"],
      }}
    >
      {children}
    </ScrollView>
  ) : (
    <View style={{ gap: GAP, alignItems: FLEX_ALIGN[props.align ?? "stretch"] }}>
      {children}
    </View>
  );
}

function TabsNode({
  node,
  props,
  ctx,
}: {
  node: SurfaceNode;
  props: KitProps<"Tabs">;
  ctx: DrawContext;
}) {
  const [on, setOn] = useState(0);
  const at = Math.min(on, props.tabs.length - 1);
  const selected = node.children[at];
  return (
    <View style={{ gap: 12 }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <Tabs
          items={props.tabs.map((tab) => textOf(tab.title, node, ctx))}
          on={at}
          onChange={setOn}
        />
      </ScrollView>
      {selected !== undefined && ctx.draw(selected)}
    </View>
  );
}

// The trigger opens the content in a sheet. The press goes to the box around the trigger, not to the trigger itself,
// so a Button used as trigger does not also send its own action.
function ModalNode({ node, ctx }: { node: SurfaceNode; ctx: DrawContext }) {
  const [open, setOpen] = useState(false);
  const [trigger, content] = node.children;
  return (
    <>
      <Pressable accessibilityRole="button" onPress={() => setOpen(true)}>
        <View pointerEvents="none">{trigger && ctx.draw(trigger)}</View>
      </Pressable>
      <Sheet open={open} onClose={() => setOpen(false)}>
        <View style={{ paddingHorizontal: 20, paddingBottom: 12 }}>
          {content && ctx.draw(content)}
        </View>
      </Sheet>
    </>
  );
}

function IconNode({
  node,
  props,
  ctx,
}: {
  node: SurfaceNode;
  props: KitProps<"Icon">;
  ctx: DrawContext;
}) {
  const theme = useTheme();
  const name = valueOf(props.name, node, ctx);
  if (typeof name === "string" && Object.hasOwn(SURFACE_ICONS, name)) {
    return (
      <Icon icon={SURFACE_ICONS[name as keyof typeof SURFACE_ICONS]} />
    );
  }
  if (typeof name === "object" && name !== null && !Array.isArray(name)) {
    const path = name.svgPath;
    if (typeof path === "string") {
      return (
        <Svg width={24} height={24} viewBox="0 0 24 24">
          <Path d={path} fill={theme.color.text.primary} />
        </Svg>
      );
    }
  }
  // A name this phone does not know (the list grew) is said in words instead.
  return (
    <Text variant="small" tone="muted">
      {typeof name === "string" ? name : ""}
    </Text>
  );
}

function MediaLine({
  kind,
  description,
}: {
  kind: "video" | "audio";
  description: string;
}) {
  const media = t(
    kind === "video" ? "mobile.kit.label.video" : "mobile.kit.label.audio",
  );
  return (
    <Text variant="small" tone="muted">
      {description === ""
        ? media
        : t("mobile.kit.label.media-described", { media, description })}
    </Text>
  );
}

// The first Text under a node: a Button without a Text child is named by it in the line that goes to the agent.
function firstText(node: SurfaceNode, ctx: DrawContext): string {
  if (node.component.component === "Text") {
    return textOf(
      (node.component as { text?: KitProps<"Text">["text"] }).text,
      node,
      ctx,
    );
  }
  for (const child of node.children) {
    const found = firstText(child, ctx);
    if (found !== "") return found;
  }
  return "";
}

const BUTTON_VARIANT = {
  default: "secondary",
  primary: "primary",
  borderless: "ghost",
} as const;

function ButtonNode({
  node,
  props,
  ctx,
}: {
  node: SurfaceNode;
  props: KitProps<"Button">;
  ctx: DrawContext;
}) {
  const child = node.children[0];
  if (child === undefined) return null;
  const scope = scopeOf(node, ctx);
  const problems = runChecks(node.component, scope);
  const blocked = ctx.locked || problems.length > 0;
  const label = firstText(child, ctx);
  const press = () => {
    // The action is read when pressed: a bound context carries what the inputs hold now.
    const action = resolveAction(node.component, scopeOf(node, ctx));
    if (action === null) return;
    if (action.kind === "open_url") {
      ctx.onOpenUrl(action.url);
      return;
    }
    ctx.onAction({
      surface: ctx.surface.id,
      revision: ctx.surface.revision,
      component: node.component.id,
      action: action.name,
      context: action.context,
      label: actionLine({ label, context: action.context }),
    });
  };
  const textChild = child.component.component === "Text";
  return (
    <View style={{ gap: 4 }}>
      {textChild ? (
        <Button
          variant={BUTTON_VARIANT[props.variant ?? "default"]}
          disabled={blocked}
          onPress={press}
        >
          {label}
        </Button>
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label === "" ? undefined : label}
          accessibilityState={{ disabled: blocked }}
          disabled={blocked}
          onPress={press}
          style={{
            minHeight: 44,
            justifyContent: "center",
            opacity: blocked ? 0.45 : 1,
          }}
        >
          {ctx.draw(child)}
        </Pressable>
      )}
      {problems.length > 0 && (
        <Text variant="note" tone="critical">
          {problems.join(" ")}
        </Text>
      )}
    </View>
  );
}

function cellText(
  value: JsonValue | undefined,
  column: KitProps<"Table">["columns"][number],
  ctx: DrawContext,
): string {
  if (value === undefined || value === null || value === "") return "";
  if (column.kind === "number") {
    const number = typeof value === "number" ? value : Number(value);
    return Number.isFinite(number)
      ? `${formatNumber(number, ctx.locale, { notation: "standard" })}${column.unit === undefined ? "" : ` ${column.unit}`}`
      : String(value);
  }
  if (column.kind === "time") {
    const date = new Date(String(value));
    return Number.isNaN(date.getTime())
      ? String(value)
      : formatDate(date, ctx.locale, {
          month: "short",
          day: "numeric",
          year: "numeric",
          hour: "numeric",
          minute: "2-digit",
          timeZone: ctx.timeZone,
        });
  }
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

function TableNode({
  node,
  props,
  ctx,
}: {
  node: SurfaceNode;
  props: KitProps<"Table">;
  ctx: DrawContext;
}) {
  const rows = valueOf(props.rows as never, node, ctx);
  return (
    <Table
      columns={props.columns.map((column) => ({
        header: textOf(column.header, node, ctx),
        align: column.kind === "number" ? ("right" as const) : undefined,
      }))}
      rows={(Array.isArray(rows) ? rows : []).map((row) =>
        props.columns.map((column) =>
          typeof row === "object" && row !== null && !Array.isArray(row)
            ? cellText(row[column.id], column, ctx)
            : "",
        ),
      )}
    />
  );
}

function ChartNode({
  node,
  props,
  ctx,
}: {
  node: SurfaceNode;
  props: KitProps<"BarChart"> | KitProps<"LineChart">;
  ctx: DrawContext;
}) {
  const series = valueOf(props.series as never, node, ctx);
  const common = {
    series: (Array.isArray(series) ? series : []) as never,
    xLabel: props.xLabel,
    locale: ctx.locale,
    timeZone: ctx.timeZone,
  };
  if ("x" in props) {
    const x = valueOf(props.x as never, node, ctx);
    return (
      <LineChart
        {...common}
        x={(Array.isArray(x) ? x : []).map((one) => new Date(String(one)))}
      />
    );
  }
  const categories = valueOf(props.categories as never, node, ctx);
  return (
    <BarChart
      {...common}
      categories={Array.isArray(categories) ? (categories as string[]) : []}
      stacked={props.stacked}
    />
  );
}

function DiffNode({
  node,
  props,
  ctx,
}: {
  node: SurfaceNode;
  props: KitProps<"Diff">;
  ctx: DrawContext;
}) {
  const theme = useTheme();
  const lines = compareLines(
    textOf(props.before, node, ctx),
    textOf(props.after, node, ctx),
  );
  const shown = props.maxLines === undefined ? lines : lines.slice(0, props.maxLines);
  return (
    <View
      style={{
        overflow: "hidden",
        borderRadius: 8,
        borderWidth: 1,
        borderColor: theme.color.border.subtle,
      }}
    >
      {shown.map((line, at) => (
        <DiffLine
          key={at}
          no={String(
            (line.kind === "delete" ? line.oldNumber : line.newNumber) ?? "",
          )}
          text={line.text}
          kind={
            line.kind === "add" ? "add" : line.kind === "delete" ? "del" : undefined
          }
        />
      ))}
      {shown.length < lines.length && (
        <View style={{ paddingHorizontal: 16, paddingVertical: 4 }}>
          <Text variant="small" tone="muted">
            {t("mobile.kit.label.diff-more", { count: lines.length - shown.length })}
          </Text>
        </View>
      )}
    </View>
  );
}

function GridNode({
  node,
  props,
  ctx,
}: {
  node: SurfaceNode;
  props: KitProps<"Grid">;
  ctx: DrawContext;
}) {
  const [width, setWidth] = useState(0);
  const columns = Math.min(
    props.columns ?? 2,
    node.children.length || 1,
    Math.max(1, Math.floor((width + GAP) / (160 + GAP))),
  );
  const cellWidth = columns === 1 ? "100%" : (width - GAP * (columns - 1)) / columns;
  return (
    <View
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      style={{ flexDirection: "row", flexWrap: "wrap", gap: GAP }}
    >
      {node.children.map((child) => (
        <View key={child.key} style={{ width: cellWidth }}>
          {ctx.draw(child)}
        </View>
      ))}
    </View>
  );
}

function DisclosureNode({
  node,
  props,
  ctx,
}: {
  node: SurfaceNode;
  props: KitProps<"Disclosure">;
  ctx: DrawContext;
}) {
  const [open, setOpen] = useState(false);
  return (
    <View style={{ gap: GAP }}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((current) => !current)}
        style={{ flexDirection: "row", alignItems: "center", gap: GAP, minHeight: 44 }}
      >
        <Icon icon={open ? ChevronDown : ChevronRight} size={16} tone="muted" />
        <Text grow weight="semibold">{textOf(props.label, node, ctx)}</Text>
      </Pressable>
      <View style={{ display: open ? "flex" : "none" }}>
        {node.children.map(ctx.draw)}
      </View>
    </View>
  );
}

type Draw<N extends KitComponentName> = (
  node: SurfaceNode,
  props: KitProps<N>,
  ctx: DrawContext,
) => ReactNode;

// How each component of the kit catalog is drawn on the phone (the desktop counterpart is the web SurfaceView's table).
export const COMPONENTS: { [N in KitComponentName]: Draw<N> } = {
  Row: (node, props, ctx) => <Stack node={node} props={props} ctx={ctx} row />,
  Column: (node, props, ctx) => (
    <Stack node={node} props={props} ctx={ctx} row={false} />
  ),
  List: (node, props, ctx) => <ListNode node={node} props={props} ctx={ctx} />,
  Card: (node, _props, ctx) => (
    <Card style={{ padding: 14 }}>
      {node.children[0] !== undefined && ctx.draw(node.children[0])}
    </Card>
  ),
  Tabs: (node, props, ctx) => <TabsNode node={node} props={props} ctx={ctx} />,
  Modal: (node, _props, ctx) => <ModalNode node={node} ctx={ctx} />,
  Divider: (_node, props) =>
    props.axis === "vertical" ? (
      <VerticalLine />
    ) : (
      <Divider spacing={4} inset={0} />
    ),
  Text: (node, props, ctx) => {
    const caption = props.variant === "caption";
    return (
      <Text
        variant={caption ? "caption" : "body"}
        tone={caption ? "muted" : "primary"}
        selectable
      >
        {textOf(props.text, node, ctx)}
      </Text>
    );
  },
  Image: (node, props, ctx) => {
    // The conversation resolves its own image references.
    const source = imageSourceOf(textOf(props.url, node, ctx));
    return (
      <Image
        uri={source === null ? null : ctx.imageUrl(source)}
        description={
          props.description === undefined
            ? undefined
            : textOf(props.description, node, ctx)
        }
        fit={props.fit === "scaleDown" ? "scale-down" : props.fit}
        variant={props.variant}
      />
    );
  },
  Icon: (node, props, ctx) => <IconNode node={node} props={props} ctx={ctx} />,
  Video: () => <MediaLine kind="video" description="" />,
  AudioPlayer: (node, props, ctx) => (
    <MediaLine
      kind="audio"
      description={
        props.description === undefined
          ? ""
          : textOf(props.description, node, ctx)
      }
    />
  ),
  Button: (node, props, ctx) => <ButtonNode node={node} props={props} ctx={ctx} />,
  TextField: (node, props, ctx) => (
    <TextFieldNode node={node} props={props} ctx={ctx} />
  ),
  CheckBox: (node, props, ctx) => (
    <CheckBoxNode node={node} props={props} ctx={ctx} />
  ),
  ChoicePicker: (node, props, ctx) => (
    <ChoicePickerNode node={node} props={props} ctx={ctx} />
  ),
  Slider: (node, props, ctx) => (
    <SliderNode node={node} props={props} ctx={ctx} />
  ),
  DateTimeInput: (node, props, ctx) => (
    <DateTimeInputNode node={node} props={props} ctx={ctx} />
  ),
  Table: (node, props, ctx) => <TableNode node={node} props={props} ctx={ctx} />,
  BarChart: (node, props, ctx) => (
    <ChartNode node={node} props={props} ctx={ctx} />
  ),
  LineChart: (node, props, ctx) => (
    <ChartNode node={node} props={props} ctx={ctx} />
  ),
  StatusMark: (node, props, ctx) => (
    <StatusMark tone={props.tone} label={textOf(props.label, node, ctx)} />
  ),
  Grid: (node, props, ctx) => <GridNode node={node} props={props} ctx={ctx} />,
  Figure: (node, props, ctx) => (
    <View style={{ gap: GAP }}>
      {node.children.map(ctx.draw)}
      {props.caption === undefined ? null : (
        <Text variant="caption" tone="secondary" selectable>
          {textOf(props.caption, node, ctx)}
        </Text>
      )}
    </View>
  ),
  Heading: (node, props, ctx) => (
    <View accessibilityRole="header">
      <Text variant="title" weight="semibold" selectable>
        {textOf(props.text, node, ctx)}
      </Text>
    </View>
  ),
  Metric: (node, props, ctx) => (
    <View>
      <Text variant="caption" tone="secondary">{textOf(props.label, node, ctx)}</Text>
      <Text variant="title" weight="semibold" selectable>{textOf(props.value, node, ctx)}</Text>
      {props.detail === undefined ? null : (
        <Text variant="caption" tone="secondary">{textOf(props.detail, node, ctx)}</Text>
      )}
    </View>
  ),
  Disclosure: (node, props, ctx) => <DisclosureNode node={node} props={props} ctx={ctx} />,
  Diff: (node, props, ctx) => <DiffNode node={node} props={props} ctx={ctx} />,
};

function VerticalLine() {
  const theme = useTheme();
  return (
    <View
      style={{
        width: 1,
        alignSelf: "stretch",
        backgroundColor: theme.color.border.subtle,
      }}
    />
  );
}
