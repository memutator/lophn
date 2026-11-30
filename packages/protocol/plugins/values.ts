import { z } from "zod";
import {
  processNonceSchema,
  runtimeModeSchema,
} from "../apps/channel-values.ts";
import { VALUE_PLACES } from "../apps/declaration/types.ts";
import { jsonObjectSchema } from "../base/json-values.ts";
import { atSchema } from "../base/values.ts";
import { contributionIdSchema, pluginIdSchema } from "./ids.ts";

// 값만 내는 자리. plugin(기계가 가진 plugin의 backend)과 앱이 값을 내면 창이 자리의 부품으로 그린다.
// 값은 core 메모리에만 둔다. 저장하지 않는다(tray 값과 같다).

export { VALUE_PLACES };
export const valuePlaceSchema = z.enum(VALUE_PLACES);
export type ValuePlace = z.infer<typeof valuePlaceSchema>;

// 자리 → slot 이름. 세션 줄 배지만 shell이고 나머지 넷은 대화 화면이다.
export function valuePlaceSlot(
  place: ValuePlace,
):
  | "shell.session_badge"
  | `conversation.${Exclude<ValuePlace, "session_badge">}` {
  return place === "session_badge"
    ? "shell.session_badge"
    : `conversation.${place}`;
}

// 자리마다 허락하는 부품이다: A2UI 기본 부품 이름과 kit catalog의 상태 표시(`StatusMark`).
export const VALUE_PLACE_PARTS = {
  session_badge: ["Text", "Icon", "StatusMark"],
  header_button: ["Button", "Icon", "Text"],
  composer_pill: ["Row", "Text", "Icon", "Button", "StatusMark"],
  status_item: ["Row", "Text", "Icon", "StatusMark"],
  dock_card: [
    "Card",
    "Row",
    "Column",
    "List",
    "Divider",
    "Text",
    "Icon",
    "Button",
    "StatusMark",
  ],
} as const satisfies Record<ValuePlace, readonly string[]>;

export const PLUGIN_VALUE_MAX_BYTES = 16 * 1024;
export const PLUGIN_VALUES_PER_OWNER = 500;

// 값이 붙는 대상. session 줄 배지와 대화 화면의 자리는 session 하나를, 대상이 없는 값은 null이다.
export const valueTargetSchema = z
  .strictObject({ session: z.string() })
  .nullable();
export type ValueTarget = z.infer<typeof valueTargetSchema>;

export const pluginSetValueInputSchema = z.strictObject({
  contribution: contributionIdSchema,
  target: valueTargetSchema,
  surface: z.unknown(),
});
export type PluginSetValueInput = z.infer<typeof pluginSetValueInputSchema>;

export const brokerValueInputSchema = pluginSetValueInputSchema.extend({
  process_nonce: processNonceSchema,
  mode: runtimeModeSchema,
});

export const valueOwnerSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("plugin"), plugin: pluginIdSchema }),
  z.strictObject({ kind: z.literal("app"), app: z.string().min(1) }),
]);
export type ValueOwner = z.infer<typeof valueOwnerSchema>;

export const pluginValueSchema = z.strictObject({
  owner: valueOwnerSchema,
  contribution: contributionIdSchema,
  place: valuePlaceSchema,
  target: valueTargetSchema,
  // A2UI surface다. 이 판은 `unknown`과 크기 상한만 본다. 부품 검사는 a2ui의 검사기와 `VALUE_PLACE_PARTS`로 소비하는 쪽이 한다.
  // null이면 그 값을 지운다(`backend.ts`의 `set_value`).
  surface: z.unknown(),
  at: atSchema,
});
export type PluginValue = z.infer<typeof pluginValueSchema>;

// 크기는 `JSON.stringify` byte 수로 센다. 상한 검사는 모두 이 함수로 한다.
export function pluginValueBytes(value: unknown): number {
  const text = JSON.stringify(value);
  return text === undefined ? 0 : new TextEncoder().encode(text).length;
}

// surface의 단추가 누른 것. 기계 plugin은 backend의 `action` 메시지로, 앱은 `on_action.app_command`(입력 `{target, action}`)로 간다.
export const valueActionSchema = z.strictObject({
  name: z.string().min(1),
  context: jsonObjectSchema,
});
export type ValueAction = z.infer<typeof valueActionSchema>;

export const pluginActionInputSchema = z.strictObject({
  owner: valueOwnerSchema,
  contribution: contributionIdSchema,
  target: valueTargetSchema,
  action: valueActionSchema,
});
export type PluginActionInput = z.infer<typeof pluginActionInputSchema>;
