import { t } from "@lophn/i18n";
import { BarChart, LineChart, Table, type TableColumn } from "@lophn/ui/data";
import { StatusMark } from "@lophn/ui/feedback";
import {
  Checkbox,
  DatePicker,
  Field,
  FieldContext,
  Input,
  SearchSelect,
  SegmentedControl,
  Textarea,
  TimePicker,
} from "@lophn/ui/input";
import { Card } from "@lophn/ui/layout";
import { Tab, TabList, TabPanel, Tabs } from "@lophn/ui/navigation";
import { Dialog } from "@lophn/ui/overlay";
import { Button, Icon } from "@lophn/ui/primitives";
import { DiffView } from "@lophn/ui/reading";
import { iconPixels } from "@lophn/ui/shared";
import {
  createContext,
  type ReactNode,
  useContext,
  useId,
  useState,
} from "react";
import {
  type A2uiIconName,
  absolutePointer,
  actionLine,
  type DynamicValue,
  dateTimeFormOf,
  imageSourceOf,
  type KitComponentName,
  type KitProps,
  resolveAction,
  runChecks,
  type SurfaceNode,
} from "../../../protocol/a2ui/mod.ts";
import type {
  JsonObject,
  JsonValue,
} from "../../../protocol/base/json-values.ts";
import { surfaceIcons } from "../icons/surface.ts";
import { compareLines } from "../line-diff.ts";
import styles from "./surface.module.css";

export type SurfaceAction = {
  surface: string;
  revision: number;
  component: string;
  action: string;
  context: JsonObject;
  label: string;
};

/** 부품이 그릴 때 쥐는 것: 화면 안 data model과 바깥에서 받은 것. */
export type Scope = {
  surface: string;
  revision: number;
  data: JsonValue;
  setData(pointer: string, value: JsonValue): void;
  locked: boolean;
  locale: string;
  timeZone: string;
  now: Date;
  imageUrl(sha256: string): string | null;
  onAction(action: SurfaceAction): void;
  onOpenUrl(url: string): void;
  /** 자식 부품 하나를 그린다. */
  render(node: SurfaceNode): ReactNode;
  /** catalog가 그릴 줄 아는 부품인가. */
  has(name: string): boolean;
  value(value: DynamicValue | undefined, node: SurfaceNode): JsonValue;
};

type Entry<N extends KitComponentName> = (p: {
  props: KitProps<N>;
  node: SurfaceNode;
  scope: Scope;
}) => ReactNode;

// ---- 값 읽기 ----

const textOf = (value: JsonValue): string =>
  value === null
    ? ""
    : typeof value === "object"
      ? JSON.stringify(value)
      : String(value);

const numberOf = (value: JsonValue): number | undefined => {
  if (typeof value === "number") return value;
  if (typeof value === "string" && value.trim() !== "") {
    const number = Number(value);
    if (Number.isFinite(number)) return number;
  }
  return undefined;
};

const listOf = (value: JsonValue): JsonValue[] =>
  Array.isArray(value) ? value : [];

const isRecord = (value: unknown): value is Record<string, JsonValue> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const str = (
  scope: Scope,
  node: SurfaceNode,
  value: DynamicValue | undefined,
) => textOf(scope.value(value, node));

/** 입력이 묶인 data model 경로. 묶지 않은 값(글자 그대로)이면 null이라 입력은 읽기만 한다. */
function boundPath(value: unknown, node: SurfaceNode): string | null {
  return isRecord(value) && typeof value["@path"] === "string"
    ? absolutePointer(value["@path"], node.item)
    : null;
}

const firstCheck = (node: SurfaceNode, scope: Scope): string | undefined =>
  runChecks(node.component, {
    data: scope.data,
    item: node.item,
    locale: scope.locale,
    timeZone: scope.timeZone,
  })[0];

/** 단추 이름의 마지막 후보: 자식 안 첫 Text의 글. */
function textUnder(node: SurfaceNode, scope: Scope): string | null {
  if (node.component.component === "Text") {
    return str(scope, node, node.component.text as DynamicValue);
  }
  for (const child of node.children) {
    const found = textUnder(child, scope);
    if (found !== null) return found;
  }
  return null;
}

// ---- 한 줄 글 ----

export function Note({ children }: { children: ReactNode }) {
  return <p className={styles.note}>{children}</p>;
}

