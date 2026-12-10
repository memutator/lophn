import { z } from "zod";
import type { InputSchema } from "../apps/declaration/types.ts";
import type { Id } from "../base/ids.ts";
import { A2UI_ICON_NAMES } from "./icons.ts";
import {
  type A2uiComponent,
  BASIC_CATALOG_ID,
  type ChildList,
  checkRuleSchema,
  childListSchema,
  childSchema,
  componentActionSchema,
  dataBindingSchema,
  dynamicBooleanSchema,
  dynamicNumberSchema,
  dynamicStringListSchema,
  dynamicStringSchema,
  dynamicValueSchema,
} from "./wire.ts";

// lophn kit이 그릴 줄 아는 부품과 함수의 목록(catalog)이다. 부품마다 속성 schema, 가리키는 자식 id, agent에게 줄 설명을
// 한 곳에 둔다. web(`@lophn/ui`)과 폰(`@lophn/ui-native`) renderer가 같은 이름과 같은 속성 type(`KitProps`)으로 그린다.

export const KIT_CATALOG_ID = "lophn:kit:1";
export function appCatalogId(app: Id<"app">): string {
  return `lophn:app:${app}`;
}

export const KIT_COMPONENT_NAMES = [
  "Row",
  "Column",
  "List",
  "Card",
  "Tabs",
  "Modal",
  "Divider",
  "Text",
  "Image",
  "Icon",
  "Video",
  "AudioPlayer",
  "Button",
  "TextField",
  "CheckBox",
  "ChoicePicker",
  "Slider",
  "DateTimeInput",
  "Table",
  "BarChart",
  "LineChart",
  "StatusMark",
  "Diff",
  "Grid",
  "Figure",
  "Heading",
  "Metric",
  "Disclosure",
] as const;
export type KitComponentName = (typeof KIT_COMPONENT_NAMES)[number];

// A2UI 기본 catalog의 부품 18개. 뒤에 오는 부품은 kit에만 있다.
export const BASIC_COMPONENT_NAMES = KIT_COMPONENT_NAMES.slice(0, 18);

export const FUNCTION_NAMES = [
  "required",
  "regex",
  "length",
  "numeric",
  "email",
  "formatString",
  "formatNumber",
  "formatCurrency",
  "formatDate",
  "pluralize",
  "openUrl",
  "and",
  "or",
  "not",
] as const;
export type FunctionName = (typeof FUNCTION_NAMES)[number];

// 함수마다 받는 인자 이름. check가 모르는 이름과 빠진 인자를 거절하고 instructions가 이것을 글로 옮긴다.
export const FUNCTION_ARGS: Readonly<
  Record<
    FunctionName,
    {
      readonly required: readonly string[];
      readonly optional: readonly string[];
    }
  >
> = {
  required: { required: ["value"], optional: [] },
  regex: { required: ["value", "pattern"], optional: [] },
  length: { required: ["value"], optional: ["min", "max"] },
  numeric: { required: ["value"], optional: ["min", "max"] },
  email: { required: ["value"], optional: [] },
  formatString: { required: ["value"], optional: [] },
  formatNumber: { required: ["value"], optional: ["decimals", "grouping"] },
  formatCurrency: {
    required: ["value", "currency"],
    optional: ["decimals", "grouping"],
  },
  formatDate: { required: ["value", "format"], optional: [] },
  pluralize: {
    required: ["value", "other"],
    optional: ["zero", "one", "two", "few", "many"],
  },
  openUrl: { required: ["url"], optional: [] },
  and: { required: ["values"], optional: [] },
  or: { required: ["values"], optional: [] },
  not: { required: ["value"], optional: [] },
};

// ---- catalog 모양 ----

/** 부품이 가리키는 자식 하나. `at`은 그 부품 안의 속성 위치(issue path)이고, `template`이 있으면 그 목록의 항목마다 펼친다. */
export type ChildRef = {
  readonly id: string;
  readonly at: string;
  readonly template?: { readonly path: string };
};
export type ChildSlots = (props: unknown) => readonly ChildRef[];

export type CatalogComponent =
  | {
      kind: "kit";
      name: KitComponentName;
      props: z.ZodType;
      children: ChildSlots;
      /** agent에게 주는 "언제 쓰나" 한 줄. */
      description: string;
      /** agent에게 주는 속성 요약. */
      attrs: string;
    }
  | {
      kind: "app";
      app: Id<"app">;
      name: string;
      props: InputSchema;
      description: string;
    };

