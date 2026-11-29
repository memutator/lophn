import { err, ok, type Result } from "../../base/mod.ts";
import type { ObjectKind } from "../../protocol/objects/kinds.ts";
import type {
  FileReference,
  LedgerReference,
  ObjectDeclarations,
  ObjectKindDeclaration,
  SettingsReference,
} from "./declare.ts";

// 지울 때 도는 참조는 ledger와 file 둘이다(둘 다 find와 정책을 가진다).
export type Reference = LedgerReference | FileReference;

export type ObjectRegistry = {
  kind(kind: ObjectKind): ObjectKindDeclaration | undefined;
  // 그 kind를 가리키는 참조 가운데 그 kind를 선언하지 않은 `ObjectDeclarations`의 것(declarations 순서).
  others(kind: ObjectKind): readonly Reference[];
  // 그 kind를 선언한 `ObjectDeclarations`의 것.
  own(kind: ObjectKind): readonly Reference[];
  // `to`마다 선언 순서대로.
  settings(kind: ObjectKind): readonly SettingsReference[];
  // 참조(ledger, file, 설정)의 이름이다. 정리 등록의 이름과 겹치면 미리 보기의 `reference` key가 섞인다.
  hasReferenceName(name: string): boolean;
};

function bad(message: string): Result<never> {
  return err({ code: "internal", message: `object 선언이 틀렸다: ${message}` });
}

// 선언의 실수를 첫 지우기에서야 알지 않도록 기동 때 한 번 검사한다. `to`가 선언되지 않은 참조는 받는다
// (대상이 다음 wave에 선언된다. 지울 수 없는 대상이라 돌 일이 없다).
export function createObjectRegistry(
  declarations: readonly ObjectDeclarations[],
): Result<ObjectRegistry> {
  const kinds = new Map<ObjectKind, ObjectKindDeclaration>();
  for (const one of declarations) {
    for (const kind of one.kinds ?? []) {
      if (kinds.has(kind.kind)) return bad(`kind가 둘 선언됐다: ${kind.kind}`);
      kinds.set(kind.kind, kind);
    }
  }
  const names = new Set<string>();
  const taken = (name: string): Result<void> => {
    if (names.has(name)) return bad(`참조 이름이 겹친다: ${name}`);
    names.add(name);
    return ok(undefined);
  };
  const cascaded: Reference[] = [];
  const others = new Map<ObjectKind, Reference[]>();
  const own = new Map<ObjectKind, Reference[]>();
  const settings = new Map<ObjectKind, SettingsReference[]>();
  const push = <T>(map: Map<ObjectKind, T[]>, kind: ObjectKind, value: T) => {
    const list = map.get(kind) ?? [];
    list.push(value);
    map.set(kind, list);
  };

  for (const one of declarations) {
    const declared = new Set((one.kinds ?? []).map((kind) => kind.kind));
    const references: Reference[] = [
      ...(one.references ?? []),
      ...(one.files ?? []),
    ];
    for (const reference of references) {
      const named = taken(reference.name);
      if (!named.ok) return named;
      const problem = checkReference(reference, kinds);
      if (problem !== null) return bad(`${reference.name}: ${problem}`);
      if (reference.on_delete === "cascade" && reference.from !== null) {
        cascaded.push(reference);
      }
      push(declared.has(reference.to) ? own : others, reference.to, reference);
    }
    for (const reference of one.settings ?? []) {
      const named = taken(reference.name);
      if (!named.ok) return named;
      if (reference.by === "name" && reference.on_rename === undefined) {
        return bad(`${reference.name}: by "name"이면 on_rename이 있어야 한다`);
      }
      if (reference.on_rename === "follow" && reference.rename === undefined) {
        return bad(
          `${reference.name}: on_rename follow면 rename이 있어야 한다`,
        );
      }
      push(settings, reference.to, reference);
    }
  }

  // 그래프가 지우는 kind(kind가 있는 cascade의 `from`)는 `erase`가 있어야 한다. 없으면 지웠다고 알리고 신호까지 내는데 행이 남는다.
  for (const reference of cascaded) {
    if (kinds.get(reference.from!)?.erase === undefined) {
      return bad(
        `${reference.name}: cascade로 지우는 kind ${reference.from}는 erase가 있어야 한다`,
      );
    }
  }

  return ok({
    hasReferenceName: (name) => names.has(name),
    kind: (kind) => kinds.get(kind),
    others: (kind) => others.get(kind) ?? [],
    own: (kind) => own.get(kind) ?? [],
    settings: (kind) => settings.get(kind) ?? [],
  });
}

function checkReference(
  reference: Reference,
  kinds: ReadonlyMap<ObjectKind, ObjectKindDeclaration>,
): string | null {
  // file 참조의 from은 늘 kind이고, ledger 참조는 cascade로 그 object를 그래프로 지울 때만 kind 선언이 필요하다.
  if (
    reference.from !== null &&
    ("place" in reference || reference.on_delete === "cascade") &&
    !kinds.has(reference.from)
  ) {
    return `from kind가 선언되지 않았다: ${reference.from}`;
  }
  if (reference.by === "name" && reference.on_rename === undefined) {
    return 'by "name"이면 on_rename이 있어야 한다';
  }
  if (
    reference.on_delete === "cascade" &&
    reference.from === null &&
    !("erase" in reference && reference.erase !== undefined)
  ) {
    return "from이 null인 cascade는 erase가 있어야 한다";
  }
  if (reference.on_delete === "detach" && reference.detach === undefined) {
    return "detach 정책은 detach가 있어야 한다";
  }
  if (reference.on_rename === "follow" && reference.rename === undefined) {
    return "on_rename follow는 rename이 있어야 한다";
  }
  return null;
}
