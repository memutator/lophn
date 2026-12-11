// 창이 harness를 읽는 순수 함수. 목록은 그 컴퓨터의 `coding_agents/list`(내장과 켜진 plugin의 등록)이고 `useHarnesses`가 읽어 둔다.
// 목록을 아직 읽지 못했거나 모르는 id는 이름을 id로, 명령을 없음으로 둔다: 내장 표로 먼저 채우면 plugin harness만 늦게 서는 차이가 숨는다.
import type { HarnessSettingsView } from "../../../../protocol/coding-agent/coding-agents.ts";
import { harnessOfRuntime as builtinHarnessOfRuntime } from "../../../../protocol/coding-agent/harness-adapter.ts";

/** 읽어 둔 목록. 아직 읽지 못했으면 null이다. */
export type HarnessList = readonly HarnessSettingsView[] | null;

export function lineOf(
  list: HarnessList,
  id: string,
): HarnessSettingsView | undefined {
  return list?.find((line) => line.harness_id === id);
}

/** 보이는 이름. 모르면 id 그대로다. */
export function harnessLabel(list: HarnessList, id: string): string {
  return lineOf(list, id)?.label ?? id;
}

/** 터미널에 치는 명령. 사람이 바꾼 명령이 먼저고 없으면 그 harness의 첫 명령이다. */
export function harnessCommand(
  list: HarnessList,
  commands: Readonly<Record<string, string | undefined>>,
  id: string,
): string | undefined {
  return commands[id] ?? lineOf(list, id)?.commands[0];
}

/** GUI(chat)가 서는 harness면 그 모양. 아니면 null이다. */
export function guiOf(
  list: HarnessList,
  id: string,
): NonNullable<HarnessSettingsView["gui"]> | null {
  return lineOf(list, id)?.gui ?? null;
}

export interface RuntimeChoice {
  readonly runtime: string;
  readonly harness: string;
  readonly label: string;
}

/** agent 정의가 runtime으로 고를 수 있는 harness. 목록의 `runtime`이 있는 줄이다. */
export function runtimeChoices(list: HarnessList): readonly RuntimeChoice[] {
  return (list ?? []).flatMap((line) =>
    line.runtime === null
      ? []
      : [
          {
            runtime: line.runtime,
            harness: line.harness_id,
            label: line.label,
          },
        ],
  );
}

/** agent 정의의 runtime 이름에서 터미널 harness id를 구한다. 모르면 runtime 그대로다. */
export function harnessOfRuntime(list: HarnessList, runtime: string): string {
  return (
    list?.find((line) => line.runtime === runtime)?.harness_id ??
    builtinHarnessOfRuntime(runtime)
  );
}

/** 그 runtime의 보이는 이름. 목록에 없으면 null이다. */
export function runtimeName(list: HarnessList, runtime: string): string | null {
  return list?.find((line) => line.runtime === runtime)?.label ?? null;
}
