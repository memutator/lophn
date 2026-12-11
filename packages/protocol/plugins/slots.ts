import { z } from "zod";
import {
  acpMessageItemSchema,
  acpSurfaceSchema,
  acpToolItemSchema,
  acpWidgetSchema,
} from "../acp/items.ts";
import {
  PLUGIN_ICON_NAMES,
  TRAY_POSITIONS,
} from "../apps/declaration/types.ts";
import { jsonObjectSchema } from "../base/json-values.ts";
import { mentionSchema } from "../lophn-agent/content-block.ts";
import { sessionInfoSchema } from "../lophn-agent/session-lifecycle.ts";
import type { PluginId } from "./ids.ts";
import { pluginSettingValuesSchema } from "./settings.ts";
import { pluginValueSchema } from "./values.ts";

// slot 하나는 화면의 자리 하나다. 내장과 plugin이 같은 registry에 등록하고, 꼴(form)이 누가 서는지 정한다.
// registry는 창의 renderer가 구현한다(`packages/shell/renderer/plugins/`). 여기는 이름과 꼴과 받는 값만 고정한다.

export const SLOT_FORMS = ["single", "list", "keyed", "chain", "wrap"] as const;
export type SlotForm = (typeof SLOT_FORMS)[number];

export type SlotOwner =
  | { kind: "builtin" }
  | { kind: "plugin"; plugin: PluginId; sha256: string }
  | { kind: "app"; app: string; release: string };

export type SlotRegistration = {
  slot: SlotName;
  owner: SlotOwner;
  // 내장은 "builtin:<이름>"이다.
  contribution: string;
  // 사람에게 보이는 이름. viewer 고르기와 sidebar 보기 dropdown이 쓴다. plugin은 기여의 `title`이다.
  title?: string;
  // 내장 0, plugin 기본 100.
  priority: number;
  // keyed.
  key?: string;
  // chain. `role`은 메시지 줄(`conversation.message`)의 `item.actor`와 맞춘다. 다른 쪽이 보낸 메시지(`actor`가 `received`)는
  // role을 거르는 등록에 서지 않는다.
  when?: { role?: ("user" | "agent")[] };
  // tray의 가로 위치. 선언하지 않은 앱은 오른쪽이다.
  position?: TrayPosition;
  // component 또는 값 자리 spec.
  render: unknown;
  // 이 등록 안에 둔 자식 slot.
  children?: SlotName[];
};

export const trayPositionSchema = z.enum(TRAY_POSITIONS);
export type TrayPosition = z.infer<typeof trayPositionSchema>;

const workspaceKindSchema = z.enum(["project", "home", "app"]);

export const sessionRefSchema = z.strictObject({
  kind: z.string(),
  ref: z.string(),
  // null은 이 컴퓨터다(`SlotSession.machine`과 같다).
  machine: z.string().nullable(),
});
// 왼쪽 sidebar 줄의 `sessionKey`(`<kind>:<ref>`)와 같은 것을 이루는 칸이다.
export type SessionRef = z.infer<typeof sessionRefSchema>;

export const slotSessionSchema = z.strictObject({
  id: z.string(),
  kind: z.enum(["lophn", "coding"]),
  harness: z.string().nullable(),
  workspace: z
    .strictObject({ kind: workspaceKindSchema, id: z.string() })
    .nullable(),
  machine: z.string().nullable(),
});
export type SlotSession = z.infer<typeof slotSessionSchema>;

// 함수와 React 노드 칸은 꼴만 본다. 검사가 함수를 부르거나 node를 훑지 않는다.
const fnSchema = z.custom<(...args: never[]) => unknown>(
  (value) => typeof value === "function",
);
// component는 함수이거나 memo·forwardRef 같은 object다.
const componentSchema = z.custom<unknown>(
  (value) =>
    typeof value === "function" ||
    (typeof value === "object" && value !== null),
);
const nodeSchema = z.custom<unknown>(() => true);

const settingsSchema = pluginSettingValuesSchema;
const workspaceInfoSchema = z.strictObject({
  kind: workspaceKindSchema,
  id: z.string(),
  machine: z.string(),
});

// `conversation.surface_row`의 key. 메시지 본문이 따로 그리는 화면 줄 둘이다: agent·harness가 올린 A2UI 화면과 agy의 `<agent-embed>` widget.
// `message`는 그 화면이 든 message id다.
export const SURFACE_ROW_KINDS = ["ui_surface", "harness_widget"] as const;
export const surfaceRowItemSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("ui_surface"),
    message: z.string(),
    surface: acpSurfaceSchema,
  }),
  z.strictObject({
    kind: z.literal("harness_widget"),
    message: z.string(),
    widget: acpWidgetSchema,
  }),
]);
export type SurfaceRowItem = z.infer<typeof surfaceRowItemSchema>;

