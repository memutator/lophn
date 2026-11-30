// 런처·앱 공간 테스트의 가짜 통로. core를 부르지 않고 부른 것을 기록한다.
import { newId } from "../../prefixed-id.ts";
import type {
  AppRow,
  AppsSource,
  OpenScreen,
  PublishedPackage,
  SourceResult,
} from "../source.ts";

export function appRow(
  id: string,
  name: string,
  options: Partial<Omit<AppRow, "id" | "name">> = {},
): AppRow {
  const number = Number(options.release);
  return {
    id,
    name,
    archived: false,
    release: null,
    releaseNumber: Number.isInteger(number) && number > 0 ? number : null,
    revision: "7",
    ...options,
  };
}

interface FakeAppsOptions {
  rows?: readonly AppRow[];
  /** 앱 공간이 여는 화면. 없으면 unavailable이다. */
  screen?: string;
  listFails?: boolean;
  /** 등록 결과 code. 없으면 성공이다. */
  createCode?: string;
  /** 보관·꺼내기 결과 code. 없으면 성공이다. */
  archiveCode?: string;
  /** 지우기 결과 code. 없으면 성공이다. */
  deleteCode?: string;
  /** 앱 id마다 그 앱이 주인인 공개 package. */
  published?: Readonly<Record<string, readonly PublishedPackage[]>>;
}

export function fakeApps(options: FakeAppsOptions = {}) {
  let rows = [...(options.rows ?? [])];
  const calls: unknown[][] = [];
  const source: AppsSource = {
    available: () => Promise.resolve({ ok: true, value: [] }),
    takeIn: () => Promise.resolve({ ok: false, reason: "sync_off" }),
    list() {
      calls.push(["list"]);
      return Promise.resolve(
        options.listFails
          ? { ok: false, code: "unavailable" }
          : { ok: true, value: rows },
      );
    },
    get(app) {
      calls.push(["get", app]);
      return Promise.resolve({
        ok: true,
        value: rows.find((row) => row.id === app) ?? null,
      });
    },
    create(draft) {
      calls.push(["create", draft.name, draft.description]);
      if (options.createCode) {
        return Promise.resolve({ ok: false, code: options.createCode });
      }
      const row = appRow(newId("app"), draft.name);
      rows = [...rows, row];
      return Promise.resolve({ ok: true, value: row });
    },
    setArchived(app, archived) {
      calls.push(["archive", app.id, archived, app.revision]);
      if (options.archiveCode) {
        return Promise.resolve({ ok: false, code: options.archiveCode });
      }
      const next: AppRow = {
        ...app,
        archived,
        revision: String(Number(app.revision) + 1),
      };
      rows = rows.map((row) => (row.id === app.id ? next : row));
      return Promise.resolve({ ok: true, value: next });
    },
    deleteApp(app) {
      calls.push(["delete", app.id, app.revision]);
      if (options.deleteCode) {
        return Promise.resolve({ ok: false, code: options.deleteCode });
      }
      rows = rows.filter((row) => row.id !== app.id);
      return Promise.resolve({ ok: true, value: null });
    },
    publishedPackages(app) {
      return Promise.resolve({
        ok: true,
        value: options.published?.[app.id] ?? [],
      });
    },
    screenToOpen(app, release, screen): Promise<SourceResult<OpenScreen>> {
      calls.push(["entry", app, release]);
      return Promise.resolve(
        options.screen
          ? {
              ok: true,
              value:
                screen === undefined
                  ? { place: "tab" }
                  : { place: "phone", key: screen },
            }
          : { ok: false, code: "not_found" },
      );
    },
  };
  return { source, calls };
}

const GALLERY_IDS = [
  "app_01h455vb4pex5v6nkc6gd5fd11",
  "app_01h455vb4pex5v6nkc6gd5fd12",
  "app_01h455vb4pex5v6nkc6gd5fd13",
  "app_01h455vb4pex5v6nkc6gd5fd14",
  "app_01h455vb4pex5v6nkc6gd5fd15",
] as const;

/** 런처 gallery가 그리는 앱: 실행 중·멈춤·응답 없음과 보관 하나. */
export function galleryApps(options: Pick<FakeAppsOptions, "deleteCode"> = {}) {
  const [grocery, planner, reading, report, habit] = GALLERY_IDS;
  return fakeApps({
    ...options,
    rows: [
      appRow(grocery, "Grocery budget", { release: "7" }),
      appRow(planner, "Quarter planner", { release: "4" }),
      appRow(reading, "Reading list"),
      appRow(report, "Weekly report", { release: "12" }),
      appRow(habit, "Habit tracker", { archived: true }),
    ],
    // 보관한 앱이 낸 package. 지우기 확인이 남는 것으로 보인다.
    published: { [habit]: [{ name: "@me/streaks", users: 2 }] },
  });
}