export type Catalog = {
  id: string;
  components: Readonly<Record<string, CatalogComponent>>;
  functions: readonly FunctionName[];
};

export function appCatalog(
  app: Id<"app">,
  components: readonly {
    name: string;
    description: string;
    props?: InputSchema;
  }[],
): Catalog {
  return {
    id: appCatalogId(app),
    components: Object.fromEntries(
      components.map(({ name, description, props }) => [
        name,
        {
          kind: "app",
          app,
          name,
          description,
          props: props ?? {
            type: "object",
            properties: {},
            additionalProperties: false,
          },
        },
      ]),
    ),
    functions: [],
  };
}

export function appOfCatalog(id: string | undefined): Id<"app"> | undefined {
  return id?.startsWith("lophn:app:")
    ? (id.slice("lophn:app:".length) as Id<"app">)
    : undefined;
}

// ---- 속성 schema ----

const align = z.enum(["start", "center", "end", "stretch"]);
const justify = z.enum([
  "start",
  "center",
  "end",
  "spaceBetween",
  "spaceAround",
  "spaceEvenly",
  "stretch",
]);
const label = dynamicStringSchema;
const checks = { "@checks": z.array(checkRuleSchema).optional() };
const list = <T extends z.ZodType>(item: T) =>
  z.union([z.array(item), dataBindingSchema]);

const rowProps = z.strictObject({
  children: childListSchema,
  justify: justify.optional(),
  align: align.optional(),
});
const listProps = z.strictObject({
  children: childListSchema,
  direction: z.enum(["vertical", "horizontal"]).optional(),
  align: align.optional(),
});
const cardProps = z.strictObject({ child: childSchema });
const tabsProps = z.strictObject({
  tabs: z
    .array(z.strictObject({ title: dynamicStringSchema, child: childSchema }))
    .min(1),
});
const modalProps = z.strictObject({
  trigger: childSchema,
  content: childSchema,
});
const dividerProps = z.strictObject({
  axis: z.enum(["horizontal", "vertical"]).optional(),
});
const textProps = z.strictObject({
  text: dynamicStringSchema,
  variant: z.enum(["caption", "body"]).optional(),
});
const imageProps = z.strictObject({
  url: dynamicStringSchema,
  description: dynamicStringSchema.optional(),
  fit: z.enum(["contain", "cover", "fill", "none", "scaleDown"]).optional(),
  variant: z
    .enum([
      "icon",
      "avatar",
      "smallFeature",
      "mediumFeature",
      "largeFeature",
      "header",
    ])
    .optional(),
});
const iconProps = z.strictObject({
  name: z.union([
    z.enum(A2UI_ICON_NAMES),
    z.strictObject({ svgPath: dynamicStringSchema }),
    dataBindingSchema,
  ]),
});
const videoProps = z.strictObject({
  url: dynamicStringSchema,
  posterUrl: dynamicStringSchema.optional(),
});
const audioProps = z.strictObject({
  url: dynamicStringSchema,
  description: dynamicStringSchema.optional(),
});
const buttonProps = z.strictObject({
  child: childSchema,
  variant: z.enum(["default", "primary", "borderless"]).optional(),
  action: componentActionSchema,
  ...checks,
});
const textFieldProps = z.strictObject({
  label,
  value: dynamicStringSchema,
  placeholder: dynamicStringSchema.optional(),
  // secret은 surface로 받지 않는다. 값이 model로 간다.
  variant: z
    .enum(["shortText", "longText", "number"], {
      error: (issue) =>
        issue.input === "obscured"
          ? `TextField variant "obscured" is not accepted: a surface value goes to the model, so never ask for secrets here`
          : undefined,
    })
    .optional(),
  ...checks,
});
const checkBoxProps = z.strictObject({
  label,
  value: dynamicBooleanSchema,
  ...checks,
});
const choicePickerProps = z.strictObject({
  label: label.optional(),
  variant: z.enum(["multipleSelection", "mutuallyExclusive"]).optional(),
  options: z.array(z.strictObject({ label, value: z.string() })),
  value: dynamicStringListSchema,
  displayStyle: z.enum(["checkbox", "chips"]).optional(),
  filterable: z.boolean().optional(),
  ...checks,
});
const sliderProps = z.strictObject({
  label: label.optional(),
  min: z.number().optional(),
  max: z.number(),
  value: dynamicNumberSchema,
  steps: z.number().int().min(1).optional(),
  ...checks,
});