export const mentionChipItemSchema = mentionSchema.pick({
  source: true,
  id: true,
  name: true,
  uri: true,
  truncated: true,
});
export type MentionChipItem = z.infer<typeof mentionChipItemSchema>;

const trayLauncherSchema = z.strictObject({
  label: z.string(),
  run: fnSchema.optional(),
  items: z
    .array(
      z.strictObject({
        id: z.string(),
        label: z.string(),
        leading: nodeSchema,
        onSelect: fnSchema,
      }),
    )
    .optional(),
  extra: nodeSchema.optional(),
  leading: nodeSchema.optional(),
});

export const trayLaunchersSchema = z.strictObject({
  terminal: trayLauncherSchema.optional(),
  browser: trayLauncherSchema.optional(),
  app: trayLauncherSchema.optional(),
  search: trayLauncherSchema.optional(),
});

const trayProps = z.strictObject({
  workspace: workspaceInfoSchema,
  settings: settingsSchema,
  launchers: trayLaunchersSchema,
  Button: componentSchema,
});

const sessionProps = z.strictObject({
  session: slotSessionSchema,
  settings: settingsSchema,
});

// sidebar 보기 함수의 입력. lophn이 지금 줄로 부르고 줄이 바뀔 때마다 다시 부른다.
// `state`는 줄의 상태 점(`SessionDot`)에 점이 없는 줄(`idle`)을 더한 것, `recent`는 workspace의 Recent 묶음에 있는지,
// `at`은 마지막으로 움직인 때(epoch ms, 모르면 0), `kind`는 줄의 종류다.
export const SIDEBAR_SESSION_STATES = [
  "working",
  "waiting",
  "finished",
  "ended",
  "idle",
] as const;
export const SIDEBAR_SESSION_KINDS = [
  "session",
  "terminal",
  "member",
  "draft",
  "workflow",
] as const;

export const sidebarViewInputSchema = z.strictObject({
  workspaces: z.array(
    z.strictObject({
      ref: z.string(),
      kind: workspaceKindSchema,
      title: z.string(),
      machine: z.string(),
      sessions: z.array(
        z.strictObject({
          key: z.string(),
          kind: z.enum(SIDEBAR_SESSION_KINDS),
          ref: z.string(),
          title: z.string(),
          state: z.enum(SIDEBAR_SESSION_STATES),
          recent: z.boolean(),
          agent: z.string().nullable(),
          harness: z.string().nullable(),
          at: z.number().int().min(0),
        }),
      ),
    }),
  ),
});
export type SidebarViewInput = z.infer<typeof sidebarViewInputSchema>;

// 함수는 동기이고 순수하다. Promise를 돌려주면 `contract`/`result_invalid`, 던지면 `plugin`/`handler_threw`이고 둘 다 내장 보기로 돌아간다.
// 입력에 없는 ref·key가 있어도 `result_invalid`다(검사는 입력과 맞대어 하는 쪽이 한다).
export const sidebarViewResultSchema = z.strictObject({
  sections: z.array(
    z.strictObject({
      title: z.string().nullable(),
      items: z.array(
        z.union([
          z.strictObject({ workspace: z.string() }),
          z.strictObject({ session: z.string() }),
        ]),
      ),
    }),
  ),
});
export type SidebarViewResult = z.infer<typeof sidebarViewResultSchema>;

type SlotDefinition = {
  form: SlotForm;
  // 더함: plugin이 내장을 가리지 못한다. 바꿈: 대화 화면의 부분뿐이다.
  place: "add" | "change";
  owners: readonly ("machine" | "app")[];
  // host → plugin. registry가 component에 주기 전에 검사한다(틀리면 `host`/`props_invalid`).
  // 값만 내는 slot과 command의 handler 인자는 그 값의 꼴이다.
  props: z.ZodType;
};

