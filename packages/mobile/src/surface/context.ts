import { type ReactNode, useState } from "react";
import type { JsonObject, JsonValue } from "../../../protocol/base/json-values.ts";
import {
  absolutePointer,
  type DynamicValue,
  resolveValue,
  type SurfaceNode,
  type ValueScope,
} from "../../../protocol/a2ui/mod.ts";

// What a surface component needs from the surface around it. The surface owns the data model (a React state), so an
// input writes through `setData` and every node reads the same copy.
export type DrawContext = {
  surface: { id: string; revision: number };
  data: JsonValue;
  setData: (pointer: string, value: JsonValue) => void;
  locale: string;
  timeZone: string;
  now: () => number;
  locked: boolean;
  imageUrl: (sha256: string) => string | null;
  onAction: (action: {
    surface: string;
    revision: number;
    component: string;
    action: string;
    context: JsonObject;
    label: string;
  }) => void;
  onOpenUrl: (url: string) => void;
  draw: (node: SurfaceNode) => ReactNode;
};

export function scopeOf(node: SurfaceNode, ctx: DrawContext): ValueScope {
  return {
    data: ctx.data,
    item: node.item,
    locale: ctx.locale,
    timeZone: ctx.timeZone,
  };
}

export function valueOf(
  value: DynamicValue | undefined,
  node: SurfaceNode,
  ctx: DrawContext,
): JsonValue {
  return resolveValue(value, scopeOf(node, ctx));
}

export function textOf(
  value: DynamicValue | undefined,
  node: SurfaceNode,
  ctx: DrawContext,
): string {
  const resolved = valueOf(value, node, ctx);
  return resolved === null
    ? ""
    : typeof resolved === "object"
      ? JSON.stringify(resolved)
      : String(resolved);
}

export function numberOf(
  value: DynamicValue | undefined,
  node: SurfaceNode,
  ctx: DrawContext,
): number | null {
  const resolved = valueOf(value, node, ctx);
  if (typeof resolved === "number") return resolved;
  if (typeof resolved === "string" && resolved.trim() !== "") {
    const number = Number(resolved);
    return Number.isFinite(number) ? number : null;
  }
  return null;
}

function bindingPath(value: DynamicValue | undefined): string | null {
  return typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    "@path" in value
    ? String(value["@path"])
    : null;
}

/**
 * The value of an input and how it changes. A `@path` value is the data model's, so a change writes there and any
 * other component bound to it follows. A value with no path has nowhere to be written (no action can carry it), so it
 * changes on this screen only.
 */
export function useBinding(
  value: DynamicValue | undefined,
  node: SurfaceNode,
  ctx: DrawContext,
): [JsonValue, (next: JsonValue) => void] {
  const [local, setLocal] = useState<JsonValue | undefined>(undefined);
  const path = bindingPath(value);
  const resolved = valueOf(value, node, ctx);
  if (path !== null) {
    const pointer = absolutePointer(path, node.item);
    return [resolved, (next) => ctx.setData(pointer, next)];
  }
  return [local ?? resolved, setLocal];
}
