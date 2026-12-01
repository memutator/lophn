// Settings › Plugins의 순수 규칙: 상태 한 줄, 설정 form 줄, 받은 값 검사. 믿음과 값의 판정은 core가 하고 이 화면은 보여 주기만 한다.
import type { MessageKey } from "@lophn/i18n";
import type { StatusTone } from "@lophn/ui";

import type { Contribution } from "../../../../../protocol/plugins/declaration.ts";
import type { PluginEntry } from "../../../../../protocol/plugins/routes.ts";
import {
  effectiveSettings,
  type PluginSettingValue,
} from "../../../../../protocol/plugins/settings.ts";

export type SettingField = Extract<Contribution, { kind: "setting" }>;

export interface StateLine {
  readonly label: MessageKey;
  readonly tone: StatusTone;
  /** 넘어졌거나 서지 못한 이유 한 줄. */
  readonly detail: string | null;
}

/** state와 problem에서 사람에게 보이는 한 줄. `on`에 problem이 있으면 plugin이 넘어져 내장으로 돌아간 것이다. */
export function stateLineOf(entry: PluginEntry): StateLine {
  const detail = entry.problem?.message ?? null;
  switch (entry.state) {
    case "on":
      if (entry.owner.kind === "app") {
        return {
          label: "settings.plugins.state-on",
          tone: detail === null ? "good" : "warning",
          detail,
        };
      }
      return entry.problem === null
        ? { label: "settings.plugins.state-on", tone: "good", detail: null }
        : {
            label: "settings.plugins.state-fallback",
            tone: "warning",
            detail,
          };
    case "off":
      return { label: "settings.plugins.state-off", tone: "neutral", detail };
    case "untrusted":
      return {
        label: "settings.plugins.state-untrusted",
        tone: "warning",
        detail: null,
      };
    case "changed":
      return {
        label: "settings.plugins.state-changed",
        tone: "warning",
        detail: null,
      };
    case "invalid":
      return {
        label: "settings.plugins.state-invalid",
        tone: "critical",
        detail,
      };
  }
}

/** [Trust]는 지금 hash를 승인하지 않은 plugin(믿지 않음, 내용이 바뀜)에 있다. */
export function canTrust(entry: PluginEntry): boolean {
  return (
    entry.owner.kind === "machine" &&
    (entry.state === "untrusted" || entry.state === "changed")
  );
}

/** 승인한 hash가 남아 있으면 [Untrust]로 거둘 수 있다. */
export function canUntrust(entry: PluginEntry): boolean {
  return entry.owner.kind === "machine" && entry.trusted_sha256 !== null;
}

/** 설치된 기계 plugin 중 번들이 아닌 것은 삭제할 수 있다. */
export function canDelete(entry: PluginEntry): boolean {
  return entry.owner.kind === "machine" && entry.bundled !== true;
}

export interface FormField {
  readonly field: SettingField;
  /** 지금 값: 사람이 고른 값, 없으면 선언의 기본값. */
  readonly value: PluginSettingValue;
}

/** `setting` 기여에서 만든 form 줄. 이 기계가 가진 plugin만 설정을 선언한다. */
export function formFieldsOf(entry: PluginEntry): FormField[] {
  if (entry.owner.kind === "app") return [];
  return entry.contributes
    .filter((one): one is SettingField => one.kind === "setting")
    .map((field) => ({
      field,
      value: settingValueOf(field, entry.settings[field.id]) ?? field.default,
    }));
}

export interface ContributionBadge {
  readonly key: string;
  readonly label: MessageKey;
  readonly title: string;
}

/** `setting` 외 기여를 줄 아래 요약 tag로 바꾼다. */
export function contributionsOf(entry: PluginEntry): ContributionBadge[] {
  const badges: ContributionBadge[] = [];
  for (const item of entry.contributes) {
    const key = `${item.kind}:${item.id}`;
    switch (item.kind) {
      case "sidebar_panel":
        badges.push({
          key,
          label: "settings.plugins.contrib-sidebar-panel",
          title: item.title,
        });
        break;
      case "tray":
        badges.push({
          key,
          label: "settings.plugins.contrib-tray",
          title: item.title,
        });
        break;
      case "command":
        badges.push({
          key,
          label: "settings.plugins.contrib-command",
          title: item.title,
        });
        break;
      case "file_viewer":
        badges.push({
          key,
          label: "settings.plugins.contrib-file-viewer",
          title: item.title,
        });
        break;
      case "value":
        badges.push({
          key,
          label: "settings.plugins.contrib-value",
          title: item.title,
        });
        break;
      case "tab_kind":
        badges.push({
          key,
          label: "settings.plugins.contrib-tab-kind",
          title: item.title,
        });
        break;
      case "sidebar_view":
        badges.push({
          key,
          label: "settings.plugins.contrib-sidebar-view",
          title: item.title,
        });
        break;
      case "component":
        badges.push({
          key,
          label: "settings.plugins.contrib-component",
          title: item.slot,
        });
        break;
      case "subscription":
        badges.push({
          key,
          label: "settings.plugins.contrib-subscription",
          title: item.event,
        });
        break;
      case "hook":
        badges.push({
          key,
          label: "settings.plugins.contrib-hook",
          title: item.point,
        });
        break;
      case "harness":
        badges.push({
          key,
          label: "settings.plugins.contrib-harness",
          title: item.label,
        });
        break;
      case "attachment_source":
        badges.push({
          key,
          label: "settings.plugins.contrib-attachment-source",
          title: item.title,
        });
        break;
      case "setting":
        break;
    }
  }
  return badges;
}

/** 받은 값이 선언의 type·min·max·choices에 맞으면 그 값, 아니면 null이다(쓰지 않는다). 규칙은 protocol의 것을 쓴다. */
export function settingValueOf(
  field: SettingField,
  raw: unknown,
): PluginSettingValue | null {
  const fitted = effectiveSettings([field], { [field.id]: raw })[field.id];
  return fitted === raw ? (fitted ?? null) : null;
}
