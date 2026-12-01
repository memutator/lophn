import {
  type AppearanceApi,
  THEMES_FOLDER_CHANNEL,
  WINDOW_MATERIAL_CHANGED_CHANNEL,
  WINDOW_MATERIAL_CHANNEL,
  type WindowMaterialStatus,
} from "../ipc/appearance.ts";
import type { BrowserTransport } from "./browser-api.ts";

export function createAppearanceApi(
  transport: BrowserTransport,
): AppearanceApi {
  return Object.freeze({
    openThemesFolder() {
      void transport.invoke(THEMES_FOLDER_CHANNEL).catch(() => {});
    },
    async windowMaterial() {
      const reply = (await transport
        .invoke(WINDOW_MATERIAL_CHANNEL)
        .catch(() => undefined)) as
        | { ok: true; value: WindowMaterialStatus }
        | { ok: false }
        | undefined;
      return reply?.ok ? reply.value : undefined;
    },
    onWindowMaterialChanged(listener) {
      const callback = (_event: unknown, payload: unknown) => {
        listener(payload as WindowMaterialStatus);
      };
      transport.on(WINDOW_MATERIAL_CHANGED_CHANNEL, callback);
      return () =>
        transport.removeListener(WINDOW_MATERIAL_CHANGED_CHANNEL, callback);
    },
  } satisfies AppearanceApi);
}
