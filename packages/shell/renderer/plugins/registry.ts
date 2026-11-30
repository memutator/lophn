// 창 하나의 slot registry. React를 모른다(React 쪽은 slot.tsx).
// 내장과 plugin이 같은 registry에 등록하고 꼴(`SLOTS[slot].form`)이 누가 서는지 정한다. `resolve`는 서는 순서대로 낸다:
// 앞의 것이 서고 뒤의 것은 앞이 넘어졌을 때의 그다음이다. 넘어진 plugin 등록은 `fail`이 표시해 `resolve`에서 빠지고,
// 그 plugin을 다시 실으면(`replacePlugin`) 표시가 지워진다.
// 창 하나에 registry 하나인 module 값 `windowSlots`는 `window-slots.ts`에 있다. 내장 등록 목록이 .tsx 화면을 import하므로
// 이 file(node test가 읽는다)이 그 목록을 끌어오지 않게 나눴다.
import {
  type AppContribution,
  type FailureCode,
  type FailureInput,
  failureKind,
  type PluginId,
  SLOTS,
  type SlotName,
  type SlotRegistration,
} from "../../../protocol/plugins/mod.ts";
import type { Disposable } from "../commands/registry.ts";
import type { AppRender } from "./converters.ts";

// 사람이 고르는 keyed slot. 같은 key에 여럿이 서므로 내장 key를 가리는 거절이 없다.
const PICKED_SLOTS: ReadonlySet<SlotName> = new Set(["shell.file_viewer"]);

export interface RegistryFailure {
  code: FailureCode;
  message: string;
  trace?: string | null;
}

export interface RegistrationState {
  slot: string;
  contribution: string;
  state: "on" | "fallback";
}

export interface ResolveOptions {
  key?: string;
  props?: unknown;
}

export interface SlotRegistry {
  register(registration: SlotRegistration): Disposable;
  /** 그 plugin의 등록과 넘어진 표시를 지우고 새 등록을 한 번에 올린다. listener는 한 번만 부른다. */
  replacePlugin(
    plugin: PluginId,
    registrations: readonly SlotRegistration[],
  ): void;
  /** keyed slot에 `key`를 안 주면 모든 key의 등록을 서는 순서로 낸다. */
  resolve(slot: SlotName, options?: ResolveOptions): SlotRegistration[];
  /** plugin 등록이면 넘어진 표시를 달아 `resolve`에서 뺀다. 내장은 표시하지 않는다. 어느 쪽이든 report로 올린다. */
  fail(registration: SlotRegistration, failure: RegistryFailure): void;
  states(plugin: PluginId): RegistrationState[];
  subscribe(listener: () => void): () => void;
  version(): number;
}

interface Entry {
  registration: SlotRegistration;
  seq: number;
}

export const registrationOwnerId = (registration: SlotRegistration): string =>
  registration.owner.kind === "plugin"
    ? registration.owner.plugin
    : registration.owner.kind === "app"
      ? registration.owner.app
      : "";

// 앞에 설 것부터: priority 높은 순, 같으면 내장, 그다음 plugin id, 그다음 선언 순.
function byPlace(a: Entry, b: Entry): number {
  const rank = (entry: Entry) =>
    entry.registration.owner.kind === "builtin" ? 0 : 1;
  return (
    b.registration.priority - a.registration.priority ||
    rank(a) - rank(b) ||
    registrationOwnerId(a.registration).localeCompare(
      registrationOwnerId(b.registration),
    ) ||
    a.seq - b.seq
  );
}