// DateTimeInput의 값은 desktop DatePicker·TimePicker와 같은 글 꼴이다(시간대 없음). 날짜만 YYYY-MM-DD, 시각만 HH:mm,
// 둘 다면 YYYY-MM-DDTHH:mm. enableDate·enableTime이 둘 다 없으면 날짜다.
export type DateTimeForm = "date" | "time" | "datetime";
export function dateTimeFormOf(props: {
  enableDate?: boolean | undefined;
  enableTime?: boolean | undefined;
}): DateTimeForm {
  if (props.enableTime === true) {
    return props.enableDate === true ? "datetime" : "time";
  }
  return "date";
}
const DATE = "\\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\\d|3[01])";
const TIME = "(?:[01]\\d|2[0-3]):[0-5]\\d";
export const DATE_TIME_PATTERNS: Readonly<Record<DateTimeForm, RegExp>> = {
  date: new RegExp(`^${DATE}$`),
  time: new RegExp(`^${TIME}$`),
  datetime: new RegExp(`^${DATE}T${TIME}$`),
};
const FORM_SHAPE: Readonly<Record<DateTimeForm, string>> = {
  date: "YYYY-MM-DD",
  time: "HH:mm",
  datetime: "YYYY-MM-DDTHH:mm",
};
const dateTimeProps = z
  .strictObject({
    label: label.optional(),
    value: dynamicStringSchema,
    enableDate: z.boolean().optional(),
    enableTime: z.boolean().optional(),
    min: dynamicStringSchema.optional(),
    max: dynamicStringSchema.optional(),
    ...checks,
  })
  .superRefine((props, context) => {
    const form = dateTimeFormOf(props);
    for (const key of ["value", "min", "max"] as const) {
      const value = props[key];
      // 값이 아직 없는 입력은 ""이다.
      if (
        typeof value === "string" &&
        !(key === "value" && value === "") &&
        !DATE_TIME_PATTERNS[form].test(value)
      ) {
        context.addIssue({
          code: "custom",
          path: [key],
          message: `expected ${FORM_SHAPE[form]} (this field's enableDate/enableTime make it a ${form} value)`,
        });
      }
    }
  });

const tableProps = z.strictObject({
  columns: z
    .array(
      z.strictObject({
        id: z.string().min(1),
        header: dynamicStringSchema,
        kind: z.enum(["text", "number", "time"]),
        unit: z.string().optional(),
      }),
    )
    .min(1),
  // column id를 key로 가진 객체의 배열. `time` 칸은 ISO 시각 글이다.
  rows: z.union([
    z.array(z.record(z.string(), dynamicValueSchema)),
    dataBindingSchema,
  ]),
});
const seriesList = z.array(
  z.strictObject({
    key: z.string().min(1),
    label: z.string(),
    values: list(z.number().nullable()),
  }),
);
const barChartProps = z.strictObject({
  categories: list(z.string()),
  series: seriesList,
  stacked: z.boolean().optional(),
  xLabel: z.string(),
});
const lineChartProps = z.strictObject({
  // ISO 시각 글. 앞으로만 간다.
  x: list(z.iso.datetime({ offset: true })),
  series: seriesList,
  xLabel: z.string(),
});
const statusMarkProps = z.strictObject({
  tone: z.enum(["good", "warning", "serious", "critical", "neutral"]),
  label: dynamicStringSchema,
});
const gridProps = z.strictObject({
  children: childListSchema,
  columns: z.number().int().min(1).max(4).optional(),
});
const figureProps = z.strictObject({
  child: childSchema,
  caption: dynamicStringSchema.optional(),
});
const headingProps = z.strictObject({ text: dynamicStringSchema });
const metricProps = z.strictObject({
  label: dynamicStringSchema,
  value: z.union([dynamicStringSchema, dynamicNumberSchema]),
  detail: dynamicStringSchema.optional(),
});
const disclosureProps = z.strictObject({
  label: dynamicStringSchema,
  child: childSchema,
});
const diffProps = z.strictObject({
  before: dynamicStringSchema,
  after: dynamicStringSchema,
  maxLines: z.number().int().min(0).optional(),
});

