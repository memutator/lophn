import { t } from "@lophn/i18n";
import {
  Component,
  type ComponentType,
  memo,
  type ReactNode,
  useCallback,
  useMemo,
  useState,
} from "react";
import {
  appOfCatalog,
  type Catalog,
  findCatalog,
  foldSurface,
  propsOf,
  resolveValue,
  type SurfaceNode,
  setDataPath,
  surfaceTree,
} from "../../../protocol/a2ui/mod.ts";
import type { AcpSurface } from "../../../protocol/acp/mod.ts";
import type { Id } from "../../../protocol/base/ids.ts";
import type {
  JsonObject,
  JsonValue,
} from "../../../protocol/base/json-values.ts";
import {
  KIT_COMPONENTS,
  Note,
  type Scope,
  type SurfaceAction,
} from "./components.tsx";
import styles from "./surface.module.css";

export type { SurfaceAction };

export type SurfaceComponentProps = {
  catalog: string;
  component: string;
  id: string;
  props: JsonObject;
  locked: boolean;
  children: ReactNode;
  onAction(action: string, context: JsonObject, label: string): void;
};

export type SurfaceViewProps = {
  surface: AcpSurface;
  /** 그릴 수 있는 부품. 대화 밖 자리는 `narrowCatalog`로 좁혀 넘긴다. */
  catalog: Catalog;
  /** 답한 판이다. event 단추와 입력칸이 꺼진다. */
  locked: boolean;
  /** 한 줄 자리(배지, 단추, pill)에 놓는다. 칸 폭을 채우지 않고 내용 폭이 된다. */
  inline?: boolean;
  locale: string;
  timeZone: string;
  now: () => number;
  /** message 그림의 주소. null이면 그 그림은 대신 보이는 한 줄이다. */
  imageUrl(sha256: string): string | null;
  onAction(action: SurfaceAction): void;
  onOpenUrl(url: string): void;
  renderComponent?(
    props: SurfaceComponentProps,
    fallback: ReactNode,
  ): ReactNode;
  renderApp?(ref: {
    app: Id<"app">;
    id: string;
    component: string;
    props: JsonObject;
  }): ReactNode;
};

/** 부품 하나가 던지면 그 자리만 한 줄 글로 바꾼다. 대화 전체가 깨지지 않는다. */
class Guard extends Component<
  { name: string; children: ReactNode },
  { failed: boolean }
> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    return this.state.failed ? (
      <Note>
        {t("conversation.label.surface-component-unavailable", {
          name: this.props.name,
        })}
      </Note>
    ) : (
      this.props.children
    );
  }
}

type NodeContext = Pick<
  SurfaceViewProps,
  "catalog" | "renderApp" | "renderComponent"
> & {
  scope: Scope;
  catalogId: string;
};

function NodeView({ node, ctx }: { node: SurfaceNode; ctx: NodeContext }) {
  const { component } = node;
  const name = component.component;
  const catalogId = component["@catalogId"] ?? ctx.catalogId;
  const props = propsOf(component) as JsonObject;
  const render = (fallback: ReactNode) =>
    ctx.renderComponent === undefined
      ? fallback
      : ctx.renderComponent(
          {
            catalog: catalogId,
            component: name,
            id: component.id,
            props,
            locked: ctx.scope.locked,
            children: node.children.map(ctx.scope.render),
            onAction: (action, context, label) => {
              if (ctx.scope.locked) return;
              ctx.scope.onAction({
                surface: ctx.scope.surface,
                revision: ctx.scope.revision,
                component: component.id,
                action,
                context,
                label,
              });
            },
          },
          fallback,
        );
  const app = appOfCatalog(catalogId);
  if (app !== undefined) {
    return render(
      ctx.renderApp?.({
        app,
        id: component.id,
        component: name,
        props,
      }) ?? (
        <Note>{t("conversation.label.surface-app-component", { name })}</Note>
      ),
    );
  }
  const catalog = findCatalog(catalogId, [ctx.catalog]);
  const entry =
    catalog !== undefined &&
    Object.hasOwn(ctx.catalog.components, name) &&
    Object.hasOwn(catalog.components, name)
      ? catalog.components[name]
      : undefined;
  const parsed = entry?.kind === "kit" ? entry.props.safeParse(props) : null;
  if (entry?.kind !== "kit" || parsed === null || !parsed.success) {
    return (
      <Note>
        {t("conversation.label.surface-component-unavailable", { name })}
      </Note>
    );
  }
  const Draw = KIT_COMPONENTS[entry.name] as ComponentType<{
    props: unknown;
    node: SurfaceNode;
    scope: Scope;
  }>;
  return render(<Draw props={parsed.data} node={node} scope={ctx.scope} />);
}

function SurfaceBody(props: SurfaceViewProps) {
  const { surface, catalog } = props;
  const state = useMemo(() => foldSurface(surface.messages), [surface]);
  // data model은 이 판의 것으로 다시 시작한다(판이 바뀌면 SurfaceView가 key를 바꿔 새로 세운다).
  const [data, setData] = useState<JsonValue>(
    state.ok ? state.value.dataModel : {},
  );
  const tree = useMemo(
    () =>
      state.ok
        ? surfaceTree({ ...state.value, dataModel: data }, [catalog])
        : null,
    [state, data, catalog],
  );
  const set = useCallback(
    (pointer: string, value: JsonValue) =>
      setData((current) => setDataPath(current, pointer, value)),
    [],
  );
  if (!state.ok || tree === null || !tree.ok) {
    return <Note>{t("conversation.label.surface-unreadable")}</Note>;
  }
  const { locale, timeZone } = props;
  const scope: Scope = {
    surface: surface.surface_id,
    revision: surface.revision,
    data,
    setData: set,
    locked: props.locked,
    locale,
    timeZone,
    now: new Date(props.now()),
    imageUrl: props.imageUrl,
    onAction: props.onAction,
    onOpenUrl: props.onOpenUrl,
    render: (node) => (
      <Guard key={node.key} name={node.component.component}>
        <NodeView node={node} ctx={ctx} />
      </Guard>
    ),
    has: (name) =>
      Object.hasOwn(catalog.components, name) &&
      catalog.components[name]?.kind === "kit",
    value: (value, node) =>
      resolveValue(value, { data, item: node.item, locale, timeZone }),
  };
  const ctx: NodeContext = {
    catalog,
    scope,
    catalogId: state.value.catalogId,
    ...(props.renderApp === undefined ? {} : { renderApp: props.renderApp }),
    ...(props.renderComponent === undefined
      ? {}
      : { renderComponent: props.renderComponent }),
  };
  return scope.render(tree.value);
}

/** A2UI surface 한 판을 kit 부품으로 그린다. 대화 화면을 모른다. 같은 props면 다시 그리지 않으므로 함수 props는 안정된 것을 준다. */
export const SurfaceView = memo(function SurfaceView(props: SurfaceViewProps) {
  const { surface } = props;
  return (
    <div
      className={props.inline === true ? styles.inline : styles.surface}
      data-surface={surface.surface_id}
      data-revision={surface.revision}
    >
      <SurfaceBody
        key={`${surface.surface_id}:${surface.revision}`}
        {...props}
      />
    </div>
  );
});
