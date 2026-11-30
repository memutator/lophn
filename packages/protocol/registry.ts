import { HARNESS_CATALOG_ROUTES } from "./acp/harness-catalog.ts";
import { mentionsSearch } from "./acp/mentions.ts";
import {
  acpDraft,
  acpImageRead,
  acpImageUpload,
  acpSend,
  acpSnapshot,
  acpToolBodyRead,
  acpWidgetRead,
} from "./acp/routes.ts";
import { ALWAYS_ON_ROUTES } from "./always-on/mod.ts";
import { CODING_AGENT_ROUTES } from "./coding-agent/coding-agents.ts";
import { CODING_RELAY_ROUTES } from "./coding-agent/relay.ts";
import { TERMINAL_VIEW_ROUTES } from "./coding-agent/terminal-view.ts";
import { TERMINAL_ROUTES } from "./coding-agent/terminals.ts";
import { SETTINGS_FILE_ROUTES } from "./config/file.ts";
import {
  DIAGNOSTIC_ROUTES,
  DIAGNOSTIC_STATUS_ROUTES,
} from "./diagnostics/diagnostics.ts";
import { eventsList } from "./events/events.ts";
import { sessionSnapshotsList } from "./events/snapshot.ts";
import { FOLDER_ROUTES } from "./folder/mod.ts";
import { A2A_LIST_ROUTES } from "./lophn-agent/a2a.ts";
import { PAGE_VIEW_ROUTES } from "./lophn-agent/page-view.ts";
import { MACHINE_ROUTES } from "./machine/mod.ts";
import {
  pluginsAttachmentResolve,
  pluginsAttachmentSearch,
  pluginsBundle,
  pluginsFailures,
  pluginsList,
  pluginsLogs,
  pluginsSlots,
  pluginsStatus,
  pluginsValues,
} from "./plugins/routes.ts";
import { CARRY_ROUTES, carryStatus } from "./remote/carry.ts";
import { BROWSER_VAULT_ROUTES } from "./secrets/browser-vault.ts";
import { LOGIN_ROUTES } from "./secrets/logins.ts";
import { SECRET_FILE_ROUTES } from "./secrets/secret-file.ts";
import {
  commandsResult,
  identityCurrent,
  platformHealth,
  platformStatus,
} from "./server/routes.ts";
import { BLOB_ROUTES } from "./storage/blob.ts";

// 지금 있는 route. 다른 파일의 route 배열(BLOB_ROUTES 등)도 여기로 모은다.
// approvals의 route는 core 등록(`core/approvals/registration.ts`)이 낸다. 여기 두면 겹친다.
export const ROUTES = [
  // plugin의 read는 core wiring이 메모리에서 답한다. memory route는 `core/plugins/registration.ts`가 낸다.
  pluginsList,
  pluginsStatus,
  pluginsFailures,
  pluginsLogs,
  pluginsSlots,
  pluginsValues,
  pluginsBundle,
  pluginsAttachmentSearch,
  pluginsAttachmentResolve,
  platformStatus,
  platformHealth,
  identityCurrent,
  commandsResult,
  eventsList,
  sessionSnapshotsList,
  acpSnapshot,
  acpDraft,
  mentionsSearch,
  acpSend,
  acpToolBodyRead,
  acpImageUpload,
  acpImageRead,
  acpWidgetRead,
  ...CODING_RELAY_ROUTES,
  ...CODING_AGENT_ROUTES,
  ...HARNESS_CATALOG_ROUTES,
  ...TERMINAL_VIEW_ROUTES,
  ...TERMINAL_ROUTES,
  ...PAGE_VIEW_ROUTES,
  ...BLOB_ROUTES,
  ...DIAGNOSTIC_ROUTES,
  ...SETTINGS_FILE_ROUTES,
  ...SECRET_FILE_ROUTES,
  ...LOGIN_ROUTES,
  ...BROWSER_VAULT_ROUTES,
  ...DIAGNOSTIC_STATUS_ROUTES,
  ...MACHINE_ROUTES,
  ...A2A_LIST_ROUTES,
  ...ALWAYS_ON_ROUTES,
  ...FOLDER_ROUTES,
  ...CARRY_ROUTES,
  carryStatus,
] as const;

// 지금 있는 event. platform 소유 event는 settings에서 시작한다.
