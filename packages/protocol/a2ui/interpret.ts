import { err, ok, type Result } from "../../base/mod.ts";
import type { JsonObject, JsonValue } from "../base/json-values.ts";
import { type Catalog, childRefsOf, KIT_CATALOG_ID } from "./catalog.ts";
import {
  type A2uiComponent,
  type A2uiMessage,
  checkRuleSchema,
  componentActionSchema,
  type DynamicValue,
  type FunctionCall,
} from "./wire.ts";

// A2UI surface를 읽는 순수 함수들이다. 화면 안 data model은 화면이 쥐고(React state) 이 함수들로 바꾼다.
// 시각·locale·시간대는 인자이고 전역 상태를 읽지 않는다.

export type SurfaceState = {
  surfaceId: string;
  catalogId: string;
  components: ReadonlyMap<string, A2uiComponent>;
  dataModel: JsonValue;
};

/** template 안 항목 하나. pointer는 data model 안 그 항목의 절대 경로다. */
export type ItemScope = { pointer: string; index: number };

export type ValueScope = {
  data: JsonValue;
  item?: ItemScope | undefined;
  locale: string;
  timeZone: string;
};

const invalid = (message: string): Result<never> =>
  err({ code: "invalid_input", message });

const isObject = (value: JsonValue | undefined): value is JsonObject =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// ---- JSON Pointer ----

