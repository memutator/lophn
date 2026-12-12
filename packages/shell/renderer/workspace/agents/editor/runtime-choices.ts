// Coding Preset의 복수 런타임(`runtime` + `harness_choices` + `default_harness_choice`)을
// 하나의 목록처럼 추가·변경·이름 바꾸기·기본 지정·제거하는 순수 조작.
import {
  DEFAULT_HARNESS_CHOICE,
  type HarnessConfig,
  type HarnessRuntime,
  harnessChoiceKeySchema,
} from "../../../../../protocol/lophn-agent/agent-values.ts";
import type { AgentDraft } from "../source.ts";
import { withField } from "./editor-model.ts";

const MAX_KEY_LENGTH = 48;

function choiceBaseOf(harness: HarnessRuntime): string {
  const normalized = harness
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (
    normalized !== "" &&
    normalized !== DEFAULT_HARNESS_CHOICE &&
    harnessChoiceKeySchema.safeParse(normalized).success
  ) {
    return normalized;
  }
  return "runtime";
}

/** `harness`에 대해 기존 key와 겹치지 않는 유효한 `harness_choices` key를 만든다. */
export function nextChoiceKey(
  harness: HarnessRuntime,
  used: ReadonlySet<string>,
): string {
  const base = choiceBaseOf(harness);
  if (!used.has(base)) return base;
  for (let n = 2; ; n += 1) {
    const suffix = `-${n}`;
    const candidate = `${base.slice(0, MAX_KEY_LENGTH - suffix.length)}${suffix}`;
    if (!used.has(candidate)) return candidate;
  }
}

/** 사람이 따로 지은 별명이 아니라 `nextChoiceKey`가 자동 생성한 형태인지 판별한다. */
export function isAutoChoiceKey(key: string, harness: HarnessRuntime): boolean {
  const base = choiceBaseOf(harness);
  if (key === base) return true;
  if (!key.startsWith(`${base}-`)) return false;
  const suffix = key.slice(base.length + 1);
  return /^\d+$/.test(suffix) && Number(suffix) >= 2;
}

/** 새 런타임을 즉시 하나 추가한다. 아직 안 쓴 설치 harness를 우선 고르고, 없으면 기본 harness를 쓴다. */
export function addRuntimeChoice(
  definition: AgentDraft,
  primaryRuntime: HarnessRuntime,
  availableRuntimes: readonly HarnessRuntime[],
): { readonly definition: AgentDraft; readonly key: string } {
  const saved = definition.harness_choices ?? {};
  const usedHarnesses = new Set<HarnessRuntime>([
    primaryRuntime,
    ...Object.values(saved).map((choice) => choice.harness),
  ]);
  const nextHarness =
    availableRuntimes.find((one) => !usedHarnesses.has(one)) ?? primaryRuntime;
  const key = nextChoiceKey(nextHarness, new Set(Object.keys(saved)));
  return {
    key,
    definition: withField(definition, "harness_choices", {
      ...saved,
      [key]: { harness: nextHarness },
    }),
  };
}

/** 기본 런타임의 CLI harness를 바꾼다. 이전 harness의 model·계정은 비우고 추가 런타임은 유지한다. */
export function changePrimaryRuntime(
  definition: AgentDraft,
  picked: HarnessRuntime,
): AgentDraft {
  if (definition.runtime === picked) return definition;
  const next: Record<string, unknown> = {
    ...definition,
    runtime: picked,
  };
  delete next.harness_config;
  delete next.harness_account;
  return next as unknown as AgentDraft;
}

/** 추가 런타임 항목의 CLI harness를 바꾼다. key가 자동 생성된 것이면 새 harness 이름으로 함께 맞춘다. */
export function changeChoiceHarness(
  definition: AgentDraft,
  oldKey: string,
  picked: HarnessRuntime,
): { readonly definition: AgentDraft; readonly key: string } {
  const saved = definition.harness_choices ?? {};
  const current = Object.hasOwn(saved, oldKey) ? saved[oldKey] : undefined;
  if (current === undefined || current.harness === picked) {
    return { definition, key: oldKey };
  }
  const otherKeys = new Set(
    Object.keys(saved).filter((entry) => entry !== oldKey),
  );
  const nextKey = isAutoChoiceKey(oldKey, current.harness)
    ? nextChoiceKey(picked, otherKeys)
    : oldKey;
  const nextChoices = Object.fromEntries(
    Object.entries(saved).map(([key, choice]) =>
      key === oldKey ? [nextKey, { harness: picked }] : [key, choice],
    ),
  );
  let updated = withField(definition, "harness_choices", nextChoices);
  if (definition.default_harness_choice === oldKey && nextKey !== oldKey) {
    updated = withField(updated, "default_harness_choice", nextKey);
  }
  return { definition: updated, key: nextKey };
}

