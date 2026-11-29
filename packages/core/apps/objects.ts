import { ok } from "../../base/mod.ts";
import type {
  LedgerReference,
  ObjectDeclarations,
  Query,
} from "../object-graph/declare.ts";
import type { Tx } from "../../protocol/server/mod.ts";
import { eraseBlobRefs } from "../storage/blobs/mod.ts";
import { withEraseWindow } from "../storage/ledger/mod.ts";
import { deleteAnnotations } from "./annotations/retention.ts";
import { discardBackups } from "./data/discard.ts";
import { CHANGESET_OWNER_KIND } from "./invocations/changesets.ts";
import { eraseAppNotices } from "./notices/commands.ts";
import { loadApp } from "./registration/store.ts";
import { eraseAppReviews } from "./sdk-status/review-store.ts";
import { eraseSyncLog } from "./sync/log.ts";

// 앱 하나가 혼자 가진 ledger 기록을 한 Tx에서 지운다. 파일(source 폴더, bundle, data DB, log)과 shell 쪽 남은 것은
// commit 뒤 정리(`wiring/apps-delete.ts`)가 지운다. ledger를 먼저 지우므로 중간에 끊겨도 "설치된 척하는 반쯤 지운 앱"은 없다.
//
// DELETE trigger가 평소 막는 표(apps, releases, grants, invocations, app_rewinds)는 `withEraseWindow`가 연 창 안에서만 지울 수
// 있다(storage/ledger/erase.ts). 창은 trigger가 표 이름 하나만 보므로 표마다 그 표를 지우는 동안만 연다.
// 지우지 않고 남기는 것: events와 command_results(immutable), program notices와 workflow_lines(기록),
// jobs의 run 기록과 runs(job·다른 앱의 이력), packages(공개 묶음), secret 값(이름은 앱 사이에 공유된다).
// 지운 앱이 주인인 package는 주인 없음이 된다. 지운 앱 id는 다시 쓰이지 않아, 남겨 두면 누구도 새 판을 내지 못한다.

// 앱을 가리키는 자기 참조의 공통 꼴이다. 순서가 뜻을 가진다(아래 배열): blob 참조는 소유 행보다, FK 자식은 `releases`보다,
// 모두 app kind의 `erase`보다 앞이다.
function owned(
  name: string,
  table: string,
  column: string,
  options: {
    find: (q: Query, app: string) => { id: string; label: string }[];
    erase: LedgerReference["erase"];
  },
): LedgerReference {
  return {
    name,
    from: null,
    to: "app",
    by: "id",
    table,
    column,
    on_delete: "cascade",
    on_archive: "keep",
    ...options,
  };
}

const rowsOf =
  (
    sql: string,
    label: (row: Record<string, unknown>) => string = (row) =>
      String(row["id"]),
  ) =>
  (q: Query, app: string) =>
    q
      .all(sql, [app])
      .map((row) => ({ id: String(row["id"]), label: label(row) }));

const dropRows = (tx: Tx, sql: string, app: string) => {
  tx.sql.run(sql, [app]);
};