export const SLOTS = {
  "shell.sidebar_panel": {
    form: "list",
    place: "add",
    owners: ["machine", "app"],
    props: z.strictObject({
      workspace: workspaceInfoSchema,
      settings: settingsSchema,
    }),
  },
  "shell.tab_kind": {
    form: "keyed",
    place: "add",
    owners: ["machine"],
    props: z.strictObject({
      tab: z.strictObject({
        key: z.string(),
        args: jsonObjectSchema.nullable(),
      }),
      workspace: workspaceInfoSchema,
      settings: settingsSchema,
    }),
  },
  "shell.command": {
    form: "keyed",
    place: "add",
    owners: ["machine", "app"],
    props: z.strictObject({ session: sessionRefSchema.optional() }),
  },
  // 사람이 고른다(그 key의 등록 모두를 낸다).
  "shell.file_viewer": {
    form: "keyed",
    place: "add",
    owners: ["machine", "app"],
    props: z.strictObject({
      path: z.string(),
      readOnly: z.boolean(),
      file: z.strictObject({
        read: fnSchema,
        write: fnSchema.optional(),
        watch: fnSchema,
      }),
      settings: settingsSchema,
    }),
  },
  "shell.sidebar_view": {
    form: "list",
    place: "add",
    owners: ["machine"],
    props: sidebarViewInputSchema,
  },
  "shell.session_badge": {
    form: "list",
    place: "add",
    owners: ["machine", "app"],
    props: z.strictObject({ value: pluginValueSchema }),
  },
  "shell.tray": {
    form: "list",
    place: "add",
    owners: ["machine", "app"],
    props: trayProps,
  },
  "conversation.message": {
    form: "chain",
    place: "change",
    owners: ["machine"],
    props: z.strictObject({
      item: acpMessageItemSchema,
      session: slotSessionSchema,
      next: componentSchema,
      settings: settingsSchema,
    }),
  },
  "conversation.message_body": {
    form: "wrap",
    place: "change",
    owners: ["machine"],
    props: z.strictObject({
      item: acpMessageItemSchema,
      session: slotSessionSchema,
      children: nodeSchema,
      settings: settingsSchema,
    }),
  },
  "conversation.tool_row": {
    form: "keyed",
    place: "change",
    owners: ["machine"],
    props: z.strictObject({
      item: acpToolItemSchema,
      session: slotSessionSchema,
      next: componentSchema,
      settings: settingsSchema,
    }),
  },
  "conversation.surface_row": {
    form: "keyed",
    place: "change",
    owners: ["machine"],
    props: z.strictObject({
      // key는 `SURFACE_ROW_KINDS`(내장은 `*`)다.
      item: surfaceRowItemSchema,
      session: slotSessionSchema,
      next: componentSchema,
      settings: settingsSchema,
    }),
  },
  "conversation.surface_component": {
    form: "keyed",
    place: "change",
    owners: ["machine"],
    props: z.strictObject({
      catalog: z.string(),
      component: z.string(),
      id: z.string(),
      props: jsonObjectSchema,
      locked: z.boolean(),
      children: nodeSchema,
      onAction: fnSchema,
      next: componentSchema,
      settings: settingsSchema,
    }),
  },
  "conversation.background": {
    form: "keyed",
    place: "change",
    owners: ["machine"],
    props: z.strictObject({
      session: slotSessionSchema.nullable(),
      harness: z.string().nullable(),
      agent: z.strictObject({ id: z.string(), name: z.string() }),
      workspace: z
        .strictObject({ kind: workspaceKindSchema, id: z.string() })
        .nullable(),
      machine: z.string().nullable(),
      settings: settingsSchema,
    }),
  },
  "conversation.agent_profile": {
    form: "keyed",
    place: "change",
    owners: ["machine"],
    props: sessionProps.extend({
      agent: z.strictObject({ id: z.string(), name: z.string() }),
    }),
  },
  "conversation.gutter_card": {
    form: "list",
    place: "add",
    owners: ["machine"],
    props: sessionProps,
  },
  "conversation.header_button": {
    form: "list",
    place: "change",
    owners: ["machine", "app"],
    props: sessionProps,
  },
  "conversation.dock_card": {
    form: "list",
    place: "change",
    owners: ["machine", "app"],
    props: sessionProps,
  },
  "conversation.composer": {
    form: "chain",
    place: "change",
    owners: ["machine"],
    props: z.strictObject({
      session: slotSessionSchema.nullable(),
      canSend: z.boolean(),
      canStop: z.boolean(),
      working: z.boolean(),
      locked: z.boolean(),
      offline: z.boolean(),
      delivery: z.enum(["next_turn", "steer"]),
      sendLabel: z.string(),
      send: fnSchema,
      stop: fnSchema,
      parts: z.strictObject({
        input: nodeSchema,
        attachments: nodeSchema,
        feedback: nodeSchema,
        attach: nodeSchema,
        options: nodeSchema,
        send: nodeSchema,
        stop: nodeSchema,
      }),
      next: componentSchema,
      settings: settingsSchema,
    }),
  },
  "conversation.composer_input": {
    form: "chain",
    place: "change",
    owners: ["machine"],
    props: z.strictObject({
      session: slotSessionSchema.nullable(),
      textareaProps: z.strictObject({
        value: z.string(),
        readOnly: z.boolean(),
        placeholder: z.string(),
        "aria-label": z.string(),
        "data-composer-input": z.literal(""),
        "data-tab-focus": z.literal(""),
        ref: fnSchema,
        onChange: fnSchema,
        onSelect: fnSchema,
        onKeyDown: fnSchema,
        onPaste: fnSchema,
        onCompositionStart: fnSchema,
        onCompositionEnd: fnSchema,
      }),
      next: componentSchema,
      settings: settingsSchema,
    }),
  },
  "conversation.composer_pill": {
    form: "list",
    place: "change",
    owners: ["machine", "app"],
    props: sessionProps,
  },
  "conversation.status_item": {
    form: "list",
    place: "change",
    owners: ["machine", "app"],
    props: sessionProps,
  },
  "conversation.mention_chip": {
    form: "keyed",
    place: "change",
    owners: ["machine"],
    props: z.strictObject({
      item: mentionChipItemSchema,
      surface: z.enum(["composer", "transcript"]),
      next: componentSchema,
      settings: settingsSchema,
    }),
  },
  // 등록의 `render`는 화면의 `MentionSourceSpec`이고 component가 서지 않는다.
  "conversation.attachment_source": {
    form: "list",
    place: "add",
    owners: ["machine", "app"],
    props: z.strictObject({}),
  },
} as const satisfies Record<string, SlotDefinition>;

