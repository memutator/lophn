import type { z } from "zod";
import { err, ok, type Result } from "../../../base/mod.ts";
import {
  A2UI_VERSION,
  type A2uiComponent,
  type A2uiMessage,
  appCatalogId,
  appOfCatalog,
  type Catalog,
  type CheckOptions,
  checkSurface,
  childRefsOf,
  foldSurface,
  KIT_CATALOG_ID,
  normalizeSurface,
  type SurfaceState,
  surfaceImageSources,
} from "../../../protocol/a2ui/mod.ts";
import {
  type AcpSurface,
  APP_CARD_SURFACE_PREFIX,
} from "../../../protocol/acp/items.ts";
import type { Id } from "../../../protocol/base/ids.ts";
import type {
  JsonObject,
  JsonValue,
} from "../../../protocol/base/json-values.ts";
import type { messageContentSchema } from "../../../protocol/lophn-agent/message-content.ts";
import {
  type ContentBlock,
  contentOfBlocks,
} from "../../../protocol/lophn-agent/mod.ts";
import type {
  showSurface,
  updateSurface,
} from "../../../protocol/lophn-agent/ui-surfaces.ts";
import type { Input } from "../../../protocol/server/mod.ts";
import type { UiActionInput } from "../../router/ports.ts";

// surface를 저장하는 본문과 검사 입력을 만드는 순수 함수들이다. 준비 단계(wiring)와 writer command가 같은 함수를 써서
// 같은 값에서 같은 bytes(hash)를 만든다.

export function appCardSurface(
  message: string,
  index: number,
  part: Pick<
    Extract<
      z.infer<typeof messageContentSchema>["parts"][number],
      { kind: "app_card" }
    >,
    "app" | "view" | "params"
  >,
): AcpSurface {
  const surfaceId = `${APP_CARD_SURFACE_PREFIX}${message}-${index}`;
  const props = Object.fromEntries(
    Object.entries(part.params ?? {}).filter(
      ([key]) => key !== "id" && key !== "component" && !key.startsWith("@"),
    ),
  );
  return {
    surface_id: surfaceId,
    revision: 1,
    messages: [
      {
        version: A2UI_VERSION,
        createSurface: {
          surfaceId,
          catalogId: appCatalogId(part.app as Id<"app">),
          components: [{ id: "root", component: part.view, ...props }],
          dataModel: {},
        },
      },
    ],
  };
}

/** 판 하나의 저장 본문. `messages`는 `normalizeSurface`의 결과다. */
export function surfaceContent(
  surfaceId: string,
  revision: number,
  messages: readonly A2uiMessage[],
) {
  return {
    schema_version: 1 as const,
    parts: [
      {
        kind: "ui_surface" as const,
        surface_id: surfaceId,
        revision,
        messages: [...messages],
      },
    ],
  };
}

/** 사람 메시지의 저장 본문: 글 block 뒤에 `ui_action` part 하나. */
export function actionContent(
  blocks: readonly ContentBlock[],
  action: UiActionInput,
) {
  const content = contentOfBlocks(blocks);
  return {
    ...content,
    parts: [
      ...content.parts,
      {
        kind: "ui_action" as const,
        surface_id: action.surface,
        revision: action.revision,
        component: action.component,
        action: action.action,
        context: action.context,
      },
    ],
  };
}

/** 저장된 판(JSON 글)을 접을 base로 되돌린다. */
export function parseStored(messages: string): readonly A2uiMessage[] {
  return JSON.parse(messages) as A2uiMessage[];
}

type SurfaceInput = Input<typeof showSurface> | Input<typeof updateSurface>;

/** 마지막 판. 접기와 판 번호의 base다. */
export type SurfaceBase = { revision: number; state: SurfaceState };

export function baseOf(
  revision: number,
  messages: readonly A2uiMessage[],
): SurfaceBase | null {
  const folded = foldSurface(messages);
  return folded.ok ? { revision, state: folded.value } : null;
}

