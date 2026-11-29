// `lophn` event 목록의 `from: "route"` 검사. 실행: node tools/check-events.ts
// route가 낸다고 적힌 event를 `emits`에 적은 route가 protocol에 하나도 없으면 그 event는 영영 나가지 않는다.
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";

import type { Route } from "../packages/protocol/base/route.ts";
import { LOPHN_EVENTS } from "../packages/protocol/events/lophn.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const PROTOCOL = join(ROOT, "packages", "protocol");

function isRoute(value: unknown): value is Route {
  const route = value as Partial<Route> | null;
  return (
    typeof route?.kind === "string" &&
    typeof route.resource === "string" &&
    typeof route.method === "string"
  );
}

// route는 export한 값이거나 export한 목록·객체(`PROJECT_API_ROUTES`, `projectApi`) 안에 있다.
function collect(value: unknown, found: Set<Route>, depth: number) {
  if (isRoute(value)) {
    found.add(value);
    return;
  }
  if (depth === 0 || value === null || typeof value !== "object") return;
  const proto = Object.getPrototypeOf(value);
  if (!Array.isArray(value) && proto !== Object.prototype && proto !== null) {
    return;
  }
  for (const child of Object.values(value)) collect(child, found, depth - 1);
}

const files = (await readdir(PROTOCOL, { recursive: true }))
  .filter((file) => file.endsWith(".ts") && !file.endsWith("_test.ts"))
  .sort();
const routes = new Set<Route>();
for (const file of files) {
  const module = await import(pathToFileURL(join(PROTOCOL, file)).href);
  collect(module, routes, 3);
}

const emitted = new Set<string>();
for (const route of routes) {
  for (const emit of route.emits ?? []) emitted.add(emit.event);
}
const expected = Object.entries(LOPHN_EVENTS).filter(
  ([, spec]) => spec.from === "route",
);
const missing = expected.filter(([name]) => !emitted.has(name));
for (const [name] of missing) {
  console.error(`${name}: from route but no route emits it`);
}
if (missing.length > 0) process.exit(1);
console.log(`events: ${expected.length} route events ok`);