const PROPS = {
  Row: rowProps,
  Column: rowProps,
  List: listProps,
  Card: cardProps,
  Tabs: tabsProps,
  Modal: modalProps,
  Divider: dividerProps,
  Text: textProps,
  Image: imageProps,
  Icon: iconProps,
  Video: videoProps,
  AudioPlayer: audioProps,
  Button: buttonProps,
  TextField: textFieldProps,
  CheckBox: checkBoxProps,
  ChoicePicker: choicePickerProps,
  Slider: sliderProps,
  DateTimeInput: dateTimeProps,
  Table: tableProps,
  BarChart: barChartProps,
  LineChart: lineChartProps,
  StatusMark: statusMarkProps,
  Diff: diffProps,
  Grid: gridProps,
  Figure: figureProps,
  Heading: headingProps,
  Metric: metricProps,
  Disclosure: disclosureProps,
} as const satisfies Record<KitComponentName, z.ZodType>;

/** web·폰 mapping이 부품마다 받는 속성 type. */
export type KitProps<N extends KitComponentName> = z.infer<(typeof PROPS)[N]>;

// ---- 자식 ----

function listRefs(list: ChildList, at: string): ChildRef[] {
  return Array.isArray(list)
    ? list.map((id, index) => ({ id, at: `${at}[${index}]` }))
    : [
        {
          id: list.componentId,
          at: `${at}.componentId`,
          template: { path: list.path },
        },
      ];
}
const one = (id: string, at: string): ChildRef[] => [{ id, at }];
const none = (): ChildRef[] => [];

const CHILDREN: Record<KitComponentName, ChildSlots> = {
  Row: (props) => listRefs((props as KitProps<"Row">).children, "children"),
  Column: (props) =>
    listRefs((props as KitProps<"Column">).children, "children"),
  List: (props) => listRefs((props as KitProps<"List">).children, "children"),
  Card: (props) => one((props as KitProps<"Card">).child, "child"),
  Tabs: (props) =>
    (props as KitProps<"Tabs">).tabs.map((tab, index) => ({
      id: tab.child,
      at: `tabs[${index}].child`,
    })),
  Modal: (props) => {
    const modal = props as KitProps<"Modal">;
    return [...one(modal.trigger, "trigger"), ...one(modal.content, "content")];
  },
  Divider: none,
  Text: none,
  Image: none,
  Icon: none,
  Video: none,
  AudioPlayer: none,
  Button: (props) => one((props as KitProps<"Button">).child, "child"),
  TextField: none,
  CheckBox: none,
  ChoicePicker: none,
  Slider: none,
  DateTimeInput: none,
  Table: none,
  BarChart: none,
  LineChart: none,
  StatusMark: none,
  Diff: none,
  Grid: (props) => listRefs((props as KitProps<"Grid">).children, "children"),
  Figure: (props) => one((props as KitProps<"Figure">).child, "child"),
  Heading: none,
  Metric: none,
  Disclosure: (props) => one((props as KitProps<"Disclosure">).child, "child"),
};

// ---- agent에게 주는 설명 ----

