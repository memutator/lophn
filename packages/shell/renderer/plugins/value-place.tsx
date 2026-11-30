// 값만 내는 자리의 공용 부분. plugin(기계가 가진 plugin의 backend)과 앱이 낸 값(`plugins/values`)을 자리마다 좁힌 kit catalog로 그린다.
// session 줄 배지(왼쪽 sidebar)와 대화 화면의 네 자리가 같이 쓴다. 값은 그 자리 slot에 등록이 선 기여의 것만 그리고 slot의 list 순서로 선다.
// 안 맞는 surface는 그리지 않고 `contract`/`value_invalid`로 올린다. 값이 없으면 아무것도 그리지 않는다(빈 칸도 두지 않는다).
// 대화 화면의 네 자리는 내장 항목과 plugin component도 그 slot에 같이 서므로 `usePlaceItems`가 slot의 순서대로 셋을 한 목록으로 낸다.
import { LOPHN_LOCALE } from "@lophn/i18n";
import {
  Fragment,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";

import { err, ok, type Result } from "../../../base/mod.ts";
import {
  BASIC_CATALOG_ID,
  checkSurface,
  KIT_CATALOG,
  narrowCatalog,
  normalizeSurface,
} from "../../../protocol/a2ui/mod.ts";
import type { AcpSurface } from "../../../protocol/acp/mod.ts";
import {
  failureKind,
  type ValuePlace as PlaceName,
  type PluginValue,
  pluginsAction,
  pluginsValues,
  type SlotOwner,
  type SlotRegistration,
  type SlotSession,
  VALUE_PLACE_PARTS,
  type ValueTarget,
  valuePlaceSlot,
} from "../../../protocol/plugins/mod.ts";
import {
  followCoreRead,
  type Loaded,
  readRoute,
} from "../desktop/connection/core-read.ts";
import {
  type MachineRef,
  useMachineEventClient,
} from "../desktop/machines/scope.tsx";
import { windowLinkOpener } from "../desktop/settings/core-call.ts";
import { type SurfaceAction, SurfaceView } from "../surface/surface-view.tsx";
import type { AppConverter, Converter } from "./converters.ts";
import { reportFailure } from "./report.ts";
import { itemKey, SlotItem, useSlot, useSlotRegistry } from "./slot.tsx";

/** 기계가 가진 plugin의 `value` 기여 하나가 그 자리 slot의 등록 하나다. */
export const valueConverter: Converter<"value"> = (contribution, ctx) => [
  {
    slot: valuePlaceSlot(contribution.place),
    owner: { kind: "plugin", plugin: ctx.plugin, sha256: ctx.sha256 },
    contribution: contribution.id,
    title: contribution.title,
    priority: 100,
    render: { place: contribution.place },
  },
];

export const appValueConverter: AppConverter<"value"> = (contribution, ctx) => [
  {
    slot: valuePlaceSlot(contribution.place),
    owner: { kind: "app", app: ctx.app, release: ctx.release },
    contribution: contribution.id,
    title: contribution.title,
    priority: 0,
    render: { place: contribution.place },
  },
];

// 자리마다 허락하는 부품으로 좁힌 catalog. 값은 data라 module 값으로 한 번 만든다.
const CATALOGS = Object.fromEntries(
  (Object.entries(VALUE_PLACE_PARTS) as [PlaceName, readonly string[]][]).map(
    ([place, parts]) => [place, narrowCatalog(KIT_CATALOG, parts)],
  ),
) as Record<PlaceName, typeof KIT_CATALOG>;

const TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;
const now = () => Date.now();
const noImage = () => null;

const sameTarget = (value: PluginValue, target: ValueTarget) =>
  (value.target?.session ?? null) === (target?.session ?? null);

const sameOwner = (owner: SlotOwner, value: PluginValue["owner"]) =>
  (owner.kind === "plugin" &&
    value.kind === "plugin" &&
    owner.plugin === value.plugin) ||
  (owner.kind === "app" && value.kind === "app" && owner.app === value.app);

const NONE: readonly PluginValue[] = [];

/**
 * 이 자리의 값. `target`이 있으면 그 target의 값만이고 없으면 자리의 값 전부다. 값은 core 메모리에만 있어
 * `plugin_values` 변경이 오면 다시 읽는다. `machine`을 주면 그 기계(null은 이 컴퓨터)의 core에서 읽고, 없으면 창이 보는 기계다.
 * `enabled`가 false면 읽지 않는다.
 */
export function usePluginValues(
  place: PlaceName,
  target?: ValueTarget,
  options: { machine?: MachineRef; enabled?: boolean } = {},
): readonly PluginValue[] {
  const enabled = options.enabled ?? true;
  const client = useMachineEventClient(options.machine);
  const [loaded, setLoaded] = useState<Loaded<{ values: PluginValue[] }>>({
    state: "loading",
  });
  useEffect(() => {
    if (client === null || !enabled) return;
    const follow = followCoreRead<{ values: PluginValue[] }>(
      client,
      pluginsValues,
      { place },
      setLoaded,
      () => new Date(),
    );
    return () => follow.stop();
  }, [client, place, enabled]);
  const values =
    enabled && loaded.state === "ready" ? loaded.value.values : NONE;
  // 부른 쪽의 memo(`usePlaceItems`)가 값이 바뀔 때만 다시 계산하도록 같은 값이면 같은 배열을 준다.
  const targetKey =
    target === undefined ? undefined : (target?.session ?? null);
  return useMemo(
    () =>
      target === undefined
        ? values
        : values.filter((value) => sameTarget(value, target)),
    [values, targetKey],
  );
}

/** 값 하나를 자리의 catalog로 검사해 그릴 판을 만든다. surface는 A2UI 메시지 배열이다. */
function surfaceOf(value: PluginValue): Result<AcpSurface> {
  if (!Array.isArray(value.surface)) {
    return err({
      code: "invalid_input",
      message: "a value surface is an array of A2UI messages",
    });
  }
  const catalog = CATALOGS[value.place];
  // BASIC id의 surface도 이 자리의 부품만 쓴다.
  const checked = checkSurface(value.surface, {
    catalogs: [catalog, { ...catalog, id: BASIC_CATALOG_ID }],
  });
  if (!checked.ok) return checked;
  return ok({
    surface_id: checked.value.surfaceId,
    revision: Math.max(1, Date.parse(value.at)),
    messages: normalizeSurface(checked.value),
  });
}

function reportInvalidValue(registration: SlotRegistration, message: string) {
  const { owner } = registration;
  reportFailure({
    kind: failureKind("value_invalid", { builtin: false, pluginOff: false }),
    plugin: owner.kind === "plugin" ? owner.plugin : null,
    app: owner.kind === "app" ? owner.app : null,
    contribution: registration.contribution,
    place: registration.slot,
    code: "value_invalid",
    message,
    trace: null,
    plugin_sha256: owner.kind === "plugin" ? owner.sha256 : null,
    contract_version: null,
  });
}

function ValueItem({
  registration,
  value,
  machine,
  onOpenUrl,
}: {
  registration: SlotRegistration;
  value: PluginValue;
  machine: MachineRef | undefined;
  onOpenUrl: ((url: string) => void) | undefined;
}) {
  const surface = useMemo(() => surfaceOf(value), [value]);
  const client = useMachineEventClient(machine);
  useEffect(() => {
    if (!surface.ok) reportInvalidValue(registration, surface.error.message);
  }, [surface, registration]);
  const onAction = useCallback(
    (action: SurfaceAction) => {
      if (client === null) return;
      void readRoute(client.core, pluginsAction, {
        owner: value.owner,
        contribution: value.contribution,
        target: value.target,
        action: { name: action.action, context: action.context },
      });
    },
    [client, value],
  );
  const open = useCallback(
    (url: string) => (onOpenUrl ?? windowLinkOpener())?.(url),
    [onOpenUrl],
  );
  if (!surface.ok) return null;
  return (
    <SurfaceView
      surface={surface.value}
      catalog={CATALOGS[value.place]}
      locked={false}
      inline={value.place !== "dock_card"}
      locale={LOPHN_LOCALE}
      timeZone={TIME_ZONE}
      now={now}
      imageUrl={noImage}
      onAction={onAction}
      onOpenUrl={open}
    />
  );
}

interface ValuePlaceProps {
  place: PlaceName;
  /** 이 target의 값만 그린다. 없으면 자리의 값 전부다. */
  target?: ValueTarget;
  /** 부른 쪽이 이미 읽은 값. 주면 스스로 읽지 않는다(sidebar가 줄마다 읽지 않으려고 한 번 읽어 나눈다). */
  values?: readonly PluginValue[];
  /** 값을 읽고 action을 보낼 기계. 없으면 창이 보는 기계다. */
  machine?: MachineRef;
  /** `open_url` 단추. 주지 않으면 사람의 browser로 연다. */
  onOpenUrl?: (url: string) => void;
}

function Values({
  place,
  target,
  values,
  machine,
  onOpenUrl,
}: ValuePlaceProps & { values: readonly PluginValue[] }) {
  const registrations = useSlot(valuePlaceSlot(place));
  const mine =
    target === undefined
      ? values
      : values.filter((value) => sameTarget(value, target));
  const items = registrations.flatMap((registration) =>
    mine
      .filter(
        (value) =>
          value.contribution === registration.contribution &&
          sameOwner(registration.owner, value.owner),
      )
      .map((value) => ({ registration, value })),
  );
  if (items.length === 0) return null;
  return (
    <>
      {items.map(({ registration, value }) => (
        <ValueItem
          key={`${JSON.stringify(value.owner)}:${value.contribution}:${value.target?.session ?? ""}`}
          registration={registration}
          value={value}
          machine={machine}
          onOpenUrl={onOpenUrl}
        />
      ))}
    </>
  );
}

function ReadValues(props: ValuePlaceProps) {
  const values = usePluginValues(props.place, props.target, {
    ...(props.machine === undefined ? {} : { machine: props.machine }),
  });
  return <Values {...props} values={values} />;
}

/** 그 자리의 값을 그린다. 대화 화면은 값을 주지 않고(스스로 읽는다), sidebar는 한 번 읽은 값을 준다. */
export function ValuePlace(props: ValuePlaceProps) {
  return props.values === undefined ? (
    <ReadValues {...props} />
  ) : (
    <Values {...props} values={props.values} />
  );
}

const isValueRegistration = (registration: SlotRegistration): boolean =>
  typeof registration.render === "object" &&
  registration.render !== null &&
  "place" in registration.render;

/**
 * 대화 화면의 한 자리에 서는 것들을 slot의 순서대로 낸다. 내장 등록은 자리가 그린 `builtins[contribution]`(없거나 null이면
 * 건너뛴다), plugin component는 `<SlotItem>`, 값 등록은 그 등록의 값마다 `ValueItem`이다. 값은 이 컴퓨터의 core에서 읽고
 * action도 이 컴퓨터로 간다: `plugins/values`·`plugins/action`은 이 컴퓨터의 사람 자격만 받는다.
 * `session`이 null(아직 만들지 않은 새 session)이면 내장 항목만 선다. 그릴 수 없는 값은 목록에 들지 않는다.
 * 목록은 등록·값·인자가 같으면 같은 배열이다(card 머리에 올리는 쪽의 deps로 쓴다).
 */
export function usePlaceItems(
  place: PlaceName,
  options: {
    session: SlotSession | null;
    builtins: Readonly<Record<string, ReactNode>>;
    onOpenUrl: (url: string) => void;
  },
): ReactNode[] {
  const { session, builtins, onOpenUrl } = options;
  const registrations = useSlot(valuePlaceSlot(place));
  const version = useSlotRegistry().version();
  const values = usePluginValues(
    place,
    session === null ? undefined : { session: session.id },
    {
      machine: null,
      enabled: session !== null && registrations.some(isValueRegistration),
    },
  );
  const shown = useMemo(() => {
    const items: ReactNode[] = [];
    const invalid: { registration: SlotRegistration; message: string }[] = [];
    for (const registration of registrations) {
      const key = itemKey(registration);
      if (registration.owner.kind === "builtin") {
        const node = builtins[registration.contribution];
        if (node !== undefined && node !== null) {
          items.push(<Fragment key={key}>{node}</Fragment>);
        }
        continue;
      }
      if (session === null) continue;
      if (isValueRegistration(registration)) {
        for (const value of values) {
          if (
            value.contribution !== registration.contribution ||
            !sameOwner(registration.owner, value.owner)
          ) {
            continue;
          }
          const surface = surfaceOf(value);
          if (!surface.ok) {
            invalid.push({ registration, message: surface.error.message });
            continue;
          }
          items.push(
            <ValueItem
              key={key}
              registration={registration}
              value={value}
              machine={null}
              onOpenUrl={onOpenUrl}
            />,
          );
        }
      } else if (registration.owner.kind === "plugin") {
        items.push(
          <SlotItem
            key={key}
            registration={registration}
            props={{ session }}
          />,
        );
      }
    }
    return { items, invalid };
    // registrations는 매번 새 배열이라 registry 판으로 본다.
  }, [version, values, session, builtins, onOpenUrl]);
  useEffect(() => {
    for (const { registration, message } of shown.invalid) {
      reportInvalidValue(registration, message);
    }
  }, [shown]);
  return shown.items;
}
