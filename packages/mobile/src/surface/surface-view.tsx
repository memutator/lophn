import { t } from "@lophn/i18n";
import { Text } from "@lophn/ui-native";
import { Fragment, type ReactNode, useCallback, useMemo, useState } from "react";
import { View } from "react-native";
import type { AcpSurface } from "../../../protocol/acp/mod.ts";
import {
  type Catalog,
  findCatalog,
  foldSurface,
  propsOf,
  setDataPath,
  type SurfaceNode,
  type SurfaceState,
  surfaceTree,
} from "../../../protocol/a2ui/mod.ts";
import type { JsonObject, JsonValue } from "../../../protocol/base/json-values.ts";
import { COMPONENTS } from "./components.tsx";
import type { DrawContext } from "./context.ts";

export interface SurfaceViewProps {
  surface: AcpSurface;
  /** The components this place may draw. A component outside it is one line of text; narrow it with `narrowCatalog`. */
  catalog: Catalog;
  /** The surface was answered (or a later revision exists): its buttons and inputs cannot be used. */
  locked: boolean;
  locale: string;
  timeZone: string;
  /** The current time in ms. The only clock a surface reads. */
  now: () => number;
  /** The address of a message image of this session, or null when it cannot be read: the picture is then a line of text. */
  imageUrl: (sha256: string) => string | null;
  onAction: (action: {
    surface: string;
    revision: number;
    component: string;
    action: string;
    context: JsonObject;
    label: string;
  }) => void;
  onOpenUrl: (url: string) => void;
}

function Line({ children }: { children: string }) {
  return (
    <Text variant="small" tone="muted">
      {children}
    </Text>
  );
}

type Body = Pick<
  SurfaceViewProps,
  | "catalog"
  | "locked"
  | "locale"
  | "timeZone"
  | "now"
  | "imageUrl"
  | "onAction"
  | "onOpenUrl"
> & {
  surface: { id: string; revision: number };
  state: SurfaceState;
};

function SurfaceBody(props: Body) {
  const { state, catalog } = props;
  // The data model starts from the revision's own and is this screen's from then on: inputs write here.
  const [data, setData] = useState<JsonValue>(state.dataModel);
  const write = useCallback(
    (pointer: string, value: JsonValue) =>
      setData((current) => setDataPath(current, pointer, value)),
    [],
  );
  const tree = useMemo(
    () => surfaceTree({ ...state, dataModel: data }, [catalog]),
    [state, data, catalog],
  );
  if (!tree.ok) return <Line>{t("mobile.kit.label.surface-unreadable")}</Line>;

  // A place the phone cannot draw is one line and the rest of the surface is still drawn.
  const drawNode = (node: SurfaceNode): ReactNode => {
    const component = node.component;
    const line = (text: string) => (
      <Fragment key={node.key}>
        <Line>{text}</Line>
      </Fragment>
    );
    // An app's component is drawn on the computer only, so here it is always one line.
    const chosen = findCatalog(component["@catalogId"] ?? state.catalogId, [catalog]);
    if (chosen === undefined) {
      return line(t("mobile.kit.label.app-component"));
    }
    const name = component.component;
    const entry = Object.hasOwn(catalog.components, name) && Object.hasOwn(chosen.components, name)
      ? chosen.components[name]
      : undefined;
    if (entry === undefined || entry.kind !== "kit") {
      return line(
        t("mobile.kit.label.unknown-component", { name: component.component }),
      );
    }
    // Checked when it was written; read again so a stored surface that no longer fits is one line, not a crash.
    const parsed = entry.props.safeParse(propsOf(component));
    if (!parsed.success) return line(t("mobile.kit.label.surface-unreadable"));
    const draw = COMPONENTS[entry.name] as (
      node: SurfaceNode,
      props: unknown,
      ctx: DrawContext,
    ) => ReactNode;
    return <Fragment key={node.key}>{draw(node, parsed.data, ctx)}</Fragment>;
  };
  const ctx: DrawContext = {
    surface: props.surface,
    data,
    setData: write,
    locale: props.locale,
    timeZone: props.timeZone,
    now: props.now,
    locked: props.locked,
    imageUrl: props.imageUrl,
    onAction: props.onAction,
    onOpenUrl: props.onOpenUrl,
    draw: drawNode,
  };
  return <View>{drawNode(tree.value)}</View>;
}

// A surface an agent put in the conversation, drawn with the phone kit. It knows nothing of the conversation around it:
// the catalog, the lock, the clock and the images come in as arguments and a press goes out as `onAction`.
export function SurfaceView({ surface, ...rest }: SurfaceViewProps) {
  const state = useMemo(() => foldSurface(surface.messages), [surface]);
  if (!state.ok) return <Line>{t("mobile.kit.label.surface-unreadable")}</Line>;
  return (
    <SurfaceBody
      // A new revision starts from its own data model again.
      key={`${surface.surface_id}:${surface.revision}`}
      {...rest}
      surface={{ id: surface.surface_id, revision: surface.revision }}
      state={state.value}
    />
  );
}
