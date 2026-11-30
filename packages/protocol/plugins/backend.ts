import { z } from "zod";
import type { AcpDialect } from "../acp/dialect.ts";
import type { HarnessGuiAdapter } from "../acp/gui-session.ts";
import { jsonValueSchema } from "../base/json-values.ts";
import { atSchema } from "../base/values.ts";
import {
  ATTACHMENT_ITEMS_MAX,
  type AttachmentResolveAnswer,
  type AttachmentSearchAnswer,
} from "./attachments.ts";
import { HARNESS_BACKEND_TO_CORE, HARNESS_CORE_TO_BACKEND } from "./harness.ts";
import { hookPointSchema } from "./hooks.ts";
import { contributionIdSchema, type PluginId, pluginIdSchema } from "./ids.ts";
import {
  type PluginSettingValues,
  pluginSettingValuesSchema,
} from "./settings.ts";
import { valueActionSchema, valueTargetSchema } from "./values.ts";

// backend process: core가 Node 자식 process로 띄운다(`fork`의 IPC, JSON 메시지). stdout·stderr의 줄은 그 plugin의 log가 된다.
// 그래서 log 함수를 따로 두지 않는다. env는 로컬 tool과 같이 `BACKEND_DROPPED_ENV`를 뺀다.
// backend가 core에 닿는 길은 아래 메시지뿐이다(이 판은 plugin 자격을 두지 않는다).

export const BACKEND_DROPPED_ENV = /^(LOPHN_|ELECTRON_|NODE_CHANNEL_FD$)/;

export const coreToBackendMessageSchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("start"),
    plugin: pluginIdSchema,
    contract: z.string(),
    lophn_version: z.string(),
    settings: pluginSettingValuesSchema,
  }),
  z.strictObject({
    type: z.literal("settings"),
    values: pluginSettingValuesSchema,
  }),
  z.strictObject({
    type: z.literal("event"),
    // 구독 기여 id다.
    subscription: contributionIdSchema,
    name: z.string(),
    payload: jsonValueSchema,
    at: atSchema,
  }),
  z.strictObject({
    type: z.literal("hook"),
    call: z.string(),
    // hook 기여 id다.
    hook: contributionIdSchema,
    point: hookPointSchema,
    input: z.unknown(),
    deadline_ms: z.number().int().min(1),
  }),
  z.strictObject({
    type: z.literal("action"),
    contribution: contributionIdSchema,
    target: valueTargetSchema,
    action: valueActionSchema,
  }),
  z.strictObject({
    type: z.literal("attachment_search"),
    call: z.string(),
    contribution: contributionIdSchema,
    query: z.string().max(200),
    limit: z.number().int().min(1).max(ATTACHMENT_ITEMS_MAX),
    deadline_ms: z.number().int().min(1),
  }),
  z.strictObject({
    type: z.literal("attachment_resolve"),
    call: z.string(),
    contribution: contributionIdSchema,
    id: z.string().min(1).max(512),
    deadline_ms: z.number().int().min(1),
  }),
  z.strictObject({ type: z.literal("stop") }),
  ...HARNESS_CORE_TO_BACKEND,
]);
export type CoreToBackendMessage = z.infer<typeof coreToBackendMessageSchema>;

export const backendToCoreMessageSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("ready") }),
  z.strictObject({
    type: z.literal("hook_result"),
    call: z.string(),
    result: z.unknown(),
  }),
  z.strictObject({
    type: z.literal("attachment_result"),
    call: z.string(),
    result: z.unknown(),
  }),
  // surface가 null이면 그 값을 지운다.
  z.strictObject({
    type: z.literal("set_value"),
    contribution: contributionIdSchema,
    target: valueTargetSchema,
    surface: z.unknown(),
  }),
  // handler가 던졌다. `plugin`/`handler_threw`로 남는다. hook handler가 던졌으면 `call`이 그 `hook` 메시지의 call이고,
  // core는 기다리던 그 call을 기한을 기다리지 않고 실패로 끝낸다.
  z.strictObject({
    type: z.literal("fail"),
    contribution: z.string().nullable(),
    message: z.string(),
    call: z.string().optional(),
  }),
  ...HARNESS_BACKEND_TO_CORE,
]);
export type BackendToCoreMessage = z.infer<typeof backendToCoreMessageSchema>;

type Of<T extends { type: string }, K extends T["type"]> = Omit<
  Extract<T, { type: K }>,
  "type"
>;

// host의 칸은 메시지와 하나씩이다.
export type PluginBackendHandlers = {
  settings: (values: PluginSettingValues) => void;
  event: (message: Of<CoreToBackendMessage, "event">) => void;
  // 돌려준 값이 `hook_result`의 `result`가 된다.
  hook: (
    message: Omit<Of<CoreToBackendMessage, "hook">, "call">,
  ) => unknown | Promise<unknown>;
  action: (message: Of<CoreToBackendMessage, "action">) => void | Promise<void>;
  // 돌려준 값이 `attachment_result`의 `result`가 된다.
  attachment_search: (
    message: Omit<Of<CoreToBackendMessage, "attachment_search">, "call">,
  ) => AttachmentSearchAnswer | Promise<AttachmentSearchAnswer>;
  attachment_resolve: (
    message: Omit<Of<CoreToBackendMessage, "attachment_resolve">, "call">,
  ) => AttachmentResolveAnswer | Promise<AttachmentResolveAnswer>;
};

export type PluginBackendHost = {
  readonly plugin: PluginId;
  readonly contract: string;
  readonly lophnVersion: string;
  // 지금 값이다. `settings` 메시지가 오면 바뀐다.
  readonly settings: PluginSettingValues;
  on<K extends keyof PluginBackendHandlers>(
    event: K,
    handler: PluginBackendHandlers[K],
  ): void;
  setValue(
    contribution: string,
    target: { session: string } | null,
    surface: unknown,
  ): void;
  // `harness` 기여(`gui`가 `adapter: true`나 `acp.dialect: true`)의 adapter를 core의 등록에 붙인다. `id`는 기여 id다(`plugin.<plugin>.<id>`가 아니다).
  // 선언하지 않았거나 `gui`가 맞지 않는 id는 던진다(그 기여의 실패가 된다).
  harness: {
    // 직접 채운 adapter를 붙인다(`gui.adapter`).
    register(id: string, adapter: HarnessGuiAdapter): void;
    // 표준 ACP 방언 위에 `dialect`를 덮은 ACP helper로 붙인다(`gui.acp.dialect: true`).
    acp(id: string, options?: { dialect?: Partial<AcpDialect> }): void;
  };
};

// backend 입구 module의 `export default`다.
export type PluginBackendModule = {
  activate(host: PluginBackendHost): void | Promise<void>;
  deactivate?(): void | Promise<void>;
};