// ---- layout ----

const FLEX_ALIGN = {
  start: "flex-start",
  center: "center",
  end: "flex-end",
  stretch: "stretch",
} as const;
const FLEX_JUSTIFY = {
  start: "flex-start",
  center: "center",
  end: "flex-end",
  spaceBetween: "space-between",
  spaceAround: "space-around",
  spaceEvenly: "space-evenly",
  stretch: "stretch",
} as const;
// 칸 폭을 재서 그리는 부품은 넘길 칸이 없으면 접힌다.
const WIDE = new Set(["Table", "BarChart", "LineChart", "Diff"]);

function Flex({
  className,
  props,
  node,
  scope,
}: {
  className: string;
  props: {
    justify?: keyof typeof FLEX_JUSTIFY | undefined;
    align?: keyof typeof FLEX_ALIGN | undefined;
  };
  node: SurfaceNode;
  scope: Scope;
}) {
  return (
    <div
      className={`${styles.flex} ${className}`}
      style={{
        alignItems: FLEX_ALIGN[props.align ?? "stretch"],
        justifyContent: FLEX_JUSTIFY[props.justify ?? "start"],
      }}
    >
      {node.children.map((child) => {
        const weight = child.component.weight;
        const name = child.component.component;
        // 그리지 못하는 부품은 한 줄 글이라 폭을 넘기지 않는다.
        const wide = WIDE.has(name) && scope.has(name);
        const line = name === "Divider" && child.component.axis === "vertical";
        return (
          <div
            key={child.key}
            className={`${styles.cell} ${wide ? styles.wide : ""} ${line ? styles.stretch : ""}`}
            style={weight === undefined ? undefined : { flexGrow: weight }}
          >
            {scope.render(child)}
          </div>
        );
      })}
    </div>
  );
}

const InsideCard = createContext(false);

function CardView({ node, scope }: { node: SurfaceNode; scope: Scope }) {
  const child = node.children.map((one) => scope.render(one));
  // kit Card는 겹치면 던진다. 안쪽은 틀 없이 자식만 그린다.
  if (useContext(InsideCard)) return child;
  return (
    <Card>
      <InsideCard.Provider value>{child}</InsideCard.Provider>
    </Card>
  );
}

function TabsView({
  props,
  node,
  scope,
}: {
  props: KitProps<"Tabs">;
  node: SurfaceNode;
  scope: Scope;
}) {
  const [tab, setTab] = useState("0");
  return (
    <Tabs value={tab} onValueChange={setTab}>
      <TabList>
        {props.tabs.map((one, index) => (
          <Tab key={String(index)} value={String(index)}>
            {str(scope, node, one.title)}
          </Tab>
        ))}
      </TabList>
      {node.children.map((child, index) => (
        <TabPanel key={child.key} value={String(index)}>
          <div className={styles.tabPanel}>{scope.render(child)}</div>
        </TabPanel>
      ))}
    </Tabs>
  );
}

function ModalView({ node, scope }: { node: SurfaceNode; scope: Scope }) {
  const [open, setOpen] = useState(false);
  const [trigger, content] = node.children;
  return (
    <>
      {/* 열기가 단추 자신의 action을 대신한다. 단추의 click은 여기서 멈춘다. */}
      <div
        onClickCapture={(event) => {
          event.stopPropagation();
          setOpen(true);
        }}
      >
        {trigger === undefined ? null : scope.render(trigger)}
      </div>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={t("conversation.label.surface-modal-title")}
        actions={
          <Button onClick={() => setOpen(false)}>
            {t("common.button.close")}
          </Button>
        }
      >
        {content === undefined ? null : scope.render(content)}
      </Dialog>
    </>
  );
}

// ---- 글·그림 ----

function ImageView({
  props,
  node,
  scope,
}: {
  props: KitProps<"Image">;
  node: SurfaceNode;
  scope: Scope;
}) {
  const description = str(scope, node, props.description);
  const source = imageSourceOf(str(scope, node, props.url));
  const src = source === null ? null : scope.imageUrl(source);
  // core가 쓸 때 바깥 주소를 이미 거절한다. 그래도 그리지 않는 쪽이 규칙이다(agent-chat 지키는 것 16).
  if (src === null) {
    return (
      <Note>{description || t("conversation.label.surface-no-image")}</Note>
    );
  }
  return (
    <img
      className={styles.image}
      src={src}
      alt={description}
      data-variant={props.variant}
      data-fit={props.fit}
    />
  );
}