// "언제 쓰나"는 `packages/design/components/*/mod.ts`의 그 component 줄을 옮긴 것이다(kit이 정본).
const DOCS: Record<KitComponentName, { description: string; attrs: string }> = {
  Row: {
    description: "Lay children out horizontally in one row.",
    attrs: "children (ids or template), justify?, align?",
  },
  Column: {
    description: "Stack children vertically.",
    attrs: "children (ids or template), justify?, align?",
  },
  List: {
    description:
      "Repeat one template component for each item of a data model list, or list fixed children.",
    attrs:
      "children (ids or template), direction? (vertical|horizontal), align?",
  },
  Card: {
    description:
      "Group one independent object on a surface; never put a Card inside a Card.",
    attrs: "child",
  },
  Tabs: {
    description:
      "Switch between views of the same level on one surface; one Column per tab.",
    attrs: "tabs: [{title, child}]",
  },
  Modal: {
    description:
      "Open content in a dialog that stops the work until it is answered.",
    attrs: "trigger (id, usually a Button), content (id)",
  },
  Divider: {
    description: "A thin line that separates two groups.",
    attrs: "axis? (horizontal|vertical)",
  },
  Text: {
    description:
      "Plain text in the surface's type scale; use caption for secondary notes.",
    attrs: "text, variant? (caption|body)",
  },
  Image: {
    description: "Show an image attached to this conversation.",
    attrs: "url, description?, fit?, variant?",
  },
  Icon: {
    description: "One line icon next to text; use a Button for an action.",
    attrs: "name (A2UI icon name) or {svgPath}",
  },
  Video: {
    description:
      "Named for A2UI compatibility; only lophn-image sources exist, so it shows as one line of text.",
    attrs: "url, posterUrl?",
  },
  AudioPlayer: {
    description:
      "Named for A2UI compatibility; only lophn-image sources exist, so it shows as one line of text.",
    attrs: "url, description?",
  },
  Button: {
    description:
      "A plain action with a text child; the one main action of a surface is variant primary. Its event is sent to you as the user's next message.",
    attrs:
      "child (id, usually Text), action ({event:{name, context?, userMessage?}} or {functionCall}), variant? (default|primary|borderless)",
  },
  TextField: {
    description:
      "Take a short text, several lines (longText) or a number; the value only changes the surface's data model until a Button sends it.",
    attrs:
      "label, value (bind with @path), placeholder?, variant? (shortText|longText|number)",
  },
  CheckBox: {
    description: "A choice that is submitted later with a Button.",
    attrs: "label, value (boolean, bind with @path)",
  },
  ChoicePicker: {
    description:
      "Pick one or several of a few options; chips for few, filterable for long lists.",
    attrs:
      "options: [{label, value}], value (string list, bind with @path), label?, variant? (mutuallyExclusive|multipleSelection), displayStyle? (checkbox|chips), filterable?",
  },
  Slider: {
    description: "Pick a number in a range.",
    attrs: "value (number, bind with @path), max, min? (0), steps?, label?",
  },
  DateTimeInput: {
    description:
      "Take a date, a time or both. Date only: YYYY-MM-DD, time only: HH:mm, both: YYYY-MM-DDTHH:mm, with no time zone. enableDate and enableTime choose the form (neither: date); an unset value is an empty string.",
    attrs: "value, enableDate?, enableTime?, min?, max?, label?",
  },
  Table: {
    description:
      "Rows and columns of text, number and time cells; for comparing several things.",
    attrs:
      "columns: [{id, header, kind (text|number|time), unit?}], rows (array of objects keyed by column id, or @path); time cells are ISO 8601 strings",
  },
  BarChart: {
    description:
      "Compare values across categories, optionally stacked; for change over time use LineChart.",
    attrs:
      "categories, series: [{key, label, values (numbers or null)}], stacked?, xLabel",
  },
  LineChart: {
    description: "Show how values change over time.",
    attrs:
      "x (ISO 8601 date-times with offset, ascending), series: [{key, label, values}], xLabel",
  },
  StatusMark: {
    description: "One status shown with color, icon and text.",
    attrs: "tone (good|warning|serious|critical|neutral), label",
  },
  Grid: {
    description:
      "Place photos, cards or metrics side by side and wrap them as the available width shrinks.",
    attrs: "children (ids or template), columns? (1–4, default 2)",
  },
  Figure: {
    description: "Place a caption under a photo, chart or other visual.",
    attrs: "child (id), caption?",
  },
  Heading: {
    description: "Name a section of a longer surface.",
    attrs: "text",
  },
  Metric: {
    description: "Display one key value with its label and optional context.",
    attrs: "label, value (text or number), detail?",
  },
  Disclosure: {
    description:
      "Let the reader reveal optional detail in place, without sending a turn.",
    attrs: "label, child (id)",
  },
  Diff: {
    description:
      "A line diff between two texts; long diffs fold. Pass both texts, not line numbers.",
    attrs: "before, after, maxLines?",
  },
};

const KIT_COMPONENTS = Object.fromEntries(
  KIT_COMPONENT_NAMES.map((name): [string, CatalogComponent] => [
    name,
    {
      kind: "kit",
      name,
      props: PROPS[name],
      children: CHILDREN[name],
      ...DOCS[name],
    },
  ]),
);

export const KIT_CATALOG: Catalog = {
  id: KIT_CATALOG_ID,
  components: KIT_COMPONENTS,
  functions: FUNCTION_NAMES,
};

/** 허락하는 부품만 남긴다. 대화 밖 자리가 쓴다. */
export function narrowCatalog(
  catalog: Catalog,
  names: readonly string[],
): Catalog {
  return {
    ...catalog,
    components: Object.fromEntries(
      Object.entries(catalog.components).filter(([name]) =>
        names.includes(name),
      ),
    ),
  };
}

// A2UI skill로 쓴 surface를 그대로 받는다.
export const BASIC_CATALOG: Catalog = {
  ...narrowCatalog(KIT_CATALOG, BASIC_COMPONENT_NAMES),
  id: BASIC_CATALOG_ID,
};

/** surface나 부품이 가리키는 catalog id의 catalog. 호출자가 준 것이 먼저이고 없으면 내장(kit·기본)이다. */
export function findCatalog(
  id: string | undefined,
  catalogs: readonly Catalog[],
): Catalog | undefined {
  const given = catalogs.find(
    (catalog) => catalog.id === (id ?? KIT_CATALOG_ID),
  );
  if (given !== undefined) return given;
  if (id === undefined || id === KIT_CATALOG_ID) return KIT_CATALOG;
  return id === BASIC_CATALOG_ID ? BASIC_CATALOG : undefined;
}

