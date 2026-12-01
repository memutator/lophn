import { z } from "zod";
import { jsonObjectSchema, jsonValueSchema } from "../base/json-values.ts";

// A2UI v1.0 wire schema(https://a2ui.org/specification/v1_0/)를 zod 4로 옮긴 것이다. 정본 schema JSON을 따르고
// lophn이 더한 것은 surfaceId 모양 하나다. 부품 속성은 catalog(`catalog.ts`)가 검사하고 여기서는 객체로만 본다.

export const A2UI_VERSION = "1.0";
export const BASIC_CATALOG_ID =
  "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json";

export const surfaceIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, {
  message: "surfaceId must be 1-64 characters of A-Z a-z 0-9 _ -",
});

// ---- 값 ----

export type DataBinding = { "@path": string };
export type FunctionCall = {
  "@call": string;
  catalogId?: string;
  args?: { [name: string]: DynamicValue };
};
export type DynamicValue =
  | string
  | number
  | boolean
  | DynamicValue[]
  | { [key: string]: DynamicValue }
  | DataBinding
  | FunctionCall;
export type DynamicString = string | DataBinding | FunctionCall;
export type DynamicNumber = number | DataBinding | FunctionCall;
export type DynamicBoolean = boolean | DataBinding | FunctionCall;
export type DynamicStringList = string[] | DataBinding | FunctionCall;

type DynamicKind = "any" | "string" | "number" | "boolean" | "stringList";

// `@`로 시작하는 글자 key는 `@path`·`@call` 같은 예약 key다. 글자 그대로 쓰려면 `@@`로 시작한다.
const UNRESERVED_KEY = /^(?:[^@]|@@|$)/;
const CALL_KEYS = new Set(["@call", "args", "catalogId"]);

