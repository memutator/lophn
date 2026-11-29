// 창 하나의 slot registry. 창 하나가 renderer realm 하나라서 module 값으로 둔다(AGENTS.md "전역 mutable 상태" 예외).
// 탭 kind 표처럼 React 밖에서 읽는 곳이 있어서 hook이 아닌 module 값이다. test와 gallery는 `createSlotRegistry()`로 따로 만든다.
import { builtinRegistrations } from "./builtins.ts";
import { createSlotRegistry, type SlotRegistry } from "./registry.ts";
import { reportFailure } from "./report.ts";

export const windowSlots: SlotRegistry = createSlotRegistry({
  report: reportFailure,
  builtins: builtinRegistrations,
});
