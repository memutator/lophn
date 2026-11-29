import { z } from "zod";
import { atSchema } from "../base/values.ts";
import { pluginIdSchema } from "./ids.ts";

// plugin의 실패 한 줄과 log 한 줄. core가 모아 `plugins/status`·`plugins/failures`·`plugins/logs`로 읽는다.
// 창이 낸 것은 `plugins/report`로 올라오고 core가 `at`·판·window를 채운다.

export const PLUGIN_FAILURE_MESSAGE_MAX = 2000;
export const PLUGIN_LOG_TEXT_MAX = 300;

export const FAILURE_KINDS = ["contract", "plugin", "host"] as const;
export const failureKindSchema = z.enum(FAILURE_KINDS);
export type FailureKind = z.infer<typeof failureKindSchema>;

export const FAILURE_CODES = [
  "declaration_invalid",
  "unknown_slot",
  "contract_version",
  "props_invalid",
  "value_invalid",
  "result_invalid",
  "timeout",
  "render_threw",
  "handler_threw",
  "process_exited",
  "start_failed",
  "bundle_failed",
] as const;
export const failureCodeSchema = z.enum(FAILURE_CODES);
export type FailureCode = z.infer<typeof failureCodeSchema>;

// 갈래는 잡은 자리가 정한다. `contract`는 선언 검사·없는 slot·판 안 맞음·plugin이 준 값·결과가 schema와 안 맞음·기한 넘김,
// `plugin`은 plugin 등록이 그리다 던짐·handler가 던짐·process가 죽음·시작 실패·묶기 실패,
// `host`는 내장 등록이 던짐·lophn이 준 값이 schema와 안 맞음(`props_invalid`)·plugin이 꺼진 채 난 것이다.
// `render_threw`만 등록 주인에 따라 갈린다(여기는 plugin 등록일 때의 값). `failureKind`가 가린다.
export const FAILURE_KIND = {
  declaration_invalid: "contract",
  unknown_slot: "contract",
  contract_version: "contract",
  props_invalid: "host",
  value_invalid: "contract",
  result_invalid: "contract",
  timeout: "contract",
  render_threw: "plugin",
  handler_threw: "plugin",
  process_exited: "plugin",
  start_failed: "plugin",
  bundle_failed: "plugin",
} as const satisfies Record<FailureCode, FailureKind>;

export function failureKind(
  code: FailureCode,
  where: { builtin: boolean; pluginOff: boolean },
): FailureKind {
  if (where.pluginOff) return "host";
  if (code === "render_threw" && where.builtin) return "host";
  return FAILURE_KIND[code];
}

export const pluginFailureSchema = z.strictObject({
  at: atSchema,
  kind: failureKindSchema,
  // 내장이면 둘 다 null이다.
  plugin: pluginIdSchema.nullable(),
  app: z.string().nullable(),
  contribution: z.string().nullable(),
  // slot 이름 | "declaration" | "bundle" | "backend" | "hook:<point>" | "event:<name>" | "harness:<id>"
  place: z.string(),
  code: failureCodeSchema,
  // redaction 뒤 2000자까지다.
  message: z.string().max(PLUGIN_FAILURE_MESSAGE_MAX),
  trace: z.string().nullable(),
  plugin_sha256: z.string().nullable(),
  lophn_version: z.string(),
  // plugin이 적은 판이다.
  contract_version: z.string().nullable(),
  // plugin이 적은 판이 지금 판보다 낮다.
  contract_changed: z.boolean(),
  // 창이 낸 실패면 그 창이다.
  window: z.string().nullable(),
});
export type PluginFailure = z.infer<typeof pluginFailureSchema>;

export const pluginLogLineSchema = z.strictObject({
  at: atSchema,
  source: z.enum(["ui", "backend"]),
  level: z.enum(["log", "warn", "error"]),
  text: z.string().max(PLUGIN_LOG_TEXT_MAX),
  window: z.string().nullable(),
});
export type PluginLogLine = z.infer<typeof pluginLogLineSchema>;

// `plugins/report`가 받는 꼴이다. `at`·`lophn_version`·`contract_changed`·`window`는 core가 채운다.
export const failureInputSchema = pluginFailureSchema.omit({
  at: true,
  lophn_version: true,
  contract_changed: true,
  window: true,
});
export type FailureInput = z.infer<typeof failureInputSchema>;

// 보고 하나의 window가 모든 줄의 window다.
export const logInputSchema = pluginLogLineSchema
  .omit({ window: true })
  .extend({ plugin: pluginIdSchema });
export type LogInput = z.infer<typeof logInputSchema>;
