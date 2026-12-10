// `lophn ui show|update`: coding agent(harness)가 대화에 surface를 올린다. lophn agent는 `lophn` tool로 같은 명령을 부른다(`args: ["ui","show","--input","<json>"]`).
// 검사와 저장은 core route가 한다. 이 file은 어느 대화에 올릴지만 고른다.
import { z } from "zod";
import { err, type LophnError, ok, type Result } from "../../base/mod.ts";
import {
  a2uiInputJsonSchema,
  a2uiMessageSchema,
  terminalImageUrl,
} from "../../protocol/a2ui/mod.ts";
import { acpImageUpload } from "../../protocol/acp/routes.ts";
import {
  MESSAGE_IMAGE_CALL_MAX_BYTES,
  MESSAGE_IMAGE_MAX_BYTES,
  messageImagePrepare,
  messageImageTypeOf,
} from "../../protocol/lophn-agent/message-images.ts";
import {
  SESSION_ENV_NAME,
  TERMINAL_ENV_NAME,
} from "../../protocol/lophn-agent/session-tag.ts";
import {
  SURFACE_MAX_IMAGES,
  showSurface,
  updateSurface,
} from "../../protocol/lophn-agent/ui-surfaces.ts";
import { WORKSPACE_KINDS } from "../../protocol/lophn-agent/workspaces.ts";
import { readImageFile } from "./image-file.ts";
import { type CommandContext, defineCommand } from "./types.ts";

const NO_CONVERSATION =
  "lophn ui works only in a lophn conversation: from a coding agent in a lophn terminal tab showing its chat view, or from a lophn agent";

// lophn agent의 `lophn` tool이면 부른 session, binary면 터미널 탭의 GUI 화면(탭 표지)이나 background 실행의 session이다.
function addressOf(
  ctx: CommandContext,
): Result<{ session: string } | { terminal: string }, LophnError> {
  if (ctx.caller !== undefined) return ok({ session: ctx.caller.session });
  const terminal = ctx.terminal?.env(TERMINAL_ENV_NAME);
  if (terminal?.startsWith("trm_")) return ok({ terminal });
  const session = ctx.terminal?.env(SESSION_ENV_NAME);
  if (session?.startsWith("ses_")) return ok({ session });
  return err({ code: "invalid_input", message: NO_CONVERSATION });
}

const IMAGE_ALIAS = /^lophn-image:@([a-zA-Z][a-zA-Z0-9_-]{0,31})$/;
const imageInput = z
  .array(z.string().min(1))
  .max(SURFACE_MAX_IMAGES)
  .optional();

function invalid(message: string): Result<never> {
  return err({ code: "invalid_input", message });
}

async function withImages<T extends Record<string, unknown>>(
  ctx: CommandContext,
  target: { session: string } | { terminal: string },
  image: readonly string[] | undefined,
  payload: T,
): Promise<Result<T & { images?: string[] }>> {
  const files = new Map<string, string>();
  for (const spec of image ?? []) {
    const [, name, path] =
      /^([a-zA-Z][a-zA-Z0-9_-]{0,31})=(.+)$/s.exec(spec) ?? [];
    if (name === undefined || path === undefined) {
      return invalid("--image expects name=path");
    }
    if (files.has(name)) return invalid(`duplicate image name: ${name}`);
    files.set(name, path);
  }
  const asked = new Set<string>();
  const json = JSON.stringify(payload);
  if (files.size === 0 && !json.includes("lophn-image:@")) return ok(payload);
  const substitute = (urls: ReadonlyMap<string, string>) =>
    JSON.parse(json, (_key, value: unknown) => {
      const name =
        typeof value === "string" ? IMAGE_ALIAS.exec(value)?.[1] : undefined;
      if (name === undefined) return value;
      asked.add(name);
      return urls.get(name) ?? value;
    }) as T;
  substitute(new Map());
  for (const name of asked) {
    if (!files.has(name)) return invalid(`missing --image ${name}=path`);
  }
  for (const name of files.keys()) {
    if (!asked.has(name)) return invalid(`unused --image ${name}`);
  }
  if (files.size === 0) return ok(payload);
  const urls = new Map<string, string>();
  const images: string[] = [];
  for (const [name, path] of files) {
    const terminal = "terminal" in target ? target.terminal : undefined;
    const max =
      terminal === undefined
        ? MESSAGE_IMAGE_CALL_MAX_BYTES
        : MESSAGE_IMAGE_MAX_BYTES;
    const read = await readImageFile(path, ctx, max);
    if (!read.ok) return read;
    const bytes = read.value;
    if (terminal !== undefined) {
      const type = messageImageTypeOf(bytes);
      if (type === null)
        return invalid(`image must be png, jpeg, gif or webp: ${path}`);
      if (ctx.core.upload === undefined) {
        return err({
          code: "unavailable",
          message: "coding tab image upload is unavailable",
        });
      }
      const uploaded = await ctx.core.upload(
        acpImageUpload,
        {
          terminal,
          content_type: type,
          bytes: bytes.length,
        },
        bytes,
      );
      if (!uploaded.ok) return uploaded;
      urls.set(name, terminalImageUrl(uploaded.value.path));
    } else {
      const prepared = await ctx.core.read(messageImagePrepare, {
        data_base64: bytes.toString("base64"),
      });
      if (!prepared.ok) return prepared;
      images.push(prepared.value.blob);
      urls.set(name, `lophn-image:${prepared.value.blob}`);
    }
  }
  return ok({
    ...substitute(urls),
    ...(images.length === 0 ? {} : { images }),
  });
}

