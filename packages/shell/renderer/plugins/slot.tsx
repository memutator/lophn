// registry를 React로 읽고 그린다.
// `<Slot>`은 꼴대로 그린다: list는 모두, keyed·single·chain은 첫 등록(`next`가 그다음), wrap은 바깥부터 감싼다.
// `<SlotItem>`은 등록 하나를 등록마다의 error boundary 안에 그린다. 던지면 plugin 등록은 `registry.fail`로 resolve에서 빠져
// 다음 등록이 서고, 내장 등록은 그 boundary만 비운다(돌아갈 다음이 없고 창 전체가 넘어지지 않게 한다).
// render가 component가 아닌 자리(탭 kind 정의, panel 정의, command 정의)는 `<Slot>`을 쓰지 않고 `useSlot`으로 읽어
// 내장의 정의는 그 자리가 쓰고, plugin 등록만 `<SlotItem>`으로 그린다.
import {
  Component,
  type ComponentType,
  createContext,
  type ErrorInfo,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
} from "react";

import {
  SLOTS,
  type SlotName,
  type SlotRegistration,
} from "../../../protocol/plugins/mod.ts";
import { checkProps, takesSettings } from "./call.ts";
import type { AppRender, PluginRender } from "./converters.ts";
import { registrationOwnerId, type SlotRegistry } from "./registry.ts";
import { PluginSlotMetadataBoundary } from "./session-metadata.ts";
import { usePluginSettings } from "./settings.ts";
import { windowSlots } from "./window-slots.ts";

export { usePluginSettings };

// 기본값을 module을 읽을 때 정하지 않는다: 탭 kind 화면들이 이 file을 import하고 window-slots.ts가 그 화면들을 import한다.
const SlotRegistryContext = createContext<SlotRegistry | null>(null);

export function SlotRegistryProvider({
  registry = windowSlots,
  children,
}: {
  registry?: SlotRegistry;
  children: ReactNode;
}) {
  return (
    <SlotRegistryContext.Provider value={registry}>
      {children}
    </SlotRegistryContext.Provider>
  );
}

export function useSlotRegistry(): SlotRegistry {
  return useContext(SlotRegistryContext) ?? windowSlots;
}

/** 꼴대로 선 등록들. 등록이 바뀌면 다시 읽는다. */
export function useSlot(
  slot: SlotName,
  options: { key?: string; props?: unknown } = {},
): SlotRegistration[] {
  const registry = useSlotRegistry();
  // 등록이 바뀌면 다시 그리게 구독만 한다. resolve는 싸서 매번 다시 읽는다.
  useSyncExternalStore(registry.subscribe, registry.version);
  return registry.resolve(slot, options);
}

type AnyProps = Record<string, unknown>;

interface BoundaryProps {
  registry: SlotRegistry;
  registration: SlotRegistration;
  children: ReactNode;
}

class SlotBoundary extends Component<
  BoundaryProps,
  { failed: boolean; registration: SlotRegistration }