function segmentsOf(pointer: string): string[] {
  if (pointer === "" || pointer === "/") return [];
  return pointer
    .replace(/^\//, "")
    .split("/")
    .map((part) => part.replaceAll("~1", "/").replaceAll("~0", "~"));
}

/** 부품의 `@path`가 가리키는 data model 안 절대 경로. template 안에서 `/` 없이 쓴 경로는 그 항목 기준이다. */
export function absolutePointer(
  path: string,
  item?: ItemScope | undefined,
): string {
  if (path.startsWith("/")) return path;
  return `${item?.pointer ?? ""}/${path}`;
}

function getPath(data: JsonValue, segments: readonly string[]): JsonValue {
  let current: JsonValue | undefined = data;
  for (const segment of segments) {
    if (Array.isArray(current)) current = current[Number(segment)];
    else if (isObject(current)) current = current[segment];
    else return null;
    if (current === undefined) return null;
  }
  return current;
}

function setIn(
  data: JsonValue | undefined,
  segments: readonly string[],
  value: JsonValue | undefined,
): JsonValue | undefined {
  const [head, ...rest] = segments;
  if (head === undefined) return value;
  if (Array.isArray(data)) {
    const index = Number(head);
    const next = setIn(data[index], rest, value);
    if (next === undefined) return data.filter((_, at) => at !== index);
    const copy = [...data];
    copy[index] = next;
    return copy;
  }
  const base = isObject(data) ? data : {};
  const next = setIn(base[head], rest, value);
  const { [head]: _removed, ...others } = base;
  return next === undefined ? others : { ...base, [head]: next };
}

/** data model의 그 경로를 바꾼 새 값. 입력칸이 쓴다. 없는 중간 객체는 만든다. */
export function setDataPath(
  data: JsonValue,
  pointer: string,
  value: JsonValue,
): JsonValue {
  return setIn(data, segmentsOf(pointer), value) ?? data;
}

// ---- 접기 ----

/** create·update를 차례로 접는다. 검사는 하지 않는다(`checkSurface`가 한다). */
export function foldSurface(
  messages: readonly A2uiMessage[],
  base?: SurfaceState,
): Result<SurfaceState> {
  let state = base;
  for (const message of messages) {
    if ("createSurface" in message) {
      if (state !== undefined) return invalid("the surface already exists");
      const create = message.createSurface;
      state = {
        surfaceId: create.surfaceId,
        catalogId: create.catalogId ?? KIT_CATALOG_ID,
        components: new Map(
          (create.components ?? []).map((one) => [one.id, one]),
        ),
        dataModel: create.dataModel ?? {},
      };
    } else if ("updateComponents" in message) {
      const update = message.updateComponents;
      if (state === undefined || state.surfaceId !== update.surfaceId) {
        return invalid(`no surface "${update.surfaceId}" to update`);
      }
      const components = new Map(state.components);
      for (const one of update.components) components.set(one.id, one);
      state = { ...state, components };
    } else if ("updateDataModel" in message) {
      const update = message.updateDataModel;
      if (state === undefined || state.surfaceId !== update.surfaceId) {
        return invalid(`no surface "${update.surfaceId}" to update`);
      }
      const segments = segmentsOf(update.path ?? "/");
      const dataModel =
        segments.length === 0
          ? (update.value ?? {})
          : setIn(state.dataModel, segments, update.value ?? undefined);
      if (!isObject(dataModel ?? undefined)) {
        return invalid("the root of the data model must be an object");
      }
      state = { ...state, dataModel: dataModel ?? {} };
    } else {
      return invalid("this message is not supported");
    }
  }
  return state === undefined ? invalid("no messages") : ok(state);
}

/** 판 하나로 혼자 그려지는 형태: surface 전체를 담은 `createSurface` 하나. */
export function normalizeSurface(state: SurfaceState): A2uiMessage[] {
  return [
    {
      version: "1.0",
      createSurface: {
        surfaceId: state.surfaceId,
        catalogId: state.catalogId,
        components: [...state.components.values()],
        dataModel: isObject(state.dataModel) ? state.dataModel : {},
      },
    },
  ];
}

// ---- tree ----

export type SurfaceNode = {
  /** 화면 안에서 유일한 key. template 항목은 항목 경로가 붙는다. */
  key: string;
  component: A2uiComponent;
  item: ItemScope | undefined;
  children: readonly SurfaceNode[];
};

/** "root"부터 자식을 따라 tree로 펼친다. template은 data model의 목록 항목마다 한 번씩 펼친다. */
export function surfaceTree(
  state: SurfaceState,
  catalogs: readonly Catalog[],
): Result<SurfaceNode> {
  const build = (
    id: string,
    item: ItemScope | undefined,
    trail: readonly string[],
  ): Result<SurfaceNode> => {
    const component = state.components.get(id);
    if (component === undefined) return invalid(`no component "${id}"`);
    if (trail.includes(id)) {
      return invalid(`components form a cycle: ${[...trail, id].join(" -> ")}`);
    }
    const children: SurfaceNode[] = [];
    for (const ref of childRefsOf(component, state.catalogId, catalogs)) {
      const scopes =
        ref.template === undefined
          ? [item]
          : templateItems(state.dataModel, ref.template.path, item);
      for (const scope of scopes) {
        const child = build(ref.id, scope, [...trail, id]);
        if (!child.ok) return child;
        children.push(child.value);
      }
    }
    return ok({
      key: item === undefined ? id : `${id}@${item.pointer}`,
      component,
      item,
      children,
    });
  };
  return build("root", undefined, []);
}

function templateItems(
  data: JsonValue,
  path: string,
  item: ItemScope | undefined,
): ItemScope[] {
  const pointer = absolutePointer(path, item);
  const items = getPath(data, segmentsOf(pointer));
  return Array.isArray(items)
    ? items.map((_, index) => ({ pointer: `${pointer}/${index}`, index }))
    : [];
}

// ---- 값 ----

const asString = (value: JsonValue): string =>
  value === null
    ? ""
    : typeof value === "object"
      ? JSON.stringify(value)
      : String(value);

const asNumber = (value: JsonValue): number | null => {
  if (typeof value === "number") return value;
  if (typeof value === "string" && value.trim() !== "") {
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }
  return null;
};

const isPlain = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** `@path`, `@call`을 풀어 JSON 값으로. 없는 경로는 null이다. */
export function resolveValue(
  value: DynamicValue | undefined,
  scope: ValueScope,
): JsonValue {
  if (value === undefined) return null;
  if (Array.isArray(value)) return value.map((one) => resolveValue(one, scope));
  if (!isPlain(value)) return value as JsonValue;
  if ("@path" in value) {
    return getPath(
      scope.data,
      segmentsOf(absolutePointer(String(value["@path"]), scope.item)),
    );
  }
  if ("@call" in value) {
    const call = value as FunctionCall;
    const args = Object.fromEntries(
      Object.entries(call.args ?? {}).map(([name, arg]) => [
        name,
        resolveValue(arg, scope),
      ]),
    );
    return callFunction(call["@call"], args, scope);
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, inner]) => [
      key.startsWith("@@") ? key.slice(1) : key,
      resolveValue(inner as DynamicValue, scope),
    ]),
  );
}