// ---- component 하나를 catalog로 읽기 ----

const COMMON_KEYS = new Set([
  "id",
  "component",
  "@catalogId",
  "@accessibility",
  "@metadata",
  "weight",
]);

/** 공통 칸을 뺀 속성. catalog의 속성 schema가 이것을 검사한다. */
export function propsOf(component: A2uiComponent): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(component).filter(([key]) => !COMMON_KEYS.has(key)),
  );
}

/** 부품이 쓰는 catalog의 그 부품 항목. catalog나 이름이 없으면 undefined다. */
export function catalogEntry(
  component: A2uiComponent,
  surfaceCatalogId: string,
  catalogs: readonly Catalog[],
): CatalogComponent | undefined {
  const catalog = findCatalog(
    component["@catalogId"] ?? surfaceCatalogId,
    catalogs,
  );
  return catalog && Object.hasOwn(catalog.components, component.component)
    ? catalog.components[component.component]
    : undefined;
}

/** 부품이 가리키는 자식. 속성이 schema를 지나지 못하는 부품과 kit 밖 부품은 자식이 없는 것으로 본다. */
export function childRefsOf(
  component: A2uiComponent,
  surfaceCatalogId: string,
  catalogs: readonly Catalog[],
): readonly ChildRef[] {
  const entry = catalogEntry(component, surfaceCatalogId, catalogs);
  if (entry?.kind !== "kit") return [];
  const parsed = entry.props.safeParse(propsOf(component));
  return parsed.success ? entry.children(parsed.data) : [];
}

// ---- instructions ----

const FUNCTION_LINES = (names: readonly FunctionName[]) =>
  names
    .map((name) => {
      const args = FUNCTION_ARGS[name];
      return `${name}(${[...args.required, ...args.optional.map((arg) => `${arg}?`)].join(", ")})`;
    })
    .join(", ");

const INSTRUCTIONS_HEAD = `A surface is a flat list of components that refer to each other by id; exactly one has the id "root".
Send {"version": "1.0", "createSurface": {"surfaceId": "...", "catalogId": "<catalog id>", "components": [...], "dataModel": {...}}}. Each component is {"id", "component": "<Name>", ...props}.
Rules:
- A prop value is a literal, a binding {"@path": "/json/pointer"} to the surface data model, or a call {"@call": "<function>", "args": {...}}. In a list template a path without a leading "/" is relative to the item. A literal object key that starts with "@" is written "@@".
- Use Heading, Grid and Figure to compose a visual answer. Keep the takeaway in the conversation and use the surface for comparisons, photos or interaction.
- Inputs only change the surface's own data model. A Button whose action is {"event": {"name", "context": {...}}} sends the name and the bound context to you as the user's next message; the answered surface is then locked.
- A surface is at most 65536 bytes of canonical JSON. A component has one parent.
- Use an attached image URL. For a local image pass --image name=path to lophn ui show or update and put "lophn-image:@name" in the Image url. An existing ledger message image uses "lophn-image:<sha256>". Remote URLs are unavailable.
- openUrl opens http and https URLs only.
- TextField has no "obscured" variant. Never ask for secrets in a surface.
- DateTimeInput values are YYYY-MM-DD (date), HH:mm (time) or YYYY-MM-DDTHH:mm (both), with no time zone.`;

/** agent에게 줄 영어 설명. 같은 catalog면 같은 bytes다(prompt cache). */
export function catalogInstructions(catalogs: readonly Catalog[]): string {
  return [INSTRUCTIONS_HEAD, catalogSections(catalogs)]
    .filter(Boolean)
    .join("\n\n");
}

export function catalogSections(catalogs: readonly Catalog[]): string {
  return catalogs
    .map((catalog) => {
      const components = Object.values(catalog.components).map((component) =>
        component.kind === "kit"
          ? `- ${component.name}(${component.attrs}): ${component.description}`
          : `- ${component.name}(app component, props JSON schema ${JSON.stringify(component.props)}): ${component.description}`,
      );
      return [
        `Catalog "${catalog.id}"`,
        "Components:",
        ...components,
        `Functions: ${FUNCTION_LINES(catalog.functions)}`,
      ].join("\n");
    })
    .join("\n\n");
}