/**
 * 요청을 마지막 판에 접고 검사해 다음 판을 만든다. ledger 준비 단계, writer command, GUI 길이 같은 함수를 써서
 * 같은 값에서 같은 판이 나온다.
 */
export function nextSurface(
  input: SurfaceInput,
  base: SurfaceBase | null,
  catalogs: readonly Catalog[],
  media: Pick<CheckOptions, "images" | "terminalImages"> = {},
): Result<{
  surface_id: string;
  revision: number;
  messages: A2uiMessage[];
}> {
  const update = "surface_id" in input;
  const surfaceId = update ? input.surface_id : showSurfaceId(input);
  if (update && base === null) {
    return err({ code: "not_found", message: "surface not found" });
  }
  if (!update && base !== null) {
    return err({ code: "conflict", message: "the surface already exists" });
  }
  if (!update && surfaceId?.startsWith(APP_CARD_SURFACE_PREFIX)) {
    return err({
      code: "invalid_input",
      message: "surface id is reserved for saved app cards",
      details: {
        issues: [
          {
            path: "messages[0].createSurface.surfaceId",
            message: "reserved surface id",
          },
        ],
      },
    });
  }
  const checked = checkSurface(
    "messages" in input
      ? input.messages
      : [
          ...(input.components === undefined
            ? []
            : [
                {
                  version: A2UI_VERSION,
                  updateComponents: {
                    surfaceId,
                    components: input.components,
                  },
                },
              ]),
          ...(input.data === undefined
            ? []
            : [
                {
                  version: A2UI_VERSION,
                  updateDataModel: {
                    surfaceId,
                    ...(input.data.path === undefined
                      ? {}
                      : { path: input.data.path }),
                    value: input.data.value,
                  },
                },
              ]),
        ],
    {
      catalogs,
      ...(base === null ? {} : { base: base.state }),
      ...media,
      ...(input.images === undefined
        ? {}
        : {
            images: (hash: string) =>
              input.images?.includes(hash) === true ||
              media.images?.(hash) === true,
          }),
    },
  );
  if (!checked.ok) return checked;
  const messages = normalizeSurface(checked.value);
  const hashes = input.images ?? [];
  const sources = hashes.length === 0 ? [] : surfaceImageSources(messages);
  for (const hash of hashes) {
    if (!sources.includes(hash)) {
      return err({
        code: "invalid_input",
        message: `the surface does not reference attached image ${hash}`,
      });
    }
  }
  return ok({
    surface_id: checked.value.surfaceId,
    revision: (base?.revision ?? 0) + 1,
    messages,
  });
}

/** `ShowSurface`의 첫 메시지가 가리키는 surface id. 없으면 null이다(검사가 이유를 낸다). */
export function showSurfaceId(input: Input<typeof showSurface>): string | null {
  const first = input.messages[0] as Record<string, unknown> | undefined;
  const create = first?.["createSurface"] as
    | { surfaceId?: unknown }
    | undefined;
  return typeof create?.surfaceId === "string" ? create.surfaceId : null;
}

// ---- redaction ----

type RedactText = (text: string) => string | null;
const FAILED = Symbol("redaction did not finish");

// 값 안 글을 모두 거친다(key와 구조는 그대로). 끝내지 못하면 FAILED를 던진다.
function redactAll(redact: RedactText, value: unknown): unknown {
  if (typeof value === "string") {
    const out = redact(value);
    if (out === null) throw FAILED;
    return out;
  }
  if (Array.isArray(value)) return value.map((one) => redactAll(redact, one));
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, one]) => [key, redactAll(redact, one)]),
    );
  }
  return value;
}

// 구조를 가리키는 글은 거치지 않는다: 바꾸면 surface가 깨진다. 부품 id·이름·catalog, `@path`·`@call`, template의 자식 id, 그림 주소.
const STRUCTURAL = new Set([
  "id",
  "component",
  "@catalogId",
  "catalogId",
  "@path",
  "@call",
  "componentId",
  "url",
  "posterUrl",
]);

