import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { manualClock } from "../../../base/mod.ts";
import { applyMigrations } from "../../storage/migration/mod.ts";
import { OBJECT_KINDS } from "../../../protocol/objects/kinds.ts";
import { TEAMS, WIRINGS } from "./assembly.ts";
import { OBJECT_DECLARATIONS } from "./object-declarations.ts";
import { assemble } from "./registration.ts";

// 다른 object의 id를 담는 ledger 칸이 선언 없이 생기면 그 object를 지울 때 그 칸이 조용히 남는다(지운 대상을 가리키는 기록). 선언이 먼저고
// 이 test는 선언 없이 object 이름을 가진 칸을 찾아 묻는다. 설정과 file 참조는 칸 이름으로 가릴 수 없어 보지 않는다.

// 참조가 아닌 칸이다. 키는 "<표>.<칸>"이고 값은 이유다. 칸이 없어지면 이 줄도 지워야 한다(낡은 줄이 남지 않게).
const PROJECT =
  "project는 지울 수 없다(보관만 한다). 지움이 없어 정책이 필요 없다";
const RELEASE =
  "release는 앱의 하위 행이다. 같은 행의 app 칸(또는 release를 가진 표의 app 칸)이 선언돼 앱을 지울 때 같이 지운다";
const KEPT_SESSION =
  "미확인: session을 지워도 남는 기록 칸이다(keep으로 선언하지 않았다)";
const OTHER_MACHINE =
  "다른 컴퓨터의 id도 담는다. 이 컴퓨터가 그 지움을 알 길이 없다(roadmap 정한 것 8)";
const NOT_REFERENCES: Record<string, string> = {
  "acp_items.session": "FK on delete cascade가 session 행과 같이 지운다",
  "ui_surfaces.session": "FK on delete cascade가 session 행과 같이 지운다",
  "annotation_refs.annotation":
    "annotation의 하위 행이다. `deleteAnnotations`가 annotation과 같이 지운다",
  "app_folders.app": "app kind의 erase가 지운다",
  "app_icons.app": "app kind의 erase가 지운다",
  "apps.active_release": "app 자신의 표의 칸이다(그 app의 release)",
  "project_folders.project": "project 자신의 하위 행이다. " + PROJECT,
  "project_icons.project": "project 자신의 하위 행이다. " + PROJECT,
  "job_runs.job": "job의 하위 행이다. job kind의 erase(`deleteJob`)가 지운다",
  "sessions.harness_session":
    "harness가 자기 session id를 적는 칸이다(object id가 아니다)",
  "provider_credential_model_blocks.credential":
    "계정 record의 하위 행(`model_blocks`)이다",
  "annotation_batches.project": PROJECT,
  "flow_sdk_reviews.project": PROJECT,
  "notices.project": PROJECT,
  "sessions.project": PROJECT,
  "workflow_definitions.project": PROJECT,
  "workflow_instances.project": PROJECT,
  "activation_consents.release": RELEASE,
  "annotations.release": RELEASE,
  "app_data_records.release": RELEASE,
  "app_event_publications.release": RELEASE,
  "app_rewinds.release": RELEASE,
  "app_sync_log.release": RELEASE,
  "invocations.release": RELEASE,
  "flow_sdk_reviews.workflow":
    "workflow 이름이다(옛 칸). id 칸 `workflow_id`가 선언됐다",
  "workflow_instances.workflow":
    "workflow 이름이다(옛 칸). id 칸 `workflow_id`가 선언됐다",
  "folder_events_seen.app": OTHER_MACHINE,
  "folder_held.app": OTHER_MACHINE,
  "folder_reads.app": OTHER_MACHINE,
  "folder_streams.app": OTHER_MACHINE,
  "folder_written.app": OTHER_MACHINE,
  "app_remote_calls.app": "다른 컴퓨터의 앱 id다. " + OTHER_MACHINE,
  "agent_calls.remote_session": "다른 컴퓨터의 session id다. " + OTHER_MACHINE,
  "agent_assignments.agent":
    "옛 표다(정의 file의 `apps`로 옮겼다). 새 행이 생기지 않는다",
  "messages.origin_app":
    "보낼 때의 `<앱 id>|<slug>`를 얼린 이름표다. 앱을 지워도 대화 글은 남는다",
  "rewind_apps.app":
    "session의 되돌리기 기록이 적은 앱이다. 앱을 지워도 남고 session을 지울 때 같이 지운다",
  "runs.job":
    "미확인: job을 지워도 run이 남는 칸이다(keep으로 선언하지 않았다)",
  "app_remote_calls.caller_app":
    "미확인: 앱을 지워도 남는 호출 기록 칸이다(keep으로 선언하지 않았다)",
  "app_remote_calls.session": KEPT_SESSION,
  "agent_calls.from_session": KEPT_SESSION,
  "invocations.session": KEPT_SESSION,
  "session_waits.session": KEPT_SESSION,
  "sdk_reviews.session": KEPT_SESSION,
  "follow_up_items.session": KEPT_SESSION,
  "platform_reviews.session": KEPT_SESSION,
  "flow_sdk_reviews.session": KEPT_SESSION,
  "workflow_instances.editor_session": KEPT_SESSION,
  "workflow_instances.flow_agent":
    "미확인: agent를 가리키는 칸(이름이거나 id)이다",
};

