import { z } from "zod";
import { CONTRIBUTION_ID } from "../apps/declaration/types.ts";
import { appIdSchema } from "../projects/values.ts";

// declaration.ts가 다시 내보낸다. slot·값·실패 file이 declaration.ts를 import하면 서로 돌아 물리므로 식별자만 따로 둔다.

// 폴더 이름과 같다. 설정 항목 id 규칙(`SETTING_ENTRY_ID`) 안이다.
export const PLUGIN_ID = /^[a-z][a-z0-9-]{0,63}$/;
// 한 주인 안에서 하나다.
export { CONTRIBUTION_ID };
// ui 입구 module의 named export 이름이다.
export const EXPORT_NAME = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

export const pluginIdSchema = z.string().regex(PLUGIN_ID);
export const pluginEntryIdSchema = z.union([pluginIdSchema, appIdSchema]);
export type PluginId = z.infer<typeof pluginIdSchema>;

export const contributionIdSchema = z.string().regex(CONTRIBUTION_ID);
export type ContributionId = z.infer<typeof contributionIdSchema>;

export const exportNameSchema = z.string().regex(EXPORT_NAME);
export type ExportName = z.infer<typeof exportNameSchema>;