export function createSlotRegistry(options: {
  report: (failure: FailureInput) => void;
  /** 처음 쓰일 때 한 번 올린다. 목록이 가리키는 자리 module이 registry를 import하므로 module을 읽을 때 올리지 않는다. */
  builtins?: () => readonly SlotRegistration[];
}): SlotRegistry {
  let entries: Entry[] = [];
  const failed = new Set<SlotRegistration>();
  const listeners = new Set<() => void>();
  let seq = 0;
  let version = 0;
  let loaded = options.builtins === undefined;

  const changed = () => {
    version += 1;
    for (const listener of [...listeners]) listener();
  };

  const report = (
    registration: SlotRegistration,
    code: FailureCode,
    message: string,
    trace: string | null = null,
  ) => {
    const { owner: who } = registration;
    options.report({
      kind: failureKind(code, {
        builtin: who.kind === "builtin",
        pluginOff: false,
      }),
      plugin: who.kind === "plugin" ? who.plugin : null,
      app: who.kind === "app" ? who.app : null,
      contribution: registration.contribution,
      place: registration.slot,
      code,
      message,
      trace,
      plugin_sha256: who.kind === "plugin" ? who.sha256 : null,
      contract_version: null,
    });
  };

  // 받을 등록이면 그 등록(priority를 고쳤을 수 있다)을, 아니면 null이다. 이유는 report로 올린다.
  const admit = (registration: SlotRegistration): SlotRegistration | null => {
    const definition = (SLOTS as Record<string, (typeof SLOTS)[SlotName]>)[
      registration.slot
    ];
    if (definition === undefined) {
      report(registration, "unknown_slot", `unknown slot ${registration.slot}`);
      return null;
    }
    if (registration.owner.kind === "builtin") return registration;
    if (definition.place === "change") return registration;
    // 더하는 자리: 같은 priority면 내장이 앞이라 plugin이 내장 위에 서지 못한다.
    if (
      definition.form === "keyed" &&
      !PICKED_SLOTS.has(registration.slot) &&
      entries.some(
        (entry) =>
          entry.registration.owner.kind === "builtin" &&
          entry.registration.slot === registration.slot &&
          entry.registration.key === registration.key,
      )
    ) {
      report(
        registration,
        "declaration_invalid",
        `${registration.slot} key ${registration.key ?? ""} belongs to a built-in`,
      );
      return null;
    }
    return { ...registration, priority: 0 };
  };

  const insert = (registration: SlotRegistration) => {
    const admitted = admit(registration);
    if (admitted === null) return null;
    entries.push({ registration: admitted, seq: (seq += 1) });
    return admitted;
  };

  const load = () => {
    if (loaded) return;
    loaded = true;
    for (const registration of options.builtins?.() ?? []) insert(registration);
  };

  const remove = (match: (registration: SlotRegistration) => boolean) => {
    const left = entries.filter((entry) => !match(entry.registration));
    if (left.length === entries.length) return false;
    for (const entry of entries) {
      if (match(entry.registration)) failed.delete(entry.registration);
    }
    entries = left;
    return true;
  };

  return {
    register(registration) {
      load();
      const admitted = insert(registration);
      if (admitted === null) return { dispose() {} };
      changed();
      return {
        dispose() {
          if (remove((one) => one === admitted)) changed();
        },
      };
    },
    replacePlugin(plugin, registrations) {
      load();
      const had = remove(
        (one) =>
          one.owner.kind !== "builtin" && registrationOwnerId(one) === plugin,
      );
      let added = false;
      for (const registration of registrations) {
        if (insert(registration) !== null) added = true;
      }
      if (had || added) changed();
    },
    resolve(slot, resolveOptions = {}) {
      load();
      const live = entries.filter(
        (entry) =>
          entry.registration.slot === slot && !failed.has(entry.registration),
      );
      const definition = SLOTS[slot];
      let chosen: Entry[];
      if (definition.form === "keyed" && resolveOptions.key === undefined) {
        // key를 안 주면 그 slot의 모든 등록이다(command 목록처럼 key마다가 아니라 전체를 읽는 쪽).
        chosen = live.sort(byPlace);
      } else if (definition.form === "keyed") {
        const key = resolveOptions.key;
        const exact = live
          .filter((entry) => entry.registration.key === key)
          .sort(byPlace);
        const any =
          key === "*"
            ? []
            : live
                .filter((entry) => entry.registration.key === "*")
                .sort(byPlace);
        chosen = [...exact, ...any];
      } else if (definition.form === "chain") {
        // 메시지의 `actor`다. `received`는 `when.role`의 값(user·agent)과 어느 것도 맞지 않는다.
        const role = (
          resolveOptions.props as { item?: { actor?: unknown } } | undefined
        )?.item?.actor;
        chosen = live
          .filter((entry) => {
            const roles = entry.registration.when?.role;
            return (
              roles === undefined ||
              roles.length === 0 ||
              (typeof role === "string" &&
                (roles as readonly string[]).includes(role))
            );
          })
          .sort(byPlace);
      } else {
        chosen = live.sort(byPlace);
      }
      return chosen.map((entry) => entry.registration);
    },
    fail(registration, failure) {
      if (
        registration.owner.kind !== "builtin" &&
        entries.some((entry) => entry.registration === registration)
      ) {
        failed.add(registration);
        changed();
      }
      report(
        registration,
        failure.code,
        failure.message,
        failure.trace ?? null,
      );
    },
    states(plugin) {
      load();
      return entries
        .filter(
          (entry) =>
            entry.registration.owner.kind === "plugin" &&
            entry.registration.owner.plugin === plugin,
        )
        .map((entry) => ({
          slot: entry.registration.slot,
          contribution: entry.registration.contribution,
          state: failed.has(entry.registration) ? "fallback" : "on",
        }));
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    version: () => version,
  };
}

export function appRegistration<K extends AppContribution["kind"]>(
  slot: SlotName,
  render: AppRender<K>,
): SlotRegistration {
  return {
    slot,
    owner: { kind: "app", app: render.app, release: render.release },
    contribution: render.contribution.id,
    title: render.contribution.title,
    priority: 0,
    render,
  };
}
