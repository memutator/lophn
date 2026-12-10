import { canonicalize, err, ok, type Result } from "../../base/mod.ts";
import { validateInput } from "../apps/declaration/schema.ts";
import {
  type Catalog,
  catalogEntry,
  childRefsOf,
  FUNCTION_ARGS,
  FUNCTION_NAMES,
  findCatalog,
  propsOf,
} from "./catalog.ts";
import {
  foldSurface,
  imageBlobOf,
  imageSourceOf,
  isHttpUrl,
  normalizeSurface,
  type SurfaceState,
  surfaceImageSources,
} from "./interpret.ts";
import {
  A2UI_MESSAGE_SCHEMAS,
  type A2uiComponent,
  type A2uiMessage,
  type A2uiMessageKey,
} from "./wire.ts";

// agent가 올린 surface를 사람 화면에 보내기 전에 검사한다. 순수 함수다(core가 호출한다).
// 실패는 `invalid_input`이고 `details.issues`의 path가 들어온 메시지의 칸을 가리켜 agent가 고친다.

export const UI_SURFACE_MAX_BYTES = 65536;
const MAX_ISSUES = 20;

export type SurfaceIssue = { path: string; message: string };

export type CheckOptions = {
  /** 표준 catalog(kit·기본)보다 먼저 찾는 catalog. 앱 catalog이거나 좁힌 kit이다. */
  catalogs: readonly Catalog[];
  /** 이미 있는 surface의 마지막 판. 있으면 update만 받는다. */
  base?: SurfaceState;
  /** 그 hash의 그림이 이 session에서 읽히는가. 없으면 그림이 읽히는지 보지 않는다. */
  images?: (sha256: string) => boolean;
  terminalImages?: ReadonlySet<string>;
};

const UNSUPPORTED = new Set<A2uiMessageKey>([
  "deleteSurface",
  "callRendererFunction",
  "agentFunctionResponse",
]);
// 그림 주소를 받는 부품과 그 속성. 주소는 message 이미지 blob(`lophn-image:<sha256>`)만 받는다.
const MEDIA_URL_PROPS: Readonly<Record<string, readonly string[]>> = {
  Image: ["url"],
  Video: ["url", "posterUrl"],
  AudioPlayer: ["url"],
};

function pathOf(parent: string, key: string | number | symbol): string {
  return typeof key === "number"
    ? `${parent}[${key}]`
    : `${parent}.${String(key)}`;
}

const isPlain = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// 부품 안 함수 호출을 모두 찾아 이름과 인자를 본다.
function checkAppLiterals(
  value: unknown,
  path: string,
  issues: SurfaceIssue[],
): void {
  if (value === null || typeof value !== "object") return;
  if (Array.isArray(value)) {
    value.forEach((item, index) =>
      checkAppLiterals(item, pathOf(path, index), issues),
    );
    return;
  }
  for (const [key, item] of Object.entries(value)) {
    const at = pathOf(path, key);
    if (key === "@path" || key === "@call") {
      issues.push({ path: at, message: "app component props must be literal" });
    } else {
      checkAppLiterals(item, at, issues);
    }
  }
}

function checkCalls(
  value: unknown,
  path: string,
  catalog: Catalog | undefined,
  issues: SurfaceIssue[],
): void {
  if (Array.isArray(value)) {
    value.forEach((one, index) => {
      checkCalls(one, pathOf(path, index), catalog, issues);
    });
    return;
  }
  if (!isPlain(value)) return;
  const name = value["@call"];
  if (typeof name === "string") {
    const known = FUNCTION_NAMES.find((one) => one === name);
    if (name === "@index") {
      // 시스템 함수라 catalog 목록에 없다.
    } else if (
      known === undefined ||
      (catalog !== undefined && !catalog.functions.includes(known))
    ) {
      issues.push({
        path: pathOf(path, "@call"),
        message: `unknown function "${name}"; available: ${(catalog?.functions ?? FUNCTION_NAMES).join(", ")}`,
      });
    } else {
      checkArguments(known, value.args, pathOf(path, "args"), issues);
    }
  }
  for (const [key, inner] of Object.entries(value)) {
    checkCalls(inner, pathOf(path, key), catalog, issues);
  }
}