function callFunction(
  name: string,
  args: Record<string, JsonValue>,
  scope: ValueScope,
): JsonValue {
  const arg = (key: string): JsonValue => args[key] ?? null;
  switch (name) {
    case "@index":
      return (scope.item?.index ?? 0) + (asNumber(arg("offset")) ?? 0);
    case "required": {
      const value = arg("value");
      return !(
        value === null ||
        value === "" ||
        (Array.isArray(value) && value.length === 0)
      );
    }
    case "regex": {
      const pattern = asString(arg("pattern"));
      if (pattern.length > 256) return false;
      try {
        return new RegExp(pattern, "u").test(asString(arg("value")));
      } catch {
        return false;
      }
    }
    case "length":
      return inRange([...asString(arg("value"))].length, args);
    case "numeric": {
      const number = asNumber(arg("value"));
      return number !== null && inRange(number, args);
    }
    case "email":
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(asString(arg("value")));
    case "formatString":
      return interpolate(asString(arg("value")), scope);
    case "formatNumber":
    case "formatCurrency": {
      const number = asNumber(arg("value"));
      if (number === null) return "";
      const decimals = asNumber(arg("decimals"));
      try {
        return new Intl.NumberFormat(scope.locale, {
          ...(name === "formatCurrency"
            ? { style: "currency", currency: asString(arg("currency")) }
            : {}),
          ...(decimals === null
            ? {}
            : {
                minimumFractionDigits: decimals,
                maximumFractionDigits: decimals,
              }),
          useGrouping: arg("grouping") !== false,
        }).format(number);
      } catch {
        return String(number);
      }
    }
    case "formatDate":
      return formatDate(arg("value"), asString(arg("format")), scope);
    case "pluralize": {
      const count = asNumber(arg("value")) ?? 0;
      const category = new Intl.PluralRules(scope.locale).select(count);
      return asString(args[category] ?? arg("other"));
    }
    case "and":
      return listOf(arg("values")).every((one) => one === true);
    case "or":
      return listOf(arg("values")).some((one) => one === true);
    case "not":
      return arg("value") !== true;
    default:
      // openUrl은 값이 없다. 부르는 것은 `resolveAction`이 한다.
      return null;
  }
}

const listOf = (value: JsonValue): JsonValue[] =>
  Array.isArray(value) ? value : [];

function inRange(value: number, args: Record<string, JsonValue>): boolean {
  const min = asNumber(args.min ?? null);
  const max = asNumber(args.max ?? null);
  return (min === null || value >= min) && (max === null || value <= max);
}

// formatString의 `${expression}`: data model 경로(`${/a/b}`, `${relative}`)이거나 이름 있는 인자의 함수 호출
// (`${formatNumber(value:${/n}, decimals:2)}`). 문자 그대로 `${`는 `\\${`로 쓴다.
function interpolate(text: string, scope: ValueScope): string {
  let out = "";
  let at = 0;
  while (at < text.length) {
    if (text.startsWith("\\${", at)) {
      out += "${";
      at += 3;
    } else if (text.startsWith("${", at)) {
      const end = closingBrace(text, at + 2);
      if (end < 0) return out + text.slice(at);
      out += asString(evalExpression(text.slice(at + 2, end).trim(), scope));
      at = end + 1;
    } else {
      out += text[at];
      at += 1;
    }
  }
  return out;
}

function closingBrace(text: string, from: number): number {
  let depth = 1;
  let quote = false;
  for (let at = from; at < text.length; at += 1) {
    const char = text[at];
    if (char === "'") quote = !quote;
    else if (!quote && char === "{") depth += 1;
    else if (!quote && char === "}" && (depth -= 1) === 0) return at;
  }
  return -1;
}

