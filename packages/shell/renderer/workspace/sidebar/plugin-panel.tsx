// 기계 plugin과 앱의 sidebar_panel 기여는 같은 slot에 선다.
import type {
  Contribution,
  SlotRegistration,
} from "../../../../protocol/plugins/mod.ts";
import { pluginIconOf } from "../../icons/mod.ts";
import type {
  AppConverter,
  ConverterContext,
  PluginRender,
} from "../../plugins/converters.ts";
import { appRegistration } from "../../plugins/registry.ts";
import { SlotItem } from "../../plugins/slot.tsx";
import { RightSidebar } from "../../shell/right-sidebar.tsx";
import type { SidebarPanel } from "./sidebar-panels.tsx";

/** plugin 등록(owner가 plugin)의 panel 줄이다. key는 `plugin.<plugin>.<id>`다. */
export function pluginPanel(registration: SlotRegistration): SidebarPanel {
  const { owner, contribution } = registration;
  const declared = (registration.render as PluginRender)
    .contribution as Extract<Contribution, { kind: "sidebar_panel" }>;
  const key = `plugin.${owner.kind === "plugin" ? owner.plugin : ""}.${contribution}`;
  const label = registration.title ?? contribution;
  return {
    key,
    label,
    icon: pluginIconOf(declared.icon),
    kinds: declared.workspaces,
    render: (ctx) => (
      <RightSidebar title={label} panel={key}>
        <SlotItem
          registration={registration}
          props={{ workspace: ctx.workspace }}
        />
      </RightSidebar>
    ),
  };
}

/** `sidebar_panel` 기여 하나가 등록 하나다(기계가 가진 plugin의 `body.component`). */
export function sidebarPanelConverter(
  contribution: Extract<Contribution, { kind: "sidebar_panel" }>,
  ctx: ConverterContext,
): SlotRegistration[] {
  return [
    {
      slot: "shell.sidebar_panel",
      owner: { kind: "plugin", plugin: ctx.plugin, sha256: ctx.sha256 },
      contribution: contribution.id,
      title: contribution.title,
      priority: 100,
      render: {
        plugin: ctx.plugin,
        name: ctx.name,
        sha256: ctx.sha256,
        contribution,
        value: ctx.exportOf(contribution.body.component),
      } satisfies PluginRender,
    },
  ];
}

export const appSidebarPanelConverter: AppConverter<"sidebar_panel"> = (
  contribution,
  { app, name, release },
) => [
  appRegistration("shell.sidebar_panel", { app, name, release, contribution }),
];
