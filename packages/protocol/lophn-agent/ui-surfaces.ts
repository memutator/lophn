import { z } from "zod";
import {
  a2uiComponentSchema,
  a2uiMessageSchema,
  surfaceIdSchema,
} from "../a2ui/wire.ts";
import { idSchema } from "../base/ids.ts";
import { jsonValueSchema } from "../base/json-values.ts";
import { defineCommand } from "../base/route.ts";
import { sha256Schema } from "../base/values.ts";
import { terminalRefSchema } from "../coding-agent/terminals.ts";
import { surfaceRevisionSchema } from "./message-content.ts";

// agent가 대화에 화면(surface)을 올리는 입구다. tool `ui.show`·`ui.update`와 CLI `lophn ui show|update`가 같은 route를 쓴다.
// core가 `checkSurface`로 검사하고 판마다 surface 전체를 `ui_surface` part로 저장한다. agent는 `recordMessage`로 이 part를 쓰지 못한다.
// actor `user`는 사람 터미널 탭의 harness GUI 안 CLI다. 탭(`terminal`)의 GUI 화면에만 올릴 수 있고 lophn ledger session은 `forbidden`이다.
// 대화는 `session`(기록)이나 `terminal`(탭의 GUI 화면)으로 부른다. 둘 중 하나만 준다.
export const SURFACE_MAX_IMAGES = 12;
const images = z.array(sha256Schema).max(SURFACE_MAX_IMAGES).optional();

const addressOf = {
  session: idSchema("ses").optional(),
  terminal: terminalRefSchema.optional(),
};
const oneAddress = (input: { session?: string; terminal?: string }) =>
  (input.session === undefined) !== (input.terminal === undefined);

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
  input: z
    .strictObject({
      ...addressOf,
      images,
      messages: z.array(a2uiMessageSchema).min(1),
    })
    .refine(oneAddress, { message: "needs session or terminal" }),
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
      ...addressOf,
      images,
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
    .refine(oneAddress, { message: "needs session or terminal" })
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