// 실제 기동과 같은 적용기로 빈 DB에 모든 step을 차례로 적용한다(`schema-steps_test.ts`의 `registeredSteps`와 같은 목록).
async function withAppliedDatabase(use: (db: DatabaseSync) => void) {
  const wirings = WIRINGS.map((make) => make());
  const assembled = assemble(TEAMS, {});
  assert.ok(assembled.ok);
  const steps = [
    ...wirings.flatMap((wiring) => wiring.schemaSteps ?? []),
    ...assembled.value.schemaSteps,
    ...wirings.flatMap((wiring) => wiring.schemaStepsAfterTeams ?? []),
  ];
  const dir = mkdtempSync(join(tmpdir(), "lophn-object-declarations-"));
  const path = join(dir, "ledger.sqlite");
  try {
    const applied = await applyMigrations(path, steps, {
      clock: manualClock(0),
    });
    assert.ok(applied.ok);
    const db = new DatabaseSync(path, { readOnly: true });
    try {
      use(db);
    } finally {
      db.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// provider 계정은 칸 이름에 `credential`로도 나온다.
const candidate = (column: string) =>
  [...OBJECT_KINDS, "credential"].some(
    (kind) =>
      column === kind ||
      column.endsWith(`_${kind}`) ||
      column.endsWith(`_${kind}_id`),
  );

test("ledger의 다른 object id 칸은 모두 참조로 선언되거나 이유와 함께 빠진다", async () => {
  const found = new Set<string>();
  await withAppliedDatabase((db) => {
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all()
      .map((row) => String(row["name"]));
    for (const table of tables) {
      for (const column of db.prepare(`PRAGMA table_info("${table}")`).all()) {
        if (candidate(String(column["name"]))) {
          found.add(`${table}.${String(column["name"])}`);
        }
      }
    }
  });
  const declared = new Set(
    OBJECT_DECLARATIONS.flatMap((one) => one.references ?? []).map(
      (reference) => `${reference.table}.${reference.column.split(".$")[0]}`,
    ),
  );
  const missing = [...found]
    .filter((key) => !declared.has(key) && !(key in NOT_REFERENCES))
    .sort();
  assert.deepEqual(
    missing,
    [],
    "선언이 없는 칸이다. objects.ts에 참조로 선언하거나 참조가 아니면 NOT_REFERENCES에 이유와 함께 둔다",
  );
  const stale = Object.keys(NOT_REFERENCES)
    .filter((key) => !found.has(key))
    .sort();
  assert.deepEqual(stale, [], "NOT_REFERENCES에 가리키는 칸이 없는 줄이 있다");
});
