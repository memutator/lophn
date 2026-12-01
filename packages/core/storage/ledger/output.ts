import type { z } from "zod";
import { err, internalError, ok, type Result } from "../../../base/mod.ts";

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

function jsonString(text: string): string {
  if (!text.isWellFormed())
    throw new TypeError("output requires well-formed strings");
  return text;
}

// getter는 한 번만 읽는다. schema가 원본을 바꾸거나 raw 비JSON을 숨기면 안 된다.
function copyJson(raw: unknown, ancestors = new Set<object>()): Json {
  if (raw === null) return null;
  if (typeof raw === "string") return jsonString(raw);
  if (typeof raw === "boolean") return raw;
  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || Object.is(raw, -0)) {
      throw new TypeError("output requires JSON numbers without negative zero");
    }
    return raw;
  }
  if (typeof raw !== "object") {
    throw new TypeError(`output requires JSON values (got ${typeof raw})`);
  }
  if (ancestors.has(raw)) {
    throw new TypeError("output requires acyclic JSON values");
  }
  if (Object.getOwnPropertySymbols(raw).length > 0) {
    throw new TypeError("output rejects symbol keys");
  }
  ancestors.add(raw);
  try {
    if (Array.isArray(raw)) {
      if (
        Object.keys(raw).some((key) => {
          const index = Number(key);
          return (
            !Number.isSafeInteger(index) ||
            index < 0 ||
            index >= raw.length ||
            String(index) !== key
          );
        })
      ) {
        throw new TypeError("output rejects extra array properties");
      }
      return Array.from({ length: raw.length }, (_, index) =>
        copyJson(raw[index], ancestors),
      );
    }
    const prototype = Object.getPrototypeOf(raw);
    if (prototype !== Object.prototype && prototype !== null) {
      throw new TypeError("output requires plain objects");
    }
    const entries = Object.keys(raw).map((key): [string, Json] => [
      jsonString(key),
      copyJson((raw as Record<string, unknown>)[key], ancestors),
    ]);
    entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return Object.fromEntries(entries);
  } finally {
    ancestors.delete(raw);
  }
}

// 최종 JSON이 schema를 다시 지나 같은 값이어야 저장·송신할 수 있다.
// overrides도 raw 검사 뒤에만 적용한다. reader의 as_of_seq가 잘못된 raw field를 지우지 못한다.
export function validateOutput<S extends z.ZodType>(
  schema: S,
  raw: unknown,
  overrides?: Readonly<Record<string, unknown>>,
): Result<z.output<S>> {
  try {
    const copied = copyJson(raw);
    if (overrides !== undefined) {
      if (
        copied === null ||
        typeof copied !== "object" ||
        Array.isArray(copied)
      ) {
        return err(internalError());
      }
      Object.assign(copied, copyJson(overrides));
    }
    const parsed = schema.safeParse(copied);
    if (!parsed.success) return err(internalError());
    const wire = copyJson(parsed.data);
    const text = JSON.stringify(wire);
    const again = schema.safeParse(JSON.parse(text));
    if (!again.success || JSON.stringify(copyJson(again.data)) !== text) {
      return err(internalError());
    }
    // schema callback이 재검증 입력을 바꿔도 그 object를 밖으로 내보내지 않는다.
    return ok(wire as z.output<S>);
  } catch {
    return err(internalError());
  }
}
