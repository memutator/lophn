// A2UI surface: agent가 대화에 올린 화면을 renderer의 SurfaceView가 kit 부품으로 그린다. 가짜 surface는 이 파일 안의 A2UI
// 메시지를 core와 같은 검사(`checkSurface`)에 통과시켜 만든다: catalog가 바뀌면 이 page가 던져서 smoke가 잡는다.
import { type ReactNode, useCallback, useState } from "react";

import {
  appCatalogId,
  type Catalog,
  checkSurface,
  KIT_CATALOG,
  KIT_CATALOG_ID,
  KIT_COMPONENT_NAMES,
  narrowCatalog,
  normalizeSurface,
} from "../../../../packages/protocol/a2ui/mod.ts";
import type { AcpSurface } from "../../../../packages/protocol/acp/mod.ts";
import { SurfaceView } from "../../../../packages/shell/renderer/surface/surface-view.tsx";
import type { Area } from "../types.ts";

type Component = Record<string, unknown> & { id: string; component: string };

const NOW = Date.parse("2026-11-29T09:00:00.000Z");
const SHOWN = "a".repeat(64);
// 그림 하나는 이 data URL로 답하고 나머지 hash는 null이다(읽히지 않는 그림).
const PICTURE = `data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 90"><rect width="160" height="90" fill="#2a78d6"/><circle cx="52" cy="36" r="16" fill="#fab219"/><path d="M0 90 L60 40 L100 70 L130 50 L160 78 V90 Z" fill="#1baf7a"/></svg>`,
)}`;
const SHOWN_URL = `lophn-image:${SHOWN}`;
const MISSING_URL = `lophn-image:${"b".repeat(64)}`;
const APP = appCatalogId("app_01hzzzzzzzzzzzzzzzzzzzzzzz");
const APP_CATALOG: Catalog = {
  id: APP,
  components: {
    UsageBar: {
      kind: "app",
      app: "app_01hzzzzzzzzzzzzzzzzzzzzzzz",
      name: "UsageBar",
      props: { type: "object", properties: { used: { type: "integer" } } },
      description: "A usage bar.",
    },
  },
  functions: [],
};

function surfaceOf(
  components: readonly Component[],
  dataModel: Record<string, unknown> = {},
): AcpSurface {
  const messages = [
    {
      version: "1.0",
      createSurface: {
        surfaceId: "demo",
        catalogId: KIT_CATALOG_ID,
        components,
        dataModel,
      },
    },
  ];
  const checked = checkSurface(messages, {
    catalogs: [KIT_CATALOG, APP_CATALOG],
  });
  if (!checked.ok) throw new Error(checked.error.message);
  return {
    surface_id: "demo",
    revision: 1,
    messages: normalizeSurface(checked.value),
  };
}

const text = (id: string, value: unknown, variant?: "caption"): Component => ({
  id,
  component: "Text",
  text: value,
  ...(variant === undefined ? {} : { variant }),
});
const column = (id: string, children: readonly string[]): Component => ({
  id,
  component: "Column",
  children,
});
const row = (id: string, children: readonly string[]): Component => ({
  id,
  component: "Row",
  children,
});
const button = (
  id: string,
  label: string,
  variant: "default" | "primary" | "borderless",
  action: Record<string, unknown>,
  extra: Record<string, unknown> = {},
): Component[] => [
  { id, component: "Button", child: `${id}-label`, variant, action, ...extra },
  text(`${id}-label`, label),
];
const event = (name: string, context: Record<string, unknown> = {}) => ({
  event: { name, context },
});

// ---- 가짜 surface ----

function layoutSurface(): AcpSurface {
  return surfaceOf(
    [
      column("root", [
        "h-row",
        "row",
        "h-list",
        "list",
        "h-scroll",
        "scroll",
        "h-card",
        "card",
        "h-tabs",
        "tabs",
        "h-modal",
        "modal-trigger-row",
        "h-text",
        "divider",
        "text-row",
        "h-media",
        "media",
        "h-icon",
        "icons",
        "h-video",
        "video",
        "audio",
      ]),
      text(
        "h-row",
        "Row · justify spaceBetween, weight 2 on the last",
        "caption",
      ),
      {
        id: "row",
        component: "Row",
        justify: "spaceBetween",
        children: ["row-a", "row-b", "row-c"],
      },
      text("row-a", "Start"),
      text("row-b", "Middle"),
      { ...text("row-c", "End (weight 2)"), weight: 2 },
      text("h-list", "List · template over /items", "caption"),
      {
        id: "list",
        component: "List",
        children: { path: "/items", componentId: "item" },
      },
      row("item", ["item-number", "item-name"]),
      text("item-number", { "@call": "@index", args: { offset: 1 } }),
      text("item-name", { "@path": "name" }),
      text("h-scroll", "List · horizontal scrolls", "caption"),
      {
        id: "scroll",
        component: "List",
        direction: "horizontal",
        children: ["tile-1", "tile-2", "tile-3", "tile-4", "tile-5", "tile-6"],
      },
      ...[1, 2, 3, 4, 5, 6].flatMap((n) => [
        { id: `tile-${n}`, component: "Card", child: `tile-${n}-text` },
        text(`tile-${n}-text`, `Tile ${n} with a longer name`),
      ]),
      text(
        "h-card",
        "Card · the inner Card is drawn without its frame",
        "caption",
      ),
      { id: "card", component: "Card", child: "card-body" },
      column("card-body", ["card-title", "card-inner"]),
      text("card-title", "Outer card"),
      { id: "card-inner", component: "Card", child: "card-inner-text" },
      text("card-inner-text", "Inner card: children only"),
      text("h-tabs", "Tabs", "caption"),
      {
        id: "tabs",
        component: "Tabs",
        tabs: [
          { title: "Overview", child: "tab-1" },
          { title: "Details", child: "tab-2" },
        ],
      },
      text("tab-1", "The first tab."),
      text("tab-2", "The second tab."),
      text("h-modal", "Modal · the button opens a dialog", "caption"),
      row("modal-trigger-row", ["modal"]),
      {
        id: "modal",
        component: "Modal",
        trigger: "modal-open",
        content: "modal-body",
      },
      ...button("modal-open", "Open details", "default", event("never-sent")),
      column("modal-body", ["modal-text", "modal-caption"]),
      text("modal-text", "This is the modal content."),
      text("modal-caption", "A caption line under it.", "caption"),
      text("h-text", "Text · body, caption and a vertical Divider", "caption"),
      { id: "divider", component: "Divider" },
      {
        ...row("text-row", ["t-body", "t-divider", "t-caption"]),
        align: "center",
      },
      text("t-body", "Body text"),
      { id: "t-divider", component: "Divider", axis: "vertical" },
      text("t-caption", "Caption text", "caption"),
      text("h-media", "Image · drawn, and one that cannot be read", "caption"),
      row("media", ["image-shown", "image-avatar", "image-missing"]),
      {
        id: "image-shown",
        component: "Image",
        url: SHOWN_URL,
        description: "A hill under the sun",
        variant: "mediumFeature",
        fit: "cover",
      },
      {
        id: "image-avatar",
        component: "Image",
        url: SHOWN_URL,
        description: "An avatar",
        variant: "avatar",
        fit: "cover",
      },
      {
        id: "image-missing",
        component: "Image",
        url: MISSING_URL,
        description: "Chart of last week",
      },
      text("h-icon", "Icon · a name and an svgPath", "caption"),
      row("icons", ["icon-name", "icon-star", "icon-path"]),
      { id: "icon-name", component: "Icon", name: "settings" },
      { id: "icon-star", component: "Icon", name: "star" },
      {
        id: "icon-path",
        component: "Icon",
        name: { svgPath: "M12 2 L22 22 L2 22 Z" },
      },
      text("h-video", "Video and AudioPlayer", "caption"),
      { id: "video", component: "Video", url: SHOWN_URL },
      {
        id: "audio",
        component: "AudioPlayer",
        url: SHOWN_URL,
        description: "Standup recording",
      },
    ],
    {
      items: [{ name: "Alpha" }, { name: "Beta" }, { name: "Gamma" }],
    },
  );
}

const OPTIONS = [
  { label: "Korea", value: "kr" },
  { label: "Japan", value: "jp" },
  { label: "Canada", value: "ca" },
  { label: "Germany", value: "de" },
  { label: "France", value: "fr" },
  { label: "Brazil", value: "br" },
];

function inputsSurface(): AcpSurface {
  return surfaceOf(
    [
      column("root", [
        "name",
        "email",
        "qty",
        "notes",
        "terms",
        "toppings",
        "size",
        "country",
        "volume",
        "date",
        "time",
        "at",
        "buttons",
      ]),
      {
        id: "name",
        component: "TextField",
        label: "Name",
        value: { "@path": "/form/name" },
        placeholder: "Your name",
      },
      {
        id: "email",
        component: "TextField",
        label: "Email",
        value: { "@path": "/form/email" },
        "@checks": [
          {
            condition: {
              "@call": "email",
              args: { value: { "@path": "/form/email" } },
            },
            message: "Enter an email like name@example.com.",
          },
        ],
      },
      {
        id: "qty",
        component: "TextField",
        label: "Quantity",
        variant: "number",
        value: { "@path": "/form/qty" },
        "@checks": [
          {
            condition: {
              "@call": "numeric",
              args: { value: { "@path": "/form/qty" }, min: 1, max: 9 },
            },
            message: "Pick 1 to 9.",
          },
        ],
      },
      {
        id: "notes",
        component: "TextField",
        label: "Notes",
        variant: "longText",
        value: { "@path": "/form/notes" },
      },
      {
        id: "terms",
        component: "CheckBox",
        label: "I accept the terms",
        value: { "@path": "/form/terms" },
        "@checks": [
          {
            condition: { "@path": "/form/terms" },
            message: "Accept the terms to continue.",
          },
        ],
      },
      {
        id: "toppings",
        component: "ChoicePicker",
        label: "Toppings",
        variant: "multipleSelection",
        options: [
          { label: "Cheese", value: "cheese" },
          { label: "Olives", value: "olives" },
          { label: "Mushrooms", value: "mushrooms" },
        ],
        value: { "@path": "/form/toppings" },
      },
      {
        id: "size",
        component: "ChoicePicker",
        label: "Size",
        variant: "mutuallyExclusive",
        options: [
          { label: "Small", value: "s" },
          { label: "Medium", value: "m" },
          { label: "Large", value: "l" },
        ],
        value: { "@path": "/form/size" },
      },
      {
        id: "country",
        component: "ChoicePicker",
        label: "Country",
        variant: "mutuallyExclusive",
        filterable: true,
        options: OPTIONS,
        value: { "@path": "/form/country" },
      },
      {
        id: "volume",
        component: "Slider",
        label: "Volume",
        min: 0,
        max: 100,
        steps: 10,
        value: { "@path": "/form/volume" },
      },
      {
        id: "date",
        component: "DateTimeInput",
        label: "Date",
        enableDate: true,
        value: { "@path": "/form/date" },
      },
      {
        id: "time",
        component: "DateTimeInput",
        label: "Time",
        enableTime: true,
        value: { "@path": "/form/time" },
      },
      {
        id: "at",
        component: "DateTimeInput",
        label: "Date and time",
        enableDate: true,
        enableTime: true,
        value: { "@path": "/form/at" },
      },
      row("buttons", ["send", "later", "skip"]),
      // 이름이 비었고 약관에 동의하지 않았으므로 꺼져 있다.
      ...button(
        "send",
        "Send",
        "primary",
        event("send", { name: { "@path": "/form/name" } }),
        {
          "@checks": [
            {
              condition: {
                "@call": "and",
                args: {
                  values: [
                    {
                      "@call": "required",
                      args: { value: { "@path": "/form/name" } },
                    },
                    { "@path": "/form/terms" },
                  ],
                },
              },
              message: "Complete the form",
            },
          ],
        },
      ),
      ...button("later", "Later", "default", event("later")),
      ...button("skip", "Skip", "borderless", event("skip")),
    ],
    {
      form: {
        name: "",
        email: "ada@",
        qty: "12",
        notes: "",
        terms: false,
        toppings: ["cheese"],
        size: ["m"],
        country: ["kr"],
        volume: 30,
        date: "2026-12-01",
        time: "09:30",
        at: "2026-12-01T09:30",
      },
    },
  );
}

const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri"];
const DAYS = [
  "2026-11-23T00:00:00Z",
  "2026-11-24T00:00:00Z",
  "2026-11-25T00:00:00Z",
  "2026-11-26T00:00:00Z",
  "2026-11-27T00:00:00Z",
];

function dataSurface(): AcpSurface {
  return surfaceOf(
    [
      column("root", [
        "h-table",
        "table",
        "h-bar",
        "bars",
        "h-stack",
        "stacked",
        "h-line",
        "line",
        "h-status",
        "status",
        "h-diff",
        "diff",
      ]),
      text(
        "h-table",
        "Table · text, number and time columns, rows from /runs",
        "caption",
      ),
      {
        id: "table",
        component: "Table",
        columns: [
          { id: "name", header: "Job", kind: "text" },
          { id: "ms", header: "Duration", kind: "number", unit: "ms" },
          { id: "at", header: "Started", kind: "time" },
        ],
        rows: { "@path": "/runs" },
      },
      text("h-bar", "BarChart", "caption"),
      {
        id: "bars",
        component: "BarChart",
        categories: WEEK,
        xLabel: "Day",
        series: [
          { key: "ok", label: "Passed", values: [12, 14, 9, 15, 11] },
          { key: "bad", label: "Failed", values: [2, 0, 4, 1, 3] },
        ],
      },
      text("h-stack", "BarChart · stacked, values from /load", "caption"),
      {
        id: "stacked",
        component: "BarChart",
        stacked: true,
        categories: WEEK,
        xLabel: "Day",
        series: [
          { key: "web", label: "Web", values: { "@path": "/load/web" } },
          { key: "api", label: "API", values: { "@path": "/load/api" } },
        ],
      },
      text("h-line", "LineChart", "caption"),
      {
        id: "line",
        component: "LineChart",
        x: DAYS,
        xLabel: "Day",
        series: [
          { key: "p50", label: "p50", values: [120, 118, 131, 125, 122] },
          { key: "p95", label: "p95", values: [210, 240, 260, 230, null] },
        ],
      },
      text("h-status", "StatusMark · five tones", "caption"),
      row("status", [
        "s-good",
        "s-warning",
        "s-serious",
        "s-critical",
        "s-neutral",
      ]),
      ...(["good", "warning", "serious", "critical", "neutral"] as const).map(
        (tone): Component => ({
          id: `s-${tone}`,
          component: "StatusMark",
          tone,
          label: tone[0]!.toUpperCase() + tone.slice(1),
        }),
      ),
      text("h-diff", "Diff · folds after maxLines", "caption"),
      {
        id: "diff",
        component: "Diff",
        maxLines: 6,
        before:
          "name: app\nversion: 1\nport: 80\nhost: a\nmode: dev\nretries: 3\ntimeout: 10\n",
        after:
          "name: app\nversion: 2\nport: 8080\nhost: a\nmode: prod\nretries: 5\ntimeout: 10\nlog: info\n",
      },
    ],
    {
      runs: [
        { name: "Build", ms: 4210, at: "2026-11-29T08:12:00Z" },
        { name: "Unit tests", ms: 18300, at: "2026-11-29T08:13:30Z" },
        { name: "Deploy", ms: 960, at: "2026-11-29T08:20:00Z" },
      ],
      load: { web: [30, 42, 38, 51, 47], api: [12, 18, 15, 22, 19] },
    },
  );
}

function formSurface(): AcpSurface {
  return surfaceOf(
    [
      column("root", ["intro", "names", "level", "usage", "actions"]),
      text(
        "intro",
        "Plan a deploy. The layout folds with the width of its place.",
      ),
      row("names", ["first", "last"]),
      {
        id: "first",
        component: "TextField",
        label: "First name",
        value: { "@path": "/first" },
      },
      {
        id: "last",
        component: "TextField",
        label: "Last name",
        value: { "@path": "/last" },
      },
      {
        id: "level",
        component: "ChoicePicker",
        label: "Environment",
        options: [
          { label: "Dev", value: "dev" },
          { label: "Staging", value: "stg" },
          { label: "Prod", value: "prod" },
        ],
        value: { "@path": "/env" },
      },
      {
        id: "usage",
        component: "Table",
        columns: [
          { id: "name", header: "Service", kind: "text" },
          { id: "n", header: "Requests", kind: "number" },
        ],
        rows: [
          { name: "web", n: 1204 },
          { name: "api", n: 860 },
        ],
      },
      row("actions", ["go", "cancel", "docs"]),
      ...button(
        "go",
        "Deploy",
        "primary",
        event("deploy", { env: { "@path": "/env" } }),
      ),
      ...button("cancel", "Cancel", "default", event("cancel")),
      ...button("docs", "Docs", "borderless", {
        functionCall: {
          "@call": "openUrl",
          args: { url: "https://example.com/docs" },
        },
      }),
    ],
    { first: "Ada", last: "Lovelace", env: ["stg"] },
  );
}

function fallbackSurface(): AcpSurface {
  return surfaceOf(
    [
      column("root", ["intro", "table", "app"]),
      text(
        "intro",
        "The catalog here has no Table, and the app that owns UsageBar is not available.",
      ),
      {
        id: "table",
        component: "Table",
        columns: [{ id: "a", header: "A", kind: "text" }],
        rows: [{ a: "x" }],
      },
      {
        id: "app",
        component: "UsageBar",
        "@catalogId": APP,
        used: 40,
      },
    ],
    {},
  );
}

// core 검사를 거치지 않은 옛 data: root가 없다.
const BROKEN: AcpSurface = {
  surface_id: "old",
  revision: 1,
  messages: [
    {
      version: "1.0",
      createSurface: {
        surfaceId: "old",
        catalogId: KIT_CATALOG_ID,
        components: [{ id: "top", component: "Text", text: "No root" }],
      },
    },
  ],
};

const WITHOUT_TABLE = narrowCatalog(
  KIT_CATALOG,
  KIT_COMPONENT_NAMES.filter((name) => name !== "Table"),
);

// ---- page ----

function Demo({
  surface,
  catalog = KIT_CATALOG,
  locked = false,
  width,
}: {
  surface: AcpSurface;
  catalog?: Catalog;
  locked?: boolean;
  width?: number;
}) {
  const [last, setLast] = useState("—");
  const onAction = useCallback(
    (action: { label: string }) => setLast(action.label),
    [],
  );
  const onOpenUrl = useCallback((url: string) => setLast(`open ${url}`), []);
  const now = useCallback(() => NOW, []);
  const imageUrl = useCallback(
    (sha: string) => (sha === SHOWN ? PICTURE : null),
    [],
  );
  return (
    <div
      style={{
        width: width === undefined ? "100%" : `${width}px`,
        flex: "none",
        boxSizing: "border-box",
        padding: "var(--space-6)",
        border: "var(--border-width) solid var(--color-border-subtle)",
        borderRadius: "var(--radius-lg)",
      }}
    >
      <SurfaceView
        surface={surface}
        catalog={catalog}
        locked={locked}
        locale="en"
        timeZone="UTC"
        now={now}
        imageUrl={imageUrl}
        onAction={onAction}
        onOpenUrl={onOpenUrl}
      />
      <p
        style={{
          margin: "var(--space-6) 0 0",
          color: "var(--color-text-secondary)",
          fontSize: "var(--type-caption-size)",
        }}
      >
        Last action: {last}
      </p>
    </div>
  );
}

function Stage({ children }: { children: ReactNode }) {
  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        overflow: "auto",
        boxSizing: "border-box",
        padding: "var(--space-8)",
        background: "var(--color-surface-base)",
        color: "var(--color-text-primary)",
      }}
    >
      {children}
    </div>
  );
}

function Pair({ children }: { children: ReactNode }) {
  return (
    <div
      style={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "flex-start",
        gap: "var(--space-8)",
      }}
    >
      {children}
    </div>
  );
}

export const surfaceArea: Area = {
  id: "surface",
  title: "Surface",
  summary:
    "agent가 대화에 올리는 A2UI surface를 renderer의 SurfaceView가 kit 부품으로 그린다. 부품 묶음, 입력, 데이터, 폭에 맞춘 접힘, 잠김, 못 그리는 것.",
  pages: [
    {
      id: "surface-layout",
      title: "Surface · layout and content",
      description:
        "Row, Column, List(template와 가로 scroll), Card(안의 Card는 틀 없이), Tabs, Modal(단추로 연다), Divider, Text, Image(그린 것과 읽지 못한 것), Icon, Video, AudioPlayer. Video와 AudioPlayer는 한 줄 글로 보인다.",
      render: () => (
        <Stage>
          <Demo surface={layoutSurface()} />
        </Stage>
      ),
    },
    {
      id: "surface-inputs",
      title: "Surface · inputs",
      description:
        "TextField 세 variant, CheckBox, ChoicePicker 세 모양(여럿 고르기, 하나 고르기, filterable), Slider, DateTimeInput 세 모양, Button 세 variant. @checks가 실패한 칸(Email, Quantity, 약관)은 오류 글이 보이고, 그 검사에 걸린 Send 단추는 꺼져 있다.",
      height: 1000,
      render: () => (
        <Stage>
          <Demo surface={inputsSurface()} />
        </Stage>
      ),
    },
    {
      id: "surface-data",
      title: "Surface · data",
      description:
        "Table(text·number·time 열, @path 행), BarChart(쌓은 것 포함), LineChart, StatusMark 다섯 tone, Diff(maxLines에서 접힘). time 열은 상대 시각이 아니라 절대 날짜·시각 글이다.",
      height: 1000,
      render: () => (
        <Stage>
          <Demo surface={dataSurface()} />
        </Stage>
      ),
    },
    {
      id: "surface-narrow",
      title: "Surface · narrow and wide",
      description:
        "같은 form surface를 360px 칸과 760px 칸에 나란히 둔다. 부품은 놓인 폭에 맞춰 스스로 접힌다: 좁은 칸에서 Row는 세로로 선다.",
      render: () => (
        <Stage>
          <Pair>
            <Demo surface={formSurface()} width={360} />
            <Demo surface={formSurface()} width={760} />
          </Pair>
        </Stage>
      ),
    },
    {
      id: "surface-locked",
      title: "Surface · locked",
      description:
        "이미 답한 판의 같은 form이다. event 단추와 입력칸이 꺼진다. openUrl 단추는 turn 없이 화면에서 도는 함수라 잠긴 뒤에도 눌린다.",
      render: () => (
        <Stage>
          <Demo surface={formSurface()} locked />
        </Stage>
      ),
    },
    {
      id: "surface-fallback",
      title: "Surface · cannot draw",
      description:
        "그리지 못하는 부품은 그 자리만 한 줄 글이고 surface 전체를 버리지 않는다: Table을 뺀 catalog, renderApp이 없는 앱 부품. 마지막은 root가 없는 옛 data라 surface 자리 전체가 한 줄 글이다.",
      render: () => (
        <Stage>
          <Pair>
            <Demo
              surface={fallbackSurface()}
              catalog={WITHOUT_TABLE}
              width={420}
            />
            <Demo surface={BROKEN} width={420} />
          </Pair>
        </Stage>
      ),
    },
  ],
};
