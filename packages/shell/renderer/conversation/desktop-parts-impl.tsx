// desktop host가 Agent 화면에 주는 조각(`DesktopParts`). desktop host만 import한다.
import {
  enterSecret,
  providerSecretName,
  windowLinkOpener,
  windowSecretInputOpener,
} from "../desktop/settings/core-call.ts";
import type { DesktopParts } from "./desktop-parts.ts";
import { AppComponentView } from "./message-list/app-component.tsx";
import { MermaidBlock } from "./message-list/mermaid-block.tsx";

export const desktopParts: DesktopParts = {
  Diagram: MermaidBlock,
  AppComponent: AppComponentView,
  linkOpener: windowLinkOpener,
  enterProviderKey: (provider, machine) =>
    void enterSecret(windowSecretInputOpener(machine), {
      name: providerSecretName(provider.id),
      purpose: "provider",
      subject: provider.name,
    }),
};