/** 추가 런타임 항목의 model·옵션 설정을 갱신한다. */
export function updateChoiceConfig(
  definition: AgentDraft,
  key: string,
  config: HarnessConfig | undefined,
): AgentDraft {
  const saved = definition.harness_choices ?? {};
  const current = Object.hasOwn(saved, key) ? saved[key] : undefined;
  if (current === undefined) return definition;
  const nextChoice =
    config === undefined
      ? { harness: current.harness }
      : { harness: current.harness, config };
  return withField(definition, "harness_choices", {
    ...saved,
    [key]: nextChoice,
  });
}

export type RenameChoiceResult =
  | {
      readonly ok: true;
      readonly definition: AgentDraft;
      readonly key: string;
    }
  | { readonly ok: false; readonly reason: "invalid" | "duplicate" };

/** 추가 런타임 항목의 key를 순서를 유지한 채 바꾼다. 기본 런타임으로 지정돼 있었으면 함께 옮긴다. */
export function renameChoiceKey(
  definition: AgentDraft,
  oldKey: string,
  rawNext: string,
): RenameChoiceResult {
  const nextKey = rawNext.trim();
  if (nextKey === oldKey) return { ok: true, definition, key: oldKey };
  if (
    !harnessChoiceKeySchema.safeParse(nextKey).success ||
    nextKey === DEFAULT_HARNESS_CHOICE
  ) {
    return { ok: false, reason: "invalid" };
  }
  const saved = definition.harness_choices ?? {};
  if (Object.hasOwn(saved, nextKey)) {
    return { ok: false, reason: "duplicate" };
  }
  if (!Object.hasOwn(saved, oldKey)) {
    return { ok: true, definition, key: oldKey };
  }
  const nextChoices = Object.fromEntries(
    Object.entries(saved).map(([key, choice]) =>
      key === oldKey ? [nextKey, choice] : [key, choice],
    ),
  );
  let updated = withField(definition, "harness_choices", nextChoices);
  if (definition.default_harness_choice === oldKey) {
    updated = withField(updated, "default_harness_choice", nextKey);
  }
  return { ok: true, definition: updated, key: nextKey };
}

/**
 * 목록에서 런타임 하나를 제거한다. 마지막 남은 1개는 지우지 않는다.
 * 첫 번째(`default`) 항목을 지우면 다음 추가 런타임을 기본 위치로 승격한다.
 */
export function removeRuntimeChoice(
  definition: AgentDraft,
  key: string,
): AgentDraft {
  const saved = definition.harness_choices ?? {};
  const entries = Object.entries(saved);
  if (key === DEFAULT_HARNESS_CHOICE) {
    const first = entries[0];
    if (first === undefined) return definition;
    const [promotedKey, promoted] = first;
    const rest = entries.slice(1);
    const next: Record<string, unknown> = {
      ...definition,
      runtime: promoted.harness,
    };
    if (promoted.config === undefined) delete next.harness_config;
    else next.harness_config = promoted.config;
    if (promoted.harness !== definition.runtime) delete next.harness_account;
    if (rest.length === 0) delete next.harness_choices;
    else next.harness_choices = Object.fromEntries(rest);
    if (
      rest.length === 0 ||
      definition.default_harness_choice === promotedKey
    ) {
      delete next.default_harness_choice;
    }
    return next as unknown as AgentDraft;
  }
  if (!Object.hasOwn(saved, key)) return definition;
  const remaining = Object.fromEntries(
    entries.filter(([entryKey]) => entryKey !== key),
  );
  const empty = Object.keys(remaining).length === 0;
  let updated = withField(
    definition,
    "harness_choices",
    empty ? undefined : remaining,
  );
  if (empty || definition.default_harness_choice === key) {
    updated = withField(updated, "default_harness_choice", undefined);
  }
  return updated;
}

/** 목록 중 어느 런타임을 기본으로 쓸지 정한다. */
export function setDefaultRuntimeChoice(
  definition: AgentDraft,
  key: string,
): AgentDraft {
  return withField(
    definition,
    "default_harness_choice",
    key === DEFAULT_HARNESS_CHOICE ? undefined : key,
  );
}