function evalExpression(expression: string, scope: ValueScope): JsonValue {
  const call = /^([A-Za-z_]\w*)\(([\s\S]*)\)$/.exec(expression);
  if (call === null) {
    return getPath(
      scope.data,
      segmentsOf(absolutePointer(expression, scope.item)),
    );
  }
  const args: Record<string, JsonValue> = {};
  for (const part of splitArguments(call[2]!)) {
    const colon = part.indexOf(":");
    if (colon < 0) continue;
    args[part.slice(0, colon).trim()] = evalArgument(
      part.slice(colon + 1).trim(),
      scope,
    );
  }
  return callFunction(call[1]!, args, scope);
}

function splitArguments(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote = false;
  let start = 0;
  for (let at = 0; at < text.length; at += 1) {
    const char = text[at];
    if (char === "'") quote = !quote;
    else if (!quote && (char === "{" || char === "(")) depth += 1;
    else if (!quote && (char === "}" || char === ")")) depth -= 1;
    else if (!quote && depth === 0 && char === ",") {
      parts.push(text.slice(start, at));
      start = at + 1;
    }
  }
  parts.push(text.slice(start));
  return parts;
}

function evalArgument(text: string, scope: ValueScope): JsonValue {
  if (text.startsWith("${") && text.endsWith("}")) {
    return evalExpression(text.slice(2, -1).trim(), scope);
  }
  if (text.length >= 2 && text.startsWith("'") && text.endsWith("'")) {
    return text.slice(1, -1);
  }
  if (text === "true" || text === "false") return text === "true";
  const number = asNumber(text);
  return number ?? text;
}

// TR35 pattern 가운데 A2UI가 적은 token만 푼다. 시간대 없는 값(`2026-01-16`, `2026-01-16T14:30`)은 그 벽시계 그대로 보인다.
function formatDate(
  value: JsonValue,
  pattern: string,
  scope: ValueScope,
): string {
  let date: Date;
  let timeZone = scope.timeZone;
  if (typeof value === "number") {
    date = new Date(value);
  } else if (typeof value === "string") {
    const zoned = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(value);
    if (zoned) {
      date = new Date(value);
    } else {
      timeZone = "UTC";
      date = new Date(
        value.includes("T")
          ? `${value}${/T\d{2}:\d{2}$/.test(value) ? ":00" : ""}Z`
          : `${value}T00:00:00Z`,
      );
    }
  } else {
    return "";
  }
  if (Number.isNaN(date.getTime())) return "";
  const field = (type: Intl.DateTimeFormatPartTypes): number =>
    Number(
      new Intl.DateTimeFormat("en-US", {
        timeZone,
        hourCycle: "h23",
        year: "numeric",
        month: "numeric",
        day: "numeric",
        hour: "numeric",
        minute: "numeric",
        second: "numeric",
      })
        .formatToParts(date)
        .find((part) => part.type === type)?.value,
    );
  const name = (options: Intl.DateTimeFormatOptions): string =>
    new Intl.DateTimeFormat(scope.locale, { timeZone, ...options }).format(
      date,
    );
  const pad = (number: number): string => String(number).padStart(2, "0");
  const hour = field("hour");
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  return pattern.replace(
    /'([^']*)'|yyyy|yy|MMMM|MMM|MM|M|EEEE|E|dd|d|HH|H|hh|h|mm|ss|a/g,
    (token: string, quoted: string | undefined) => {
      switch (token) {
        case "yyyy":
          return String(field("year"));
        case "yy":
          return pad(field("year") % 100);
        case "MMMM":
          return name({ month: "long" });
        case "MMM":
          return name({ month: "short" });
        case "MM":
          return pad(field("month"));
        case "M":
          return String(field("month"));
        case "EEEE":
          return name({ weekday: "long" });
        case "E":
          return name({ weekday: "short" });
        case "dd":
          return pad(field("day"));
        case "d":
          return String(field("day"));
        case "HH":
          return pad(hour);
        case "H":
          return String(hour);
        case "hh":
          return pad(hour12);
        case "h":
          return String(hour12);
        case "mm":
          return pad(field("minute"));
        case "ss":
          return pad(field("second"));
        case "a":
          return hour < 12 ? "AM" : "PM";
        default:
          return quoted ?? token;
      }
    },
  );
}