function IconView({
  props,
  node,
  scope,
}: {
  props: KitProps<"Icon">;
  node: SurfaceNode;
  scope: Scope;
}) {
  const name = scope.value(props.name as DynamicValue, node);
  const pixels = iconPixels("base");
  if (isRecord(name) && typeof name.svgPath === "string") {
    return (
      <svg
        className={styles.glyph}
        viewBox="0 0 24 24"
        width={pixels}
        height={pixels}
        fill="currentColor"
        aria-hidden="true"
      >
        <path d={name.svgPath} />
      </svg>
    );
  }
  const glyph =
    typeof name === "string" && Object.hasOwn(surfaceIcons, name)
      ? surfaceIcons[name as A2uiIconName]
      : null;
  return glyph === null ? null : <Icon icon={glyph} pixels={pixels} />;
}

function MediaLine({
  name,
  description,
}: {
  name: string;
  description: string;
}) {
  return (
    <Note>
      {description === ""
        ? t("conversation.label.surface-media", { name })
        : t("conversation.label.surface-media-described", {
            name,
            description,
          })}
    </Note>
  );
}

// ---- 단추·입력 ----

const BUTTON_VARIANT = {
  primary: "primary",
  default: "secondary",
  borderless: "ghost",
} as const;

function ButtonView({
  props,
  node,
  scope,
}: {
  props: KitProps<"Button">;
  node: SurfaceNode;
  scope: Scope;
}) {
  const valueScope = {
    data: scope.data,
    item: node.item,
    locale: scope.locale,
    timeZone: scope.timeZone,
  };
  const action = resolveAction(node.component, valueScope);
  // 답이 아닌 openUrl은 잠긴 뒤에도 돈다(turn 없이 화면에서 도는 함수).
  const disabled =
    action === null ||
    (action.kind === "event" && scope.locked) ||
    firstCheck(node, scope) !== undefined;
  const press = () => {
    if (action === null) return;
    if (action.kind === "open_url") {
      scope.onOpenUrl(action.url);
      return;
    }
    const child = node.children[0];
    const label =
      action.userMessage ??
      (child === undefined ? null : textUnder(child, scope)) ??
      node.component.id;
    scope.onAction({
      surface: scope.surface,
      revision: scope.revision,
      component: node.component.id,
      action: action.name,
      context: action.context,
      label: actionLine({ label, context: action.context }),
    });
  };
  const child = node.children[0];
  return (
    <Button
      variant={BUTTON_VARIANT[props.variant ?? "default"]}
      disabled={disabled}
      onClick={press}
    >
      <span className={styles.buttonLabel}>
        {child === undefined ? null : scope.render(child)}
      </span>
    </Button>
  );
}

function TextFieldView({
  props,
  node,
  scope,
}: {
  props: KitProps<"TextField">;
  node: SurfaceNode;
  scope: Scope;
}) {
  const path = boundPath(props.value, node);
  const value = str(scope, node, props.value);
  const common = {
    value,
    readOnly: path === null,
    disabled: scope.locked,
    placeholder: str(scope, node, props.placeholder),
  };
  const set = (next: string) => {
    if (path !== null) scope.setData(path, next);
  };
  const error = firstCheck(node, scope);
  return (
    <Field
      label={str(scope, node, props.label)}
      {...(error === undefined ? {} : { error })}
    >
      {props.variant === "longText" ? (
        <Textarea {...common} onChange={(e) => set(e.currentTarget.value)} />
      ) : (
        <Input
          {...common}
          type={props.variant === "number" ? "number" : "text"}
          onChange={(e) => set(e.currentTarget.value)}
        />
      )}
    </Field>
  );
}

/** 라벨이 없는 입력은 오류가 있을 때만 Field를 두른다. Field는 라벨 칸을 늘 그린다. */
function Labeled({
  label,
  error,
  children,
}: {
  label: string;
  error: string | undefined;
  children: ReactNode;
}) {
  if (label === "" && error === undefined) return children;
  return (
    <Field label={label} {...(error === undefined ? {} : { error })}>
      {children}
    </Field>
  );
}

