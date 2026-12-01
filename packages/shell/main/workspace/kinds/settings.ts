// settings 탭 kind. 어느 workspace에서든 desk마다 하나이고, layout 파일에는 열어 둔 항목(pane)만 남긴다.
import { z } from "zod";

import { defineTabKind } from "./kind.ts";
import { tabKey } from "./values.ts";

const layout = z.strictObject({
  kind: z.literal("settings"),
  key: tabKey,
  pane: z.string().min(1).max(64).optional(),
});

type Layout = z.infer<typeof layout>;

export const settingsKind = defineTabKind<Layout>({
  kind: "settings",
  layout,
  restore: (tab) => Promise.resolve({ kind: "tab", tab }),
});