export const APP_OBJECTS: ObjectDeclarations = {
  kinds: [
    {
      kind: "app",
      lives: "ledger",
      lifecycle: ["archive", "restore", "delete", "rename"],
      label(q, id) {
        const app = loadApp(q, id);
        return app.ok && app.value !== null
          ? `${app.value.name} (${app.value.slug})`
          : null;
      },
      status(q, id) {
        const app = loadApp(q, id);
        return app.ok && app.value !== null ? app.value.status : null;
      },
      // `grants`·`app_folders`·`app_icons`는 FK로 `apps`를 가리키므로 마지막이다.
      erase(tx, id) {
        tx.sql.run("DELETE FROM app_folders WHERE app = ?", [id]);
        tx.sql.run("DELETE FROM app_icons WHERE app = ?", [id]);
        withEraseWindow(tx.sql, ["apps"], () =>
          tx.sql.run("DELETE FROM apps WHERE id = ?", [id]),
        );
        return ok(undefined);
      },
    },
    {
      kind: "release",
      lives: "ledger",
      // release는 따로 지우지 않는다. 앱과 같이 간다.
      lifecycle: [],
      label(q, id) {
        const row = q.get("SELECT number FROM releases WHERE id = ?", [id]);
        return row === undefined ? null : `#${String(row["number"])}`;
      },
      erase(tx, id) {
        withEraseWindow(tx.sql, ["releases"], () =>
          tx.sql.run("DELETE FROM releases WHERE id = ?", [id]),
        );
        return ok(undefined);
      },
    },
  ],
  references: [
    owned("apps.app_sync_log.app", "app_sync_log", "app", {
      find: rowsOf("SELECT seq AS id FROM app_sync_log WHERE app = ?"),
      // 폰 sync log. 임시 snapshot file은 앱 폴더 아래라 commit 뒤 폴더와 같이 지워진다.
      erase: (tx, app) => eraseSyncLog(tx, app),
    }),
    owned("apps.blob_refs.backup", "blob_refs", "owner_key", {
      find: rowsOf(
        "SELECT release || '/' || attempt AS id FROM app_data_records WHERE app = ? AND kind = 'backup'",
      ),
      // blob 참조는 소유 행(app_data_records)보다 먼저 지운다. 파일은 평소 gc가 거둔다.
      erase: (tx, app) => discardBackups(tx, app),
    }),
    owned("apps.blob_refs.changeset", "blob_refs", "owner_key", {
      find: rowsOf(
        "SELECT id FROM invocations WHERE app = ? AND changeset_hash IS NOT NULL",
      ),
      erase(tx, app) {
        const invocations = tx.sql
          .all("SELECT id FROM invocations WHERE app = ?", [app])
          .map((row) => String(row["id"]));
        return eraseBlobRefs(tx, CHANGESET_OWNER_KIND, invocations);
      },
    }),
    owned("apps.annotation_batches.app", "annotation_batches", "app", {
      find: rowsOf("SELECT id FROM annotation_batches WHERE app = ?"),
      erase(tx, app) {
        const annotations = tx.sql
          .all(
            `SELECT a.id FROM annotations a JOIN annotation_batches b ON b.id = a.batch
             WHERE b.app = ?`,
            [app],
          )
          .map((row) => String(row["id"]));
        const annotated = deleteAnnotations(tx, annotations);
        if (!annotated.ok) return annotated;
        dropRows(tx, "DELETE FROM annotation_batches WHERE app = ?", app);
        return ok(undefined);
      },
    }),
    // program 줄은 기록이라 trigger가 지우기를 막고 남는다.
    owned("apps.notices.app", "notices", "app", {
      find: rowsOf("SELECT id FROM notices WHERE source = 'app' AND app = ?"),
      erase(tx, app) {
        eraseAppNotices(tx, app);
        return ok(undefined);
      },
    }),
    owned(
      "apps.app_event_publications.publisher",
      "app_event_publications",
      "publisher",
      {
        find: rowsOf(
          "SELECT id FROM app_event_publications WHERE publisher = ?",
        ),
        erase(tx, app) {
          dropRows(
            tx,
            "DELETE FROM app_event_publications WHERE publisher = ?",
            app,
          );
          return ok(undefined);
        },
      },
    ),
    // review와 그 앱 workspace의 follow-up(`follow_up_items`)을 함께 센다.
    owned("apps.sdk_reviews.app", "sdk_reviews", "app", {
      find: rowsOf(
        `SELECT id FROM sdk_reviews WHERE app = ?1
         UNION ALL SELECT id FROM follow_up_items WHERE workspace_kind = 'app' AND workspace_id = ?1`,
      ),
      erase(tx, app) {
        eraseAppReviews(tx, app);
        return ok(undefined);
      },
    }),
    {
      name: "apps.packages.owner_app",
      from: null,
      to: "app",
      by: "id",
      table: "packages",
      column: "owner_app",
      on_delete: "detach",
      on_archive: "keep",
      find: rowsOf("SELECT id FROM packages WHERE owner_app = ?"),
      detach(tx, app) {
        dropRows(
          tx,
          "UPDATE packages SET owner_app = NULL WHERE owner_app = ?",
          app,
        );
        return ok(undefined);
      },
    },
    // releases를 가리키는 표부터 지운다.
    owned("apps.activation_consents.app", "activation_consents", "app", {
      find: rowsOf(
        "SELECT release AS id FROM activation_consents WHERE app = ?",
      ),
      erase(tx, app) {
        dropRows(tx, "DELETE FROM activation_consents WHERE app = ?", app);
        return ok(undefined);
      },
    }),
    owned(
      "apps.activation_requests.release",
      "activation_requests",
      "release",
      {
        find: rowsOf(
          "SELECT release AS id FROM activation_requests WHERE release IN (SELECT id FROM releases WHERE app = ?)",
        ),
        erase(tx, app) {
          dropRows(
            tx,
            "DELETE FROM activation_requests WHERE release IN (SELECT id FROM releases WHERE app = ?)",
            app,
          );
          return ok(undefined);
        },
      },
    ),
    owned("apps.app_data_records.app", "app_data_records", "app", {
      find: rowsOf(
        "SELECT release || '/' || attempt || '/' || kind AS id FROM app_data_records WHERE app = ?",
      ),
      erase(tx, app) {
        dropRows(tx, "DELETE FROM app_data_records WHERE app = ?", app);
        return ok(undefined);
      },
    }),
    owned("apps.invocations.app", "invocations", "app", {
      find: rowsOf("SELECT id FROM invocations WHERE app = ?"),
      erase(tx, app) {
        withEraseWindow(tx.sql, ["invocations"], () =>
          dropRows(tx, "DELETE FROM invocations WHERE app = ?", app),
        );
        return ok(undefined);
      },
    }),
    owned("apps.app_rewinds.app", "app_rewinds", "app", {
      find: rowsOf("SELECT id FROM app_rewinds WHERE app = ?"),
      erase(tx, app) {
        withEraseWindow(tx.sql, ["app_rewinds"], () =>
          dropRows(tx, "DELETE FROM app_rewinds WHERE app = ?", app),
        );
        return ok(undefined);
      },
    }),
    owned("apps.grants.app", "grants", "app", {
      find: rowsOf("SELECT id FROM grants WHERE app = ?"),
      erase(tx, app) {
        withEraseWindow(tx.sql, ["grants"], () =>
          dropRows(tx, "DELETE FROM grants WHERE app = ?", app),
        );
        return ok(undefined);
      },
    }),
    // release는 지우는 command가 없어 앱 지우기가 유일한 길이다. 그래프가 release kind의 `erase`로 지운다.
    {
      name: "apps.releases.app",
      from: "release",
      to: "app",
      by: "id",
      table: "releases",
      column: "app",
      on_delete: "cascade",
      on_archive: "keep",
      find: rowsOf("SELECT id FROM releases WHERE app = ? ORDER BY number"),
    },
  ],
};