> {
  state = { failed: false, registration: this.props.registration };

  static getDerivedStateFromProps(
    props: BoundaryProps,
    state: { failed: boolean; registration: SlotRegistration },
  ) {
    return props.registration === state.registration
      ? null
      : { failed: false, registration: props.registration };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    this.props.registry.fail(this.props.registration, {
      code: "render_threw",
      message: error instanceof Error ? error.message : String(error),
      trace:
        (error instanceof Error ? error.stack : undefined) ??
        info.componentStack ??
        null,
    });
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

function PluginBody({
  registry,
  registration,
  props,
}: {
  registry: SlotRegistry;
  registration: SlotRegistration;
  props: AnyProps;
}) {
  const render = registration.render as PluginRender | AppRender;
  const pluginSettings = usePluginSettings(
    registration.owner.kind === "plugin" ? registration.owner.plugin : "",
  );
  const settings = registration.owner.kind === "app" ? {} : pluginSettings;
  const full = takesSettings(registration.slot)
    ? { ...props, settings }
    : props;
  const failure = checkProps(registration.slot, full);
  const reported = useRef<unknown>(null);
  // render 중에 registry를 바꾸면 다른 component가 render 중 갱신된다. effect에서 올린다.
  useEffect(() => {
    if (failure !== null && reported.current !== registration) {
      reported.current = registration;
      registry.fail(registration, failure);
    }
  });
  if (failure !== null) return null;
  const Rendered = render.value as ComponentType<AnyProps>;
  return (
    <PluginSlotMetadataBoundary
      owner={registration.owner.kind}
      session={full.session}
    >
      <Rendered {...full} />
    </PluginSlotMetadataBoundary>
  );
}

export function SlotItem({
  registration,
  props,
  next,
  children,
}: {
  registration: SlotRegistration;
  props: AnyProps;
  /** chain·keyed의 그다음 등록을 같은 props로 그리는 component. */
  next?: ComponentType;
  children?: ReactNode;
}) {
  const registry = useSlotRegistry();
  const full: AnyProps = {
    ...props,
    ...(next === undefined ? {} : { next }),
    ...(children === undefined ? {} : { children }),
  };
  const Builtin = registration.render as ComponentType<AnyProps>;
  return (
    <SlotBoundary registry={registry} registration={registration}>
      {registration.owner.kind === "builtin" ? (
        <Builtin {...full} />
      ) : (
        <PluginBody
          registry={registry}
          registration={registration}
          props={full}
        />
      )}
    </SlotBoundary>
  );
}

export const itemKey = (registration: SlotRegistration): string =>
  `${registrationOwnerId(registration) || "builtin"}:${registration.contribution}`;

// 첫 등록을 그리고 `next`가 list[index + 1]부터를 같은 props로 그린다. `next`는 한 번 만든 component라
// plugin이 그릴 때마다 새 component로 바뀌어 안이 다시 mount되지 않는다.
function Chain({
  list,
  index,
  props,
  fallback,
}: {
  list: readonly SlotRegistration[];
  index: number;
  props: AnyProps;
  fallback?: ReactNode;
}) {
  const latest = useRef({ list, index, props, fallback });
  latest.current = { list, index, props, fallback };
  const Next = useMemo(
    () =>
      function Next() {
        const now = latest.current;
        return (
          <Chain
            list={now.list}
            index={now.index + 1}
            props={now.props}
            fallback={now.fallback}
          />
        );
      },
    [],
  );
  const registration = list[index];
  if (registration === undefined) return <>{fallback ?? null}</>;
  return <SlotItem registration={registration} props={props} next={Next} />;
}

export function Slot({
  name,
  props = {},
  slotKey,
  fallback,
  children,
}: {
  name: SlotName;
  props?: AnyProps;
  /** keyed slot의 key. React의 `key`와 겹치지 않게 이 이름이다. */
  slotKey?: string;
  /** 아무것도 서지 않았을 때 그린다. */
  fallback?: ReactNode;
  /** wrap slot이 감싸는 것. */
  children?: ReactNode;
}) {
  const list = useSlot(name, { key: slotKey, props });
  if (list.length === 0) return <>{fallback ?? null}</>;
  switch (SLOTS[name].form) {
    case "list":
      return (
        <>
          {list.map((registration) => (
            <SlotItem
              key={itemKey(registration)}
              registration={registration}
              props={props}
            />
          ))}
        </>
      );
    case "wrap": {
      // 바깥부터 선 등록이라 끝에서부터 안쪽으로 감싼다.
      let node = children;
      for (const registration of [...list].reverse()) {
        node = (
          <SlotItem
            key={itemKey(registration)}
            registration={registration}
            props={props}
          >
            {node}
          </SlotItem>
        );
      }
      return <>{node}</>;
    }
    default:
      return <Chain list={list} index={0} props={props} fallback={fallback} />;
  }
}
