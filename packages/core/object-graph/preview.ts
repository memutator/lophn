import { err, ok, type Result } from "../../base/mod.ts";
import type { SettingsReader } from "../../protocol/config/mod.ts";
import type {
  DeletePolicy,
  ObjectKind,
  ObjectRef,
} from "../../protocol/objects/kinds.ts";
import type { Query } from "./declare.ts";
import type { ObjectCleanup, ObjectPreview } from "./ports.ts";
import type { ObjectRegistry, Reference } from "./registry.ts";

type Group = ObjectPreview["groups"][number];
type Outcome = Group["outcome"];

const EXAMPLES = 5;

const DELETE_OUTCOME: Record<DeletePolicy, Outcome> = {
  cascade: "removed",
  block: "blocked",
  detach: "detached",
  keep: "kept",
  hand_off: "handed_off",
};

// 지우기·보관·이름 바꿈 앞에 무엇이 어떻게 되는지를 같은 선언에서 읽는다(쓰지 않는다). 지우기 확인 창이 이것을 본다.
export async function previewObject(
  deps: {
    q: Query;
    registry: ObjectRegistry;
    settings: SettingsReader;
    cleanups: readonly ObjectCleanup[];
  },
  ref: ObjectRef,
  action: "delete" | "archive" | "rename",
): Promise<Result<ObjectPreview>> {
  const { q, registry, settings, cleanups } = deps;
  const declaration = registry.kind(ref.kind);
  const label = declaration?.label(q, ref.id) ?? null;
  if (label === null) {
    return err({ code: "not_found", message: `${ref.kind} not found` });
  }
  const groups = new Map<string, Group>();
  // 결과와 kind마다 본 object id다(한 object를 한 번만 센다).
  const distinct = new Map<string, Set<string>>();
  const add = (
    outcome: Outcome,
    reference: string,
    kind: Group["kind"],
    examples: readonly { id: string; label: string }[],
    count = examples.length,
  ) => {
    if (count === 0) return;
    if (kind !== null) {
      const key = `${outcome}\0${kind}`;
      const seen = distinct.get(key) ?? new Set<string>();
      for (const example of examples) seen.add(example.id);
      distinct.set(key, seen);
    }
    const group = groups.get(reference) ?? {
      outcome,
      reference,
      kind,
      count: 0,
      examples: [],
    };
    group.count += count;
    for (const example of examples) {
      if (group.examples.length >= EXAMPLES) break;
      if (group.examples.some((one) => one.id === example.id)) continue;
      group.examples.push(example);
    }
    groups.set(reference, group);
  };
  const referencesTo = (kind: ObjectRef["kind"]): readonly Reference[] => [
    ...registry.others(kind),
    ...registry.own(kind),
  ];
  const cleanupsOf = (kind: ObjectRef["kind"], on: ObjectCleanup["on"]) =>
    cleanups.filter((entry) => entry.kind === kind && entry.on === on);

  async function fromCleanups(
    objects: readonly ObjectRef[],
    on: ObjectCleanup["on"],
  ): Promise<void> {
    for (const object of objects) {
      for (const entry of cleanupsOf(object.kind, on)) {
        const found = await entry.preview?.(object.id);
        if (found === undefined || found === null) continue;
        add(
          on === "removed" ? "removed" : "paused",
          entry.name,
          null,
          [{ id: entry.name, label: found.label }],
          found.count,
        );
      }
    }
  }

  if (action === "delete") {
    // remove의 걷기와 같은 닫힌 집합이다. 막는 참조와 kind가 있는 cascade를 따라간다.
    const seen = new Set<string>();
    const objects: ObjectRef[] = [];
    const stack = [ref];
    while (stack.length > 0) {
      const object = stack.pop()!;
      const key = `${object.kind}:${object.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      objects.push(object);
      for (const reference of referencesTo(object.kind)) {
        const found = reference.find(q, object.id);
        add(
          DELETE_OUTCOME[reference.on_delete],
          reference.name,
          reference.from,
          found,
        );
        if (reference.on_delete === "cascade" && reference.from !== null) {
          for (const child of found) {
            stack.push({ kind: reference.from, id: child.id });
          }
        }
      }
      for (const reference of registry.settings(object.kind)) {
        const count = reference.find(settings, object.id);
        add(
          reference.on_delete === "cascade" ? "removed" : "kept",
          reference.name,
          null,
          [{ id: reference.key, label: reference.key }],
          count,
        );
      }
    }
    await fromCleanups(objects, "removed");
  } else if (action === "archive") {
    for (const reference of referencesTo(ref.kind)) {
      add(
        reference.on_archive === "pause" ? "paused" : "kept",
        reference.name,
        reference.from,
        reference.find(q, ref.id),
      );
    }
    await fromCleanups([ref], "archived");
  } else {
    // 새 이름은 받지 않는다: 무엇이 영향받는지는 옛 이름으로 정해진다. ledger의 follow는 program이 고쳐 사람이 할 일이 없다.
    for (const reference of referencesTo(ref.kind)) {
      if (reference.on_rename === "hand_off") {
        add(
          "handed_off",
          reference.name,
          reference.from,
          reference.find(q, ref.id),
        );
      }
    }
    for (const reference of registry.settings(ref.kind)) {
      if (reference.on_rename !== "follow") continue;
      add(
        "followed",
        reference.name,
        null,
        [{ id: reference.key, label: reference.key }],
        reference.find(settings, ref.id),
      );
    }
  }

  return ok({
    action,
    target: { ...ref, label },
    groups: [...groups.values()],
    objects: [...distinct].map(([key, ids]) => {
      const [outcome, kind] = key.split("\0") as [Outcome, ObjectKind];
      return { outcome, kind, count: ids.size };
    }),
  });
}
