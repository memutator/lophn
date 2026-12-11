// 내장 등록 목록. `windowSlots`가 처음 쓰일 때 한 번 올린다(window-slots.ts). 자리를 registry로 옮기는 task가 한 줄씩 더한다.
// 함수인 까닭: 탭 kind와 panel의 화면들이 slot registry를 import하므로 module을 읽을 때 목록을 만들면 import가 서로 돌아 물린다.
import type { SlotRegistration } from "../../../protocol/plugins/mod.ts";
import { COMPOSER_BUILTIN_REGISTRATIONS } from "../conversation/composer/composer-slot.tsx";
import { FRAME_BUILTIN_REGISTRATIONS } from "../conversation/frame-slots.ts";
import { MENTION_BUILTIN_REGISTRATIONS } from "../conversation/mentions/builtin.ts";
import { ROW_BUILTIN_REGISTRATIONS } from "../conversation/message-list/row-slot.tsx";
import { BUILTIN_FILE_VIEWERS } from "../editor/viewers/registry.ts";
import { BUILTIN_SIDEBAR_VIEW } from "../shell/sidebar-views.ts";
import { builtinTabKindRegistrations } from "../workspace/kinds/builtin-kinds.ts";
import { builtinPanelRegistrations } from "../workspace/sidebar/builtin-panels.tsx";

export function builtinRegistrations(): readonly SlotRegistration[] {
  return [
    BUILTIN_SIDEBAR_VIEW,
    ...BUILTIN_FILE_VIEWERS,
    ...builtinTabKindRegistrations(),
    ...builtinPanelRegistrations(),
    ...FRAME_BUILTIN_REGISTRATIONS,
    ...COMPOSER_BUILTIN_REGISTRATIONS,
    ...ROW_BUILTIN_REGISTRATIONS,
    ...MENTION_BUILTIN_REGISTRATIONS,
  ];
}
