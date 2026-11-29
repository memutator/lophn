import { z } from "zod";
import {
  a2uiComponentSchema,
  a2uiMessageSchema,
  surfaceIdSchema,
} from "../a2ui/wire.ts";
import { idSchema } from "../base/ids.ts";
import { defineCommand } from "../base/route.ts";
import { jsonValueSchema } from "../base/json-values.ts";
import { surfaceRevisionSchema } from "./message-content.ts";

// agent가 대화에 화면(surface)을 올리는 입구다. tool `ui.show`·`ui.update`와 CLI `lophn ui show|update`가 같은 route를 쓴다.
// core가 `checkSurface`로 검사하고 판마다 surface 전체를 `ui_surface` part로 저장한다. agent는 `recordMessage`로 이 part를 쓰지 못한다.
// actor `user`는 사람 터미널 탭의 harness GUI 안 CLI다. GUI(harness) session에만 올릴 수 있고 lophn ledger session은 `forbidden`이다.

// `message`가 null이면 GUI 탭(harness) session이라 대화 메시지가 아니라 handle로 갔다.
const surfacePosted = z.strictObject({
  surface_id: surfaceIdSchema,
  revision: surfaceRevisionSchema,
  message: idSchema("msg").nullable(),
});

// 첫 메시지가 `createSurface`이고 뒤는 같은 `surfaceId`의 update다. 그 session에 이미 있는 surface_id는 conflict다.
export const showSurface = defineCommand({
  resource: "ui_surfaces",
  method: "show",
  name: "ShowSurface",
  changes: [],
  input: z.strictObject({
    session: idSchema("ses"),
    messages: z.array(a2uiMessageSchema).min(1),
  }),
  output: surfacePosted.extend({ revision: z.literal(1) }),
  compare: z.strictObject({}),
  actors: ["agent", "user"],
  errors: [
    "invalid_input",
    "not_found",
    "conflict",
    "forbidden",
    "unauthorized",
    "unavailable",
  ],
});

// 마지막 판에 접어 새 판으로 올린다. 없는 surface는 not_found, 판이 엇갈리면 conflict다.
export const updateSurface = defineCommand({
  resource: "ui_surfaces",
  method: "update",
  name: "UpdateSurface",
  changes: [],
  input: z
    .strictObject({
      session: idSchema("ses"),
      surface_id: surfaceIdSchema,
      components: z.array(a2uiComponentSchema).min(1).optional(),
      data: z
        .strictObject({
          path: z.string().optional(),
          // null은 그 key를 지운다.
          value: jsonValueSchema,
        })
        .optional(),
    })
    .refine(
      (input) => input.components !== undefined || input.data !== undefined,
      {
        message: "needs components or data",
      },
    ),
  output: surfacePosted,
  compare: z.strictObject({}),
  actors: ["agent", "user"],
  errors: [
    "invalid_input",
    "not_found",
    "conflict",
    "forbidden",
    "unauthorized",
    "unavailable",
  ],
});

export const UI_SURFACE_ROUTES = [showSurface, updateSurface] as const;
