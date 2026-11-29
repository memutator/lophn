// 내장 등록 목록. `windowSlots`가 처음 쓰일 때 한 번 올린다(registry.ts). 자리를 registry로 옮기는 task가 한 줄씩 더한다.
import type { SlotRegistration } from "../../../protocol/plugins/mod.ts";
import { BUILTIN_FILE_VIEWERS } from "../editor/viewers/registry.ts";
import { BUILTIN_SIDEBAR_VIEW } from "../shell/sidebar-views.ts";

export const BUILTIN_REGISTRATIONS: readonly SlotRegistration[] = [
  BUILTIN_SIDEBAR_VIEW,
  ...BUILTIN_FILE_VIEWERS,
];