function CheckBoxView({
  props,
  node,
  scope,
}: {
  props: KitProps<"CheckBox">;
  node: SurfaceNode;
  scope: Scope;
}) {
  const path = boundPath(props.value, node);
  return (
    <Labeled label="" error={firstCheck(node, scope)}>
      <Checkbox
        label={str(scope, node, props.label)}
        checked={scope.value(props.value, node) === true}
        disabled={scope.locked || path === null}
        onCheckedChange={(checked) => {
          if (path !== null) scope.setData(path, checked);
        }}
      />
    </Labeled>
  );
}

function ChoicePickerView({
  props,
  node,
  scope,
}: {
  props: KitProps<"ChoicePicker">;
  node: SurfaceNode;
  scope: Scope;
}) {
  const path = boundPath(props.value, node);
  const label = str(scope, node, props.label);
  const options = props.options.map((one) => ({
    label: str(scope, node, one.label),
    value: one.value,
  }));
  const chosen = listOf(scope.value(props.value, node)).map(textOf);
  const set = (next: string[]) => {
    if (path !== null) scope.setData(path, next);
  };
  const off = scope.locked || path === null;
  let control: ReactNode;
  if (props.variant === "multipleSelection") {
    control = (
      <div role="group" aria-label={label} className={styles.group}>
        {options.map((option) => (
          <Checkbox
            key={option.value}
            label={option.label}
            checked={chosen.includes(option.value)}
            disabled={off}
            onCheckedChange={(on) =>
              set(
                on
                  ? [...chosen, option.value]
                  : chosen.filter((one) => one !== option.value),
              )
            }
          />
        ))}
      </div>
    );
  } else if (props.filterable === true) {
    control = (
      <SearchSelect
        options={options}
        value={chosen[0] ?? ""}
        label={label}
        disabled={off}
        onValueChange={(next) => set([next])}
      />
    );
  } else {
    control = (
      <SegmentedControl
        options={options.map((option) => ({ ...option, disabled: off }))}
        value={chosen[0] ?? ""}
        label={label}
        onValueChange={(next) => set([next])}
      />
    );
  }
  const error = firstCheck(node, scope);
  // SearchSelect는 Field 안에서만 선다.
  return props.filterable === true && props.variant !== "multipleSelection" ? (
    <Field label={label} {...(error === undefined ? {} : { error })}>
      {control}
    </Field>
  ) : (
    <Labeled label={label} error={error}>
      {control}
    </Labeled>
  );
}

function SliderView({
  props,
  node,
  scope,
}: {
  props: KitProps<"Slider">;
  node: SurfaceNode;
  scope: Scope;
}) {
  const path = boundPath(props.value, node);
  const min = props.min ?? 0;
  const value = numberOf(scope.value(props.value, node)) ?? min;
  return (
    <Labeled
      label={str(scope, node, props.label)}
      error={firstCheck(node, scope)}
    >
      <SliderInput
        min={min}
        max={props.max}
        step={
          props.steps === undefined ? "any" : (props.max - min) / props.steps
        }
        value={value}
        disabled={scope.locked || path === null}
        onChange={(next) => {
          if (path !== null) scope.setData(path, next);
        }}
      />
    </Labeled>
  );
}

function SliderInput({
  min,
  max,
  step,
  value,
  disabled,
  onChange,
}: {
  min: number;
  max: number;
  step: number | "any";
  value: number;
  disabled: boolean;
  onChange: (value: number) => void;
}) {
  const id = useContext(FieldContext)?.id;
  return (
    <div className={styles.slider}>
      <input
        id={id}
        type="range"
        className={styles.range}
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.currentTarget.valueAsNumber)}
      />
      <output className={styles.output}>{value}</output>
    </div>
  );
}

