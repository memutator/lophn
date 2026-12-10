// 기여 종류(`kind`)마다 converter 하나가 기여를 등록으로 옮긴다. loader가 plugin 하나의 기여를 모두 넣고 나온 등록을
// `replacePlugin`에 한 번에 준다(자리마다 따로 올리면 `replacePlugin`이 서로의 등록을 지운다).
// converter가 없는 종류(`subscription`, `hook`, `harness`, `setting`)는 창의 slot에 서지 않는다.
import type { JsonObject } from "../../../protocol/base/json-values.ts";
import type {
  AppContribution,
  Contribution,
  PluginId,
  SlotRegistration,
} from "../../../protocol/plugins/mod.ts";
import { appCommandConverter, commandConverter } from "../commands/window.ts";
import type { CoreSource } from "../desktop/connection/connection.ts";
import {
  appFileViewerConverter,
  fileViewerConverter,
} from "../editor/viewers/registry.ts";
import { sidebarViewRegistrations } from "../shell/sidebar-views.ts";
import { machineTrayConverter, trayConverter } from "../shell/tray/tray.tsx";
import { tabKindConverter } from "../workspace/kinds/plugin-kind.tsx";
import {
  appSidebarPanelConverter,
  sidebarPanelConverter,
} from "../workspace/sidebar/plugin-panel.tsx";
import {
  appAttachmentSourceConverter,
  attachmentSourceConverter,
} from "./attachment-sources.ts";
import { appValueConverter, valueConverter } from "./value-place.tsx";

export interface ConverterContext {
  plugin: PluginId;
  /** plugin의 이름. */
  name: string;
  sha256: string;
  /** 이 창의 core(사람이 앉은 컴퓨터). gallery 장면처럼 core 없이 부를 때는 없다. */
  core?: CoreSource;
  /** ui 입구 module의 named export. 없거나 꼴이 틀리면 던진다(loader가 `declaration_invalid`로 올린다). */
  exportOf(name: string): unknown;
}

/** plugin 등록의 `render`다. `value`는 찾은 export, `contribution`은 선언 그대로다. */
export interface PluginRender {
  plugin: PluginId;
  name: string;
  sha256: string;
  contribution: Contribution;
  value: unknown;
}

export type Converter<K extends Contribution["kind"]> = (
  contribution: Extract<Contribution, { kind: K }>,
  ctx: ConverterContext,
) => SlotRegistration[];

export const CONVERTERS: { [K in Contribution["kind"]]?: Converter<K> } = {
  component: (contribution, ctx) => [
    {
      slot: contribution.slot,
      owner: { kind: "plugin", plugin: ctx.plugin, sha256: ctx.sha256 },
      contribution: contribution.id,
      title: contribution.title ?? ctx.name,
      priority: contribution.priority,
      ...(contribution.key === undefined ? {} : { key: contribution.key }),
      ...(contribution.when === undefined ? {} : { when: contribution.when }),
      ...(contribution.profile_placement === undefined
        ? {}
        : { profilePlacement: contribution.profile_placement }),
      render: {
        plugin: ctx.plugin,
        name: ctx.name,
        sha256: ctx.sha256,
        contribution,
        value: ctx.exportOf(contribution.export),
      } satisfies PluginRender,
    },
  ],
  sidebar_view: sidebarViewRegistrations,
  file_viewer: fileViewerConverter,
  sidebar_panel: sidebarPanelConverter,
  tab_kind: tabKindConverter,
  command: commandConverter,
  value: valueConverter,
  tray: machineTrayConverter,
  attachment_source: attachmentSourceConverter,
};

export interface AppConverterContext {
  app: string;
  core: CoreSource;
  release: string;
  name: string;
  callApp(command: string, input: JsonObject): Promise<void>;
}

export interface AppRender<
  K extends AppContribution["kind"] = AppContribution["kind"],
> {
  app: string;
  release: string;
  name: string;
  contribution: Extract<AppContribution, { kind: K }>;
  value?: unknown;
}

export type AppConverter<K extends AppContribution["kind"]> = (
  contribution: AppRender<K>["contribution"],
  ctx: AppConverterContext,
) => SlotRegistration[];

export const APP_CONVERTERS: {
  [K in AppContribution["kind"]]: AppConverter<K>;
} = {
  sidebar_panel: appSidebarPanelConverter,
  tray: trayConverter,
  command: (contribution, ctx) => appCommandConverter(contribution, ctx),
  file_viewer: appFileViewerConverter,
  value: appValueConverter,
  attachment_source: appAttachmentSourceConverter,
};