const SHARED =
  ' Works in a lophn conversation: in a coding agent chat tab (its GUI) and in a background coding agent run; a plain terminal is refused with invalid_input. A lophn agent runs it through the lophn tool with --input (--input-file does not work there: the tool reads no files). The person\'s button press arrives as your next user message (a line with the button and its values, then <lophn-ui-action>); a button on an old revision or an already answered surface is locked. Repeat --image name=path to attach a local PNG, JPEG, GIF or WebP, then use "lophn-image:@name" as an Image URL in the JSON. Use Grid and Figure for photo layouts. The components are listed in catalog.md of the lophn-screens skill (a lophn agent has them in its instructions). Never ask for secrets in a surface (lophn ask secret).';

const showInput = z.strictObject({
  messages: z.array(a2uiMessageSchema).min(1),
  image: imageInput,
});

const show = defineCommand({
  name: "ui.show",
  summary:
    "Show a visual or interactive A2UI screen (charts, tables, cards, inputs) in the conversation",
  description:
    `Show an A2UI v1.0 surface in the conversation: a chart, table, status summary, diff, app component, or an interactive choice, form or confirm button. Give the input as JSON with --input '<json>' (a binary can also use --input-file <path>): {"messages":[{"version":"1.0","createSurface":{"surfaceId":"pick","catalogId":"lophn:kit:1","components":[{"id":"root","component":"Text","text":"Hello"}]}}]}. surfaceId must be new in this conversation; later messages of the same surfaceId update it. Result: {surface_id, revision}. invalid_input lists the issues with their paths.` +
    SHARED,
  input: showInput,
  inputSchema: a2uiInputJsonSchema(showInput),
  effect: "write",
  routes: [showSurface, messageImagePrepare, acpImageUpload],
  workspaces: WORKSPACE_KINDS,
  run: async (input, ctx) => {
    const at = addressOf(ctx);
    if (!at.ok) return at;
    const body = await withImages(ctx, at.value, input.image, {
      messages: input.messages,
    });
    if (!body.ok) return body;
    const shown = await ctx.core.command(
      showSurface,
      { ...at.value, ...body.value },
      { key: ctx.key },
    );
    if (!shown.ok) return shown;
    const { surface_id, revision } = shown.value;
    return ok({
      summary: `showed surface ${surface_id} (revision ${revision})`,
      content: { surface_id, revision },
    });
  },
});

const updateInput = z.strictObject({
  surface_id: updateSurface.input.shape.surface_id,
  components: updateSurface.input.shape.components,
  data: updateSurface.input.shape.data,
  image: imageInput,
});

const update = defineCommand({
  name: "ui.update",
  summary: "Send a new revision of a surface you showed",
  description:
    `Send a new revision of a surface: components (replace or add by id) and/or data ({"path": "/json/pointer", "value": ...}; null deletes the key; without path it replaces the whole data model). Give the JSON with --input (a binary can also use --input-file <path>): lophn ui update pick --input '{"data":{"path":"/choice","value":"b"}}'. The person's screen shows only the latest revision. Result: {surface_id, revision}.` +
    SHARED,
  input: updateInput,
  inputSchema: a2uiInputJsonSchema(updateInput),
  positional: ["surface_id"],
  effect: "write",
  routes: [updateSurface, messageImagePrepare, acpImageUpload],
  workspaces: WORKSPACE_KINDS,
  run: async (input, ctx) => {
    const at = addressOf(ctx);
    if (!at.ok) return at;
    const { image, ...payload } = input;
    const body = await withImages(ctx, at.value, image, payload);
    if (!body.ok) return body;
    const updated = await ctx.core.command(
      updateSurface,
      { ...at.value, ...body.value },
      { key: ctx.key },
    );
    if (!updated.ok) return updated;
    const { surface_id, revision } = updated.value;
    return ok({
      summary: `updated surface ${surface_id} (revision ${revision})`,
      content: { surface_id, revision },
    });
  },
});

export const UI_COMMANDS = [show, update];