// 값 꼴은 desktop DatePicker·TimePicker와 같다: YYYY-MM-DD, HH:mm, 둘 다면 T로 잇는다.
function DateTimeView({
  props,
  node,
  scope,
}: {
  props: KitProps<"DateTimeInput">;
  node: SurfaceNode;
  scope: Scope;
}) {
  const path = boundPath(props.value, node);
  const form = dateTimeFormOf(props);
  const value = str(scope, node, props.value);
  const [day = "", time = ""] =
    form === "datetime"
      ? value.split("T")
      : form === "date"
        ? [value]
        : ["", value];
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: scope.timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(scope.now);
  const write = (nextDay: string, nextTime: string) => {
    if (path === null) return;
    scope.setData(
      path,
      form === "date"
        ? nextDay
        : form === "time"
          ? nextTime
          : `${nextDay === "" ? today : nextDay}T${nextTime === "" ? "00:00" : nextTime}`,
    );
  };
  const min = str(scope, node, props.min).split("T")[0];
  const max = str(scope, node, props.max).split("T")[0];
  const off = scope.locked || path === null;
  const timeField = useId();
  const error = firstCheck(node, scope);
  return (
    <Field
      label={str(scope, node, props.label)}
      {...(error === undefined ? {} : { error })}
    >
      <div className={styles.dateTime}>
        {form === "time" ? null : (
          <DatePicker
            value={day}
            now={scope.now}
            locale={scope.locale}
            disabled={off}
            {...(min ? { min } : {})}
            {...(max ? { max } : {})}
            onValueChange={(next) => write(next, time)}
          />
        )}
        {form === "date" ? null : (
          <FieldContext.Provider
            value={{ id: timeField, invalid: error !== undefined }}
          >
            <TimePicker
              value={time}
              now={scope.now}
              locale={scope.locale}
              disabled={off}
              onValueChange={(next) => write(day, next)}
            />
          </FieldContext.Provider>
        )}
      </div>
    </Field>
  );
}

// ---- data ----

type Row = Record<string, JsonValue>;

function TableView({
  props,
  node,
  scope,
}: {
  props: KitProps<"Table">;
  node: SurfaceNode;
  scope: Scope;
}) {
  const rows = listOf(scope.value(props.rows as DynamicValue, node)).map(
    (row, index) => ({ index, cells: isRecord(row) ? row : ({} as Row) }),
  );
  type Line = (typeof rows)[number];
  const timeFormat = new Intl.DateTimeFormat(scope.locale, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: scope.timeZone,
  });
  const columns = props.columns.map((column): TableColumn<Line> => {
    const base = {
      id: column.id,
      header: str(scope, node, column.header),
      ...(column.unit === undefined ? {} : { unit: column.unit }),
    };
    const cell = (row: Line) => row.cells[column.id] ?? null;
    if (column.kind === "number") {
      return {
        ...base,
        kind: "number",
        value: (row) => numberOf(cell(row)),
      };
    }
    // 시각은 상대 글이 아니라 절대 날짜·시각 글로 그린다: 지난 대화의 판이 시간이 지나도 같은 글로 읽혀야 한다.
    return {
      ...base,
      kind: "text",
      value: (row) => {
        const raw = textOf(cell(row));
        if (column.kind !== "time" || raw === "") return raw;
        const at = new Date(raw);
        return Number.isNaN(at.getTime()) ? raw : timeFormat.format(at);
      },
    };
  });
  return (
    <Table
      columns={columns}
      rows={rows}
      rowKey={(row) => String(row.index)}
      now={scope.now}
      locale={scope.locale}
      timeZone={scope.timeZone}
    />
  );
}

function seriesOf(
  series: KitProps<"BarChart">["series"],
  node: SurfaceNode,
  scope: Scope,
) {
  return series.map((one) => ({
    key: one.key,
    label: one.label,
    values: listOf(scope.value(one.values as DynamicValue, node)).map(
      (value) => (typeof value === "number" ? value : null),
    ),
  }));
}

function BarChartView({
  props,
  node,
  scope,
}: {
  props: KitProps<"BarChart">;
  node: SurfaceNode;
  scope: Scope;
}) {
  const categories = listOf(
    scope.value(props.categories as DynamicValue, node),
  ).map(textOf);
  const series = seriesOf(props.series, node, scope);
  return (
    <BarChart
      categories={categories}
      series={series}
      xLabel={props.xLabel}
      locale={scope.locale}
      timeZone={scope.timeZone}
      {...(props.stacked === undefined ? {} : { stacked: props.stacked })}
    />
  );
}