// ---- URL ----

const HTTP_URL = /^https?:\/\/[^\s/?#]+(?:[/?#]\S*)?$/i;
const IMAGE_URL = /^lophn-image:([0-9a-f]{64})$/;

/** `openUrl`이 열 수 있는 주소(http·https)인가. */
export function isHttpUrl(url: string): boolean {
  return HTTP_URL.test(url);
}

/** 그림 부품의 주소가 가리키는 message 이미지 blob(sha256). 다른 주소는 null이고 그 그림은 대신 보이는 한 줄이다. */
export function imageBlobOf(url: string): string | null {
  return IMAGE_URL.exec(url)?.[1] ?? null;
}

const TERMINAL_IMAGE_PREFIX = "lophn-terminal-image:";

export function terminalImageUrl(path: string): string {
  return TERMINAL_IMAGE_PREFIX + encodeURIComponent(path);
}

/** Resolve to a source request instead of a browser URL. A coding tab serves its own managed images. */
export function imageSourceOf(url: string): string | null {
  const blob = imageBlobOf(url);
  if (blob !== null) return blob;
  if (!url.startsWith(TERMINAL_IMAGE_PREFIX) || url.length > 4096) return null;
  try {
    const path = decodeURIComponent(url.slice(TERMINAL_IMAGE_PREFIX.length));
    if (
      !/^(?:[A-Za-z]:[\\/]|[\\/])/.test(path) ||
      !/\.(png|jpe?g|gif|webp)$/i.test(path)
    ) {
      return null;
    }
    return `file://${path}`;
  } catch {
    return null;
  }
}

export function surfaceImageSources(value: unknown): string[] {
  const sources = new Set<string>();
  const visit = (one: unknown): void => {
    if (typeof one === "string") {
      const source = imageSourceOf(one);
      if (source !== null) sources.add(source);
    } else if (one !== null && typeof one === "object") {
      Object.values(one).forEach(visit);
    }
  };
  visit(value);
  return [...sources];
}

// ---- action, check ----

export type ResolvedAction =
  | {
      kind: "event";
      name: string;
      context: JsonObject;
      userMessage?: string;
    }
  | { kind: "open_url"; url: string };

/** 부품의 action. 단추가 누를 일이 없으면 null이다. `openUrl`은 검사를 지나온 값이라도 http·https가 아니면 null이다. */
export function resolveAction(
  component: A2uiComponent,
  scope: ValueScope,
): ResolvedAction | null {
  const parsed = componentActionSchema.safeParse(component.action);
  if (!parsed.success) return null;
  const action = parsed.data;
  if ("event" in action) {
    const { name, userMessage, context } = action.event;
    const resolved = Object.fromEntries(
      Object.entries(context ?? {}).map(([key, value]) => [
        key,
        resolveValue(value, scope),
      ]),
    );
    const message =
      userMessage === undefined
        ? null
        : asString(resolveValue(userMessage, scope));
    return {
      kind: "event",
      name,
      context: resolved,
      ...(message === null || message === "" ? {} : { userMessage: message }),
    };
  }
  const call = action.functionCall;
  if (call["@call"] !== "openUrl") return null;
  const url = resolveValue(call.args?.url, scope);
  return typeof url === "string" && isHttpUrl(url)
    ? { kind: "open_url", url }
    : null;
}

/** 입력 부품의 `@checks` 가운데 실패한 것의 message. */
export function runChecks(
  component: A2uiComponent,
  scope: ValueScope,
): readonly string[] {
  const rules = checkRuleSchema.array().safeParse(component["@checks"]);
  if (!rules.success) return [];
  return rules.data.flatMap((rule) => {
    const result = resolveValue(rule.condition, scope);
    const valid = isObject(result) ? result.valid !== false : result !== false;
    return valid ? [] : [rule.message ?? "Invalid value"];
  });
}
