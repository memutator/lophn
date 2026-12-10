import assert from "node:assert/strict";
import { test } from "node:test";
import { canonicalize } from "../../base/mod.ts";
import { appCatalog, KIT_CATALOG } from "./catalog.ts";
import { checkSurface, UI_SURFACE_MAX_BYTES } from "./check.ts";
import {
  foldSurface,
  normalizeSurface,
  terminalImageUrl,
} from "./interpret.ts";
import type { A2uiMessage } from "./wire.ts";
import { BASIC_CATALOG_ID } from "./wire.ts";

// 사람 화면에 깨진 surface가 가면 안 된다. agent가 낸 surface가 catalog, 그림 주소, 링크, 크기, 구조 규칙을 어기면
// 모두 invalid_input이고 details.issues의 path가 어긴 칸을 가리켜야 agent가 고친다. 정상 surface는 통과해야 한다.

const IMAGE = `lophn-image:${"a".repeat(64)}`;
const AT = "messages[0].createSurface.components";

type Component = Record<string, unknown> & { id: string };

// kit 23개를 모두 쓴 surface. 부품마다 부모는 하나다.
function kitComponents(): Component[] {
  const text = (id: string): Component => ({ id, component: "Text", text: id });
  return [
    {
      id: "root",
      component: "Column",
      children: [
        "row",
        "list",
        "card",
        "tabs",
        "modal",
        "divider",
        "image",
        "icon",
        "video",
        "audio",
        "button",
        "field",
        "check",
        "picker",
        "slider",
        "when",
        "table",
        "bars",
        "lines",
        "status",
        "diff",
        "plain",
      ],
    },
    { id: "row", component: "Row", children: ["rowText"] },
    text("rowText"),
    {
      id: "list",
      component: "List",
      children: { path: "/items", componentId: "item" },
    },
    { id: "item", component: "Text", text: { "@path": "name" } },
    { id: "card", component: "Card", child: "cardText" },
    text("cardText"),
    { id: "tabs", component: "Tabs", tabs: [{ title: "A", child: "tabText" }] },
    text("tabText"),
    {
      id: "modal",
      component: "Modal",
      trigger: "modalButton",
      content: "modalText",
    },
    {
      id: "modalButton",
      component: "Button",
      child: "modalLabel",
      action: {
        functionCall: {
          "@call": "openUrl",
          args: { url: "https://example.com/a" },
        },
      },
    },
    text("modalLabel"),
    text("modalText"),
    { id: "divider", component: "Divider" },
    { id: "image", component: "Image", url: IMAGE },
    { id: "icon", component: "Icon", name: "check" },
    { id: "video", component: "Video", url: IMAGE },
    { id: "audio", component: "AudioPlayer", url: IMAGE },
    {
      id: "button",
      component: "Button",
      child: "buttonLabel",
      variant: "primary",
      action: {
        event: { name: "go", context: { who: { "@path": "/form/who" } } },
      },
    },
    text("buttonLabel"),
    {
      id: "field",
      component: "TextField",
      label: "Who",
      value: { "@path": "/form/who" },
      "@checks": [
        {
          condition: {
            "@call": "required",
            args: { value: { "@path": "/form/who" } },
          },
          message: "needed",
        },
      ],
    },
    {
      id: "check",
      component: "CheckBox",
      label: "Ok",
      value: { "@path": "/form/ok" },
    },
    {
      id: "picker",
      component: "ChoicePicker",
      options: [{ label: "A", value: "a" }],
      value: { "@path": "/form/pick" },
    },
    {
      id: "slider",
      component: "Slider",
      max: 10,
      value: { "@path": "/form/n" },
    },
    {
      id: "when",
      component: "DateTimeInput",
      enableDate: true,
      enableTime: true,
      value: "2026-01-16T14:30",
      min: "2026-01-01T00:00",
    },
    {
      id: "table",
      component: "Table",
      columns: [
        { id: "a", header: "A", kind: "text" },
        { id: "t", header: "T", kind: "time" },
      ],
      rows: [{ a: "x", t: "2026-01-16T14:30:00Z" }],
    },
    {
      id: "bars",
      component: "BarChart",
      categories: ["a", "b"],
      series: [{ key: "k", label: "K", values: [1, null] }],
      xLabel: "X",
    },
    {
      id: "lines",
      component: "LineChart",
      x: ["2026-01-01T00:00:00Z", "2026-01-02T00:00:00Z"],
      series: [{ key: "k", label: "K", values: [1, 2] }],
      xLabel: "X",
    },
    { id: "status", component: "StatusMark", tone: "good", label: "ok" },
    { id: "diff", component: "Diff", before: "a", after: "b" },
    {
      id: "plain",
      component: "Text",
      text: { "@call": "formatString", args: { value: "hi ${/form/who}" } },
    },
  ];
}

const DATA = {
  items: [{ name: "n" }],
  form: { who: "w", ok: false, pick: ["a"], n: 1 },
};

function create(components: Component[], catalogId?: string): A2uiMessage[] {
  return [
    {
      version: "1.0",
      createSurface: {
        surfaceId: "s1",
        ...(catalogId === undefined ? {} : { catalogId }),
        components,
        dataModel: DATA,
      },
    },
  ] as unknown as A2uiMessage[];
}

function change(
  components: Component[],
  id: string,
  patch: Record<string, unknown>,
) {
  return components.map((one) => (one.id === id ? { ...one, ...patch } : one));
}
const at = (components: Component[], id: string) =>
  `${AT}[${components.findIndex((one) => one.id === id)}]`;

function rejected(
  messages: unknown[],
  options: Parameters<typeof checkSurface>[1] = { catalogs: [] },
) {
  const result = checkSurface(messages, options);
  assert.ok(!result.ok, "expected the surface to be rejected");
  assert.equal(result.error.code, "invalid_input");
  return (result.error.details?.issues as { path: string }[]).map(
    (issue) => issue.path,
  );
}