function redactComponent(
  redact: RedactText,
  component: A2uiComponent,
  catalogId: string,
  catalogs: readonly Catalog[],
): A2uiComponent {
  if (appOfCatalog(component["@catalogId"] ?? catalogId) !== undefined) {
    const { id, component: name, "@catalogId": own, ...props } = component;
    return {
      ...(redactAll(redact, props) as JsonObject),
      id,
      component: name,
      ...(own === undefined ? {} : { "@catalogId": own }),
    };
  }
  const childAt = new Set(
    childRefsOf(component, catalogId, catalogs).map((ref) => ref.at),
  );
  const walk = (value: unknown, at: string, key: string): unknown => {
    if (typeof value === "string") {
      return STRUCTURAL.has(key) || childAt.has(at)
        ? value
        : redactAll(redact, value);
    }
    if (Array.isArray(value)) {
      return value.map((one, index) => walk(one, `${at}[${index}]`, key));
    }
    if (value !== null && typeof value === "object") {
      return Object.fromEntries(
        Object.entries(value).map(([name, one]) => [
          name,
          walk(one, at === "" ? name : `${at}.${name}`, name),
        ]),
      );
    }
    return value;
  };
  return walk(component, "", "") as A2uiComponent;
}

function guarded<T>(run: () => T): T | null {
  try {
    return run();
  } catch (thrown) {
    if (thrown === FAILED) return null;
    throw thrown;
  }
}

/**
 * A2UI 메시지 안 글 값을 redaction한다(`ShowSurface` 입력과 ACP로 내보내는 판). 안전화를 끝내지 못하면 null이다.
 * `catalogId`는 부품의 자식 id를 가르는 surface의 catalog다. 메시지 안 `createSurface`가 있으면 그것이 이긴다.
 */
export function redactMessages(
  redact: RedactText,
  messages: readonly A2uiMessage[],
  catalogId: string,
  catalogs: readonly Catalog[],
): A2uiMessage[] | null {
  return guarded(() => {
    const created = messages.find((message) => "createSurface" in message);
    const at =
      created !== undefined && "createSurface" in created
        ? (created.createSurface.catalogId ?? KIT_CATALOG_ID)
        : catalogId;
    const components = (list: readonly A2uiComponent[]) =>
      list.map((one) => redactComponent(redact, one, at, catalogs));
    return messages.map((message): A2uiMessage => {
      if ("createSurface" in message) {
        const { createSurface: create } = message;
        return {
          ...message,
          createSurface: {
            ...create,
            ...(create.components === undefined
              ? {}
              : { components: components(create.components) }),
            ...(create.dataModel === undefined
              ? {}
              : {
                  dataModel: redactAll(redact, create.dataModel) as JsonObject,
                }),
            ...(create.metadata === undefined
              ? {}
              : {
                  metadata: redactAll(
                    redact,
                    create.metadata,
                  ) as typeof create.metadata,
                }),
          },
        };
      }
      if ("updateComponents" in message) {
        const update = message.updateComponents;
        return {
          ...message,
          updateComponents: {
            ...update,
            components: components(update.components),
          },
        };
      }
      if ("updateDataModel" in message) {
        const update = message.updateDataModel;
        return {
          ...message,
          updateDataModel: {
            ...update,
            ...(update.value === undefined
              ? {}
              : { value: redactAll(redact, update.value) as JsonValue }),
          },
        };
      }
      return message;
    });
  });
}

/** `UpdateSurface` 입력의 글 값을 redaction한다. 끝내지 못하면 null이다. */
export function redactUpdate(
  redact: RedactText,
  input: Input<typeof updateSurface>,
  catalogId: string,
  catalogs: readonly Catalog[],
): Input<typeof updateSurface> | null {
  return guarded(() => ({
    ...input,
    ...(input.components === undefined
      ? {}
      : {
          components: input.components.map((one) =>
            redactComponent(redact, one, catalogId, catalogs),
          ),
        }),
    ...(input.data === undefined
      ? {}
      : {
          data: {
            ...input.data,
            value: redactAll(redact, input.data.value) as JsonValue,
          },
        }),
  }));
}
