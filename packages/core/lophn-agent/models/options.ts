import { err, ok, type Result } from "../../../base/mod.ts";
import type {
  CatalogEntry,
  ModelChoice,
  OptionValues,
} from "../../../protocol/lophn-agent/mod.ts";
import { providerModelOptions } from "../../../protocol/lophn-agent/model-picker.ts";
import type { Sql } from "../../../protocol/server/mod.ts";
import { loadProvider } from "../providers/store.ts";

// 저장할 때도 picker와 같은 Codex 계정의 Speed 축을 검사한다. 다른 축은 catalog가 정한다.
// 요청 필드로 옮기는 일은 wire.ts의 몫이다.

export function optionsForChoice(
  sql: Pick<Sql, "get" | "all">,
  entry: CatalogEntry | undefined,
  choice: ModelChoice,
  credentialId?: string,
  codexVersion?: string,
): Pick<CatalogEntry, "options"> | undefined {
  if (!Object.hasOwn(choice.option_values, "speed")) return entry;
  const loaded = loadProvider(sql, choice.provider, codexVersion);
  if (!loaded.ok || loaded.value === null) return entry;
  const provider = loaded.value;
  const credential =
    credentialId === undefined
      ? provider.credential
      : provider.credentials.find((item) => item.id === credentialId);
  if (credential === undefined) return entry;
  const options = providerModelOptions(
    { definition: provider.definition, credential },
    choice.model_name,
    entry,
  );
  return options === null ? entry : { options };
}

// 저장·호출 전에 없는 축이나 지원하지 않는 값을 invalid_input으로 거절한다.
// 다른 값으로 조용히 바꾸지 않고, 통과한 값은 입력과 같다. 맡김(없는 축)은 그대로 둔다.
export function validateOptionValues(
  entry: Pick<CatalogEntry, "options">,
  values: OptionValues,
): Result<Record<string, string>> {
  const axes = entry.options ?? [];
  for (const [id, value] of Object.entries(values)) {
    const axis = axes.find((candidate) => candidate.id === id);
    if (axis === undefined) {
      return err({
        code: "invalid_input",
        message: `이 model에 없는 option 축이다: ${id}`,
      });
    }
    if (!axis.values.some((candidate) => candidate.value === value)) {
      return err({
        code: "invalid_input",
        message: `이 model의 ${id} 축이 지원하지 않는 값이다: ${value}`,
      });
    }
  }
  return ok({ ...values });
}

// 검증한 뒤 호출에 쓸 값을 정한다. 값이 없는 축은 catalog가 확인한 default_value가 있으면
// 그 값을 채우고, 없으면 그 축을 비워 둔다.
export function resolveOptionValues(
  entry: CatalogEntry,
  values: OptionValues,
): Result<Record<string, string>> {
  const checked = validateOptionValues(entry, values);
  if (!checked.ok) return checked;
  const resolved: Record<string, string> = { ...checked.value };
  for (const axis of entry.options ?? []) {
    if (resolved[axis.id] === undefined && axis.default_value !== null) {
      resolved[axis.id] = axis.default_value;
    }
  }
  return ok(resolved);
}
