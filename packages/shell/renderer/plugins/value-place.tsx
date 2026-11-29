// 값만 내는 자리의 공용 부분. plugin(기계가 가진 plugin의 backend)과 앱이 낸 값(`plugins/values`)을 자리마다 좁힌 kit catalog로 그린다.
// session 줄 배지(왼쪽 sidebar)와 대화 화면의 네 자리가 같이 쓴다. 값은 그 자리 slot에 등록이 선 기여의 것만 그리고 slot의 list 순서로 선다.
// 안 맞는 surface는 그리지 않고 `contract`/`value_invalid`로 올린다. 값이 없으면 아무것도 그리지 않는다(빈 칸도 두지 않는다).
import { LOPHN_LOCALE } from "@lophn/i18n";
import { useCallback, useEffect, useMemo, useState } from "react";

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
import type { Converter } from "./converters.ts";
import { reportFailure } from "./report.ts";
import { useSlot } from "./slot.tsx";

/** 기계가 가진 plugin의 `value` 기여 하나가 그 자리 slot의 등록 하나다. 앱이 가진 plugin의 값 등록은 `app-declaration`이 올린다. */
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
 */
export function usePluginValues(
  place: PlaceName,
  target?: ValueTarget,
  options: { machine?: MachineRef } = {},
): readonly PluginValue[] {
  const client = useMachineEventClient(options.machine);
  const [loaded, setLoaded] = useState<Loaded<{ values: PluginValue[] }>>({
    state: "loading",
  });
  useEffect(() => {
    if (client === null) return;
    const follow = followCoreRead<{ values: PluginValue[] }>(
      client,
      pluginsValues,
      { place },
      setLoaded,
      () => new Date(),
    );
    return () => follow.stop();
  }, [client, place]);
  if (loaded.state !== "ready") return NONE;
  const { values } = loaded.value;
  return target === undefined
    ? values
    : values.filter((value) => sameTarget(value, target));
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
    if (surface.ok) return;
    const { owner } = registration;
    reportFailure({
      kind: failureKind("value_invalid", { builtin: false, pluginOff: false }),
      plugin: owner.kind === "plugin" ? owner.plugin : null,
      app: owner.kind === "app" ? owner.app : null,
      contribution: registration.contribution,
      place: registration.slot,
      code: "value_invalid",
      message: surface.error.message,
      trace: null,
      plugin_sha256: owner.kind === "plugin" ? owner.sha256 : null,
      contract_version: null,
    });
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
