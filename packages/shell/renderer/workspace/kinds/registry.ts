// 탭 kind를 이름으로 찾는다. 내장 열여덟은 slot `shell.tab_kind`의 내장 등록이고(`builtin-kinds.ts`), plugin이 더한 kind
// (`plugin.<plugin>.<id>`)는 이름 꼴로 찾는 공통 정의 하나다(`plugin-kind.tsx`). 탭 줄·layout map·칸은 이 함수를 부른다.
// 새 탭(+) menu의 항목은 이 표가 아니라 add-tab-menu.tsx가 정한다.
import { t } from "@lophn/i18n";

import { windowSlots } from "../../plugins/window-slots.ts";
import type { TabKindDef } from "./kind.ts";
import { pluginTabKindNamed, pluginTabKindOf } from "./plugin-kind.tsx";

export function tabKindOf(kind: unknown): TabKindDef | undefined {
  if (typeof kind !== "string") return undefined;
  const plugin = pluginTabKindNamed(kind);
  if (plugin !== undefined) return plugin;
  const registration = windowSlots
    .resolve("shell.tab_kind", { key: kind })
    .find((one) => one.owner.kind === "builtin");
  return registration?.render as TabKindDef | undefined;
}

/** 팔레트 탭 행이 쓰는 종류 글자. 모르는 kind는 빈 글자다. */
export function tabKindLabel(kind: string): string {
  const def = tabKindOf(kind);
  return def === undefined ? "" : t(def.labelKey);
}

export { pluginTabKindOf };
