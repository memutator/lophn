// 대화 줄 slot(`conversation.message`·`message_body`·`tool_row`·`surface_row`)에 넘기는 값. 화면용으로 줄인 줄(`ThreadMessage`,
// `ToolCallView`)이 아니라 ACP 항목 그대로다. `next`·`children`·`settings`는 `<Slot>`이 얹는다.
import type {
  AcpMessageItem,
  AcpToolItem,
} from "../../../../protocol/acp/mod.ts";
import type {
  SlotSession,
  SurfaceRowItem,
} from "../../../../protocol/plugins/mod.ts";
import type { BodyPart } from "../agent-tab-source.ts";

// session이 null이면(아직 만들지 않은 새 session) `RowSlot`이 slot 없이 내장 줄만 그린다.
export function messageRowProps(
  item: AcpMessageItem,
  session: SlotSession | null,
) {
  return { item, session };
}

export function toolRowProps(item: AcpToolItem, session: SlotSession | null) {
  return { item, session };
}

/** 본문의 `ui_surface`·`harness_widget` part 하나. 다른 part는 surface 줄이 아니라 null이다. */
export function surfaceRowItem(
  message: string,
  part: BodyPart,
): SurfaceRowItem | null {
  switch (part.kind) {
    case "ui_surface":
      return { kind: "ui_surface", message, surface: part.surface };
    case "harness_widget":
      return {
        kind: "harness_widget",
        message,
        widget: { path: part.path, title: part.title },
      };
    default:
      return null;
  }
}
