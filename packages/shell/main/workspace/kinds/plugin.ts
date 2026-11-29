// plugin이 더한 탭 kind(`plugin.<plugin>.<id>`). kind 이름이 값이라 이름 꼴로 가린다(registry.ts의 `tabKindOf`).
// 그 plugin이 꺼졌거나 없어도 탭은 layout에 남는다: 탭을 지우는 곳은 이 main의 읽기(`skipUnregisteredTabs`)이고 여기서
// 알려진 kind로 받으면 plugin 상태와 상관없이 그대로 읽는다. plugin의 값(`args`)은 plugin이 정한 JSON object이거나 null이다.
import { z } from "zod";

import { jsonObjectSchema } from "../../../../protocol/base/json-values.ts";
import { PLUGIN_KEY } from "../../../../protocol/shell/keybindings.ts";
import { defineTabKind } from "./kind.ts";
import { tabKey } from "./values.ts";

const layout = z.strictObject({
  // 템플릿 꼴 type이라 `tab.kind === "app_panel"`처럼 다른 kind를 좁히는 곳이 그대로 선다.
  kind: z
    .templateLiteral(["plugin.", z.string()])
    .refine((kind) => PLUGIN_KEY.test(kind)),
  key: tabKey,
  args: jsonObjectSchema.nullable(),
});

type PluginLayout = z.infer<typeof layout>;
export const pluginKind = defineTabKind<PluginLayout>({
  kind: "plugin.*",
  layout,
  restore: (tab) => Promise.resolve({ kind: "tab", tab }),
});
