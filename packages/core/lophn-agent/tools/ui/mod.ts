import { err, ok, type LophnError, type Result } from "../../../../base/mod.ts";
import { a2uiMessageSchema } from "../../../../protocol/a2ui/mod.ts";
import {
  showSurface,
  updateSurface,
} from "../../../../protocol/lophn-agent/ui-surfaces.ts";
import { commandOf, defineTool, fitted, type ToolDefinition } from "../spi.ts";
import { z } from "zod";

// 명령 표의 `ui.show`·`ui.update`(`lophn ui show|update`)도 같은 workspace 종류의 tool 정의라 wire 이름이 겹치지 않게 tool은 `_surface`를 붙인다.
// A2UI 메시지의 속성에는 JSON Schema로 못 쓰는 검사(custom)가 있어 model에 보이는 schema는 손으로 쓰고, 실행 전 검사는 `input`이 한다.
// route가 `invalid_input`에 싣는 `details.issues`를 model이 읽게 message 뒤에 줄로 붙인다(tool 결과는 message만 싣는다).
function withIssues(error: LophnError): Result<never> {
  const issues = error.details?.issues;
  if (error.code !== "invalid_input" || !Array.isArray(issues)) {
    return err(error);
  }
  const lines = issues.map(
    (issue: { path: string; message: string }) =>
      `${issue.path}: ${issue.message}`,
  );
  return err({ ...error, message: `${error.message}\n${lines.join("\n")}` });
}

const SHARED =
  " The conversation shows it as a screen. The person's button press comes back as your next user message in <lophn-ui-action>; the values they typed are in its body. A button that was answered or whose surface has a newer revision is locked. Never ask for a secret here (use `lophn ask secret`), and put long text to read in an artifact. The components, functions and rules are in your instructions.";

export const UI_TOOLS: readonly ToolDefinition[] = [
  defineTool({
    name: "ui.show_surface",
    input: z.strictObject({
      messages: z.array(a2uiMessageSchema).min(1),
    }),
    inputSchema: {
      type: "object",
      properties: {
        messages: { type: "array", minItems: 1, items: { type: "object" } },
      },
      required: ["messages"],
      additionalProperties: false,
    },
    routes: [showSurface],
    description:
      "Show a surface (an A2UI v1.0 screen) in the conversation: a choice to pick, a table to compare, values to correct, or a confirm button. messages starts with createSurface and may continue with updates of the same surfaceId; the surfaceId must be new in this conversation." +
      SHARED,
    effect: "read",
    handler: async (input, ctx) => {
      const shown = await commandOf(
        ctx.core,
        showSurface,
        { session: ctx.session, messages: input.messages },
        {},
        ctx.tool_call,
      );
      if (!shown.ok) return withIssues(shown.error);
      const { surface_id, revision } = shown.value;
      return ok(
        fitted(`showed surface ${surface_id} (revision ${revision})`, {
          surface_id,
          revision,
        }),
      );
    },
  }),
  defineTool({
    name: "ui.update_surface",
    input: z.strictObject({
      surface_id: updateSurface.input.shape.surface_id,
      components: updateSurface.input.shape.components,
      data: updateSurface.input.shape.data,
    }),
    inputSchema: {
      type: "object",
      properties: {
        surface_id: { type: "string" },
        components: { type: "array", minItems: 1, items: { type: "object" } },
        data: {
          type: "object",
          properties: { path: { type: "string" }, value: {} },
          required: ["value"],
          additionalProperties: false,
        },
      },
      required: ["surface_id"],
      additionalProperties: false,
    },
    routes: [updateSurface],
    description:
      "Send a new revision of a surface you showed with ui.show_surface: components (replace or add by id) and/or data (value at a JSON pointer path, null deletes the key; without path it replaces the whole data model). The person's screen shows only the latest revision." +
      SHARED,
    effect: "read",
    handler: async (input, ctx) => {
      const updated = await commandOf(
        ctx.core,
        updateSurface,
        { session: ctx.session, ...input },
        {},
        ctx.tool_call,
      );
      if (!updated.ok) return withIssues(updated.error);
      const { surface_id, revision } = updated.value;
      return ok(
        fitted(`updated surface ${surface_id} (revision ${revision})`, {
          surface_id,
          revision,
        }),
      );
    },
  }),
];
