// 대화 화면의 틀 slot 넷(머리 단추, dock card, composer pill, 상태 줄)에 plugin이 서는 모양. 화면은 renderer의 AgentView 그대로이고
// gallery는 slot registry에 값 등록 둘과 component 등록 하나를 올리고 core의 `plugins/values` 답만 가짜로 준다.
// 값 등록은 실제 `valueConverter`, component 등록은 실제 `CONVERTERS.component`로 만든다.
import { Button } from "@lophn/ui/primitives";
import { useMemo, useState } from "react";
import { KIT_CATALOG_ID } from "../../../../../packages/protocol/a2ui/mod.ts";
import type {
  PluginValue,
  SlotSession,
  ValuePlace,
} from "../../../../../packages/protocol/plugins/mod.ts";
import { pluginsValues } from "../../../../../packages/protocol/plugins/mod.ts";
import {
  createFakeAgentTabSource,
  SESSION_MAIN,
} from "../../../../../packages/shell/renderer/conversation/agent-tab-fake-source.ts";
import { AgentView } from "../../../../../packages/shell/renderer/conversation/agent-view.tsx";
import { DraftStore } from "../../../../../packages/shell/renderer/conversation/drafts.ts";
import { createEventClient } from "../../../../../packages/shell/renderer/desktop/connection/events/client.ts";
import {
  createFakeSource,
  fakeAnswer,
} from "../../../../../packages/shell/renderer/desktop/connection/events/fake-source.ts";
import { EventsProvider } from "../../../../../packages/shell/renderer/desktop/connection/events/hooks.tsx";
import { builtinRegistrations } from "../../../../../packages/shell/renderer/plugins/builtins.ts";
import { CONVERTERS } from "../../../../../packages/shell/renderer/plugins/converters.ts";
import { createSlotRegistry } from "../../../../../packages/shell/renderer/plugins/registry.ts";
import { SlotRegistryProvider } from "../../../../../packages/shell/renderer/plugins/slot.tsx";
import { valueConverter } from "../../../../../packages/shell/renderer/plugins/value-place.tsx";

const noop = () => {};
const SHA = "a".repeat(64);
const AT = "2026-11-30T09:00:00.000Z";

const surface = (components: readonly Record<string, unknown>[]) => [
  {
    version: "1.0",
    createSurface: {
      surfaceId: "value",
      catalogId: KIT_CATALOG_ID,
      components,
    },
  },
];

const value = (
  plugin: string,
  contribution: string,
  place: ValuePlace,
  components: readonly Record<string, unknown>[],
): PluginValue => ({
  owner: { kind: "plugin", plugin },
  contribution,
  place,
  target: { session: SESSION_MAIN },
  surface: surface(components),
  at: AT,
});

const VALUES: readonly PluginValue[] = [
  value("github", "pr", "header_button", [
    {
      id: "root",
      component: "Button",
      child: "label",
      action: { event: { name: "open", context: {} } },
    },
    { id: "label", component: "Text", text: "Open PR" },
  ]),
  value("usage", "limit", "dock_card", [
    { id: "root", component: "Card", child: "row" },
    { id: "row", component: "Row", children: ["mark", "text"] },
    { id: "mark", component: "StatusMark", tone: "warning", label: "" },
    {
      id: "text",
      component: "Text",
      text: "Weekly limit · 62% used · resets 18:00",
    },
  ]),
  value("usage", "cost", "composer_pill", [
    { id: "root", component: "Text", text: "$0.42" },
  ]),
  value("github", "ci", "status_item", [
    { id: "root", component: "StatusMark", tone: "good", label: "CI" },
  ]),
];

// plugin의 ui module이 낸 component다. 받는 값은 `{session, settings}`다.
function Deploy({ session }: { session: SlotSession }) {
  return (
    <Button size="sm" variant="ghost" title={session.id}>
      Deploy
    </Button>
  );
}

function registry() {
  const made = createSlotRegistry({
    report: noop,
    builtins: builtinRegistrations,
  });
  const ctx = (plugin: string, name: string) => ({
    plugin,
    name,
    sha256: SHA,
    exportOf: () => Deploy,
  });
  made.replacePlugin("usage", [
    ...valueConverter(
      { kind: "value", id: "limit", place: "dock_card", title: "Limit" },
      ctx("usage", "Usage"),
    ),
    ...valueConverter(
      { kind: "value", id: "cost", place: "composer_pill", title: "Cost" },
      ctx("usage", "Usage"),
    ),
  ]);
  made.replacePlugin("github", [
    ...valueConverter(
      { kind: "value", id: "pr", place: "header_button", title: "PR" },
      ctx("github", "GitHub"),
    ),
    ...valueConverter(
      { kind: "value", id: "ci", place: "status_item", title: "CI" },
      ctx("github", "GitHub"),
    ),
    ...CONVERTERS.component!(
      {
        kind: "component",
        id: "deploy",
        slot: "conversation.header_button",
        export: "Deploy",
        priority: 100,
      },
      ctx("github", "GitHub"),
    ),
  ]);
  return made;
}

export function PluginFrameScene() {
  const source = useMemo(
    () => createFakeAgentTabSource({ scene: "harness" }),
    [],
  );
  const [drafts] = useState(() => new DraftStore());
  const [slots] = useState(registry);
  const [client] = useState(() =>
    createEventClient(
      createFakeSource({
        snapshots: [],
        consents: [],
        answers: [
          fakeAnswer(pluginsValues, ({ place }) => ({
            values: VALUES.filter(
              (one) => place === undefined || one.place === place,
            ),
          })),
        ],
      }),
    ),
  );
  const [session, setSession] = useState<string | null>(SESSION_MAIN);
  return (
    <SlotRegistryProvider registry={slots}>
      <EventsProvider client={client}>
        <div
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            flexDirection: "column",
            background: "var(--color-surface-base)",
          }}
        >
          <AgentView
            source={source}
            drafts={drafts}
            session={session}
            onSessionChange={setSession}
            host={{
              openForked: setSession,
              workspace: { kind: "project", id: "prj_phroner" },
            }}
            now={() => Date.parse("2026-11-30T09:02:00.000Z")}
          />
        </div>
      </EventsProvider>
    </SlotRegistryProvider>
  );
}
