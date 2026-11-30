import {
  type Clock,
  err,
  type IdSource,
  ok,
  type Result,
} from "../../../../base/mod.ts";
import type { Id } from "../../../../protocol/base/mod.ts";
import { publishStateChanged } from "../../../../protocol/events/changes.ts";
import type {
  EnvironmentMark,
  SettingsExportDependencyTarget,
  StagedSettingsBatch,
} from "../../../../protocol/folder/settings-export.ts";
import type { Bus } from "../../../events/ports.ts";
import { insertFollowUp } from "../../../follow-ups/mod.ts";
import { openConnection } from "../../../storage/ledger/mod.ts";

// 받아 적용한 설정에서 환경에 기대는 줄과 없는 것을 그 workspace의 agent가 볼 follow-up 한 줄로 쓴다.
// 바로 보내지 않는다: 적용은 사람이 한 일이고 agent는 follow-up 목록으로 받는다. 글은 고치지 않는다.
export function writeImportFollowUp(
  deps: { ledgerPath: string; clock: Clock; ids: IdSource; bus: Bus },
  input: {
    project: Id<"prj"> | null;
    batch: StagedSettingsBatch;
    marks: readonly EnvironmentMark[];
    missing: readonly SettingsExportDependencyTarget[];
  },
): Result<string> {
  const { batch, marks, missing } = input;
  const lines: string[] = [];
  if (marks.length > 0 && batch.environment !== null) {
    lines.push(
      `Sent from ${batch.environment.os}, home ${batch.environment.home}. These lines depend on that computer:`,
    );
    for (const mark of marks) {
      lines.push(
        `- ${mark.item.kind}:${mark.item.id} ${mark.rel_path}:${mark.line} (${mark.why}) ${mark.text}`,
      );
    }
  }
  for (const target of missing) {
    lines.push(
      `Missing here: ${target.kind}:${target.label ?? target.id}${target.kind === "app" ? " (apps arrive with release and folder sync)" : ""}`,
    );
  }
  lines.push(
    "Nothing was rewritten. Change only what does not fit this computer, then tell the person what you changed. Missing ones connect when they arrive.",
  );

  const opened = openConnection(deps.ledgerPath);
  if (!opened.ok) return opened;
  try {
    opened.value.exec("BEGIN IMMEDIATE");
    const item = insertFollowUp(
      {
        sql: opened.value.sql,
        newId: (prefix: string) => deps.ids.newId(prefix),
        now: () => deps.clock.now(),
      },
      {
        workspace:
          input.project === null
            ? null
            : { kind: "project", id: input.project },
        origin: "cascade",
        source_ref: batch.id,
        title: `Check settings imported from ${batch.from_name}`,
        body: lines.join("\n"),
      },
    );
    opened.value.exec("COMMIT");
    publishStateChanged(deps.bus, deps.clock.now(), [
      { name: "follow_ups", id: null },
    ]);
    return ok(item.id);
  } catch (thrown) {
    try {
      if (opened.value.inTransaction()) opened.value.exec("ROLLBACK");
    } catch {
      // ignore rollback error
    }
    return err({
      code: "unavailable",
      message: `could not write the settings follow-up: ${thrown instanceof Error ? thrown.message : String(thrown)}`,
    });
  } finally {
    opened.value.close();
  }
}