function isPlain(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function callProblem(value: Record<string, unknown>): string | null {
  const extra = Object.keys(value).find((key) => !CALL_KEYS.has(key));
  if (extra !== undefined) return `unknown key "${extra}" in a function call`;
  const name = value["@call"];
  if (typeof name !== "string" || name === "") {
    return `"@call" must be a function name`;
  }
  if (value.catalogId !== undefined && typeof value.catalogId !== "string") {
    return `"catalogId" must be a string`;
  }
  const args = value.args;
  if (args === undefined) return null;
  if (!isPlain(args)) return `"args" must be an object`;
  for (const [key, arg] of Object.entries(args)) {
    const problem = dynamicProblem(arg, "any");
    if (problem !== null) return `args.${key}: ${problem}`;
  }
  return null;
}

const EXPECTED: Record<DynamicKind, string> = {
  any: `a string, number, boolean, array, object, {"@path": "..."} or {"@call": "..."}`,
  string: `a string, {"@path": "..."} or {"@call": "..."}`,
  number: `a number, {"@path": "..."} or {"@call": "..."}`,
  boolean: `a boolean, {"@path": "..."} or {"@call": "..."}`,
  stringList: `an array of strings, {"@path": "..."} or {"@call": "..."}`,
};

function dynamicProblem(value: unknown, kind: DynamicKind): string | null {
  if (isPlain(value)) {
    if ("@path" in value) {
      return Object.keys(value).length === 1 &&
        typeof value["@path"] === "string"
        ? null
        : `a binding is exactly {"@path": "<JSON Pointer>"}`;
    }
    if ("@call" in value) return callProblem(value);
    if (kind !== "any") return `expected ${EXPECTED[kind]}`;
    for (const [key, inner] of Object.entries(value)) {
      if (!UNRESERVED_KEY.test(key)) {
        return `key "${key}" is reserved; start a literal key with "@@"`;
      }
      const problem = dynamicProblem(inner, "any");
      if (problem !== null) return problem;
    }
    return null;
  }
  if (kind === "stringList") {
    return Array.isArray(value) && value.every((one) => typeof one === "string")
      ? null
      : `expected ${EXPECTED[kind]}`;
  }
  if (kind === "any") {
    if (Array.isArray(value)) {
      for (const inner of value) {
        const problem = dynamicProblem(inner, "any");
        if (problem !== null) return problem;
      }
      return null;
    }
    return typeof value === "string" ||
      typeof value === "boolean" ||
      (typeof value === "number" && Number.isFinite(value))
      ? null
      : `expected ${EXPECTED.any}`;
  }
  return typeof value === kind && (kind !== "number" || Number.isFinite(value))
    ? null
    : `expected ${EXPECTED[kind]}`;
}

function dynamic<T>(kind: DynamicKind) {
  return z.custom<T>((value) => dynamicProblem(value, kind) === null, {
    error: (issue) => dynamicProblem(issue.input, kind) ?? "invalid value",
  });
}

export const dataBindingSchema = z.strictObject({ "@path": z.string() });
export const functionCallSchema = z.custom<FunctionCall>(
  (value) => isPlain(value) && callProblem(value) === null,
  {
    error: (issue) =>
      isPlain(issue.input)
        ? (callProblem(issue.input) ?? "invalid function call")
        : `expected {"@call": "<function>", "args": {...}}`,
  },
);
export const dynamicValueSchema = dynamic<DynamicValue>("any");
export const dynamicStringSchema = dynamic<DynamicString>("string");
export const dynamicNumberSchema = dynamic<DynamicNumber>("number");
export const dynamicBooleanSchema = dynamic<DynamicBoolean>("boolean");
export const dynamicStringListSchema = dynamic<DynamicStringList>("stringList");

const functionCallRef = { $ref: "#/$defs/A2uiFunctionCall" };
const dynamicValueRef = { $ref: "#/$defs/A2uiDynamicValue" };
const dataBindingRef = { $ref: "#/$defs/A2uiBinding" };

// tool.before가 process 경계를 넘어 입력의 JSON 구조를 검사한다. 원본 Zod schema가 canonical JSON과 예약 key를 검사한다.
export function a2uiInputJsonSchema(input: z.ZodType) {
  const dynamicShape = (literal: z.core.JSONSchema.BaseSchema) => ({
    anyOf: [literal, dataBindingRef, functionCallRef],
  });
  const projections = new Map<z.core.$ZodType, z.core.JSONSchema.BaseSchema>([
    [jsonObjectSchema, { type: "object" }],
    [jsonValueSchema, {}],
    [functionCallSchema, functionCallRef],
    [dynamicValueSchema, dynamicValueRef],
    [dynamicStringSchema, dynamicShape({ type: "string" })],
    [dynamicNumberSchema, dynamicShape({ type: "number" })],
    [dynamicBooleanSchema, dynamicShape({ type: "boolean" })],
    [
      dynamicStringListSchema,
      dynamicShape({ type: "array", items: { type: "string" } }),
    ],
  ]);
  const schema = z.toJSONSchema(input, {
    io: "input",
    reused: "ref",
    unrepresentable: ({ zodSchema }) => projections.get(zodSchema) ?? "throw",
  });
  const binding = z.toJSONSchema(dataBindingSchema);
  delete binding.$schema;
  return {
    ...schema,
    $defs: {
      ...schema.$defs,
      A2uiBinding: binding,
      A2uiFunctionCall: {
        type: "object",
        properties: {
          "@call": { type: "string", minLength: 1 },
          catalogId: { type: "string" },
          args: { type: "object", additionalProperties: dynamicValueRef },
        },
        required: ["@call"],
        additionalProperties: false,
      },
      A2uiDynamicValue: {
        anyOf: [
          { type: "string" },
          { type: "number" },
          { type: "boolean" },
          { type: "array", items: dynamicValueRef },
          {
            type: "object",
            propertyNames: { pattern: UNRESERVED_KEY.source },
            additionalProperties: dynamicValueRef,
          },
          dataBindingRef,
          functionCallRef,
        ],
      },
    },
  };
}

// ---- 자식 ----

export const childSchema = z.string().min(1);
export const childListSchema = z.union([
  z.array(childSchema),
  z.strictObject({ path: z.string(), componentId: childSchema }),
]);
export type ChildList = z.infer<typeof childListSchema>;

// ---- action, check ----

export const componentActionSchema = z.union([
  z.strictObject({
    event: z.strictObject({
      name: z.string().min(1),
      userMessage: dynamicStringSchema.optional(),
      context: z.record(z.string(), dynamicValueSchema).optional(),
    }),
  }),
  z.strictObject({ functionCall: functionCallSchema }),
]);
export type ComponentAction = z.infer<typeof componentActionSchema>;

export const checkRuleSchema = z.strictObject({
  condition: z.union([dataBindingSchema, functionCallSchema]),
  message: z.string().optional(),
});
export type CheckRule = z.infer<typeof checkRuleSchema>;

// ---- component ----

const accessibilitySchema = z.strictObject({
  label: dynamicStringSchema.optional(),
  description: dynamicStringSchema.optional(),
  live: z.enum(["off", "polite", "assertive"]).optional(),
  hidden: dynamicBooleanSchema.optional(),
});

// 공통 칸 말고 `@`로 시작하는 key는 없다. 속성은 부품마다 다르다.
const COMPONENT_AT_KEYS = new Set([
  "@catalogId",
  "@accessibility",
  "@metadata",
  "@checks",
]);

export const a2uiComponentSchema = z
  .looseObject({
    id: z.string().min(1),
    component: z.string().min(1),
    "@catalogId": z.string().min(1).optional(),
    "@accessibility": accessibilitySchema.optional(),
    "@metadata": z
      .strictObject({
        extensions: z.record(z.string(), z.unknown()).optional(),
      })
      .optional(),
    "@checks": z.array(checkRuleSchema).optional(),
    weight: z.number().optional(),
  })
  .superRefine((component, context) => {
    if (component.component === "Surface") {
      context.addIssue({
        code: "custom",
        path: ["component"],
        message: `"Surface" is reserved`,
      });
    }
    for (const key of Object.keys(component)) {
      if (!UNRESERVED_KEY.test(key) && !COMPONENT_AT_KEYS.has(key)) {
        context.addIssue({
          code: "custom",
          path: [key],
          message: `unknown key "${key}"`,
        });
      }
    }
  });
export type A2uiComponent = z.infer<typeof a2uiComponentSchema>;

// ---- agent → renderer ----

const metadataSchema = z.strictObject({
  extensions: z.record(z.string(), z.unknown()).optional(),
});
const componentsSchema = z.array(a2uiComponentSchema).min(1);
const version = z.literal(A2UI_VERSION);

export const createSurfaceMessageSchema = z.strictObject({
  version,
  createSurface: z.strictObject({
    surfaceId: surfaceIdSchema,
    catalogId: z.string().min(1).optional(),
    sendDataModel: z.boolean().optional(),
    components: componentsSchema.optional(),
    dataModel: jsonObjectSchema.optional(),
    metadata: metadataSchema.optional(),
  }),
});
export const updateComponentsMessageSchema = z.strictObject({
  version,
  updateComponents: z.strictObject({
    surfaceId: surfaceIdSchema,
    components: componentsSchema,
  }),
});
export const updateDataModelMessageSchema = z.strictObject({
  version,
  updateDataModel: z.strictObject({
    surfaceId: surfaceIdSchema,
    path: z.string().optional(),
    // null은 그 key를 지운다.
    value: jsonValueSchema,
  }),
});
// 아래 셋은 schema만 알고 lophn은 받지 않는다(`checkSurface`가 거절한다).
export const deleteSurfaceMessageSchema = z.strictObject({
  version,
  deleteSurface: z.strictObject({ surfaceId: surfaceIdSchema }),
});
export const callRendererFunctionMessageSchema = z.strictObject({
  version,
  callRendererFunction: z.strictObject({
    surfaceId: surfaceIdSchema.optional(),
    functionCallId: z.string().min(1),
    callFunction: functionCallSchema,
  }),
});
export const agentFunctionResponseMessageSchema = z.strictObject({
  version,
  agentFunctionResponse: z.strictObject({
    functionCallId: z.string().min(1),
    value: jsonValueSchema.optional(),
    error: z.strictObject({ code: z.string(), message: z.string() }).optional(),
  }),
});

export const A2UI_MESSAGE_SCHEMAS = {
  createSurface: createSurfaceMessageSchema,
  updateComponents: updateComponentsMessageSchema,
  updateDataModel: updateDataModelMessageSchema,
  deleteSurface: deleteSurfaceMessageSchema,
  callRendererFunction: callRendererFunctionMessageSchema,
  agentFunctionResponse: agentFunctionResponseMessageSchema,
} as const;
export type A2uiMessageKey = keyof typeof A2UI_MESSAGE_SCHEMAS;

export const a2uiMessageSchema = z.union([
  createSurfaceMessageSchema,
  updateComponentsMessageSchema,
  updateDataModelMessageSchema,
  deleteSurfaceMessageSchema,
  callRendererFunctionMessageSchema,
  agentFunctionResponseMessageSchema,
]);
export type A2uiMessage = z.infer<typeof a2uiMessageSchema>;
export type CreateSurfaceMessage = z.infer<typeof createSurfaceMessageSchema>;
export type UpdateComponentsMessage = z.infer<
  typeof updateComponentsMessageSchema
>;
export type UpdateDataModelMessage = z.infer<
  typeof updateDataModelMessageSchema
>;

// ---- renderer → agent ----

// harness adapter가 A2UI skill을 쓰는 CLI에 답으로 보낸다. lophn agent에는 `ui_action` part로 간다.
export const a2uiActionSchema = z.strictObject({
  name: z.string().min(1),
  userMessage: z.string().optional(),
  surfaceId: surfaceIdSchema,
  sourceComponentId: z.string().min(1),
  timestamp: z.string(),
  context: jsonObjectSchema,
  metadata: metadataSchema.optional(),
});
export type A2uiAction = z.infer<typeof a2uiActionSchema>;
export const a2uiActionMessageSchema = z.strictObject({
  version,
  action: a2uiActionSchema,
});
export type A2uiActionMessage = z.infer<typeof a2uiActionMessageSchema>;
