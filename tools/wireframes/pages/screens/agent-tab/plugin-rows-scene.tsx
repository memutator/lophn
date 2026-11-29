// 대화 줄 slot(메시지 본문, tool 줄, surface 줄)에 plugin이 서는 모양. 화면은 renderer의 AgentView 그대로이고 gallery는 slot registry에
// component 등록 셋을 `CONVERTERS.component`로 올린다. 줄마다 plugin 등록이 앞에 서고 안에서 `next`(내장 줄)를 그린다.
import { type ComponentType, type ReactNode, useMemo, useState } from "react";
import type { AcpMessageItem } from "../../../../../packages/protocol/acp/mod.ts";
import {
  type AgentTabScene,
  createFakeAgentTabSource,
  SESSION_MAIN,
} from "../../../../../packages/shell/renderer/conversation/agent-tab-fake-source.ts";
import { AgentView } from "../../../../../packages/shell/renderer/conversation/agent-view.tsx";
import { DraftStore } from "../../../../../packages/shell/renderer/conversation/drafts.ts";
import { createEventClient } from "../../../../../packages/shell/renderer/desktop/connection/events/client.ts";
import { createFakeSource } from "../../../../../packages/shell/renderer/desktop/connection/events/fake-source.ts";
import { EventsProvider } from "../../../../../packages/shell/renderer/desktop/connection/events/hooks.tsx";
import { builtinRegistrations } from "../../../../../packages/shell/renderer/plugins/builtins.ts";
import { CONVERTERS } from "../../../../../packages/shell/renderer/plugins/converters.ts";
import { createSlotRegistry } from "../../../../../packages/shell/renderer/plugins/registry.ts";
import { SlotRegistryProvider } from "../../../../../packages/shell/renderer/plugins/slot.tsx";

const noop = () => {};
const SHA = "a".repeat(64);

const head = {
  margin: 0,
  padding: "2px 8px",
  fontSize: 12,
  color: "var(--color-text-muted)",
  background: "var(--color-surface-muted)",
} as const;

// plugin의 ui module이 낸 component다. 안에서 내장 줄을 `next`로 그린다.
function Framed({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div
      style={{
        border: "1px solid var(--color-border-subtle)",
        borderRadius: 8,
        overflow: "hidden",
      }}
    >
      <p style={head}>{title}</p>
      <div style={{ padding: 4 }}>{children}</div>
    </div>
  );
}

function ReviewedToolRow({ next: Next }: { next: ComponentType }) {
  return (
    <Framed title="Reviewed by plugin">
      <Next />
    </Framed>
  );
}

// 본문 wrap에는 `when`이 없어(chain만 받는다) component가 agent의 말만 고른다.
function BodyTag({
  item,
  children,
}: {
  item: AcpMessageItem;
  children?: ReactNode;
}) {
  if (item.actor !== "agent") return <>{children}</>;
  return (
    <div>
      <p style={{ ...head, background: "none", padding: 0 }}>
        Checked by plugin
      </p>
      {children}
    </div>
  );
}

function SurfaceFrame({ next: Next }: { next: ComponentType }) {
  return (
    <Framed title="Surface from plugin">
      <Next />
    </Framed>
  );
}

const EXPORTS: Record<string, unknown> = {
  ReviewedToolRow,
  BodyTag,
  SurfaceFrame,
};

function registry() {
  const made = createSlotRegistry({
    report: noop,
    builtins: builtinRegistrations,
  });
  const ctx = {
    plugin: "review",
    name: "Review",
    sha256: SHA,
    exportOf: (name: string) => EXPORTS[name],
  };
  const component = (
    id: string,
    slot:
      | "conversation.tool_row"
      | "conversation.message_body"
      | "conversation.surface_row",
    exported: string,
    key?: string,
  ) =>
    CONVERTERS.component!(
      {
        kind: "component",
        id,
        slot,
        export: exported,
        priority: 100,
        ...(key === undefined ? {} : { key }),
      },
      ctx,
    );
  made.replacePlugin("review", [
    ...component(
      "tool",
      "conversation.tool_row",
      "ReviewedToolRow",
      "file.read",
    ),
    ...component("body", "conversation.message_body", "BodyTag"),
    ...component(
      "surface",
      "conversation.surface_row",
      "SurfaceFrame",
      "ui_surface",
    ),
  ]);
  return made;
}

export function PluginRowsScene({ scene }: { scene: AgentTabScene }) {
  const source = useMemo(() => createFakeAgentTabSource({ scene }), [scene]);
  const [drafts] = useState(() => new DraftStore());
  const [slots] = useState(registry);
  const [client] = useState(() =>
    createEventClient(
      createFakeSource({ snapshots: [], consents: [], answers: [] }),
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