function checkArguments(
  name: (typeof FUNCTION_NAMES)[number],
  args: unknown,
  path: string,
  issues: SurfaceIssue[],
): void {
  const given = isPlain(args) ? args : {};
  const spec = FUNCTION_ARGS[name];
  for (const key of Object.keys(given)) {
    if (!spec.required.includes(key) && !spec.optional.includes(key)) {
      issues.push({
        path: pathOf(path, key),
        message: `${name} has no argument "${key}"`,
      });
    }
  }
  for (const key of spec.required) {
    if (!(key in given)) {
      issues.push({ path, message: `${name} needs the argument "${key}"` });
    }
  }
  const url = given.url;
  if (name === "openUrl" && typeof url === "string" && !isHttpUrl(url)) {
    issues.push({
      path: pathOf(path, "url"),
      message: "openUrl opens only http and https URLs",
    });
  }
}

function checkComponent(
  component: A2uiComponent,
  path: string,
  state: SurfaceState,
  options: CheckOptions,
  issues: SurfaceIssue[],
): void {
  const catalogId = component["@catalogId"] ?? state.catalogId;
  const catalog = findCatalog(catalogId, options.catalogs);
  if (catalog === undefined) {
    issues.push({
      path: pathOf(
        path,
        component["@catalogId"] === undefined ? "id" : "@catalogId",
      ),
      message: `unknown catalog "${catalogId}"`,
    });
    return;
  }
  const entry = catalogEntry(component, state.catalogId, options.catalogs);
  if (entry === undefined) {
    issues.push({
      path: pathOf(path, "component"),
      message: `component "${component.component}" is not in catalog "${catalog.id}"; available: ${Object.keys(catalog.components).join(", ")}`,
    });
    return;
  }
  if (entry.kind === "app") {
    const props = propsOf(component);
    checkAppLiterals(props, path, issues);
    const checked = validateInput(entry.props, props);
    if (!checked.ok) {
      const message = checked.error.message;
      const at = /^input(.*) ((?:is|has|must) .*)$/s.exec(message);
      issues.push({
        path: path + (at?.[1] ?? ""),
        message: at?.[2] ?? message,
      });
    }
    return;
  }
  const parsed = entry.props.safeParse(propsOf(component));
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      issues.push({
        path: issue.path.reduce<string>((acc, key) => pathOf(acc, key), path),
        message: issue.message,
      });
    }
  }
  checkCalls(component, path, catalog, issues);
  for (const prop of MEDIA_URL_PROPS[component.component] ?? []) {
    const url = component[prop];
    if (typeof url !== "string") continue;
    const blob = imageBlobOf(url);
    const source = imageSourceOf(url);
    if (source !== null && options.terminalImages?.has(source)) continue;
    if (blob === null) {
      issues.push({
        path: pathOf(path, prop),
        message: `only attached image sources are drawn (lophn-image:<sha256>), not "${url}"`,
      });
    } else if (options.images !== undefined && !options.images(blob)) {
      issues.push({
        path: pathOf(path, prop),
        message: `no image ${blob} is readable in this session`,
      });
    }
  }
}

// 끊긴 id, 순환, 한 부품에 부모 둘, root 없음.
function checkTree(
  state: SurfaceState,
  options: CheckOptions,
  where: (id: string) => string,
  issues: SurfaceIssue[],
): void {
  if (!state.components.has("root")) {
    issues.push({
      path: "messages",
      message: 'no component has the id "root"',
    });
    return;
  }
  const parents = new Map<string, string>();
  const visit = (id: string, trail: readonly string[]): void => {
    const component = state.components.get(id);
    if (component === undefined) return;
    for (const ref of childRefsOf(
      component,
      state.catalogId,
      options.catalogs,
    )) {
      const at = pathOf(where(id), ref.at);
      if (!state.components.has(ref.id)) {
        issues.push({
          path: at,
          message: `no component has the id "${ref.id}"`,
        });
        continue;
      }
      if (trail.includes(ref.id)) {
        issues.push({
          path: at,
          message: `components form a cycle: ${[...trail, ref.id].join(" -> ")}`,
        });
        continue;
      }
      if (parents.has(ref.id)) {
        issues.push({
          path: at,
          message: `"${ref.id}" is already the child of "${parents.get(ref.id)}"; a component has one parent`,
        });
        continue;
      }
      parents.set(ref.id, id);
      visit(ref.id, [...trail, ref.id]);
    }
  };
  visit("root", ["root"]);
}