test("kit 전체를 쓴 정상 surface는 통과하고 정규화한 판은 다시 통과한다", () => {
  const result = checkSurface(create(kitComponents()), { catalogs: [] });
  assert.ok(result.ok, JSON.stringify(!result.ok && result.error));
  assert.ok(checkSurface(normalizeSurface(result.value), { catalogs: [] }).ok);
});

test("크기는 정규 직렬화 65,536 byte까지 받고 한 byte 넘으면 거절한다", () => {
  const sized = (pad: number) =>
    create([{ id: "root", component: "Text", text: "a".repeat(pad) }]);
  const base = foldSurface(sized(0));
  assert.ok(base.ok);
  const room =
    UI_SURFACE_MAX_BYTES -
    new TextEncoder().encode(canonicalize(normalizeSurface(base.value))).length;
  assert.ok(checkSurface(sized(room), { catalogs: [] }).ok);
  assert.deepEqual(rejected(sized(room + 1)), ["messages"]);
});

test("어긴 칸을 path가 가리키며 거절한다", () => {
  const good = kitComponents();
  const rows: {
    name: string;
    messages: unknown[];
    path: string;
    options?: Parameters<typeof checkSurface>[1];
  }[] = [
    {
      name: "catalog에 없는 부품",
      messages: create(change(good, "divider", { component: "Carousel" })),
      path: `${at(good, "divider")}.component`,
    },
    {
      name: "기본 catalog id로 쓴 kit 전용 부품",
      messages: create(
        [
          {
            id: "root",
            component: "Table",
            columns: [{ id: "a", header: "A", kind: "text" }],
            rows: [],
          },
        ],
        BASIC_CATALOG_ID,
      ),
      path: `${AT}[0].component`,
    },
    {
      name: "https 그림 주소",
      messages: create(
        change(good, "image", { url: "https://example.com/a.png" }),
      ),
      path: `${at(good, "image")}.url`,
    },
    {
      name: "javascript: openUrl",
      messages: create(
        change(good, "modalButton", {
          action: {
            functionCall: {
              "@call": "openUrl",
              args: { url: "javascript:alert(1)" },
            },
          },
        }),
      ),
      path: `${at(good, "modalButton")}.action.functionCall.args.url`,
    },
    {
      name: "file: openUrl",
      messages: create(
        change(good, "modalButton", {
          action: {
            functionCall: {
              "@call": "openUrl",
              args: { url: "file:///etc/passwd" },
            },
          },
        }),
      ),
      path: `${at(good, "modalButton")}.action.functionCall.args.url`,
    },
    {
      name: "가린 TextField",
      messages: create(change(good, "field", { variant: "obscured" })),
      path: `${at(good, "field")}.variant`,
    },
    {
      name: "이 session에서 읽히지 않는 그림",
      messages: create(good),
      path: `${at(good, "image")}.url`,
      options: { catalogs: [], images: (hash) => hash !== "a".repeat(64) },
    },
    {
      name: "끊긴 자식 id",
      messages: create(change(good, "card", { child: "nowhere" })),
      path: `${at(good, "card")}.child`,
    },
    {
      name: "순환",
      messages: create(
        good.map((one) =>
          one.id === "cardText"
            ? { id: "cardText", component: "Card", child: "card" }
            : one,
        ),
      ),
      path: `${at(good, "cardText")}.child`,
    },
  ];
  for (const row of rows) {
    const paths = rejected(row.messages, row.options);
    assert.ok(paths.includes(row.path), `${row.name}: ${paths.join(", ")}`);
  }
});

test("앱 부품은 선언한 literal props만 받는다", () => {
  const catalog = appCatalog("app_orders", [
    {
      name: "order",
      description: "Show an order",
      props: {
        type: "object",
        properties: {
          number: { type: "integer" },
          nested: { type: "object" },
          "customer name": { type: "string" },
        },
        required: ["number"],
      },
    },
    { name: "summary", description: "Show a summary" },
  ]);
  const options = { catalogs: [KIT_CATALOG, catalog] };
  const root = { id: "root", component: "Column", children: ["app"] };
  const order = { id: "app", component: "order", "@catalogId": catalog.id };
  assert.ok(checkSurface(create([root, { ...order, number: 42 }]), options).ok);
  for (const [component, path] of [
    [{ ...order, number: "42" }, "number"],
    [{ ...order, number: 42, "customer name": 42 }, "customer name"],
    [{ ...order, number: { "@path": "/number" } }, "number.@path"],
    [{ ...order, number: 42, nested: { "@call": "openUrl" } }, "nested.@call"],
    [{ ...order, component: "summary", number: 42 }, "number"],
    [{ ...order, number: 42, child: "elsewhere" }, "child"],
  ] as const) {
    assert.ok(
      rejected(create([root, component]), options).includes(`${AT}[1].${path}`),
    );
  }
});

test("only the coding tab with an attached file may use its image source", () => {
  const path = "/tmp/this-tab/photo.png";
  const url = terminalImageUrl(path);
  const messages = [
    {
      version: "1.0",
      createSurface: {
        surfaceId: "photos",
        components: [{ id: "root", component: "Image", url }],
      },
    },
  ];
  assert.equal(checkSurface(messages, { catalogs: [] }).ok, false);
  assert.equal(
    checkSurface(messages, {
      catalogs: [],
      terminalImages: new Set(["file:///tmp/other-tab/photo.png"]),
    }).ok,
    false,
  );
  assert.equal(
    checkSurface(messages, {
      catalogs: [],
      terminalImages: new Set([`file://${path}`]),
    }).ok,
    true,
  );
});
