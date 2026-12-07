import type { z } from "zod";

type Def = {
  type: string;
  shape?: Record<string, z.ZodType>;
  element?: z.ZodType;
  innerType?: z.ZodType;
  out?: z.ZodType;
  options?: readonly z.ZodType[];
  valueType?: z.ZodType;
  items?: readonly z.ZodType[];
  rest?: z.ZodType | null;
  left?: z.ZodType;
  right?: z.ZodType;
};

const defOf = (schema: z.ZodType): Def =>
  (schema as unknown as { _zod: { def: Def } })._zod.def;

/**
 * 응답의 row 수다. route의 output schema가 선언한 배열의 항목 하나가 row 하나다.
 * 자유 JSON 칸(`z.json()`은 lazy, `z.unknown()`, `z.custom()`)은 lophn이 열어 보지 않는 값 하나라 안을 세지 않는다.
 * flow report의 `data`처럼 사용자가 넣은 배열이 lophn 목록 한도를 먹어 읽기 전체를 막으면 안 되고, 그 크기는 byte 한도가 막는다.
 */
export function responseRows(schema: z.ZodType, value: unknown): number {
  const def = defOf(schema);
  switch (def.type) {
    case "object": {
      if (!isRecord(value)) return 0;
      let rows = 0;
      for (const [key, field] of Object.entries(def.shape ?? {})) {
        if (key in value) rows += responseRows(field, value[key]);
      }
      return rows;
    }
    case "array":
      if (!Array.isArray(value)) return 0;
      return value.reduce<number>(
        (sum, item) => sum + responseRows(def.element!, item),
        value.length,
      );
    case "record":
      if (!isRecord(value)) return 0;
      return Object.values(value).reduce<number>(
        (sum, item) => sum + responseRows(def.valueType!, item),
        0,
      );
    case "tuple": {
      if (!Array.isArray(value)) return 0;
      const items = def.items ?? [];
      return value.reduce<number>((sum, item, index) => {
        const field = items[index] ?? def.rest;
        return field ? sum + responseRows(field, item) : sum;
      }, 0);
    }
    case "union": {
      const option = def.options?.find(
        (candidate) => candidate.safeParse(value).success,
      );
      return option === undefined ? 0 : responseRows(option, value);
    }
    case "intersection":
      return Math.max(
        responseRows(def.left!, value),
        responseRows(def.right!, value),
      );
    case "optional":
    case "nullable":
    case "default":
    case "prefault":
    case "nonoptional":
    case "readonly":
    case "catch":
      return value === undefined || value === null
        ? 0
        : responseRows(def.innerType!, value);
    case "pipe":
      return responseRows(def.out!, value);
    default:
      return 0;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
