// core의 view 표. host(shell main, 폰)가 연 앱 화면마다 (owner, view) 한 줄로 어느 앱·release·process에 묶였는지 쥔다.
// 신원은 host가 붙인 view id와 요청 credential의 principal(owner)이다. 화면 page가 낸 값은 신원이 아니다.
// 표는 메모리에만 있다. core가 다시 뜨면 비고, host가 `open`을 다시 불러 되살린다.
import {
  canonicalize,
  err,
  type LophnError,
  ok,
  type Result,
} from "../../../base/mod.ts";
import type { SubscriptionDeclaration } from "../../../protocol/apps/declaration/mod.ts";
import { validateInput } from "../../../protocol/apps/declaration/mod.ts";
import type {
  AppViewEventPayload,
  AppViewsOpenInput,
  AppViewsOpenOutput,
} from "../../../protocol/apps/views.ts";
import type { JsonObject } from "../../../protocol/base/json-values.ts";
import type { ObjectGraphMain } from "../../object-graph/ports.ts";
import type { AppViewsPorts, ReleaseView } from "./ports.ts";

/** owner마다 열어 둘 수 있는 view 수. 넘으면 가장 오래 쓰지 않은 view를 내보낸다. */
export const VIEWS_PER_OWNER = 64;

type LostReason = Extract<AppViewEventPayload, { kind: "lost" }>["reason"];

export type ViewArgs = Omit<AppViewsOpenInput, "view">;

export interface ViewBinding {
  release: string | null;
  bundle_hash: string;
  process_nonce: string;
  /** 이 view가 폰에서 쓸 수 있는 기능. place가 phone이 아니면 빈 목록이다. */
  phone_capabilities: string[];
}

export interface ViewEntry {
  owner: string;
  view: string;
  /** 처음 받은 인자 그대로. 같은 (owner, view)의 다시 열기는 이것과 같아야 한다(live view의 release는 빼고 본다). */
  args: ViewArgs;
  binding: ViewBinding;
  screen: string;
  /** 선언의 params schema를 통과한 값. 주지 않았으면 null. */
  params: JsonObject | null;
  /** 묶인 release가 선언한 구독. preview view는 비어 있다(앱 event를 받지 않는다). */
  subscriptions: readonly SubscriptionDeclaration[];
  /** 다시 묶지 못한 이유. 묶여 있으면 null. */
  lost: LostReason | null;
  /** 이 binding에서 앱 log에 이미 쓴 호출 거절(`call.ts`). 다시 묶이면 비운다. */
  rejected: Set<string>;
  /** LRU 순서. open·call·event가 닿을 때 오른다. */
  used: number;
}

type BindFailure =
  | { reason: "missing" | "archived" | "stopped" | "conflict"; message: string }
  | { reason: "error"; error: LophnError };

type Bound = { binding: ViewBinding; declaration: ReleaseView };

function keyOf(owner: string, view: string): string {
  return `${owner}\u0000${view}`;
}

function errorOf(failure: BindFailure): LophnError {
  switch (failure.reason) {
    case "missing":
      return { code: "not_found", message: failure.message };
    case "conflict":
      return { code: "conflict", message: failure.message };
    case "error":
      return failure.error;
    default:
      return { code: "unavailable", message: failure.message };
  }
}

function lostOf(failure: BindFailure): LostReason {
  switch (failure.reason) {
    case "archived":
      return "app_archived";
    case "conflict":
      return "conflict";
    default:
      return "app_stopped";
  }
}