function failure(issues: SurfaceIssue[]): Result<never> {
  const shown =
    issues.length > MAX_ISSUES
      ? [
          ...issues.slice(0, MAX_ISSUES - 1),
          {
            path: "",
            message: `and ${issues.length - (MAX_ISSUES - 1)} more`,
          },
        ]
      : issues;
  const first = shown[0]!;
  return err({
    code: "invalid_input",
    message: `surface rejected (${issues.length} issue${issues.length === 1 ? "" : "s"}): ${first.path}: ${first.message}`,
    details: { issues: shown },
  });
}

export function checkSurface(
  messages: readonly unknown[],
  options: CheckOptions,
): Result<SurfaceState> {
  const issues: SurfaceIssue[] = [];
  if (messages.length === 0) {
    return failure([
      { path: "messages", message: "needs at least one message" },
    ]);
  }
  // 들어온 메시지 안 부품의 위치. 부품 id가 겹치면 뒤 것이 이긴다.
  const origin = new Map<string, string>();
  const parsed: A2uiMessage[] = [];
  const surfaceId = options.base?.surfaceId;
  let surface = surfaceId;
  messages.forEach((raw, index) => {
    const at = `messages[${index}]`;
    const key = isPlain(raw)
      ? (Object.keys(A2UI_MESSAGE_SCHEMAS) as A2uiMessageKey[]).find(
          (one) => one in raw,
        )
      : undefined;
    if (key === undefined) {
      issues.push({
        path: at,
        message:
          "not an A2UI message; expected createSurface or updateComponents or updateDataModel",
      });
      return;
    }
    if (UNSUPPORTED.has(key)) {
      issues.push({
        path: pathOf(at, key),
        message: `${key} is not supported`,
      });
      return;
    }
    const result = A2UI_MESSAGE_SCHEMAS[key].safeParse(raw);
    if (!result.success) {
      for (const issue of result.error.issues) {
        issues.push({
          path: issue.path.reduce<string>((acc, one) => pathOf(acc, one), at),
          message: issue.message,
        });
      }
      return;
    }
    const message = result.data as A2uiMessage;
    parsed.push(message);
    if ("createSurface" in message) {
      if (index > 0 || options.base !== undefined) {
        issues.push({
          path: pathOf(at, "createSurface"),
          message:
            options.base !== undefined
              ? "the surface already exists; send updateComponents or updateDataModel"
              : "createSurface must be the first message only",
        });
      }
      surface ??= message.createSurface.surfaceId;
      (message.createSurface.components ?? []).forEach((component, at2) => {
        origin.set(component.id, `${at}.createSurface.components[${at2}]`);
      });
    } else if ("updateComponents" in message) {
      message.updateComponents.components.forEach((component, at2) => {
        origin.set(component.id, `${at}.updateComponents.components[${at2}]`);
      });
    }
    const id = Object.values(message).find(isPlain)?.surfaceId;
    if (
      index === 0 &&
      options.base === undefined &&
      !("createSurface" in message)
    ) {
      issues.push({
        path: at,
        message: "the first message must be createSurface",
      });
    }
    if (surface !== undefined && id !== surface) {
      issues.push({
        path: pathOf(at, "surfaceId"),
        message: `surfaceId must be "${surface}" in every message`,
      });
    }
  });
  if (issues.length > 0) return failure(issues);

  const folded = foldSurface(parsed, options.base);
  if (!folded.ok)
    return failure([{ path: "messages", message: folded.error.message }]);
  const state = folded.value;

  const where = (id: string): string => origin.get(id) ?? `components["${id}"]`;
  for (const [id, component] of state.components) {
    const path = origin.get(id);
    if (path !== undefined)
      checkComponent(component, path, state, options, issues);
  }
  checkTree(state, options, where, issues);
  const normalized = normalizeSurface(state);
  if (
    options.terminalImages === undefined &&
    surfaceImageSources(normalized).some((source) =>
      source.startsWith("file://"),
    )
  ) {
    issues.push({
      path: "messages",
      message: "coding tab images are only available in their coding tab",
    });
  }
  const bytes = new TextEncoder().encode(canonicalize(normalized)).length;
  if (bytes > UI_SURFACE_MAX_BYTES) {
    issues.push({
      path: "messages",
      message: `the surface is ${bytes} bytes as canonical JSON; the limit is ${UI_SURFACE_MAX_BYTES}`,
    });
  }
  return issues.length > 0 ? failure(issues) : ok(state);
}