function LineChartView({
  props,
  node,
  scope,
}: {
  props: KitProps<"LineChart">;
  node: SurfaceNode;
  scope: Scope;
}) {
  const x = listOf(scope.value(props.x as DynamicValue, node)).map(
    (value) => new Date(textOf(value)),
  );
  const series = seriesOf(props.series, node, scope);
  return (
    <LineChart
      x={x}
      series={series}
      xLabel={props.xLabel}
      locale={scope.locale}
      timeZone={scope.timeZone}
    />
  );
}

/** catalog의 부품마다 그리는 짝. catalog에 부품이 늘면 type 검사가 빠진 짝을 잡는다. */
export const KIT_COMPONENTS: { [N in KitComponentName]: Entry<N> } = {
  Row: ({ props, node, scope }) => (
    <Flex className={styles.row} props={props} node={node} scope={scope} />
  ),
  Column: ({ props, node, scope }) => (
    <Flex className={styles.column} props={props} node={node} scope={scope} />
  ),
  List: ({ props, node, scope }) => (
    <Flex
      className={
        props.direction === "horizontal" ? styles.horizontal : styles.column
      }
      props={props}
      node={node}
      scope={scope}
    />
  ),
  Card: ({ node, scope }) => <CardView node={node} scope={scope} />,
  Tabs: TabsView,
  Modal: ({ node, scope }) => <ModalView node={node} scope={scope} />,
  Divider: ({ props }) => (
    <div
      role="separator"
      aria-orientation={props.axis === "vertical" ? "vertical" : "horizontal"}
      className={`${styles.divider} ${props.axis === "vertical" ? styles.dividerVertical : styles.dividerHorizontal}`}
    />
  ),
  // markdown으로 읽지 않는다: link와 image를 그리면 바깥으로 새는 길을 renderer가 다시 막아야 한다.
  Text: ({ props, node, scope }) => (
    <span
      className={`${styles.text} ${props.variant === "caption" ? styles.caption : ""}`}
    >
      {str(scope, node, props.text)}
    </span>
  ),
  Image: ImageView,
  Icon: IconView,
  Video: () => <MediaLine name="Video" description="" />,
  AudioPlayer: ({ props, node, scope }) => (
    <MediaLine
      name="AudioPlayer"
      description={str(scope, node, props.description)}
    />
  ),
  Button: ButtonView,
  TextField: TextFieldView,
  CheckBox: CheckBoxView,
  ChoicePicker: ChoicePickerView,
  Slider: SliderView,
  DateTimeInput: DateTimeView,
  Table: TableView,
  BarChart: BarChartView,
  LineChart: LineChartView,
  StatusMark: ({ props, node, scope }) => (
    <StatusMark tone={props.tone} label={str(scope, node, props.label)} />
  ),
  Grid: ({ props, node, scope }) => (
    <div
      className={styles.grid}
      style={{
        gridTemplateColumns: `repeat(auto-fit, minmax(min(100%, max(calc(var(--space-12) * 2.5), calc((100% + var(--space-4)) / ${props.columns ?? 2} - var(--space-4)))), 1fr))`,
      }}
    >
      {node.children.map(scope.render)}
    </div>
  ),
  Figure: ({ props, node, scope }) => (
    <figure className={styles.figure}>
      {node.children.map(scope.render)}
      {props.caption === undefined ? null : (
        <figcaption className={styles.caption}>
          {str(scope, node, props.caption)}
        </figcaption>
      )}
    </figure>
  ),
  Heading: ({ props, node, scope }) => (
    <h3 className={styles.heading}>{str(scope, node, props.text)}</h3>
  ),
  Metric: ({ props, node, scope }) => (
    <dl className={styles.metric}>
      <dt className={styles.caption}>{str(scope, node, props.label)}</dt>
      <dd className={styles.metricValue}>{str(scope, node, props.value)}</dd>
      {props.detail === undefined ? null : (
        <dd className={styles.caption}>{str(scope, node, props.detail)}</dd>
      )}
    </dl>
  ),
  Disclosure: ({ props, node, scope }) => (
    <details className={styles.disclosure}>
      <summary>{str(scope, node, props.label)}</summary>
      <div>{node.children.map(scope.render)}</div>
    </details>
  ),
  Diff: ({ props, node, scope }) => (
    <DiffView
      lines={compareLines(
        str(scope, node, props.before),
        str(scope, node, props.after),
      )}
      {...(props.maxLines === undefined ? {} : { maxLines: props.maxLines })}
    />
  ),
};