export type SlotName = keyof typeof SLOTS;
export const SLOT_NAMES = Object.keys(SLOTS) as SlotName[];
export const slotNameSchema = z.enum(SLOT_NAMES as [SlotName, ...SlotName[]]);

// `component` 기여가 서는 slot이다. 기계가 가진 plugin만 component를 싣는다.
export const CONVERSATION_SLOTS = [
  "conversation.message",
  "conversation.message_body",
  "conversation.tool_row",
  "conversation.surface_row",
  "conversation.surface_component",
  "conversation.background",
  "conversation.agent_profile",
  "conversation.gutter_card",
  "conversation.header_button",
  "conversation.dock_card",
  "conversation.composer",
  "conversation.composer_input",
  "conversation.composer_pill",
  "conversation.status_item",
  "conversation.mention_chip",
] as const satisfies readonly SlotName[];
export const conversationSlotSchema = z.enum(CONVERSATION_SLOTS);
export type ConversationSlot = z.infer<typeof conversationSlotSchema>;

// 창이 plugin ui 입구에 넘기는 global. 묶을 때 `react`·`react/jsx-runtime`을 이것을 읽는 shim으로 바꿔 끼운다:
// plugin이 React를 따로 묶으면 hook이 shell tree에서 돌지 않는다.
export const PLUGIN_UI_HOST_GLOBAL = "__lophnPluginHost";
export const pluginSlotSessionMetadataSchema = sessionInfoSchema
  .pick({ title: true, kind: true, harness: true })
  .strict();
export type PluginSlotSessionMetadata = Readonly<
  z.infer<typeof pluginSlotSessionMetadataSchema>
>;
export type PluginUiHost = {
  react: unknown;
  jsxRuntime: unknown;
  pluginUi: { useSlotSessionMetadata(): PluginSlotSessionMetadata | null };
};

// 묶은 file은 창에 이 URL로 선다(core가 hash를 본 뒤 `plugins/bundle`로 내주고 shell main이 세운다).
export function pluginUiUrl(
  plugin: PluginId,
  sha256: string,
  file: "ui.js" | "ui.css",
): string {
  return `lophn-shell://desktop/plugins/${plugin}/${sha256}/${file}`;
}

// `sidebar_panel`·`tab_kind`의 `icon`은 lophn icon 묶음(lucide)의 이름이다. 이 목록에 없으면 공용 plugin icon을 그린다.
// plugin이 주는 SVG나 file 경로는 받지 않는다.
export { PLUGIN_ICON_NAMES };
export const pluginIconSchema = z.enum(PLUGIN_ICON_NAMES);
export type PluginIcon = z.infer<typeof pluginIconSchema>;