export function createViewTable(
  ports: AppViewsPorts,
  owned: ObjectGraphMain["owned"],
) {
  const entries = new Map<string, ViewEntry>();
  // 앱 id → 그 앱 view의 entries key. 앱을 지우면 그 앱의 view가 표에서 빠진다.
  const keysOfApp = owned<Set<string>>("app", {
    drop: (_, keys) => {
      for (const key of keys) entries.delete(key);
    },
  });

  function add(key: string, entry: ViewEntry): void {
    entries.set(key, entry);
    const keys = keysOfApp.get(entry.args.app) ?? new Set<string>();
    keys.add(key);
    keysOfApp.set(entry.args.app, keys);
  }

  function remove(key: string): boolean {
    const entry = entries.get(key);
    if (entry === undefined) return false;
    entries.delete(key);
    keysOfApp.get(entry.args.app)?.delete(key);
    return true;
  }
  let tick = 0;

  function touch(entry: ViewEntry): void {
    tick += 1;
    entry.used = tick;
  }

  // phone 자리의 view만 목록을 갖는다. 다른 자리는 빈 목록이다(schema를 가르지 않는다).
  function phoneOf(
    args: ViewArgs,
    target: Parameters<AppViewsPorts["phoneCapabilities"]>[1],
  ): Promise<Result<string[]>> {
    return args.place === "phone"
      ? ports.phoneCapabilities(args.app, target)
      : Promise.resolve(ok([]));
  }

  /**
   * 앱의 지금 process와 그 선언에 묶는다. `want`가 있으면 그 release여야 한다.
   */
  async function resolve(
    args: ViewArgs,
    want: string | null,
  ): Promise<{ ok: true; value: Bound } | { ok: false; failure: BindFailure }> {
    const fail = (failure: BindFailure) => ({ ok: false as const, failure });
    const status = ports.appStatus(args.app);
    if (!status.ok) return fail({ reason: "error", error: status.error });
    if (status.value === null) {
      return fail({ reason: "missing", message: "app not found" });
    }
    if (status.value === "archived") {
      return fail({
        reason: args.place === "component" ? "missing" : "archived",
        message: "app is archived",
      });
    }
    if (args.mode === "preview") {
      const found = await ports.preview(args.app);
      if (!found.ok) return fail({ reason: "error", error: found.error });
      if (found.value === null) {
        return fail({ reason: "stopped", message: "preview is not running" });
      }
      if (want !== null && found.value.release !== want) {
        return fail({
          reason: "conflict",
          message: "the preview runs another release",
        });
      }
      const phone = await phoneOf(args, {
        mode: "preview",
        process_nonce: found.value.process_nonce,
      });
      if (!phone.ok) return fail({ reason: "error", error: phone.error });
      return {
        ok: true,
        value: {
          binding: {
            release: found.value.release,
            bundle_hash: found.value.bundle_hash,
            process_nonce: found.value.process_nonce,
            phone_capabilities: phone.value,
          },
          declaration: found.value.declaration,
        },
      };
    }
    const running = await ports.live(args.app);
    if (!running.ok) return fail({ reason: "error", error: running.error });
    if (running.value === null) {
      return fail({ reason: "stopped", message: "app is not running" });
    }
    if (want !== null && running.value.release !== want) {
      return fail({
        reason: "conflict",
        message: "the app now runs another release",
      });
    }
    const read = ports.release(args.app, running.value.release);
    if (!read.ok) return fail({ reason: "error", error: read.error });
    if (read.value === null) {
      return fail({ reason: "stopped", message: "app is not available" });
    }
    const phone = await phoneOf(args, {
      mode: "live",
      release: running.value.release,
    });
    if (!phone.ok) return fail({ reason: "error", error: phone.error });
    return {
      ok: true,
      value: {
        binding: {
          release: running.value.release,
          bundle_hash: read.value.bundle_hash,
          process_nonce: running.value.process_nonce,
          phone_capabilities: phone.value,
        },
        declaration: read.value,
      },
    };
  }

  function checkScreen(
    args: ViewArgs,
    declaration: ReleaseView,
  ): Result<Pick<ViewEntry, "screen" | "params">> {
    if (
      !["tab", "panel", "sidebar", "tray", "phone", "component"].includes(
        args.place,
      )
    ) {
      return err({
        code: "invalid_input",
        message: "the screen does not open in this place",
      });
    }
    if (
      (args.place === "phone") !== (args.screen !== undefined) ||
      (args.place === "component") !== (args.component !== undefined)
    ) {
      return err({
        code: "invalid_input",
        message:
          "screen is for phone views and component is for component views",
      });
    }
    const component =
      args.place === "component"
        ? declaration.components.find((item) => item.name === args.component)
        : undefined;
    if (args.place === "component" && component === undefined) {
      return err({
        code: "not_found",
        message: "the app has no such component",
      });
    }
    const screen =
      args.place === "phone"
        ? declaration.phone_screens.find((item) => item.key === args.screen)
        : declaration.screen;
    if (component === undefined && screen === undefined) {
      return err({
        code: "invalid_input",
        message:
          args.place === "phone"
            ? "the app has no such phone screen"
            : "the app has no desktop screen",
      });
    }
    const folder =
      args.screen ??
      /^\/screens\/([^/]+)\/index\.html$/.exec(
        component?.path ?? declaration.screen!.path,
      )?.[1];
    if (folder === undefined) {
      return err({
        code: "unavailable",
        message: "release the app again with path /screens/<dir>/index.html",
      });
    }
    if (args.params === undefined && component === undefined)
      return ok({ screen: folder, params: null });
    const checked = validateInput(
      component ? (component.props ?? null) : (screen?.params ?? null),
      args.params ?? {},
    );
    if (!checked.ok) {
      return err({
        code: "invalid_input",
        message: "params do not match the view",
      });
    }
    return ok({ screen: folder, params: (checked.value ?? {}) as JsonObject });
  }

  // live view의 release는 처음 열 때만 확인하고, preview의 release는 신원에 포함한다.
  function identityOf(args: ViewArgs): string {
    return canonicalize(
      args.mode === "live" ? { ...args, release: null } : args,
    );
  }

  function apply(entry: ViewEntry, bound: Bound): void {
    entry.binding = bound.binding;
    entry.subscriptions =
      entry.args.mode === "live"
        ? (bound.declaration?.subscriptions ?? [])
        : [];
    entry.lost = null;
    entry.rejected.clear();
  }

  function outputOf(entry: ViewEntry): AppViewsOpenOutput {
    return {
      view: entry.view,
      release: entry.binding.release,
      bundle_hash: entry.binding.bundle_hash,
      process_nonce: entry.binding.process_nonce,
      screen: entry.screen,
      params: entry.params,
      phone_capabilities: entry.binding.phone_capabilities,
    };
  }

  function lose(entry: ViewEntry, reason: LostReason): void {
    entry.lost = reason;
    ports.publish(entry.args.app, {
      owner: entry.owner,
      view: entry.view,
      kind: "lost",
      reason,
    });
  }

  // owner의 view가 상한에 닿았으면 가장 오래 쓰지 않은 것을 내보낸다.
  function makeRoom(owner: string): void {
    let count = 0;
    let oldest: ViewEntry | undefined;
    for (const entry of entries.values()) {
      if (entry.owner !== owner) continue;
      count += 1;
      if (oldest === undefined || entry.used < oldest.used) oldest = entry;
    }
    if (count < VIEWS_PER_OWNER || oldest === undefined) return;
    remove(keyOf(owner, oldest.view));
    lose(oldest, "evicted");
  }

  return {
    async open(
      owner: string,
      input: AppViewsOpenInput,
    ): Promise<Result<AppViewsOpenOutput>> {
      const { view, ...args } = input;
      const key = keyOf(owner, view);
      const existing = entries.get(key);
      if (existing !== undefined) {
        // 같은 인자의 다시 열기(resume)는 지금 binding을 다시 읽어 돌려준다.
        if (identityOf(existing.args) !== identityOf(args)) {
          return err({
            code: "conflict",
            message: "the view is open with other arguments",
          });
        }
        const bound = await resolve(args, null);
        if (!bound.ok) return err(errorOf(bound.failure));
        if (entries.get(key) !== existing) {
          return err({ code: "conflict", message: "the view changed" });
        }
        const screen = checkScreen(args, bound.value.declaration);
        if (!screen.ok) return screen;
        Object.assign(existing, screen.value);
        apply(existing, bound.value);
        touch(existing);
        return ok(outputOf(existing));
      }
      const bound = await resolve(args, args.release);
      if (!bound.ok) return err(errorOf(bound.failure));
      const screen = checkScreen(args, bound.value.declaration);
      if (!screen.ok) return screen;
      const raced = entries.get(key);
      if (raced !== undefined && identityOf(raced.args) !== identityOf(args)) {
        return err({
          code: "conflict",
          message: "the view is open with other arguments",
        });
      }
      if (raced === undefined) makeRoom(owner);
      const entry: ViewEntry = {
        owner,
        view,
        args,
        binding: bound.value.binding,
        ...screen.value,
        subscriptions: [],
        lost: null,
        rejected: new Set(),
        used: 0,
      };
      apply(entry, bound.value);
      touch(entry);
      add(key, entry);
      return ok(outputOf(entry));
    },

    /** 다른 owner의 view와 없는 view는 같다(undefined). */
    get(owner: string, view: string): ViewEntry | undefined {
      return entries.get(keyOf(owner, view));
    },

    close(owner: string, view: string): boolean {
      return remove(keyOf(owner, view));
    },

    /** host가 owner의 연결을 잃었다. 그 owner의 view를 모두 지운다. 받을 곳이 없으니 event는 내지 않는다. */
    closeOwner(owner: string): void {
      for (const [key, entry] of entries) {
        if (entry.owner === owner) remove(key);
      }
    },

    touch,

    entries(): IterableIterator<ViewEntry> {
      return entries.values();
    },

    /**
     * `AppViewChanged`. 그 앱의 모든 view를 다시 묶고 view마다 `rebound`(binding이 그대로여도) 또는 `lost`를 낸다.
     * lost view는 표에 남아 다음 변경이나 다시 열기로 되살아난다.
     */
    async rebind(app: string): Promise<void> {
      const targets = [...entries.values()].filter(
        (entry) => entry.args.app === app,
      );
      await Promise.all(
        targets.map(async (entry) => {
          const bound = await resolve(entry.args, null);
          if (entries.get(keyOf(entry.owner, entry.view)) !== entry) return;
          if (!bound.ok) return lose(entry, lostOf(bound.failure));
          const screen = checkScreen(entry.args, bound.value.declaration);
          if (!screen.ok)
            return lose(
              entry,
              entry.args.place === "component" ? "conflict" : "app_stopped",
            );
          Object.assign(entry, screen.value);
          apply(entry, bound.value);
          ports.publish(app, {
            owner: entry.owner,
            view: entry.view,
            kind: "rebound",
            release: entry.binding.release,
            bundle_hash: entry.binding.bundle_hash,
            process_nonce: entry.binding.process_nonce,
          });
        }),
      );
    },
  };
}

export type ViewTable = ReturnType<typeof createViewTable>;
