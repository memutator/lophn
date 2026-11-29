// plugin이 더한 탭 kind(`plugin.<plugin>.<id>`). 이름 꼴마다 공통 정의 하나가 레이아웃 읽기·쓰기와 탭 줄을 맡고, 본문은 slot
// `shell.tab_kind`의 등록이다. 그 plugin이 꺼졌거나 없어도 탭은 layout에 남고 "plugin이 꺼져 있다" 한 줄로 선다.
import { t } from "@lophn/i18n";
import { Icon } from "@lophn/ui/primitives";
import { iconPixels } from "@lophn/ui/shared";

import type {
  Contribution,
  SlotRegistration,
} from "../../../../protocol/plugins/mod.ts";
import { parsePluginKey } from "../../../../protocol/shell/keybindings.ts";
import { stateLineOf } from "../../desktop/settings/plugins/model.ts";
import { pluginIcon, pluginIconOf } from "../../icons/mod.ts";
import type {
  ConverterContext,
  PluginRender,
} from "../../plugins/converters.ts";
import { usePluginEntry, usePluginsLoaded } from "../../plugins/loader.tsx";
import { SlotItem, useSlot } from "../../plugins/slot.tsx";
import { windowSlots } from "../../plugins/window-slots.ts";
import type { TabItem } from "../model.ts";
import { PaddedTab } from "../padded-tab.tsx";
import type { TabHost } from "./host.ts";
import { slotWorkspaceOf, type TabKindDef } from "./kind.ts";

const isJsonObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const argsOf = (tab: TabItem): Record<string, unknown> | null => {
  const args = tab.fields?.args;
  return isJsonObject(args) ? args : null;
};

/** 지금 서 있는 plugin의 등록. 꺼졌거나 없거나 넘어졌으면 undefined다. */
function registrationOf(name: string): SlotRegistration | undefined {
  return windowSlots
    .resolve("shell.tab_kind", { key: name })
    .find((one) => one.owner.kind !== "builtin");
}

function PluginTabBody({
  name,
  tab,
  host,
}: {
  name: string;
  tab: TabItem;
  host: TabHost;
}) {
  const loaded = usePluginsLoaded();
  const entry = usePluginEntry(parsePluginKey(name)?.plugin ?? "");
  const registration = useSlot("shell.tab_kind", { key: name }).find(
    (one) => one.owner.kind !== "builtin",
  );
  if (registration === undefined) {
    // 창을 띄운 직후에는 아직 싣지 않은 plugin을 꺼졌다고 보이지 않게 한다.
    if (!loaded) return null;
    // 믿지 않거나(untrusted) 바뀌었거나(changed) 읽지 못한(invalid) plugin은 Settings › Plugins와 같은 말로 이유를 보인다.
    const line =
      entry !== undefined &&
      ["untrusted", "changed", "invalid"].includes(entry.state)
        ? stateLineOf(entry)
        : null;
    return (
      <PaddedTab>
        <p data-plugin-off="">
          {line === null
            ? t("project-workspace.notice.plugin-off")
            : t(line.label)}
        </p>
      </PaddedTab>
    );
  }
  return (
    <SlotItem
      registration={registration}
      props={{
        tab: { key: tab.key, args: argsOf(tab) },
        workspace: slotWorkspaceOf(host.workspace, host.machine),
      }}
    />
  );
}

const defs: Map<string, TabKindDef> = new Map();

/** `plugin.<plugin>.<id>` 이름의 탭 kind 정의. 이름마다 한 번 만든다. */
export function pluginTabKindOf(name: string): TabKindDef {
  const known = defs.get(name);
  if (known !== undefined) return known;
  const def: TabKindDef = {
    kind: name,
    labelKey: "project-workspace.label.kind-plugin",
    icon: pluginIcon,
    // plugin ui는 이 창의 registry에만 실려 있다. 따로 뜨는 창은 plugin을 싣지 않는다.
    noDetach: true,
    titleOf: (tab) => registrationOf(name)?.title ?? tab.title,
    iconOf() {
      const contribution = (
        registrationOf(name)?.render as PluginRender | undefined
      )?.contribution;
      return contribution?.kind === "tab_kind" &&
        contribution.icon !== undefined ? (
        <Icon
          icon={pluginIconOf(contribution.icon)}
          pixels={iconPixels("small")}
        />
      ) : null;
    },
    fromStored(stored, { key }) {
      const { args } = stored;
      if (args !== null && !isJsonObject(args)) return null;
      // plugin이 꺼져 있으면 titleOf가 쓸 이름이 없다. 기여 id라도 탭 줄에 보인다.
      return {
        key,
        kind: name,
        title: parsePluginKey(name)?.id ?? name,
        fields: { args },
      };
    },
    toStored: (tab) => ({ kind: name, key: tab.key, args: argsOf(tab) }),
    render: (tab, _active, host) => (
      <PluginTabBody name={name} tab={tab} host={host} />
    ),
  };
  defs.set(name, def);
  return def;
}

/** 이름 꼴이 plugin 탭 kind이면 그 정의, 아니면 undefined다. */
export function pluginTabKindNamed(kind: unknown): TabKindDef | undefined {
  return parsePluginKey(kind) === null
    ? undefined
    : pluginTabKindOf(kind as string);
}

/**
 * 새 탭(+) menu의 "Plugins" 줄. plugin 등록마다 하나이고 누르면 그 kind의 탭을 연다(kind마다 하나라 key는 kind 이름이다).
 * 이미 열려 있으면 `openTab`이 그 탭을 고른다.
 */
export function pluginTabItems(
  registrations: readonly SlotRegistration[],
  open: (tab: TabItem) => void,
) {
  return registrations.flatMap((registration) => {
    const { key } = registration;
    if (registration.owner.kind === "builtin" || key === undefined) return [];
    const contribution = (registration.render as PluginRender).contribution;
    const title = registration.title ?? key;
    return [
      {
        label: title,
        icon: pluginIconOf(
          contribution.kind === "tab_kind" ? contribution.icon : undefined,
        ),
        onSelect: () => open({ key, kind: key, title, fields: { args: null } }),
      },
    ];
  });
}

/** `tab_kind` 기여 하나가 등록 하나다. key는 탭 kind 이름이다. */
export function tabKindConverter(
  contribution: Extract<Contribution, { kind: "tab_kind" }>,
  ctx: ConverterContext,
): SlotRegistration[] {
  return [
    {
      slot: "shell.tab_kind",
      owner: { kind: "plugin", plugin: ctx.plugin, sha256: ctx.sha256 },
      contribution: contribution.id,
      title: contribution.title,
      priority: 100,
      key: `plugin.${ctx.plugin}.${contribution.id}`,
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
