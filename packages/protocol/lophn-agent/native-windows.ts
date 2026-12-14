import { z } from "zod";
import { idSchema } from "../base/ids.ts";
import { defineMemory } from "../base/route.ts";

// 로컬 Windows x64 네이티브 창 단일 turn 공유·관찰·버튼 실행 계약이다.
// 목록·공유·해제·상태는 로컬 desktop 사람만, 관찰·버튼 실행은 해당 turn의 agent 자격만 부른다.

export const nativeWindowSummarySchema = z.strictObject({
  window_id: z.string().min(1),
  app_name: z.string().min(1),
  process_name: z.string().min(1),
  title: z.string().min(1),
});
export type NativeWindowSummary = z.infer<typeof nativeWindowSummarySchema>;

export const nativeWindowShareStateSchema = z.strictObject({
  share_id: z.string().min(1),
  session: idSchema("ses"),
  message: idSchema("msg"),
  turn: idSchema("trn").nullable(),
  state: z.enum(["pending_turn", "active"]),
  app_name: z.string().min(1),
  process_name: z.string().min(1),
  title: z.string().min(1),
  invoked: z.boolean(),
});
export type NativeWindowShareState = z.infer<
  typeof nativeWindowShareStateSchema
>;

export const nativeWindowButtonSchema = z.strictObject({
  ref: z.string().min(1),
  name: z.string(),
});
export type NativeWindowButton = z.infer<typeof nativeWindowButtonSchema>;

export const nativeWindowObservationSchema = z.strictObject({
  share_id: z.string().min(1),
  observation_id: z.string().min(1),
  app_name: z.string().min(1),
  window_title: z.string(),
  buttons: z.array(nativeWindowButtonSchema),
  non_invokable_button_count: z.number().int().nonnegative(),
  image: z.strictObject({
    media_type: z.literal("image/png"),
    data_base64: z.string().min(1),
  }),
});
export type NativeWindowObservation = z.infer<
  typeof nativeWindowObservationSchema
>;

export const nativeWindowList = defineMemory({
  resource: "native_windows",
  method: "list",
  name: "ListNativeWindows",
  changes: [],
  input: z.strictObject({}),
  output: z.strictObject({
    available: z.boolean(),
    reason: z.string().optional(),
    windows: z.array(nativeWindowSummarySchema),
  }),
  actors: ["user"],
  errors: ["invalid_input", "unauthorized", "forbidden", "unavailable"],
});

export const nativeWindowShare = defineMemory({
  resource: "native_windows",
  method: "share",
  name: "ShareNativeWindow",
  changes: [],
  input: z.strictObject({
    session: idSchema("ses"),
    message: idSchema("msg"),
    window_id: z.string().min(1),
  }),
  output: z.strictObject({
    share: nativeWindowShareStateSchema,
  }),
  actors: ["user"],
  errors: [
    "invalid_input",
    "unauthorized",
    "forbidden",
    "not_found",
    "conflict",
    "unavailable",
  ],
});

export const nativeWindowUnshare = defineMemory({
  resource: "native_windows",
  method: "unshare",
  name: "UnshareNativeWindow",
  changes: [],
  input: z.strictObject({
    session: idSchema("ses"),
  }),
  output: z.strictObject({
    revoked: z.boolean(),
  }),
  actors: ["user"],
  errors: ["invalid_input", "unauthorized", "forbidden"],
});

export const nativeWindowStatus = defineMemory({
  resource: "native_windows",
  method: "status",
  name: "StatusNativeWindow",
  changes: [],
  input: z.strictObject({
    session: idSchema("ses"),
    turn: idSchema("trn").optional(),
  }),
  output: z.strictObject({
    share: nativeWindowShareStateSchema.nullable(),
  }),
  actors: ["user", "agent"],
  errors: ["invalid_input", "unauthorized", "forbidden"],
});

export const nativeWindowObserve = defineMemory({
  resource: "native_windows",
  method: "observe",
  name: "ObserveNativeWindow",
  changes: [],
  input: z.strictObject({
    session: idSchema("ses"),
    turn: idSchema("trn"),
  }),
  output: nativeWindowObservationSchema,
  actors: ["agent"],
  errors: [
    "invalid_input",
    "unauthorized",
    "forbidden",
    "not_found",
    "conflict",
    "unavailable",
  ],
});

export const nativeWindowInvoke = defineMemory({
  resource: "native_windows",
  method: "invoke",
  name: "InvokeNativeWindowButton",
  changes: [],
  input: z.strictObject({
    session: idSchema("ses"),
    turn: idSchema("trn"),
    tool_call: idSchema("tcl"),
    ref: z.string().min(1),
  }),
  output: z.strictObject({
    share_id: z.string().min(1),
    status: z.literal("uncertain"),
    invocation: z.strictObject({
      dispatched: z.boolean(),
      accepted: z.boolean(),
    }),
    reobservation: z.strictObject({
      available: z.boolean(),
      screenshot_changed: z.boolean(),
      title_changed: z.boolean(),
      buttons_changed: z.boolean(),
    }),
    verified: z.literal(false),
    summary: z.string().min(1),
    observation: nativeWindowObservationSchema.optional(),
  }),
  actors: ["agent"],
  errors: [
    "invalid_input",
    "unauthorized",
    "forbidden",
    "not_found",
    "conflict",
    "unavailable",
  ],
});

export const NATIVE_WINDOW_ROUTES = [
  nativeWindowList,
  nativeWindowShare,
  nativeWindowUnshare,
  nativeWindowStatus,
  nativeWindowObserve,
  nativeWindowInvoke,
] as const;
