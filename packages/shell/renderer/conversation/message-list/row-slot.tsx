// 대화 줄 slot(`conversation.message`·`message_body`·`tool_row`·`surface_row`)을 내장 줄과 이어 주는 자리.
// 내장 줄은 `AgentThreadProps`의 handler와 묶음 상태를 많이 받는데 plugin이 받는 값은 strict schema라 `<Slot>` props로 같이 줄 수 없다.
// 그래서 줄의 내장 그림을 context(`BuiltinRow`)에 두고 내장 등록의 component가 그것을 낸다. plugin이 `next`를 그리면 같은 context
// 아래라 그 줄의 내장 그림이 선다. 줄마다 context 하나라 줄 안의 줄(메시지 안 본문, 본문 안 surface 줄)도 자기 그림을 읽는다.
import {
  createContext,
  type ReactElement,
  type ReactNode,
  useContext,
} from "react";

import {
  SLOTS,
  type SlotRegistration,
  type SlotSession,
} from "../../../../protocol/plugins/mod.ts";
import { Slot } from "../../plugins/slot.tsx";

type RowSlotName =
  | "conversation.message"
  | "conversation.message_body"
  | "conversation.tool_row"
  | "conversation.surface_row";

const BuiltinRow = createContext<ReactNode>(null);

/**
 * 줄 하나를 slot에 세운다. `builtin`은 그 줄의 내장 그림이다. session이 없으면 slot 없이 내장 그림만 그린다.
 * 내장 등록이 아직 없는 registry에서도 대화가 비지 않게 `fallback`에도 내장 그림을 준다.
 */
export function RowSlot({
  name,
  slotKey,
  props,
  builtin,
}: {
  name: RowSlotName;
  slotKey?: string;
  props: { item: unknown; session: SlotSession | null };
  builtin: ReactNode;
}): ReactElement {
  if (props.session === null) return <>{builtin}</>;
  if (SLOTS[name].form === "wrap") {
    return (
      <Slot name={name} props={props} fallback={builtin}>
        {builtin}
      </Slot>
    );
  }
  return (
    <BuiltinRow.Provider value={builtin}>
      <Slot
        name={name}
        props={props}
        {...(slotKey === undefined ? {} : { slotKey })}
        fallback={builtin}
      />
    </BuiltinRow.Provider>
  );
}

function BuiltinRowView(): ReactElement {
  return <>{useContext(BuiltinRow)}</>;
}

function Wrapped({ children }: { children?: ReactNode }): ReactElement {
  return <>{children}</>;
}

const builtin = (
  slot: RowSlotName,
  contribution: string,
  render: SlotRegistration["render"],
  key?: string,
): SlotRegistration => ({
  slot,
  owner: { kind: "builtin" },
  contribution,
  priority: 0,
  ...(key === undefined ? {} : { key }),
  render,
});

/** `builtins.ts`의 목록에 올린다. plugin 등록(priority 100)이 앞에 서고 `next`가 이 내장 줄을 그린다. */
export const ROW_BUILTIN_REGISTRATIONS: readonly SlotRegistration[] = [
  builtin("conversation.message", "builtin:message", BuiltinRowView),
  builtin("conversation.message_body", "builtin:message-body", Wrapped),
  builtin("conversation.tool_row", "builtin:tool-row", BuiltinRowView, "*"),
  builtin(
    "conversation.surface_row",
    "builtin:surface-row",
    BuiltinRowView,
    "*",
  ),
];
